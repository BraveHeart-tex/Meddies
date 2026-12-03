import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import {
  legacy,
  startWorkerRuntime,
  stockBackfill,
  readLowStockEpisode,
} from './helpers/medicine-storage-runtime'
import { date, dueAt, earlier, fixture, reviewedCorrection } from './helpers/quantity-correction'

// Saved corrections and what they keep.
startWorkerRuntime({
  history: ['0003_dose_records.sql', '0007_interval_schedules.sql', '0025_stock_tracking.sql'],
})

test('Liquid to Spray keeps whole ml amounts, requires repairs for decimal ml amounts and saves atomically', async () => {
  const f = await fixture(10.5, 'spray', 'liquid')
  await f.medicines({
    operation: 'stockThreshold',
    stock: {
      actionId: randomUUID(),
      medicineId: f.medicineId,
      expectedRevision: (await f.list()).revision,
      unit: 'liquid',
      threshold: 2.5,
    },
  })
  const next = randomUUID()
  await f.schedules({
    operation: 'edit',
    edit: {
      id: next,
      basedOnId: f.scheduleId,
      times: [
        { time: '10:00', quantity: 2 },
        { time: '20:00', quantity: 1.5 },
      ],
      endDate: null,
    },
  })
  const [whole, decimal] = [randomUUID(), randomUUID()]
  for (const [actionId, quantity] of [
    [whole, 3],
    [decimal, 0.5],
  ] as const)
    await f.schedules({
      operation: 'saveUnscheduled',
      dose: { actionId, medicineId: f.medicineId, takenAt: earlier, quantity },
    })
  const review = await f.preflight()
  assert.deepEqual(
    review.conflicts.map(({ key }: { key: string }) => key).sort(),
    ['schedule:' + f.scheduleId + ':0', 'schedule:' + next + ':1', 'unscheduled:' + decimal].sort(),
  )
  assert.equal(review.compatibleAmounts, 2)
  const correction = await reviewedCorrection(f, 0)
  const before = { medicine: await f.list(), snapshot: await f.read() }
  for (const patch of [
    { repairs: correction.repairs.slice(1) },
    { repairs: correction.repairs.map((repair) => ({ ...repair, quantity: 1.5 })) },
    { stockCount: 0.5 },
  ])
    await assert.rejects(
      () => f.medicines({ operation: 'correctType', correction: { ...correction, ...patch } }),
      { status: 400 },
    )
  assert.deepEqual({ medicine: await f.list(), snapshot: await f.read() }, before)

  const receipt = await f.medicines({ operation: 'correctType', correction })
  assert.equal(receipt.medicines[0].unit, 'spray')
  assert.deepEqual(receipt.medicines[0].stock, { tracked: true, count: 0 })
  const snapshot = await f.read()
  const times = (id: string) =>
    snapshot.schedules
      .find((s: { id: string }) => s.id === id)
      .times.map(({ quantity }: { quantity: number }) => quantity)
  assert.deepEqual(times(f.scheduleId), [2])
  assert.deepEqual(times(next), [2, 2])
  assert.deepEqual(
    snapshot.unscheduledDoses.map(({ quantity }: { quantity: number }) => quantity).sort(),
    [2, 3],
  )
})

test('threshold, tracking and Type changes open, preserve or end a low-stock episode', async () => {
  const f = await fixture(4)
  const episode = () => readLowStockEpisode(f.ownerId, f.medicineId)
  const stock = async (operation: string, values: object = {}) =>
    f.medicines({
      operation,
      stock: {
        actionId: randomUUID(),
        medicineId: f.medicineId,
        expectedRevision: (await f.list()).revision,
        ...values,
      },
    })
  await stock('stockThreshold', { unit: 'tablet', threshold: 5 })
  const first = await episode()
  assert.equal(first?.pushEligible, 1)
  await stock('stockThreshold', { unit: 'tablet', threshold: 6 })
  assert.deepEqual(await episode(), first)
  await stock('stockThreshold', { unit: 'tablet', threshold: 4 })
  assert.equal(await episode(), null)
  await stock('stockThreshold', { unit: 'tablet', threshold: 5 })
  const second = await episode()
  assert.equal(second?.pushEligible, 1)
  assert.notEqual(second.id, first.id)
  await stock('stockOff')
  assert.equal(await episode(), null)
  await stock('stockOn', { unit: 'tablet', startingCount: 3 })
  const third = await episode()
  assert.equal(third?.pushEligible, 1)
  assert.notEqual(third.id, second.id)

  const correction = await reviewedCorrection(f, 3)
  await f.medicines({ operation: 'correctType', correction })
  assert.deepEqual((await f.list()).stock, { tracked: true, count: 3 })
  assert.equal(await episode(), null)
})

