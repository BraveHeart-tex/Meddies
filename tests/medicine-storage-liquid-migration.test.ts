import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { db, medicine, now, request, startLiquidRuntime } from './helpers/liquid'

const migrationOwner = 'google:liquid-migration'
let before: Record<string, unknown>
let after: Record<string, unknown>
let deletedMedicine: ReturnType<typeof medicine>

async function contents() {
  const { results } = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
    )
    .all<{ name: string }>()
  const rows: Record<string, unknown> = {}
  for (const { name } of results) {
    const result = await db.prepare(`SELECT * FROM "${name}"`).all()
    rows[name] = result.results.map((row) => JSON.stringify(row)).sort()
  }
  return rows
}

async function seed() {
  const m = medicine('tablet')
  const send = (path: string, command: object) => request(path, command, migrationOwner)
  await send('medicines', { operation: 'save', medicine: m })
  const schedule = {
    id: randomUUID(),
    medicineId: m.id,
    startDate: '2026-11-16',
    times: [{ time: '16:00', quantity: 0.5 }],
  }
  // Seed the Schedule versions with the pre-0017 write shape. Current Worker
  // Schedule receipts read columns that were introduced by later migrations.
  await db
    .prepare(
      `INSERT INTO daily_schedules(owner_id,id,medicine_id,start_date,times,confirmed_at)
      VALUES(?,?,?,?,?,?)`,
    )
    .bind(
      migrationOwner,
      schedule.id,
      m.id,
      schedule.startDate,
      JSON.stringify(schedule.times),
      now.toISOString(),
    )
    .run()
  // Seed the Taken dose and its correction with the pre-0017 write shape too: current Worker
  // dose writes and reads use the save action ID column that migration 0043 adds.
  const dueAt = '2026-11-16T13:00:00.000Z'
  await db
    .prepare(
      `INSERT INTO dose_records(owner_id,schedule_id,due_at,taken_at,quantity,outcome)
      VALUES(?,?,?,?,0.5,'Taken')`,
    )
    .bind(migrationOwner, schedule.id, dueAt, now.toISOString())
    .run()
  await db
    .prepare(
      `INSERT INTO dose_corrections(owner_id,schedule_id,due_at,revision,action_id,expected_outcome,outcome,taken_at,quantity,recorded_at)
      VALUES(?,?,?,1,?,'Taken','Taken',?,1.5,?)`,
    )
    .bind(migrationOwner, schedule.id, dueAt, randomUUID(), now.toISOString(), now.toISOString())
    .run()
  const edit = {
    id: randomUUID(),
    basedOnId: schedule.id,
    endDate: null,
    times: [{ time: '17:00', quantity: 1 }],
  }
  await db
    .prepare(
      `INSERT INTO daily_schedules(owner_id,id,medicine_id,start_date,times,confirmed_at,based_on_id,edit_request)
      VALUES(?,?,?,?,?,?,?,?)`,
    )
    .bind(
      migrationOwner,
      edit.id,
      m.id,
      schedule.startDate,
      JSON.stringify(edit.times),
      now.toISOString(),
      edit.basedOnId,
      JSON.stringify(edit),
    )
    .run()
  const dose = {
    actionId: randomUUID(),
    medicineId: m.id,
    takenAt: now.toISOString(),
    quantity: 0.5,
  }
  const saved = await send('schedules', { operation: 'saveUnscheduled', dose })
  await send('schedules', {
    operation: 'changeUnscheduled',
    change: {
      actionId: randomUUID(),
      doseId: saved.unscheduledDoses[0].id,
      expectedRevision: 0,
      removed: false,
      takenAt: dose.takenAt,
      quantity: 1.5,
    },
  })
  await send('medicines', {
    operation: 'correctDetails',
    correction: {
      actionId: randomUUID(),
      medicineId: m.id,
      expectedRevision: 0,
      strengthRevisionId: m.id,
      label: 'Corrected',
      strength: '500 mg',
      unit: 'tablet',
    },
  })
  await send('medicines', {
    operation: 'changeStrength',
    change: {
      actionId: randomUUID(),
      medicineId: m.id,
      expectedRevision: 1,
      strength: '750 mg',
      effectiveAt: now.toISOString(),
      timeZone: 'Europe/Istanbul',
    },
  })
  await send('medicines', {
    operation: 'archive',
    archive: { actionId: randomUUID(), medicineId: m.id, expectedRevision: 2 },
  })
  await send('medicines', {
    operation: 'restore',
    restore: { actionId: randomUUID(), medicineId: m.id, expectedRevision: 3 },
  })
  deletedMedicine = medicine('capsule')
  await send('medicines', { operation: 'save', medicine: deletedMedicine })
  await send('medicines', {
    operation: 'delete',
    deletion: { actionId: randomUUID(), medicineId: deletedMedicine.id, expectedRevision: 0 },
  })
}

startLiquidRuntime(async (file) => {
  if (file === '0016_medicine_deletions.sql') {
    await seed()
    before = await contents()
  }
  if (file === '0017_liquid_quantities.sql') after = await contents()
})

test('Liquid migration preserves every existing row and receipt and recreates first-strength, unit-lock and deletion guards', async () => {
  assert.deepEqual(after, before)
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, [])
  for (const table of [
    'user_medications',
    'medicine_strength_revisions',
    'daily_schedules',
    'dose_records',
    'dose_corrections',
    'unscheduled_doses',
    'medicine_edits',
    'medicine_archives',
    'medicine_restores',
    'medicine_deletions',
  ]) {
    assert.ok((before[table] as unknown[]).length > 0, `${table} must have migration coverage`)
  }
  await assert.rejects(
    () =>
      db
        .prepare('UPDATE user_medications SET unit=? WHERE owner_id=?')
        .bind('liquid', migrationOwner)
        .run(),
    /medicine_unit_locked/,
  )
  await assert.rejects(
    () => request('medicines', { operation: 'save', medicine: deletedMedicine }, migrationOwner),
    /409/,
  )
  const m = medicine('capsule')
  const result = await request('medicines', { operation: 'save', medicine: m }, migrationOwner)
  assert.equal(result.medicines[0].currentStrengthRevisionId, m.id)
  // The CHECK is forward compatible, while Worker acceptance remains policy-controlled.
  for (const unit of ['inhaler', 'drops']) {
    await db
      .prepare('INSERT INTO user_medications(owner_id,id,label,unit) VALUES(?,?,?,?)')
      .bind(migrationOwner, randomUUID(), 'Future Type', unit)
      .run()
  }
  await assert.rejects(
    () =>
      db
        .prepare('UPDATE unscheduled_doses SET quantity=0 WHERE owner_id=?')
        .bind(migrationOwner)
        .run(),
    /CHECK/,
  )
  await assert.rejects(
    () =>
      db
        .prepare('UPDATE unscheduled_doses SET quantity=-0.1 WHERE owner_id=?')
        .bind(migrationOwner)
        .run(),
    /CHECK/,
  )
})
