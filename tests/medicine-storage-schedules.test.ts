import type {
  DailyScheduleInput,
  ScheduleCommand,
  ScheduleResponse,
  SendSchedule,
} from '../src/features/schedules/contract'
import { parseMedicine, type Medicine } from '../src/features/medicines/contract'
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
} from './helpers/medicine-storage-runtime'

// Medicines, daily and weekday schedules on real D1.
startWorkerRuntime()

test('real D1 save survives reload; concurrent retries have one effect and remain owner scoped', async () => {
  const command = { operation: 'save', ownerId: 'google:alice', medicine }
  const responses = await Promise.all([call(command), call(command)])
  for (const response of responses) {
    assert.equal(response.status, 200)
    assert.deepEqual(
      ((await response.json()) as { medicines: unknown[] }).medicines.map(parseMedicine),
      [medicine],
    )
  }
  assert.equal((await call(command)).status, 200)
  const reload = await call({ operation: 'list', ownerId: 'google:alice' })
  assert.deepEqual(
    ((await reload.json()) as { medicines: unknown[] }).medicines.map(parseMedicine),
    [medicine],
  )
  const other = await call({ operation: 'list', ownerId: 'google:bob' })
  assert.deepEqual(await other.json(), { medicines: [] })
  assert.equal(
    (await call({ ...command, medicine: { ...medicine, label: 'Changed' } })).status,
    409,
  )
  assert.equal((await call(command, 'Bearer wrong')).status, 401)
})

test('daily schedules persist in D1 with owner checks, capsule quantities and safe concurrent retries', async () => {
  const capsule: Medicine = { ...medicine, id: randomUUID(), unit: 'capsule' }
  await call({ operation: 'save', ownerId: 'google:scheduler', medicine: capsule })
  const send: SendSchedule = async <C extends ScheduleCommand>(command: C) => {
    const response = await runtime.dispatchFetch('http://worker/schedules', {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify(command),
    })
    const body = await response.json()
    if (!response.ok) throw new Error((body as { error: string }).error)
    return body as ScheduleResponse<C>
  }
  const operations = createScheduleOperations({
    requireUser: async () => ({ id: 'google:scheduler' }),
    send,
  })
  const input: DailyScheduleInput = {
    id: randomUUID(),
    medicineId: capsule.id,
    startDate: '2099-12-31',
    times: [
      { time: '23:59', quantity: 2 },
      { time: '00:00', quantity: 1 },
    ],
  }
  await assert.rejects(
    () => operations.save({ ...input, times: [{ time: '09:00', quantity: 0.5 }] }),
    /validation/,
  )
  // Exercise Worker decoding directly, independent of the Next.js contract adapter.
  for (const [quantity, valid] of [
    [4503599627370495, true],
    [4503599627370495.5, false],
    [4503599627370496, false],
  ] as const) {
    const boundaryCapsule = { ...capsule, id: randomUUID() }
    const save = () =>
      send({
        operation: 'save',
        ownerId: 'google:quantity-boundary',
        schedule: {
          ...input,
          id: randomUUID(),
          medicineId: boundaryCapsule.id,
          times: [{ time: '09:00', quantity }],
        },
      })
    await call({
      operation: 'save',
      ownerId: 'google:quantity-boundary',
      medicine: boundaryCapsule,
    })
    if (valid) await save()
    else await assert.rejects(save, /validation/)
  }
  const saved = await Promise.all([operations.save(input), operations.save(input)])
  assert.deepEqual(saved[0], saved[1])
  assert.deepEqual((await operations.snapshot()).schedules, saved[0])
  assert.deepEqual(await operations.save(input), saved[0])
  assert.equal(saved[0][0].times[0].time, '00:00')
  assert(Number.isFinite(Date.parse(saved[0][0].confirmedAt)))
  await assert.rejects(() => operations.save({ ...input, startDate: '2099-12-30' }), /conflict/)
  await assert.rejects(() => operations.save({ ...input, id: randomUUID() }), /conflict/)
  const bob = createScheduleOperations({ requireUser: async () => ({ id: 'google:bob' }), send })
  assert.deepEqual((await bob.snapshot()).schedules, [])
  await assert.rejects(() => bob.save({ ...input, id: randomUUID() }), /validation/)
  await assert.rejects(
    () => operations.save({ ...input, id: randomUUID(), startDate: '2020-01-01' }),
    /validation/,
  )
})