test('correction preserves dose and Schedule identities, applies explicit repairs across Strength periods, and reconciles tracked Stock', async () => {
  const f = await fixture(10, 'ovule')
  const scheduled = { scheduleId: f.scheduleId, dueAt, takenAt: dueAt, quantity: 0.5 }
  await f.schedules({ operation: 'recordTaken', record: scheduled })
  const doseCorrection = {
    ...scheduled,
    quantity: 1.5,
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    actionId: randomUUID(),
  }
  const doseReceipt = await f.schedules({ operation: 'correctOutcome', correction: doseCorrection })
  const strengthChange = await f.medicines({
    operation: 'changeStrength',
    change: {
      actionId: randomUUID(),
      medicineId: f.medicineId,
      expectedRevision: 0,
      strength: '400 mg',
      effectiveAt: dueAt,
      timeZone: 'Europe/Istanbul',
    },
  })
  const compatible = {
    actionId: randomUUID(),
    medicineId: f.medicineId,
    takenAt: date + 'T08:00:00.000Z',
    quantity: 1,
  }
  const unscheduledReceipt = await f.schedules({ operation: 'saveUnscheduled', dose: compatible })
  await f.medicines({
    operation: 'stockThreshold',
    stock: {
      actionId: randomUUID(),
      medicineId: f.medicineId,
      expectedRevision: 1,
      unit: 'tablet',
      threshold: 8,
    },
  })
  const before = await f.list()
  assert.equal(before.stock.count, 7.5)
  assert.equal(before.stock.low, true)
  const correction = await reviewedCorrection(f, 20)
  const [first, latest] = before.strengthRevisions
  const receipt = await f.medicines({
    operation: 'correctType',
    correction: {
      ...correction,
      details: { strengthRevisionId: first.id, label: 'Fixed', strength: '250 mg' },
    },
  })
  const saved = receipt.medicines[0]
  assert.deepEqual(saved.stock, { tracked: true, count: 20 })
  assert.equal(saved.lastActionId, correction.actionId)
  assert.deepEqual(
    saved.strengthRevisions.map(
      ({
        id,
        label,
        strength,
        unit,
      }: {
        id: string
        label: string
        strength: string
        unit: string
      }) => [id, label, strength, unit],
    ),
    [
      [first.id, 'Fixed', '250 mg', 'ovule'],
      [latest.id, 'Example', '400 mg', 'ovule'],
    ],
  )
  assert.deepEqual(saved.strengthRevisions[0].previousValues, [
    { label: 'Example', strength: '200 mg', unit: 'tablet' },
  ])
  const snapshot = await f.read()
  assert.deepEqual(snapshot.records[0], {
    ...doseReceipt.records[0],
    quantity: 2,
    recordedAt: date + 'T12:00:00.000Z',
    strength: '250 mg',
    medicineLabel: 'Fixed',
    unit: 'ovule',
  })
  assert.deepEqual(snapshot.unscheduledDoses[0], {
    ...unscheduledReceipt.unscheduledDoses[0],
    unit: 'ovule',
  })
  const history = await f.request('dose-history', { operation: 'read', medicineId: f.medicineId })
  assert.deepEqual(
    history.days[0].doses.map((dose: { quantity: number; unit: string }) => [
      dose.quantity,
      dose.unit,
    ]),
    [
      [1, 'ovule'],
      [2, 'ovule'],
    ],
  )
  assert.equal(snapshot.schedules[0].id, f.scheduleId)
  assert.deepEqual(snapshot.schedules[0].times, [{ time: '09:00', quantity: 2 }])
  assert.deepEqual((await f.saveSchedule()).schedules[0].times, [{ time: '09:00', quantity: 0.5 }])
  assert.deepEqual(
    await f.schedules({ operation: 'correctOutcome', correction: doseCorrection }),
    doseReceipt,
  )
  assert.deepEqual(
    await f.schedules({ operation: 'saveUnscheduled', dose: compatible }),
    unscheduledReceipt,
  )
  assert.equal(strengthChange.medicines[0].strength, '400 mg')

  f.setNow(date + 'T14:00:00.000Z')
  await f.schedules({
    operation: 'saveUnscheduled',
    dose: { ...compatible, actionId: randomUUID(), takenAt: date + 'T11:30:00.000Z' },
  })
  assert.equal((await f.list()).stock.count, 20)
  await f.schedules({
    operation: 'saveUnscheduled',
    dose: { ...compatible, actionId: randomUUID(), takenAt: date + 'T13:00:00.000Z' },
  })
  assert.equal((await f.list()).stock.count, 19)
  const movements = await f.db
    .prepare(
      'SELECT count_change,unit FROM intake_stock_movements WHERE owner_id=? ORDER BY unit DESC,dose_key,revision',
    )
    .bind(f.ownerId)
    .all()
  assert.deepEqual(movements.results, [
    { count_change: -0.5, unit: 'tablet' },
    { count_change: -1, unit: 'tablet' },
    { count_change: -1, unit: 'tablet' },
    { count_change: -1, unit: 'ovule' },
  ])
  const counts = await f.db
    .prepare('SELECT count,unit,kind FROM stock_movements WHERE owner_id=? ORDER BY occurred_at')
    .bind(f.ownerId)
    .all()
  assert.deepEqual(counts.results, [
    { count: 10, unit: 'tablet', kind: 'startingCount' },
    { count: 20, unit: 'ovule', kind: 'countCorrection' },
  ])
})

