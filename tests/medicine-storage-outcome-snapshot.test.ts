import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { createWorker } from '../worker/index'
import { meterD1 } from '../worker/d1-budget'
import {
  medicine,
  runtime,
  secret,
  startWorkerRuntime,
  versionFixture,
} from './helpers/medicine-storage-runtime'

// The listOutcomes snapshot on real D1 (#647): one D1 call returns every field Today reads.
startWorkerRuntime()

test('listOutcomes reads the dose records, schedules, unscheduled doses and snoozes in one D1 call', async () => {
  const f = await versionFixture()
  const date = '2026-11-02'
  const scheduleId = randomUUID()
  await f.operations.save({
    id: scheduleId,
    medicineId: f.medicineId,
    startDate: date,
    endDate: null,
    times: [
      { time: '09:00', quantity: 1 },
      { time: '12:00', quantity: 2 },
    ],
  })
  const db = await runtime.getD1Database('DB')
  const run = (query: string, ...values: unknown[]) =>
    db
      .prepare(query)
      .bind(...values)
      .run()
  await run(
    'INSERT INTO dose_records(owner_id,schedule_id,due_at,taken_at,quantity,outcome) VALUES(?,?,?,?,?,?)',
    f.ownerId,
    scheduleId,
    '2026-11-02T06:00:00.000Z',
    '2026-11-02T06:05:00.000Z',
    1,
    'Taken',
  )
  const unscheduledId = randomUUID()
  const actionId = randomUUID()
  await run(
    'INSERT INTO unscheduled_doses(owner_id,id,revision,action_id,medicine_id,taken_at,quantity,request,strength_revision_id,strength,medicine_label,unit) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    f.ownerId,
    unscheduledId,
    1,
    actionId,
    f.medicineId,
    '2026-11-02T10:00:00.000Z',
    0.5,
    '{}',
    f.medicineId,
    medicine.strength,
    medicine.label,
    medicine.unit,
  )
  await run(
    'INSERT INTO snoozes(owner_id,schedule_id,due_at,reminder,action_id,accepted_at,target_at) VALUES(?,?,?,?,?,?,?)',
    f.ownerId,
    scheduleId,
    '2026-11-02T09:00:00.000Z',
    1,
    randomUUID(),
    '2026-11-02T09:01:00.000Z',
    '2026-11-02T09:16:00.000Z',
  )

  const metered = meterD1(db)
  const response = await createWorker(() => new Date('2026-11-02T11:00:00.000Z')).fetch(
    new Request('http://worker/schedules', {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify({ operation: 'listOutcomes', ownerId: f.ownerId, date }),
    }),
    { DB: metered.db, MEDICINES_WORKER_SECRET: secret },
  )

  assert.equal(response.status, 200)
  assert.equal(metered.used(), 1)
  assert.deepEqual(await response.json(), {
    records: [
      {
        strengthRevisionId: f.medicineId,
        strength: medicine.strength,
        medicineLabel: medicine.label,
        unit: medicine.unit,
        scheduleId,
        dueAt: '2026-11-02T06:00:00.000Z',
        takenAt: '2026-11-02T06:05:00.000Z',
        quantity: 1,
        outcome: 'Taken',
        recordedAt: null,
        revision: 0,
        actionId: null,
      },
    ],
    schedules: [
      {
        id: scheduleId,
        medicineId: f.medicineId,
        startDate: date,
        times: [
          { time: '09:00', quantity: 1 },
          { time: '12:00', quantity: 2 },
        ],
        confirmedAt: '2026-11-02T04:00:00.000Z',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        endDate: null,
        intervalHours: null,
        basedOnId: null,
        stoppedAt: null,
        pausedAt: null,
        anchorDate: null,
        replacedAt: null,
      },
    ],
    unscheduledDoses: [
      {
        strengthRevisionId: f.medicineId,
        strength: medicine.strength,
        medicineLabel: medicine.label,
        unit: medicine.unit,
        id: unscheduledId,
        actionId,
        medicineId: f.medicineId,
        takenAt: '2026-11-02T10:00:00.000Z',
        quantity: 0.5,
        revision: 1,
        removed: false,
        outcome: 'Taken',
      },
    ],
    snoozes: [
      {
        scheduleId,
        dueAt: '2026-11-02T09:00:00.000Z',
        targetAt: '2026-11-02T09:16:00.000Z',
        outcome: 'pending',
      },
    ],
  })
})
