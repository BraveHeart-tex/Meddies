import { verifyClearDoseMigration } from './helpers/clear-dose-migration'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import {
  startReminderRuntime,
  owner,
  fake,
  runAt,
  counts,
  snooze,
  followUpState,
  reminderState,
  snoozeState,
} from './helpers/due-reminders'
import { fixture } from './helpers/intake-stock'

startReminderRuntime()

test('D1 Clear dose compares outcome and revision, scopes owners and replays an exact action', async () => {
  await verifyClearDoseMigration()
  const f = await fixture()
  const occurrence = f.occurrence(11)
  await f.taken(11)
  const clear = {
    ...occurrence,
    actionId: randomUUID() as string,
    expectedOutcome: 'Taken',
    expectedRevision: 0,
  }
  const save = (input = clear) => f.post('schedules', { operation: 'clearDose', clear: input })
  const results = await Promise.all([save(), save()])
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200],
  )
  assert.deepEqual(results[0].body, results[1].body)
  assert.deepEqual(results[0].body, {
    cleared: {
      ...occurrence,
      actionId: clear.actionId,
      revision: 1,
      clearedAt: '2026-11-19T17:30:00.000Z',
    },
  })
  assert.equal((await save({ ...clear, actionId: randomUUID() })).status, 409)
  assert.equal((await save({ ...clear, dueAt: f.occurrence(12).dueAt })).status, 409)
  assert.equal(
    (await f.post('schedules', { operation: 'clearDose', ownerId: 'google:other', clear })).status,
    400,
  )
  assert.equal(
    (await save({ ...clear, actionId: randomUUID(), expectedOutcome: 'Skipped' })).status,
    409,
  )
  assert.equal((await save({ ...clear, actionId: 'invalid' })).status, 400)
  f.setNow('2026-11-22T17:30:00.000Z')
  assert.deepEqual(await save(), results[0])
})