test('migration keeps seeded histories and audit values, and rejects an older writer’s incompatible amount', async () => {
  const f = await fixture()
  const legacyList = async () =>
    (await f.medicines({ operation: 'list' }, legacy.ownerId)).medicines[0]
  const readLegacy = (day = date) =>
    f.request('schedules', { operation: 'listOutcomes', date: day }, legacy.ownerId)
  const before = await readLegacy()
  const beforeLater = await readLegacy('2026-11-06')
  assert.equal(before.records[0].quantity, legacy.quantity)
  assert.equal(beforeLater.records[0].revision, 1)
  const { results: seededMovements } = await f.db
    .prepare(
      'SELECT count_change,unit FROM intake_stock_movements WHERE owner_id=? AND medicine_id=?',
    )
    .bind(stockBackfill.ownerId, stockBackfill.medicineId)
    .all()
  assert.ok(
    seededMovements.some(
      (movement) => movement.count_change === -0.5 && movement.unit === 'tablet',
    ),
  )

  const reviewInput = { medicineId: legacy.medicineId, unit: 'capsule' }
  const { review } = await f.medicines(
    { operation: 'reviewTypeCorrection', review: reviewInput },
    legacy.ownerId,
  )
  const correction = {
    ...reviewInput,
    actionId: randomUUID(),
    expectedRevision: review.revision,
    reviewVersion: review.reviewVersion,
    stockCount: null,
    repairs: review.conflicts.map(({ key }: { key: string }) => ({ key, quantity: 2 })),
  }
  await f.medicines({ operation: 'correctType', correction }, legacy.ownerId)
  assert.deepEqual((await legacyList()).strengthRevisions[0].previousValues, [
    { label: 'Legacy dose', strength: null, unit: 'tablet' },
  ])
  assert.deepEqual((await readLegacy()).records[0], {
    ...before.records[0],
    quantity: 2,
    unit: 'capsule',
  })
  assert.deepEqual((await readLegacy('2026-11-06')).records[0], {
    ...beforeLater.records[0],
    unit: 'capsule',
  })
  assert.deepEqual((await readLegacy()).schedules, before.schedules)
  const raw = await f.db
    .prepare(
      'SELECT quantity,taken_at,unit FROM dose_records WHERE owner_id=? AND schedule_id=? AND due_at=?',
    )
    .bind(legacy.ownerId, legacy.scheduleId, dueAt)
    .first()
  assert.deepEqual(raw, { quantity: legacy.quantity, taken_at: legacy.takenAt, unit: 'tablet' })
  await assert.rejects(
    f.db
      .prepare(
        'INSERT INTO dose_records(owner_id,schedule_id,due_at,taken_at,quantity,outcome) VALUES(?,?,?,?,?,?)',
      )
      .bind(
        legacy.ownerId,
        legacy.scheduleId,
        '2026-11-07T06:00:00.000Z',
        '2026-11-07T06:00:00.000Z',
        0.5,
        'Taken',
      )
      .run(),
    /medicine_quantity_changed/,
  )
  await assert.rejects(
    f.db
      .prepare('UPDATE user_medications SET unit=? WHERE owner_id=? AND id=?')
      .bind('tablet', legacy.ownerId, legacy.medicineId)
      .run(),
    /medicine_unit_locked/,
  )
})
