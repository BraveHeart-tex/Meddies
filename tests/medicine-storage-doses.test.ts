import type {
  SkippedDoseRecord,
  DoseRecord,
  DoseOccurrence,
  ScheduleCommand,
  ScheduleResponse,
  SendSchedule,
  DoseOutcomeRecord,
} from '../src/features/schedules/contract'
import type { Medicine } from '../src/features/medicines/contract'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { createWorker } from '../worker/index'
import { createScheduleOperations } from '../src/features/schedules/operations'
import {
  startWorkerRuntime,
  runtime,
  secret,
  medicine,
  legacy,
  call,
  strengthSnapshot,
} from './helpers/medicine-storage-runtime'

// Dose outcomes and History on real D1.
startWorkerRuntime({ history: ['0003_dose_records.sql'] })

test('late half-tablet intake persists once without moving the next dose', async () => {
  let now = new Date('2026-11-04T05:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:intake'
  const tablet = { ...medicine, id: randomUUID() }
  await call({ operation: 'save', ownerId, medicine: tablet })
  const send: SendSchedule = async <C extends ScheduleCommand>(command: C) => {
    const response = await handler.fetch(
      new Request('http://worker/schedules', {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}` },
        body: JSON.stringify(command),
      }),
      { DB: db, MEDICINES_WORKER_SECRET: secret },
    )
    const body = await response.json()
    if (!response.ok) throw new Error((body as { error: string }).error)
    return body as ScheduleResponse<C>
  }
  const operations = createScheduleOperations({
    requireUser: async () => ({ id: ownerId }),
    send,
    now: () => now,
  })
  const scheduleId = randomUUID()
  await operations.save({
    id: scheduleId,
    medicineId: tablet.id,
    startDate: '2026-11-04',
    times: [
      { time: '09:00', quantity: 1 },
      { time: '18:00', quantity: 1 },
    ],
  })
  now = new Date('2026-11-04T08:00:00.000Z')
  const before = (await operations.snapshot()).today
  assert.equal(before.doses[0].status, 'Not logged')
  const input = {
    scheduleId,
    dueAt: before.doses[0].dueAt,
    takenAt: '2026-11-04T07:30:00.000Z',
    quantity: 0.5,
  }
  const other = createScheduleOperations({
    requireUser: async () => ({ id: 'google:other' }),
    send,
    now: () => now,
  })
  await assert.rejects(
    () => operations.recordTaken({ ...input, takenAt: '+010000-01-01T00:00:00.000Z' }),
    /validation/,
  )
  await assert.rejects(() => other.recordTaken(input), /validation/)
  await assert.rejects(
    () => operations.recordTaken({ ...input, dueAt: '2026-11-04T06:01:00.000Z' }),
    /validation/,
  )
  // Invalid wire command deliberately bypasses the typed sender.
  await assert.rejects(
    () => send({ operation: 'delivered', ownerId, record: input } as unknown as ScheduleCommand),
    /validation/,
  )
  assert.equal((await operations.snapshot()).today.doses[0].status, 'Not logged')
  const [first, retry] = await Promise.all([
    operations.recordTaken(input),
    operations.recordTaken(input),
  ])
  assert.deepEqual(first, retry)
  await assert.rejects(() => operations.recordTaken({ ...input, quantity: 1 }), /conflict/)
  await assert.rejects(
    () => operations.recordSkipped({ scheduleId: input.scheduleId, dueAt: input.dueAt }),
    /conflict/,
  )
  const today = (await operations.snapshot()).today
  assert.equal(today.doses[0].status, 'Taken')
  assert.equal(today.doses[0].dueAt, '2026-11-04T06:00:00.000Z')
  assert.equal(today.doses[0].quantity, 1)
  assert.equal(today.doses[0].record.takenAt, input.takenAt)
  assert.equal(today.doses[0].record.quantity, 0.5)
  assert.deepEqual(today.next, before.next)

  const capsule: Medicine = { ...medicine, id: randomUUID(), unit: 'capsule' }
  await call({ operation: 'save', ownerId, medicine: capsule })
  const [capsuleSchedule] = await operations.save({
    id: randomUUID(),
    medicineId: capsule.id,
    startDate: '2026-11-04',
    times: [{ time: '22:00', quantity: 1 }],
  })
  const capsuleIntake = {
    ...input,
    scheduleId: capsuleSchedule.id,
    dueAt: '2026-11-04T19:00:00.000Z',
  }
  await assert.rejects(() => operations.recordTaken(capsuleIntake), /validation/)
  assert.equal((await operations.recordTaken({ ...capsuleIntake, quantity: 1 })).outcome, 'Taken')
  now = new Date('2026-11-04T21:00:00.000Z')
  assert.deepEqual(await operations.recordTaken(input), first)
})

test('0004 preserves pre-existing Taken rows and identical Taken retries', async () => {
  const response = await runtime.dispatchFetch('http://worker/schedules', {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      operation: 'listOutcomes',
      ownerId: legacy.ownerId,
      date: legacy.date,
    }),
  })
  assert.equal(response.status, 200)
  const body = (await response.json()) as ScheduleResponse<{
    operation: 'listOutcomes'
    ownerId: string
    date: string
  }>
  assert.equal(body.records![0].outcome, 'Taken')
  assert.equal(body.schedules[0].intervalHours, null)
  assert.equal(body.records![0].quantity, legacy.quantity)
  const handler = createWorker(() => new Date('2026-11-05T08:00:00.000Z'))
  const db = await runtime.getD1Database('DB')
  const retry = await handler.fetch(
    new Request('http://worker/schedules', {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        operation: 'recordTaken',
        ownerId: legacy.ownerId,
        record: {
          scheduleId: legacy.scheduleId,
          dueAt: legacy.dueAt,
          takenAt: legacy.takenAt,
          quantity: legacy.quantity,
        },
      }),
    }),
    { DB: db, MEDICINES_WORKER_SECRET: secret },
  )
  assert.equal(retry.status, 200)
  assert.equal((await retry.json()).records[0].takenAt, legacy.takenAt)
  const skipped = await db
    .prepare(
      `INSERT INTO skipped_dose_records (owner_id, schedule_id, due_at, recorded_at, outcome)
       SELECT owner_id, schedule_id, due_at, taken_at, 'Skipped'
       FROM dose_records WHERE owner_id = ?`,
    )
    .bind(legacy.ownerId)
    .run()
  assert.equal(skipped.meta.changes, 0)
})

test('Skipped D1 records are idempotent across midnight and triggers arbitrate cross-outcome races', async () => {
  let now = new Date('2026-11-05T08:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:skip-d1'
  const tablet = { ...medicine, id: randomUUID() }
  await call({ operation: 'save', ownerId, medicine: tablet })
  const send: SendSchedule = async <C extends ScheduleCommand>(command: C) => {
    const response = await handler.fetch(
      new Request('http://worker/schedules', {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: JSON.stringify(command),
      }),
      { DB: db, MEDICINES_WORKER_SECRET: secret },
    )
    const body = await response.json()
    if (!response.ok) throw new Error((body as { error: string }).error)
    return body as ScheduleResponse<C>
  }
  const operations = createScheduleOperations({
    requireUser: async () => ({ id: ownerId }),
    send,
    now: () => now,
  })
  const [schedule] = await operations.save({
    id: randomUUID(),
    medicineId: tablet.id,
    startDate: '2026-11-05',
    times: [
      { time: '11:05', quantity: 1 },
      { time: '11:10', quantity: 0.5 },
    ],
  })
  const dueAt = '2026-11-05T08:05:00.000Z'
  const input = { scheduleId: schedule.id, dueAt }
  const [first, retry] = await Promise.all([
    operations.recordSkipped(input),
    operations.recordSkipped(input),
  ])
  assert.deepEqual(first, retry)
  assert.deepEqual(first, {
    ...input,
    ...strengthSnapshot(tablet),
    outcome: 'Skipped',
    recordedAt: now.toISOString(),
  })
  const initialSnapshot = await send({ operation: 'listOutcomes', ownerId, date: '2026-11-05' })
  assert.deepEqual(initialSnapshot.records, [
    {
      ...first,
      takenAt: null,
      quantity: null,
      revision: 0,
      actionId: null,
    },
  ])
  const taken = await db
    .prepare(
      `INSERT INTO dose_records (owner_id, schedule_id, due_at, taken_at, quantity, outcome)
       VALUES (?, ?, ?, ?, 1, 'Taken')`,
    )
    .bind(ownerId, schedule.id, dueAt, now.toISOString())
    .run()
  assert.equal(taken.meta.changes, 0)
  now = new Date('2026-11-05T21:00:00.000Z')
  assert.deepEqual(await operations.recordSkipped(input), first)
  await assert.rejects(
    () => operations.recordTaken({ ...input, takenAt: now.toISOString(), quantity: 1 }),
    /conflict/,
  )
  const bob = createScheduleOperations({
    requireUser: async () => ({ id: 'google:bob' }),
    send,
    now: () => now,
  })
  await assert.rejects(() => bob.recordSkipped(input), /validation/)
  await assert.rejects(
    () => operations.recordSkipped({ ...input, dueAt: '2026-11-05T08:06:00.000Z' }),
    /validation/,
  )

  const raceInput = { ...input, dueAt: '2026-11-05T08:10:00.000Z' }
  const outcomes = await Promise.allSettled([
    operations.recordSkipped(raceInput),
    operations.recordTaken({ ...raceInput, takenAt: now.toISOString(), quantity: 0.5 }),
  ])
  assert.equal(outcomes.filter((item) => item.status === 'fulfilled').length, 1)
  assert.equal(outcomes.filter((item) => item.status === 'rejected').length, 1)
  const listed = await send({ operation: 'listOutcomes', ownerId, date: '2026-11-05' })
  assert.equal(
    listed.records.filter((record: DoseOutcomeRecord) => record.dueAt === dueAt).length,
    1,
  )
  assert.equal(
    (listed.records.find((record) => record.dueAt === dueAt) as SkippedDoseRecord).recordedAt,
    first.recordedAt,
  )
  assert.equal(
    listed.records.filter((record: DoseOutcomeRecord) => record.dueAt === raceInput.dueAt).length,
    1,
  )
})

test('real D1 history reload preserves a past Taken outcome and actual intake details', async () => {
  let now = new Date('2026-11-04T04:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:history-d1'
  const tablet = { ...medicine, id: randomUUID() }
  await call({ operation: 'save', ownerId, medicine: tablet })
  const send: SendSchedule = async <C extends ScheduleCommand>(command: C) => {
    const response = await handler.fetch(
      new Request('http://worker/schedules', {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}` },
        body: JSON.stringify(command),
      }),
      { DB: db, MEDICINES_WORKER_SECRET: secret },
    )
    const body = await response.json()
    if (!response.ok) throw new Error((body as { error: string }).error)
    return body as ScheduleResponse<C>
  }
  const operations = createScheduleOperations({
    requireUser: async () => ({ id: ownerId }),
    send,
    now: () => now,
  })
  const [schedule] = await operations.save({
    id: randomUUID(),
    medicineId: tablet.id,
    startDate: '2026-11-04',
    times: [
      { time: '08:00', quantity: 1 },
      { time: '09:00', quantity: 1 },
      { time: '10:00', quantity: 1 },
    ],
  })
  now = new Date('2026-11-05T07:00:00.000Z')
  await operations.recordTaken({
    scheduleId: schedule.id,
    dueAt: '2026-11-04T05:00:00.000Z',
    takenAt: '2026-11-05T06:30:00.000Z',
    quantity: 0.5,
  })
  await operations.recordSkipped({
    scheduleId: schedule.id,
    dueAt: '2026-11-04T06:00:00.000Z',
  })
  const history = await operations.history('2026-11-04')
  assert.deepEqual(
    history.map((dose) => [
      dose.status,
      (dose as DoseOccurrence & { record?: Partial<DoseRecord> }).record?.takenAt ?? undefined,
      (dose as DoseOccurrence & { record?: Partial<DoseRecord> }).record?.quantity ?? undefined,
    ]),
    [
      ['Taken', '2026-11-05T06:30:00.000Z', 0.5],
      ['Skipped', undefined, undefined],
      ['Not logged', undefined, undefined],
    ],
  )
  const bob = createScheduleOperations({
    requireUser: async () => ({ id: 'google:other-history-user' }),
    send,
    now: () => now,
  })
  assert.deepEqual(await bob.history('2026-11-04'), [])
})
