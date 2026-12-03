import assert from 'node:assert/strict'
import { endedOn, pausedOn } from '../src/features/schedules/last-day'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import type { MedicineRecord } from '../src/features/medicines/contract'
import { createScheduleOperations } from '../src/features/schedules/operations'
import {
  call,
  readLowStockEpisode,
  startWorkerRuntime,
  versionFixture,
} from './helpers/medicine-storage-runtime'

// Pause on real D1.
startWorkerRuntime()

test('Pause and Resume preserve the episode while Archive forfeits its push budget', async () => {
  const f = await versionFixture()
  const id = randomUUID()
  const { ownerId, medicineId } = f
  const send = async (command: object) => {
    const response = await call({ ownerId, ...command })
    assert.equal(response.status, 200, response.ok ? undefined : await response.text())
    return (await response.json()) as { medicines: MedicineRecord[] }
  }
  const read = async () => (await send({ operation: 'list' })).medicines[0]
  const key = async () => ({
    actionId: randomUUID(),
    medicineId,
    expectedRevision: (await read()).revision,
  })
  const episode = () => readLowStockEpisode(ownerId, medicineId)
  await f.operations.save({
    id,
    medicineId,
    startDate: '2026-11-02',
    times: [{ time: '08:00', quantity: 1 }],
  })
  await send({
    operation: 'stockOn',
    stock: { ...(await key()), unit: 'tablet', startingCount: 4 },
  })
  await send({
    operation: 'stockThreshold',
    stock: { ...(await key()), unit: 'tablet', threshold: 5 },
  })
  const low = await episode()
  assert.equal(low?.pushEligible, 1)

  f.setNow('2026-11-03T11:00:00.000Z')
  const [paused] = await f.operations.pause({ id: randomUUID(), basedOnId: id })
  assert.deepEqual(await episode(), low)
  f.setNow('2026-11-05T07:00:00.000Z')
  await f.operations.resume({ id: randomUUID(), basedOnId: paused.id })
  assert.deepEqual(await episode(), low)

  await send({ operation: 'archive', archive: await key() })
  assert.deepEqual((await read()).stock, { tracked: true, count: 4, threshold: 5 })
  assert.deepEqual(await episode(), { id: low.id, pushEligible: 0 })
  await send({ operation: 'restore', restore: await key() })
  assert.deepEqual((await read()).stock, { tracked: true, count: 4, threshold: 5, low: true })
  assert.deepEqual(await episode(), { id: low.id, pushEligible: 0 })
})

test('Pause now keeps the morning dose loggable without future doses', async () => {
  const f = await versionFixture()
  const id = randomUUID()
  await f.operations.save({
    id,
    medicineId: f.medicineId,
    startDate: '2026-11-02',
    times: [
      { time: '08:00', quantity: 1 },
      { time: '20:00', quantity: 1 },
    ],
  })
  f.setNow('2026-11-03T11:00:00.000Z')
  const [paused] = await f.operations.pause({ id: randomUUID(), basedOnId: id })
  assert.equal(paused.pausedAt, '2026-11-03T11:00:00.000Z')
  const snapshot = await f.operations.snapshot()
  assert.equal(snapshot.schedules[0].pausedAt, paused.pausedAt)
  assert.equal(pausedOn(snapshot.schedules[0], '2026-11-03'), '2026-11-03')
  assert.deepEqual(
    snapshot.today.doses.map((d) => [d.dueAt, d.status]),
    [
      // Yesterday's unresolved 20:00 stays in To log for 24 hours (#275).
      ['2026-11-02T17:00:00.000Z', 'Not logged'],
      ['2026-11-03T05:00:00.000Z', 'Not logged'],
    ],
  )
  assert.equal(snapshot.today.next, null)
  await f.operations.recordSkipped({ scheduleId: id, dueAt: '2026-11-03T05:00:00.000Z' })
  f.setNow('2026-11-04T07:00:00.000Z')
  assert.deepEqual((await f.operations.snapshot()).today.doses, [])
  assert.deepEqual(await f.operations.history('2026-11-04'), [])
  assert.equal((await f.operations.history('2026-11-03'))[0].status, 'Skipped')
})

