import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { parseMedicineRecord } from '../src/features/medicines/contract'
import { startWorkerRuntime, legacy } from './helpers/medicine-storage-runtime'
import { fixture } from './helpers/strength'

startWorkerRuntime({ history: ['0003_dose_records.sql', '0012_unscheduled_doses.sql'] })

test('migration retains legacy strengths and production reads expose effective periods and dose snapshots', async () => {
  const f = await fixture()
  const [record] = await f.list()
  assert.equal(record.strengthRevisions.length, 1)
  assert.equal(record.strengthRevisions[0].strength, '200 mg')
  assert.equal(record.currentStrengthRevisionId, record.strengthRevisions[0].id)
  assert.equal(record.revision, 0)
  assert.equal(record.everHadSchedule, false)
  assert.equal(record.everHadDose, false)
  const [old] = await f.list(legacy.ownerId)
  assert.equal(old.strength, null)
  assert.equal(old.everHadSchedule, true)
  assert.equal(old.everHadDose, true)
  const result = await f.request(
    'schedules',
    { operation: 'listOutcomes', date: legacy.date },
    legacy.ownerId,
  )
  const dose = (result.records as Record<string, unknown>[])[0]
  assert.equal(dose.strengthRevisionId, old.currentStrengthRevisionId)
  assert.equal(dose.strength, null)
  const [migrated] = await f.list('google:strength-migration')
  assert.equal(migrated.strength, '125 mg')
  assert.equal(migrated.everHadDose, true)
  const unscheduled = await f.request(
    'schedules',
    { operation: 'listOutcomes', date: legacy.date },
    'google:strength-migration',
  )
  const oldDose = (unscheduled.unscheduledDoses as Record<string, unknown>[])[0]
  assert.equal(oldDose.strength, '125 mg')
  assert.equal((unscheduled.records as Record<string, unknown>[])[0].strength, '125 mg')
  assert.equal(oldDose.strengthRevisionId, migrated.currentStrengthRevisionId)
})

test('Detail correction affects only its explicit period and Strength change never rewrites a saved snapshot', async () => {
  const f = await fixture()
  const [initial] = await f.list()
  const input = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    takenAt: '2026-11-05T06:00:00.000Z',
    quantity: 1,
  }
  const saved = await f.request('schedules', { operation: 'saveUnscheduled', dose: input })
  const dose = (saved.unscheduledDoses as Record<string, unknown>[])[0]
  assert.equal(dose.strength, '200 mg')
  const change = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    expectedRevision: 0,
    strength: '400 mg',
    effectiveAt: '2026-11-05T06:00:00.000Z',
    timeZone: 'Europe/Istanbul',
  }
  const result = await f.request('medicines', { operation: 'changeStrength', change })
  const changed = parseMedicineRecord((result.medicines as unknown[])[0])
  assert.equal(changed.strength, '400 mg')
  assert.equal(changed.revision, 1)
  assert.equal(changed.strengthRevisions[1].effectiveAt, change.effectiveAt)
  const read = () => f.request('schedules', { operation: 'listOutcomes', date: '2026-11-05' })
  assert.equal(((await read()).unscheduledDoses as Record<string, unknown>[])[0].strength, '200 mg')
  const later = await f.request('schedules', {
    operation: 'saveUnscheduled',
    dose: { ...input, actionId: randomUUID(), takenAt: '2026-11-05T07:00:00.000Z' },
  })
  assert.equal((later.unscheduledDoses as Record<string, unknown>[])[0].strength, '400 mg')
  const correction = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    expectedRevision: 1,
    strengthRevisionId: initial.currentStrengthRevisionId,
    label: 'Example fixed',
    unit: 'tablet',
    strength: '250 mg',
  }
  const corrected = await f.request('medicines', { operation: 'correctDetails', correction })
  const current = parseMedicineRecord((corrected.medicines as unknown[])[0])
  assert.equal(current.strength, '400 mg')
  assert.equal(current.label, 'Example')
  assert.deepEqual(current.strengthRevisions[0].previousValues, [
    { strength: '200 mg', label: 'Example', unit: 'tablet' },
  ])
  assert.equal(current.strengthRevisions[0].strength, '250 mg')
  const doses = (await read()).unscheduledDoses as Record<string, unknown>[]
  assert.deepEqual(
    doses.map((d) => d.strength),
    ['250 mg', '400 mg'],
  )
  assert.equal(current.strengthRevisions[0].id, dose.strengthRevisionId)
  // Same-attempt retries return the saved receipt after later edits.
  assert.deepEqual(await f.request('medicines', { operation: 'changeStrength', change }), result)
  assert.deepEqual(
    await f.request('medicines', { operation: 'correctDetails', correction }),
    corrected,
  )
  await assert.rejects(
    () =>
      f.request('medicines', {
        operation: 'correctDetails',
        correction: { ...correction, strength: '300 mg' },
      }),
    /409/,
  )
})

