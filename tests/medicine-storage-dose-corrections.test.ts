import type {
  DoseOccurrence,
  DoseCorrectionInput,
  ScheduleCommand,
  ScheduleResponse,
  SendSchedule,
} from '../src/features/schedules/contract'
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
  call,
  strengthSnapshot,
} from './helpers/medicine-storage-runtime'

// Dose corrections and the Taken time window on real D1.
startWorkerRuntime()

test('D1 correction ledger flips outcomes, replays exact actions and rejects stale revisions', async () => {
  let now = new Date('2026-11-04T04:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:correction-ledger'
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
      { time: '09:00', quantity: 1 },
      { time: '10:00', quantity: 1 },
    ],
  })
  now = new Date('2026-11-05T07:00:00.000Z')
  const occurrence = { scheduleId: schedule.id, dueAt: '2026-11-04T06:00:00.000Z' }
  await operations.recordTaken({ ...occurrence, takenAt: '2026-11-04T06:10:00.000Z', quantity: 1 })
  const first: DoseCorrectionInput = {
    ...occurrence,
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Skipped',
  }
  const firstResults = await Promise.all([
    operations.correctOutcome(first),
    operations.correctOutcome(first),
  ])
  assert.deepEqual(
    firstResults.map((result) => result.revision),
    [1, 1],
  )
  assert.equal((await operations.history('2026-11-04'))[0].status, 'Skipped')
  await assert.rejects(
    () => operations.correctOutcome({ ...first, actionId: randomUUID() }),
    /conflict/,
  )
  const second: DoseCorrectionInput = {
    ...occurrence,
    actionId: randomUUID(),
    expectedRevision: 1,
    expectedOutcome: 'Skipped',
    outcome: 'Taken',
    takenAt: '2026-11-04T06:20:00.000Z',
    quantity: 0.5,
  }
  const competing = { ...second, actionId: randomUUID(), takenAt: '2026-11-04T06:25:00.000Z' }
  const competingResults = await Promise.allSettled([
    operations.correctOutcome(second),
    operations.correctOutcome(competing),
  ])
  assert.equal(competingResults.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal(competingResults.filter((result) => result.status === 'rejected').length, 1)
  const winner = competingResults[0].status === 'fulfilled' ? second : competing
  assert.equal((await operations.correctOutcome(winner)).revision, 2)
  assert.equal(
    ((await operations.history('2026-11-04'))[0] as Extract<DoseOccurrence, { status: 'Taken' }>)
      .record.takenAt,
    winner.takenAt,
  )
  const amended: DoseCorrectionInput = {
    ...occurrence,
    actionId: randomUUID(),
    expectedRevision: 2,
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    takenAt: winner.takenAt,
    quantity: 1.5,
  }
  const amendedResults = await Promise.all([
    operations.correctOutcome(amended),
    operations.correctOutcome(amended),
  ])
  assert.deepEqual(
    amendedResults.map((record) => record.revision),
    [3, 3],
  )
  assert.equal(
    ((await operations.history('2026-11-04'))[0] as Extract<DoseOccurrence, { status: 'Taken' }>)
      .record.quantity,
    1.5,
  )
  assert.equal((await operations.snapshot()).schedules[0].times[0].quantity, 1)
  assert.deepEqual(await operations.correctOutcome(first), firstResults[0])
  const effective = await send({ operation: 'listOutcomes', ownerId, date: '2026-11-04' })
  assert.deepEqual(effective.records, [
    {
      ...occurrence,
      ...strengthSnapshot(tablet),
      takenAt: winner.takenAt,
      quantity: 1.5,
      outcome: 'Taken',
      recordedAt: now.toISOString(),
      revision: 3,
      actionId: amended.actionId,
    },
  ])
  await assert.rejects(
    () =>
      operations.recordTaken({
        ...occurrence,
        takenAt: '2026-11-04T06:10:00.000Z',
        quantity: 1,
      }),
    /conflict/,
  )
  await assert.rejects(() => operations.recordSkipped(occurrence), /conflict/)

  await assert.rejects(
    () => operations.correctOutcome({ ...second, actionId: randomUUID() }),
    /conflict/,
  )
  await assert.rejects(
    () =>
      operations.correctOutcome({
        ...second,
        actionId: randomUUID(),
        expectedRevision: 1,
        expectedOutcome: 'Skipped',
        quantity: 0.25,
      }),
    /validation/,
  )
  const bob = createScheduleOperations({
    requireUser: async () => ({ id: 'google:other-correction-user' }),
    send,
    now: () => now,
  })
  await assert.rejects(() => bob.correctOutcome(first), /validation/)
  await assert.rejects(
    () =>
      operations.correctOutcome({
        ...first,
        actionId: randomUUID(),
        dueAt: '2026-11-04T07:00:00.000Z',
      }),
    /conflict/,
  )
})