test('real D1 save confirmation enforces Istanbul start boundaries and survives an ambiguous midnight retry', async () => {
  let now = new Date('2026-11-03T20:59:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:controlled-clock'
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
  const input: DailyScheduleInput = {
    id: randomUUID(),
    medicineId: tablet.id,
    startDate: '2026-11-03',
    times: [
      { time: '23:58', quantity: 0.5 },
      { time: '23:59', quantity: 1 },
      { time: '00:00', quantity: 1 },
    ],
  }
  const saved = await operations.save(input)
  assert.equal(saved[0].confirmedAt, '2026-11-03T20:59:00.000Z')
  const before = await operations.snapshot()
  assert.deepEqual(before.today.doses, [])
  assert.equal(before.today.next!.dueAt, '2026-11-03T21:00:00.000Z')
  now = new Date('2026-11-03T21:00:00.000Z')
  assert.deepEqual(await operations.save(input), saved)
  const midnight = await operations.snapshot()
  assert.equal(midnight.today.doses[0].id, before.today.next!.id)
  const other = { ...medicine, id: randomUUID() }
  await call({ operation: 'save', ownerId, medicine: other })
  await assert.rejects(
    () => operations.save({ ...input, id: randomUUID(), medicineId: other.id }),
    /validation/,
  )
  const next = await operations.save({
    ...input,
    id: randomUUID(),
    medicineId: other.id,
    startDate: '2026-11-04',
  })
  assert.equal(next[0].confirmedAt, '2026-11-03T21:00:00.000Z')
  assert.equal(
    (await operations.snapshot()).today.doses.filter((dose) => dose.medicineId === other.id).length,
    2,
  )
})

test('real D1 weekday schedules normalize retries, preserve confirmation and reject non-occurrence logging', async () => {
  let now = new Date('2026-11-08T12:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:weekday-schedule'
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
  const input: DailyScheduleInput = {
    id: randomUUID(),
    medicineId: tablet.id,
    startDate: '2026-11-08',
    endDate: '2026-11-09',
    weekdays: [5, 1],
    times: [{ time: '09:00', quantity: 1 }],
  }
  const saved = await operations.save(input)
  assert.deepEqual(saved[0].weekdays, [1, 5])
  now = new Date('2026-11-09T12:00:00.000Z')
  const retry = await operations.save({ ...input, weekdays: [1, 5] })
  assert.equal(retry[0].confirmedAt, saved[0].confirmedAt)
  const mondayDose = await operations.recordTaken({
    scheduleId: input.id,
    dueAt: '2026-11-09T06:00:00.000Z',
    takenAt: now.toISOString(),
    quantity: 1,
  })
  assert.equal(mondayDose.outcome, 'Taken')
  await assert.rejects(() => operations.save({ ...input, weekdays: [2] }), /conflict/)
  await assert.rejects(
    () => operations.save({ ...input, id: randomUUID(), weekdays: [1, 1] }),
    /validation/,
  )
  now = new Date('2026-11-10T12:00:00.000Z')
  await assert.rejects(
    () =>
      operations.recordTaken({
        scheduleId: input.id,
        dueAt: '2026-11-10T06:00:00.000Z',
        takenAt: now.toISOString(),
        quantity: 1,
      }),
    /validation/,
  )
  await assert.rejects(
    () =>
      operations.recordTaken({
        scheduleId: input.id,
        dueAt: '2026-11-13T06:00:00.000Z',
        takenAt: now.toISOString(),
        quantity: 1,
      }),
    /validation/,
  )
  const otherOwner = await send({
    operation: 'listOutcomes',
    ownerId: 'google:other-weekday-owner',
    date: '2026-11-05',
  })
  assert.deepEqual(otherOwner.schedules, [])
})