test('scheduled Taken time and Skipped transitions resolve snapshots while unchanged time preserves the saved period', async () => {
  const f = await fixture()
  f.setNow('2026-11-05T03:00:00.000Z')
  const schedule = {
    id: randomUUID(),
    medicineId: f.medicine.id,
    startDate: '2026-11-05',
    times: [
      { time: '09:00', quantity: 1 },
      { time: '10:00', quantity: 1 },
    ],
  }
  await f.request('schedules', { operation: 'save', schedule })
  f.setNow('2026-11-05T12:00:00.000Z')
  const first = {
    scheduleId: schedule.id,
    dueAt: '2026-11-05T06:00:00.000Z',
    takenAt: '2026-11-05T06:00:00.000Z',
    quantity: 1,
  }
  const original = await f.request('schedules', { operation: 'recordTaken', record: first })
  assert.equal((original.records as Record<string, unknown>[])[0].strength, '200 mg')
  await f.request('medicines', {
    operation: 'changeStrength',
    change: {
      actionId: randomUUID(),
      medicineId: f.medicine.id,
      expectedRevision: 0,
      strength: '400 mg',
      effectiveAt: first.takenAt,
      timeZone: 'Europe/Istanbul',
    },
  })
  const correction = {
    actionId: randomUUID(),
    scheduleId: schedule.id,
    dueAt: first.dueAt,
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    takenAt: first.takenAt,
    quantity: 2,
  }
  const quantityOnly = await f.request('schedules', { operation: 'correctOutcome', correction })
  assert.equal((quantityOnly.records as Record<string, unknown>[])[0].strength, '200 mg')
  const moved = await f.request('schedules', {
    operation: 'correctOutcome',
    correction: {
      ...correction,
      actionId: randomUUID(),
      expectedRevision: 1,
      takenAt: '2026-11-05T07:00:00.000Z',
    },
  })
  assert.equal((moved.records as Record<string, unknown>[])[0].strength, '400 mg')
  const skipped = await f.request('schedules', {
    operation: 'correctOutcome',
    correction: {
      actionId: randomUUID(),
      scheduleId: schedule.id,
      dueAt: first.dueAt,
      expectedRevision: 2,
      expectedOutcome: 'Taken',
      outcome: 'Skipped',
    },
  })
  assert.equal((skipped.records as Record<string, unknown>[])[0].strength, '400 mg')
  const back = await f.request('schedules', {
    operation: 'correctOutcome',
    correction: {
      ...correction,
      actionId: randomUUID(),
      expectedRevision: 3,
      expectedOutcome: 'Skipped',
      takenAt: '2026-11-05T05:55:00.000Z',
    },
  })
  assert.equal((back.records as Record<string, unknown>[])[0].strength, '200 mg')
  const second = await f.request('schedules', {
    operation: 'recordSkipped',
    record: { scheduleId: schedule.id, dueAt: '2026-11-05T07:00:00.000Z' },
  })
  assert.equal((second.records as Record<string, unknown>[])[0].strength, '400 mg')
  const listed = await f.request('schedules', { operation: 'listOutcomes', date: '2026-11-05' })
  assert.deepEqual((listed.records as Record<string, unknown>[]).map((d) => d.strength).sort(), [
    '200 mg',
    '400 mg',
  ])
})