test('Pause keeps an early record and adds no paused-day doses for Clock and Interval schedules', async () => {
  for (const intervalHours of [null, 12]) {
    const f = await versionFixture()
    const id = randomUUID()
    await f.operations.save({
      id,
      medicineId: f.medicineId,
      startDate: '2026-11-02',
      intervalHours,
      times: intervalHours
        ? [{ time: '08:00', quantity: 1 }]
        : [
            { time: '08:00', quantity: 1 },
            { time: '20:00', quantity: 1 },
          ],
    })
    f.setNow('2026-11-03T10:30:00.000Z')
    const key = { scheduleId: id, dueAt: '2026-11-03T17:00:00.000Z' }
    await f.operations.recordTaken({ ...key, takenAt: '2026-11-03T10:30:00.000Z', quantity: 1 })
    f.setNow('2026-11-03T11:00:00.000Z')
    await f.operations.pause({ id: randomUUID(), basedOnId: id })
    assert.deepEqual(
      (await f.operations.snapshot()).today.doses.map((d) => [d.dueAt, d.status]),
      [
        // Yesterday's unresolved 20:00 stays in To log for 24 hours (#275).
        ['2026-11-02T17:00:00.000Z', 'Not logged'],
        ['2026-11-03T05:00:00.000Z', 'Not logged'],
        [key.dueAt, 'Taken'],
      ],
    )
    await f.operations.correctOutcome({
      ...key,
      actionId: randomUUID(),
      expectedRevision: 0,
      expectedOutcome: 'Taken',
      outcome: 'Skipped',
    })
    f.setNow('2026-11-05T07:00:00.000Z')
    assert.deepEqual((await f.operations.snapshot()).today.doses, [])
    assert.equal((await f.operations.snapshot()).today.next, null)
    assert.deepEqual(await f.operations.history('2026-11-04'), [])
    assert.deepEqual(
      (await f.operations.history('2026-11-03')).map((d) => d.status),
      ['Not logged', 'Skipped'],
    )
    await assert.rejects(
      () => f.operations.recordSkipped({ scheduleId: id, dueAt: '2026-11-04T05:00:00.000Z' }),
      { status: 400 },
    )
  }
})

test('Last day while paused reads as Ended, while Stop uses its own day', async () => {
  for (const stop of [false, true]) {
    const f = await versionFixture()
    const id = randomUUID()
    await f.operations.save({
      id,
      medicineId: f.medicineId,
      startDate: '2026-11-02',
      endDate: '2026-11-10',
      times: [{ time: '08:00', quantity: 1 }],
    })
    f.setNow('2026-11-04T21:30:00.000Z') // Nov 5 in Istanbul.
    const [paused] = await f.operations.pause({ id: randomUUID(), basedOnId: id })
    assert.equal(pausedOn(paused, '2026-11-05'), '2026-11-05')
    assert.equal(endedOn(paused, '2026-11-10'), null)
    assert.equal(pausedOn(paused, '2026-11-10'), '2026-11-05')
    if (stop) {
      f.setNow('2026-11-07T07:00:00.000Z')
      await f.operations.stop({ id: randomUUID(), basedOnId: paused.id })
    }
    f.setNow('2026-11-11T07:00:00.000Z')
    const current = (await f.operations.snapshot()).schedules[0]
    assert.equal(endedOn(current, '2026-11-11'), stop ? '2026-11-07' : '2026-11-10')
    assert.equal(pausedOn(current, '2026-11-11'), null)
    assert.equal((await f.operations.snapshot()).today.next, null)
    await assert.rejects(() => f.operations.pause({ id: randomUUID(), basedOnId: current.id }), {
      status: 400,
    })
  }
})