test('D1 clearing and ordinary re-logging apply stock once per latest dose revision', async () => {
  for (const outcome of ['Taken', 'Skipped'] as const) {
    const f = await fixture('liquid', 0.3)
    const occurrence = f.occurrence(11)
    if (outcome === 'Taken') await f.taken(11, 0.1)
    else await f.operations.recordSkipped(occurrence)
    const clear = {
      ...occurrence,
      actionId: randomUUID(),
      expectedOutcome: outcome,
      expectedRevision: 0,
    }
    const cleared = await f.operations.clearDose(clear)
    assert.equal(await f.stored(), 0.3)
    // Each re-log is a new attempt with its own action ID; its retries reuse that ID.
    const record = {
      ...occurrence,
      takenAt: occurrence.dueAt,
      quantity: 0.2,
      actionId: randomUUID(),
    }
    const results = await Promise.all([
      f.operations.recordTaken(record),
      f.operations.recordTaken(record),
    ])
    assert.deepEqual(results[0], results[1])
    assert.equal(results[0].revision, 2)
    assert.equal(await f.stored(), 0.1)
    await assert.rejects(
      () => f.operations.recordTaken({ ...record, quantity: 0.1, actionId: randomUUID() }),
      /conflict/,
    )
    await assert.rejects(
      () => f.operations.recordSkipped({ ...occurrence, actionId: randomUUID() }),
      /conflict/,
    )
    await f.operations.clearDose({
      ...clear,
      actionId: randomUUID(),
      expectedOutcome: 'Taken',
      expectedRevision: 2,
    })
    assert.equal(await f.stored(), 0.3)
    const skip = { ...occurrence, actionId: randomUUID() }
    const skipped = await Promise.all([
      f.operations.recordSkipped(skip),
      f.operations.recordSkipped(skip),
    ])
    assert.deepEqual(skipped[0], skipped[1])
    assert.equal(skipped[0].revision, 4)
    assert.equal(await f.stored(), 0.3)
    assert.deepEqual(await f.operations.clearDose(clear), cleared)
    assert.deepEqual(
      await f.movements(),
      outcome === 'Taken' ? [-0.1, 0.1, -0.2, 0.2] : [-0.2, 0.2],
    )
    await f.operations.clearDose({
      ...clear,
      actionId: randomUUID(),
      expectedOutcome: 'Skipped',
      expectedRevision: 4,
    })
    const race = await Promise.allSettled([
      f.operations.recordTaken({ ...record, actionId: randomUUID() }),
      f.operations.recordSkipped({ ...occurrence, actionId: randomUUID() }),
    ])
    assert.equal(race.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal(race.filter((result) => result.status === 'rejected').length, 1)
    const winner = race.find((result) => result.status === 'fulfilled')!
    assert.equal(winner.value.revision, 6)
    assert.equal(await f.stored(), winner.value.outcome === 'Taken' ? 0.1 : 0.3)
  }
})

test('D1 cleared doses lose their outcome in Day, History and Dose history; retained-only occurrences leave', async () => {
  const f = await fixture()
  const occurrence = f.occurrence(11)
  await f.taken(11)
  await f.operations.clearDose({
    ...occurrence,
    actionId: randomUUID(),
    expectedOutcome: 'Taken',
    expectedRevision: 0,
  })
  const outcomes = await f.post('schedules', { operation: 'listOutcomes', date: '2026-11-19' })
  assert.deepEqual(outcomes.body.records, [])
  assert.equal(
    (await f.operations.history('2026-11-19')).find((d) => d.dueAt === occurrence.dueAt)?.status,
    'Not logged',
  )
  f.setNow('2026-11-19T10:55:00.000Z')
  assert.equal(
    (await f.operations.snapshot()).today.doses.find((d) => d.dueAt === occurrence.dueAt)?.status,
    'Upcoming',
  )
  f.setNow('2026-11-19T11:05:00.000Z')
  const snapshot = await f.operations.snapshot()
  assert.equal(snapshot.today.doses.find((d) => d.dueAt === occurrence.dueAt)?.status, 'Due now')
  assert.equal(snapshot.today.upNext?.dueAt, occurrence.dueAt)
  const history = await f.post('dose-history', {
    operation: 'read',
    medicineId: f.medicineId,
    before: null,
  })
  assert.equal(history.status, 200)
  assert.deepEqual(history.body.days, [])
  assert.deepEqual(history.body.summary, {
    lastDose: null,
    today: [],
    last7Days: [],
    last30Days: [],
  })

  // Only the early saved outcome retains the old version's 15:00 occurrence after this edit.
  const early = f.occurrence(12)
  await f.operations.recordSkipped(early)
  f.setNow('2026-11-19T11:10:00.000Z')
  await f.operations.edit({
    id: randomUUID(),
    basedOnId: early.scheduleId,
    endDate: null,
    times: [{ time: '18:00', quantity: 1 }],
  })
  f.setNow('2026-11-19T12:00:00.000Z')
  assert.equal(
    (await f.operations.history('2026-11-19')).find((d) => d.dueAt === early.dueAt)?.status,
    'Skipped',
  )
  await f.operations.clearDose({
    ...early,
    actionId: randomUUID(),
    expectedOutcome: 'Skipped',
    expectedRevision: 0,
  })
  assert.equal(
    (await f.operations.history('2026-11-19')).some((d) => d.dueAt === early.dueAt),
    false,
  )
  assert.equal(
    (await f.operations.snapshot()).today.doses.some((d) => d.dueAt === early.dueAt),
    false,
  )
  await assert.rejects(
    () => f.operations.recordSkipped({ ...early, actionId: randomUUID() }),
    /validation/,
  )
  await assert.rejects(
    () =>
      f.operations.recordTaken({
        ...early,
        takenAt: occurrence.dueAt,
        quantity: 1,
        actionId: randomUUID(),
      }),
    /validation/,
  )
})

test('D1 a late retry of a save made before Clear dose replays it instead of logging again', async () => {
  const f = await fixture('liquid', 0.3)
  const occurrence = f.occurrence(11)
  const original = {
    ...occurrence,
    takenAt: occurrence.dueAt,
    quantity: 0.1,
    actionId: randomUUID(),
  }
  const saved = await f.operations.recordTaken(original)
  const clear = { ...occurrence, expectedOutcome: 'Taken' as const }
  await f.operations.clearDose({ ...clear, actionId: randomUUID(), expectedRevision: 0 })
  assert.equal(await f.stored(), 0.3)
  // The pre-clear attempt replays its original receipt; no ID cannot be told from it.
  assert.deepEqual(await f.operations.recordTaken(original), saved)
  await assert.rejects(() => f.operations.recordSkipped({ ...occurrence, ...original }), /conflict/)
  await assert.rejects(
    () => f.operations.recordTaken({ ...original, actionId: undefined }),
    /conflict/,
  )
  assert.equal(await f.stored(), 0.3)

  const relog = { ...original, quantity: 0.2, actionId: randomUUID() }
  const relogged = await f.operations.recordTaken(relog)
  assert.equal(relogged.revision, 2)
  assert.equal(relogged.actionId, relog.actionId)
  await f.operations.clearDose({ ...clear, actionId: randomUUID(), expectedRevision: 2 })
  assert.deepEqual(await f.operations.recordTaken(relog), relogged)
  assert.deepEqual(await f.movements(), [-0.1, 0.1, -0.2, 0.2])
  assert.equal(await f.stored(), 0.3)
})

test('D1 cleared-dose reminders and Snoozes resume unsent slots without reviving dropped ones', async () => {
  for (const mode of [
    'original',
    'followUp',
    'snooze',
    'droppedSnooze',
    'droppedFollowUp',
  ] as const) {
    const date = {
      original: '2026-12-01',
      followUp: '2026-12-02',
      snooze: '2026-12-03',
      droppedSnooze: '2026-12-04',
      droppedFollowUp: '2026-12-05',
    }[mode]
    const o = await owner(date, ['09:00'])
    const key = { scheduleId: o.scheduleId, dueAt: o.due('09:00') }
    const { provider, sent } = fake()
    o.setNow(`${date}T05:55:00.000Z`)
    if (mode === 'snooze' || mode === 'droppedSnooze') {
      assert.equal((await snooze(o, `${date}T06:05:00.000Z`)).outcome, 'snoozed')
      o.setNow(`${date}T06:10:00.000Z`)
    }
    await o.operations.recordTaken({ ...key, takenAt: `${date}T05:55:00.000Z`, quantity: 1 })
    if (mode === 'followUp') {
      await o.operations.correctOutcome({
        ...key,
        actionId: randomUUID(),
        expectedRevision: 0,
        expectedOutcome: 'Taken',
        outcome: 'Skipped',
      })
    }
    if (mode === 'followUp')
      assert.deepEqual(await runAt(provider, date, ['09:00']), [counts(0, 1)])
    if (mode === 'droppedSnooze') await runAt(provider, date, ['09:45'])
    if (mode === 'droppedFollowUp') await runAt(provider, date, ['09:40'])
    o.setNow(
      `${date}T${mode === 'original' ? '05:58' : mode.startsWith('dropped') ? '06:46' : '06:20'}:00.000Z`,
    )
    await o.operations.clearDose({
      ...key,
      actionId: randomUUID(),
      expectedOutcome: mode === 'followUp' ? 'Skipped' : 'Taken',
      expectedRevision: mode === 'followUp' ? 1 : 0,
    })
    const times = {
      original: ['09:00'],
      followUp: ['09:40', '10:20'],
      snooze: ['09:45'],
      droppedSnooze: ['09:46', '10:20'],
      droppedFollowUp: ['09:46', '10:20'],
    }[mode]
    await runAt(provider, date, times)
    assert.deepEqual(
      sent.map((m) => m.reminder),
      { original: [0], followUp: [1, 2], snooze: [1], droppedSnooze: [], droppedFollowUp: [2] }[
        mode
      ],
    )
    if (mode === 'followUp')
      assert.deepEqual(await reminderState(o.ownerId), [{ dueAt: key.dueAt, state: 'dropped' }])
    if (mode === 'droppedFollowUp')
      assert.deepEqual(await followUpState(o.ownerId), [
        { reminder: 1, state: 'dropped' },
        { reminder: 2, state: 'submitted' },
      ])
    if (mode === 'droppedSnooze')
      assert.deepEqual(await followUpState(o.ownerId), [
        { reminder: 1, state: 'dropped' },
        { reminder: 2, state: 'dropped' },
      ])
    if (mode === 'droppedSnooze') assert.equal((await snoozeState(o.ownerId))[0].state, 'dropped')
    if (mode === 'original')
      assert.equal((await snooze(o, `${date}T06:05:00.000Z`)).outcome, 'snoozed')
  }
})