test('Strength change rejects future and before-latest Taken times atomically and serializes competing dose writes', async () => {
  const f = await fixture()
  const change = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    expectedRevision: 0,
    strength: '400 mg',
    effectiveAt: '2026-11-05T06:00:00.000Z',
    timeZone: 'Europe/Istanbul',
  }
  await assert.rejects(
    () =>
      f.request('medicines', {
        operation: 'changeStrength',
        change: { ...change, effectiveAt: '2026-11-05T12:00:01.000Z' },
      }),
    /400/,
  )
  const dose = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    takenAt: '2026-11-05T07:00:00.000Z',
    quantity: 1,
  }
  const results = await Promise.allSettled([
    f.request('schedules', { operation: 'saveUnscheduled', dose }),
    f.request('medicines', { operation: 'changeStrength', change }),
  ])
  assert.equal(results[0].status, 'fulfilled')
  const [current] = await f.list()
  const read = await f.request('schedules', { operation: 'listOutcomes', date: '2026-11-05' })
  const saved = (read.unscheduledDoses as Record<string, unknown>[])[0]
  if (results[1].status === 'fulfilled') {
    assert.equal(saved.strength, '400 mg')
    assert.equal(current.revision, 1)
  } else {
    assert.match(results[1].reason.message, /400/)
    assert.equal(saved.strength, '200 mg')
    assert.equal(current.revision, 0)
  }
  await assert.rejects(
    () =>
      f.request('medicines', {
        operation: 'changeStrength',
        change: { ...change, actionId: randomUUID(), expectedRevision: current.revision },
      }),
    /400/,
  )
  assert.deepEqual(await f.list(), [current])
})

test('Unscheduled time correction crosses periods and keeps an explicitly corrected snapshot on quantity-only edits', async () => {
  const f = await fixture()
  const [initial] = await f.list()
  const input = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    takenAt: '2026-11-05T06:00:00.000Z',
    quantity: 1,
  }
  await f.request('schedules', { operation: 'saveUnscheduled', dose: input })
  await f.request('medicines', {
    operation: 'changeStrength',
    change: {
      actionId: randomUUID(),
      medicineId: f.medicine.id,
      expectedRevision: 0,
      strength: '400 mg',
      effectiveAt: input.takenAt,
      timeZone: 'Europe/Istanbul',
    },
  })
  await f.request('medicines', {
    operation: 'correctDetails',
    correction: {
      actionId: randomUUID(),
      medicineId: f.medicine.id,
      expectedRevision: 1,
      strengthRevisionId: initial.currentStrengthRevisionId,
      label: 'Corrected earlier label',
      strength: '250 mg',
      unit: 'tablet',
    },
  })
  const change = {
    actionId: randomUUID(),
    doseId: input.actionId,
    expectedRevision: 0,
    removed: false,
    takenAt: input.takenAt,
    quantity: 2,
  }
  const sameTime = await f.request('schedules', { operation: 'changeUnscheduled', change })
  const saved = (sameTime.unscheduledDoses as Record<string, unknown>[])[0]
  assert.equal(saved.strength, '250 mg')
  assert.equal(saved.medicineLabel, 'Corrected earlier label')
  const moved = await f.request('schedules', {
    operation: 'changeUnscheduled',
    change: {
      ...change,
      actionId: randomUUID(),
      expectedRevision: 1,
      takenAt: '2026-11-05T07:00:00.000Z',
    },
  })
  assert.equal((moved.unscheduledDoses as Record<string, unknown>[])[0].strength, '400 mg')
  assert.equal((moved.unscheduledDoses as Record<string, unknown>[])[0].medicineLabel, 'Example')
  const earlier = await f.request('schedules', {
    operation: 'changeUnscheduled',
    change: {
      ...change,
      actionId: randomUUID(),
      expectedRevision: 2,
      takenAt: '2026-11-05T05:00:00.000Z',
    },
  })
  assert.equal((earlier.unscheduledDoses as Record<string, unknown>[])[0].strength, '250 mg')
})