test('Pause rejects invalid states, stale writes, changed retries and other owners', async () => {
  const f = await versionFixture()
  const id = randomUUID()
  await f.operations.save({
    id,
    medicineId: f.medicineId,
    startDate: '2026-11-05',
    endDate: '2026-11-10',
    times: [{ time: '08:00', quantity: 1 }],
  })
  f.setNow('2026-11-03T11:00:00.000Z')
  const pause = { id: randomUUID(), basedOnId: id }
  const outsider = createScheduleOperations({
    requireUser: async () => ({ id: 'google:outsider' }),
    send: f.send,
  })
  await assert.rejects(() => outsider.pause(pause), { status: 400 })
  const saved = await f.operations.pause(pause)
  assert.equal(saved[0].startDate, '2026-11-05')
  assert.equal(saved[0].endDate, '2026-11-10')
  assert.equal((await f.operations.snapshot()).today.next, null)
  f.setNow('2026-11-04T07:00:00.000Z')
  assert.deepEqual(await f.operations.pause(pause), saved)
  await assert.rejects(() => f.operations.pause({ ...pause, id: randomUUID() }), { status: 409 })
  await assert.rejects(() => f.operations.pause({ ...pause, basedOnId: randomUUID() }), {
    status: 409,
  })
  await assert.rejects(() => f.operations.stop(pause), { status: 409 })
  await assert.rejects(() => f.operations.pause({ id: randomUUID(), basedOnId: pause.id }), {
    status: 400,
  })
  await assert.rejects(
    () =>
      f.operations.edit({
        id: randomUUID(),
        basedOnId: pause.id,
        times: [{ time: '09:00', quantity: 1 }],
        endDate: null,
      }),
    { status: 400 },
  )
  await f.operations.stop({ id: randomUUID(), basedOnId: pause.id })
  const current = (await f.operations.snapshot()).schedules[0]
  assert.equal(endedOn(current, '2026-11-04'), '2026-11-04')
  await assert.rejects(() => f.operations.pause({ id: randomUUID(), basedOnId: current.id }), {
    status: 400,
  })
})

test('Clock and Interval pauses keep doses at the Edit time recordable and correctable in Today and History', async () => {
  for (const intervalHours of [null, 6]) {
    const f = await versionFixture()
    const id = randomUUID()
    await f.operations.save({
      id,
      medicineId: f.medicineId,
      startDate: '2026-11-02',
      intervalHours,
      times: intervalHours
        ? [{ time: '08:00', quantity: 1 }]
        : [
            { time: '08:00', quantity: 1 },
            { time: '14:00', quantity: 1 },
            { time: '20:00', quantity: 1 },
          ],
    })
    f.setNow('2026-11-03T11:00:00.000Z')
    await f.operations.pause({ id: randomUUID(), basedOnId: id })
    const key = { scheduleId: id, dueAt: '2026-11-03T11:00:00.000Z' }
    assert.ok((await f.operations.snapshot()).today.doses.some((d) => d.dueAt === key.dueAt))
    await f.operations.recordSkipped(key)
    await f.operations.correctOutcome({
      ...key,
      actionId: randomUUID(),
      expectedRevision: 0,
      expectedOutcome: 'Skipped',
      outcome: 'Taken',
      takenAt: key.dueAt,
      quantity: 1,
    })
    assert.equal(
      (await f.operations.snapshot()).today.doses.find((d) => d.dueAt === key.dueAt)?.status,
      'Taken',
    )
    await assert.rejects(
      () => f.operations.recordSkipped({ scheduleId: id, dueAt: '2026-11-03T17:00:00.000Z' }),
      { status: 400 },
    )
    f.setNow('2026-11-04T07:00:00.000Z')
    assert.equal(
      (await f.operations.history('2026-11-03')).find((d) => d.dueAt === key.dueAt)?.status,
      'Taken',
    )
    assert.deepEqual((await f.operations.snapshot()).today.doses, [])
  }
})

test('a pause racing a schedule change appends exactly one successor', async () => {
  const f = await versionFixture()
  const id = randomUUID()
  const times = [{ time: '08:00', quantity: 1 }]
  await f.operations.save({ id, medicineId: f.medicineId, startDate: '2026-11-02', times })
  f.setNow('2026-11-03T11:00:00.000Z')
  const results = await Promise.allSettled([
    f.operations.pause({ id: randomUUID(), basedOnId: id }),
    f.operations.edit({ id: randomUUID(), basedOnId: id, times, endDate: null }),
  ])
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult
  assert.equal(rejected.reason.status, 409)
  const snapshot = await f.operations.snapshot()
  assert.equal(snapshot.schedules.length, 1)
  assert.equal(snapshot.earlierSchedules.length, 1)
})