test('the Taken time window rejects out-of-window saves and time changes but keeps an earlier saved time', async () => {
  // #275 examples. Istanbul is UTC+3; 08:00 local is 05:00Z.
  let now = new Date('2026-11-09T04:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:taken-window'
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
    startDate: '2026-11-09',
    times: [{ time: '08:00', quantity: 1 }],
  })
  const takenTime = async (date: string) =>
    ((await operations.history(date))[0] as Extract<DoseOccurrence, { status: 'Taken' }>).record
      .takenAt
  // Earlier saved time: a Taken row written before these rules, five days after its dose.
  const earlier = { scheduleId: schedule.id, dueAt: '2026-11-10T05:00:00.000Z' }
  const earlierTakenAt = '2026-11-14T07:00:00.000Z'
  await db
    .prepare(
      'INSERT INTO dose_records (owner_id, schedule_id, due_at, taken_at, quantity, outcome) VALUES (?, ?, ?, ?, 1, ?)',
    )
    .bind(ownerId, earlier.scheduleId, earlier.dueAt, earlierTakenAt, 'Taken')
    .run()
  now = new Date('2026-11-14T09:00:00.000Z')

  // Outside the window: a Taken save two days after its dose writes nothing.
  const late = { scheduleId: schedule.id, dueAt: '2026-11-11T05:00:00.000Z' }
  await assert.rejects(
    () => operations.recordTaken({ ...late, takenAt: '2026-11-13T05:30:00.000Z', quantity: 1 }),
    /validation/,
  )
  assert.equal((await operations.history('2026-11-11'))[0].status, 'Not logged')
  // From History: the day after its dose is accepted.
  await operations.recordTaken({ ...late, takenAt: '2026-11-12T05:30:00.000Z', quantity: 1 })
  const moveOutside: DoseCorrectionInput = {
    ...late,
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    takenAt: '2026-11-13T05:30:00.000Z',
    quantity: 1,
  }
  await assert.rejects(() => operations.correctOutcome(moveOutside), /validation/)
  assert.equal(await takenTime('2026-11-11'), '2026-11-12T05:30:00.000Z')
  await operations.correctOutcome({
    ...late,
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Skipped',
  })
  await assert.rejects(
    () =>
      operations.correctOutcome({
        ...moveOutside,
        actionId: randomUUID(),
        expectedRevision: 1,
        expectedOutcome: 'Skipped',
      }),
    /validation/,
  )
  assert.equal((await operations.history('2026-11-11'))[0].status, 'Skipped')
  const ledger = await db
    .prepare('SELECT COUNT(*) AS count FROM dose_corrections WHERE owner_id = ? AND due_at = ?')
    .bind(ownerId, late.dueAt)
    .first<{ count: number }>()
  assert.equal(ledger?.count, 1)

  // Earlier saved time: keeping it is accepted, from the original row and from a correction.
  const keep: DoseCorrectionInput = {
    ...earlier,
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    takenAt: earlierTakenAt,
    quantity: 0.5,
  }
  const kept = await operations.correctOutcome(keep)
  assert.equal(kept.revision, 1)
  const keptAgain = await operations.correctOutcome({
    ...keep,
    actionId: randomUUID(),
    expectedRevision: 1,
    quantity: 1.5,
  })
  assert.equal(keptAgain.revision, 2)
  // Changing its time to Nov 14 11:00 is rejected and writes nothing.
  await assert.rejects(
    () =>
      operations.correctOutcome({
        ...keep,
        actionId: randomUUID(),
        expectedRevision: 2,
        takenAt: '2026-11-14T08:00:00.000Z',
      }),
    /validation/,
  )
  assert.equal(await takenTime('2026-11-10'), earlierTakenAt)
  // A stale expectation gains nothing from keeping the time.
  await assert.rejects(
    () => operations.correctOutcome({ ...keep, actionId: randomUUID() }),
    /conflict/,
  )
  // A replayed action still returns its saved record.
  now = new Date('2026-11-20T09:00:00.000Z')
  assert.deepEqual(await operations.correctOutcome(keep), kept)
})
