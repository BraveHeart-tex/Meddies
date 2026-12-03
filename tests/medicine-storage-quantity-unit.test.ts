import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { parseMedicineRecord } from '../src/features/medicines/contract'
import { startWorkerRuntime } from './helpers/medicine-storage-runtime'
import { fixture } from './helpers/strength'

// Quantity unit locks and the usage facts behind them.
startWorkerRuntime()

test('usage facts survive removal and stopped schedules; locks, owner scope, stale revisions and action retries apply atomically', async () => {
  const f = await fixture()
  const [initial] = await f.list()
  const correction = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    expectedRevision: 0,
    strengthRevisionId: initial.currentStrengthRevisionId,
    label: 'Fixed',
    strength: '225 mg',
    unit: 'capsule',
  }
  const [one, retry] = await Promise.all([
    f.request('medicines', { operation: 'correctDetails', correction }),
    f.request('medicines', { operation: 'correctDetails', correction }),
  ])
  assert.deepEqual(one, retry)
  assert.equal(parseMedicineRecord((one.medicines as unknown[])[0]).unit, 'capsule')
  await assert.rejects(
    () =>
      f.request('medicines', {
        operation: 'correctDetails',
        correction: { ...correction, actionId: randomUUID() },
      }),
    /409/,
  )
  const other = `google:${randomUUID()}`
  assert.deepEqual(await f.list(other), [])
  await assert.rejects(
    () => f.request('medicines', { operation: 'correctDetails', correction }, other),
    /400/,
  )
  const input = {
    actionId: randomUUID(),
    medicineId: f.medicine.id,
    takenAt: '2026-11-05T06:00:00.000Z',
    quantity: 1,
  }
  const result = await f.request('schedules', { operation: 'saveUnscheduled', dose: input })
  const dose = (result.unscheduledDoses as Record<string, unknown>[])[0]
  await f.request('schedules', {
    operation: 'changeUnscheduled',
    change: { actionId: randomUUID(), doseId: dose.id, expectedRevision: 0, removed: true },
  })
  const [used] = await f.list()
  assert.equal(used.everHadDose, true)
  assert.equal(used.everHadSchedule, false)
  assert.equal(used.latestTakenAt, input.takenAt)
  await assert.rejects(
    () =>
      f.request('medicines', {
        operation: 'correctDetails',
        correction: { ...correction, actionId: randomUUID(), expectedRevision: 1, unit: 'tablet' },
      }),
    /400/,
  )
  assert.deepEqual(await f.list(), [used])
  // Unknown period, changed retry payload and stale competing attempts leave everything intact.
  await assert.rejects(
    () =>
      f.request('medicines', {
        operation: 'correctDetails',
        correction: {
          ...correction,
          actionId: randomUUID(),
          expectedRevision: 1,
          strengthRevisionId: randomUUID(),
        },
      }),
    /400/,
  )
  const commands = [300, 350].map((strength) => ({
    ...correction,
    actionId: randomUUID(),
    expectedRevision: 1,
    strength: `${strength} mg`,
  }))
  const competing = await Promise.allSettled(
    commands.map((c) => f.request('medicines', { operation: 'correctDetails', correction: c })),
  )
  assert.equal(competing.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal((await f.list())[0].revision, 2)
  assert.deepEqual(await f.request('medicines', { operation: 'correctDetails', correction }), one)
  assert.deepEqual(await f.request('medicines', { operation: 'save', medicine: f.medicine }), {
    medicines: [initial],
  })

  const g = await fixture()
  g.setNow('2026-11-05T03:00:00.000Z')
  const schedule = {
    id: randomUUID(),
    medicineId: g.medicine.id,
    startDate: '2026-11-05',
    times: [{ time: '09:00', quantity: 1 }],
  }
  await g.request('schedules', { operation: 'save', schedule })
  await g.request('schedules', {
    operation: 'stop',
    stop: { id: randomUUID(), basedOnId: schedule.id },
  })
  const [stopped] = await g.list()
  assert.equal(stopped.everHadSchedule, true)
  assert.equal(stopped.everHadDose, false)
  await assert.rejects(
    () =>
      g.request('medicines', {
        operation: 'correctDetails',
        correction: {
          ...correction,
          medicineId: g.medicine.id,
          strengthRevisionId: stopped.currentStrengthRevisionId,
        },
      }),
    /400/,
  )
})

test('first schedule or dose use racing a Type correction cannot persist quantities validated for another unit', async () => {
  for (const use of ['schedule', 'dose']) {
    const f = await fixture()
    const [initial] = await f.list()
    f.setNow('2026-11-05T03:00:00.000Z')
    const correction = {
      actionId: randomUUID(),
      medicineId: f.medicine.id,
      expectedRevision: 0,
      strengthRevisionId: initial.currentStrengthRevisionId,
      label: 'Capsule',
      strength: '200 mg',
      unit: 'capsule',
    }
    const write =
      use === 'schedule'
        ? {
            operation: 'save',
            schedule: {
              id: randomUUID(),
              medicineId: f.medicine.id,
              startDate: '2026-11-05',
              times: [{ time: '09:00', quantity: 0.5 }],
            },
          }
        : {
            operation: 'saveUnscheduled',
            dose: {
              actionId: randomUUID(),
              medicineId: f.medicine.id,
              takenAt: '2026-11-05T02:00:00.000Z',
              quantity: 0.5,
            },
          }
    const results = await Promise.allSettled([
      f.request('medicines', { operation: 'correctDetails', correction }),
      f.request('schedules', write),
    ])
    assert.ok(results.some((r) => r.status === 'fulfilled'))
    assert.ok(results.some((r) => r.status === 'rejected'))
    const [saved] = await f.list()
    if (saved.unit === 'capsule') {
      assert.equal(saved.everHadSchedule, false)
      assert.equal(saved.everHadDose, false)
    } else {
      assert.ok(saved.everHadSchedule || saved.everHadDose)
    }
  }
})

test('a never-used Medicine keeps one Quantity unit across periods when an earlier period is corrected', async () => {
  const f = await fixture()
  const [initial] = await f.list()
  await f.request('medicines', {
    operation: 'changeStrength',
    change: {
      actionId: randomUUID(),
      medicineId: f.medicine.id,
      expectedRevision: 0,
      strength: '400 mg',
      effectiveAt: '2026-11-05T06:00:00.000Z',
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
      label: 'Earlier label',
      strength: '250 mg',
      unit: 'capsule',
    },
  })
  const [current] = await f.list()
  assert.equal(current.unit, 'capsule')
  assert.equal(current.label, 'Example')
  assert.ok(current.strengthRevisions.every((period) => period.unit === 'capsule'))
  await assert.rejects(
    () =>
      f.request('schedules', {
        operation: 'saveUnscheduled',
        dose: {
          actionId: randomUUID(),
          medicineId: f.medicine.id,
          takenAt: '2026-11-05T05:00:00.000Z',
          quantity: 0.5,
        },
      }),
    /400/,
  )
})
