import assert from 'node:assert/strict'
import { test } from 'vitest'
import type { ProviderAnswer } from '../worker/due-reminders'
import {
  db,
  fake,
  run,
  owner,
  registrations,
  followUpState,
  summary,
  reminderState,
  claimTokens,
  attemptedSchedules,
  quiet,
  runAt,
  counts,
  startReminderRuntime,
} from './helpers/due-reminders'

// Follow-up reminders: timing, Taken or Skipped, and Quiet hours.
startReminderRuntime()

test('An Occurrence without Taken or Skipped gets Follow-up reminders at due +40 and +80 minutes on each Device registration', async () => {
  const o = await owner('2026-11-26', ['09:00'], 2)
  const { provider, sent } = fake()
  const runs = []
  for (const at of ['06:00', '06:39', '06:40', '06:41', '07:19', '07:20:00.400', '07:21', '07:40'])
    runs.push(await run(provider, `2026-11-26T${at.length === 5 ? `${at}:00.000` : at}Z`))
  assert.deepEqual(
    runs.map((result) => result.submitted),
    [1, 0, 1, 0, 0, 1, 0, 0],
    'a run part way into 10:20:00 still counts as 10:20',
  )
  assert.deepEqual(
    sent.map((m) => [m.token, m.dueAt, m.reminder, m.scheduleIds]).toSorted(),
    o.tokens
      .flatMap((token) =>
        [0, 1, 2].map((reminder) => [token, o.due('09:00'), reminder, [o.scheduleId]]),
      )
      .toSorted(),
  )
  const attempts = (
    await db
      .prepare('SELECT reminder, attempted_at AS at FROM delivery_attempts WHERE owner_id=?')
      .bind(o.ownerId)
      .all<{ reminder: number; at: string }>()
  ).results
  assert.deepEqual(
    attempts.map((row) => `${row.reminder} ${row.at}`).toSorted(),
    [
      '0 2026-11-26T06:00:00.000Z',
      '0 2026-11-26T06:00:00.000Z',
      '1 2026-11-26T06:40:00.000Z',
      '1 2026-11-26T06:40:00.000Z',
      '2 2026-11-26T07:20:00.000Z',
      '2 2026-11-26T07:20:00.000Z',
    ],
    'each Delivery attempt names the reminder it submitted',
  )
})

test('Taken or Skipped recorded before a Follow-up reminder runs stops it', async () => {
  const o = await owner('2026-11-27', ['09:00', '09:10'])
  const { provider, sent } = fake()
  await run(provider, '2026-11-27T06:00:00.000Z')
  await run(provider, '2026-11-27T06:10:00.000Z')
  assert.equal(sent.length, 2)

  o.setNow('2026-11-27T06:15:00.000Z')
  await o.operations.recordSkipped({ scheduleId: o.ids('09:00')[0], dueAt: o.due('09:00') })
  await o.operations.recordTaken({
    scheduleId: o.ids('09:10')[0],
    dueAt: o.due('09:10'),
    takenAt: '2026-11-27T06:15:00.000Z',
    quantity: 1,
  })

  const runs = []
  for (const at of ['06:40', '06:50', '07:20', '07:30'])
    runs.push(await run(provider, `2026-11-27T${at}:00.000Z`))
  assert.deepEqual(runs, Array(4).fill({ submitted: 0, dropped: 1, retrying: 0 }))
  assert.equal(sent.length, 2, 'no Follow-up reminder is submitted')
})

// #32: two Occurrences share 09:00 and two 09:10; Skipped for one at 09:10 arrives while the run
// submits the 09:00 Follow-up reminder, after both instants are claimed.
test('Taken or Skipped recorded after a run claims a Follow-up reminder leaves only the other Occurrence in it', async () => {
  const o = await owner('2026-12-05', ['09:00', '09:10'], 1, 2)
  const [stopped, left] = o.ids('09:10')
  const { provider, sent } = fake()
  await run(provider, '2026-12-05T06:00:00.000Z')
  await run(provider, '2026-12-05T06:10:00.000Z')
  sent.length = 0

  const claimedBeforeOutcome: (string | null)[] = []
  const midRun = fake(async (message) => {
    if (message.dueAt !== o.due('09:00')) return { outcome: 'accepted' }
    claimedBeforeOutcome.push(
      ...(await claimTokens('follow_up_reminders', o.ownerId, o.due('09:10'))),
    )
    o.setNow('2026-12-05T06:50:00.000Z')
    await o.operations.recordSkipped({ scheduleId: stopped, dueAt: o.due('09:10') })
    return { outcome: 'accepted' }
  })
  assert.deepEqual(await run(midRun.provider, '2026-12-05T06:50:00.000Z'), {
    submitted: 3,
    dropped: 1,
    retrying: 0,
  })
  assert.equal(claimedBeforeOutcome.length, 2)
  assert.ok(
    claimedBeforeOutcome.every(Boolean),
    'the 09:10 Follow-up reminders were claimed before the outcome arrived',
  )
  assert.deepEqual(midRun.sent, [
    { token: o.tokens[0], dueAt: o.due('09:00'), reminder: 1, scheduleIds: o.ids('09:00') },
    { token: o.tokens[0], dueAt: o.due('09:10'), reminder: 1, scheduleIds: [left] },
  ])
  assert.deepEqual(await attemptedSchedules(o.ownerId, o.due('09:10'), 1), [left])
  const states = (
    await db
      .prepare(
        'SELECT schedule_id AS scheduleId, state FROM follow_up_reminders WHERE owner_id=? AND due_at=? ORDER BY schedule_id',
      )
      .bind(o.ownerId, o.due('09:10'))
      .all<{ scheduleId: string; state: string }>()
  ).results
  assert.deepEqual(states, [
    { scheduleId: stopped, state: 'dropped' },
    { scheduleId: left, state: 'submitted' },
  ])
})

test('Transient answers, overlapping runs and retired reminders never add a Follow-up reminder or submit one twice to a Device registration', async () => {
  const o = await owner('2026-11-28', ['09:00'], 2)
  const [flaky, steady] = o.tokens
  const { provider, sent } = fake()
  const transient: ProviderAnswer = { outcome: 'transient', code: 'UNAVAILABLE' }

  // The Original reminder is left eligible by transient answers, then retired at +40.
  const failing = fake(() => transient)
  assert.equal((await run(failing.provider, '2026-11-28T06:00:00.000Z')).retrying, 1)

  // Overlapping runs at +40, with one transient answer for the first Follow-up reminder.
  let flakyOnce = true
  const overlapping = fake((message) => {
    if (message.token !== flaky || !flakyOnce) return { outcome: 'accepted' }
    flakyOnce = false
    return transient
  })
  await Promise.all([
    run(overlapping.provider, '2026-11-28T06:40:00.000Z'),
    run(overlapping.provider, '2026-11-28T06:40:00.000Z'),
    run(overlapping.provider, '2026-11-28T06:40:30.000Z'),
  ])
  assert.deepEqual(
    overlapping.sent.map((m) => `${m.token} #${m.reminder}`).toSorted(),
    [`${flaky} #1`, `${steady} #1`].toSorted(),
    'overlapping runs submit the first Follow-up reminder once per Device registration',
  )
  await run(provider, '2026-11-28T06:41:00.000Z')
  await run(provider, '2026-11-28T06:42:00.000Z')
  await run(provider, '2026-11-28T07:19:00.000Z')
  assert.deepEqual(
    sent.map((m) => `${m.token} #${m.reminder}`),
    [`${flaky} #1`],
    'the transient answer is retried to its Device registration only',
  )

  // A run claims the second Follow-up reminder and stalls inside the provider.
  let resume!: () => void
  const stalled = new Promise<void>((resolve) => (resume = resolve))
  let reached!: () => void
  const claimedByStalledRun = new Promise<void>((resolve) => (reached = resolve))
  const stalling = fake(async () => {
    reached()
    await stalled
    return { outcome: 'accepted' }
  })
  const abandoned = run(stalling.provider, '2026-11-28T07:20:00.000Z')
  await claimedByStalledRun
  await run(provider, '2026-11-28T07:20:00.000Z')
  assert.deepEqual(await run(provider, '2026-11-28T07:25:00.000Z'), {
    submitted: 0,
    dropped: 0,
    retrying: 0,
  })
  resume()
  await abandoned
  for (const at of ['07:26', '07:40', '08:00']) await run(provider, `2026-11-28T${at}:00.000Z`)

  assert.deepEqual(
    [...failing.sent, ...overlapping.sent, ...sent, ...stalling.sent]
      .map((m) => `${m.token} #${m.reminder}`)
      .toSorted(),
    [
      `${flaky} #0`,
      `${steady} #0`,
      `${flaky} #1`,
      `${flaky} #1`,
      `${steady} #1`,
      `${flaky} #2`,
      `${steady} #2`,
    ].toSorted(),
    'no third Follow-up reminder; a lapsed claim past +80 is dropped, not submitted again',
  )
  assert.deepEqual(await reminderState(o.ownerId), [{ dueAt: o.due('09:00'), state: 'dropped' }])
  assert.deepEqual(await followUpState(o.ownerId), [
    { reminder: 1, state: 'submitted' },
    { reminder: 2, state: 'dropped' },
  ])
})

test('Follow-up reminders of Occurrences sharing a due instant go out as one submission per Device registration, never with another instant', async () => {
  const o = await owner('2026-11-29', ['09:00', '09:40'], 2, 3)
  const { provider, sent } = fake()
  await run(provider, '2026-11-29T06:00:00.000Z')
  sent.length = 0
  assert.deepEqual(await run(provider, '2026-11-29T06:40:00.000Z'), {
    submitted: 6,
    dropped: 0,
    retrying: 0,
  })
  assert.deepEqual(
    sent.map((m) => [m.token, m.dueAt, m.reminder, m.scheduleIds]).toSorted(),
    o.tokens
      .flatMap((token) => [
        [token, o.due('09:00'), 1, o.ids('09:00')],
        [token, o.due('09:40'), 0, o.ids('09:40')],
      ])
      .toSorted(),
    "the 09:40 Original reminders never share the 09:00 Follow-up reminders' push",
  )
  const attempts = (
    await db
      .prepare(
        'SELECT schedule_id AS scheduleId, installation_id AS installationId FROM delivery_attempts WHERE owner_id=? AND due_at=? AND reminder=1',
      )
      .bind(o.ownerId, o.due('09:00'))
      .all<Record<string, string>>()
  ).results
  const installations = (await registrations(o.ownerId)).map((row) => row.id)
  assert.deepEqual(
    attempts.map((row) => `${row.scheduleId} ${row.installationId}`).toSorted(),
    o
      .ids('09:00')
      .flatMap((scheduleId) => installations.map((id) => `${scheduleId} ${id}`))
      .toSorted(),
    'a Delivery attempt per Occurrence and Device registration',
  )
})

test('With Quiet hours on, Follow-up reminders targeted inside 23:00 to 08:00 drop unsent while Original reminders submit', async () => {
  const o = await owner('2026-12-01', ['07:19', '07:20', '22:20', '23:30'])
  await quiet(o.ownerId, true)
  const { provider, sent } = fake()
  const runs = await runAt(provider, '2026-12-01', [
    '07:19',
    '07:20',
    '07:59',
    '08:00',
    '22:20',
    '23:00',
    '23:01',
    '23:30',
    '23:40',
  ])
  assert.deepEqual(runs, [
    counts(1, 0),
    counts(1, 0),
    counts(0, 1),
    counts(1, 0),
    counts(1, 0),
    counts(0, 1),
    counts(0, 0),
    counts(1, 0),
    counts(0, 1),
  ])
  assert.deepEqual(
    summary(sent),
    [
      `${o.due('07:19')} #0 x1`,
      `${o.due('07:20')} #0 x1`,
      `${o.due('07:20')} #1 x1`,
      `${o.due('22:20')} #0 x1`,
      `${o.due('23:30')} #0 x1`,
    ],
    'the 07:59 and 23:00 Follow-up reminders drop, the 08:00 one and the 23:30 Original submit',
  )
  assert.deepEqual(await followUpState(o.ownerId), [
    { reminder: 1, state: 'dropped' },
    { reminder: 1, state: 'submitted' },
    { reminder: 1, state: 'dropped' },
    { reminder: 2, state: 'dropped' },
  ])
  assert.deepEqual(await attemptedSchedules(o.ownerId, o.due('07:19'), 1), [])
  assert.deepEqual(await attemptedSchedules(o.ownerId, o.due('22:20'), 1), [])
})

test('With Quiet hours on, a Follow-up reminder targeted at 22:59 and processed at 23:01 drops unsent', async () => {
  const o = await owner('2026-12-03', ['22:19'])
  await quiet(o.ownerId, true)
  const { provider, sent } = fake()
  assert.deepEqual(await runAt(provider, '2026-12-03', ['23:01']), [counts(0, 1)])
  assert.deepEqual(sent, [])
  assert.deepEqual(await followUpState(o.ownerId), [{ reminder: 1, state: 'dropped' }])
})

test('With Quiet hours off, Follow-up reminders targeted at 23:00 and 07:59 submit', async () => {
  const o = await owner('2026-12-02', ['07:19', '22:20'])
  await quiet(o.ownerId, true)
  await quiet(o.ownerId, false)
  const { provider, sent } = fake()
  assert.deepEqual(await runAt(provider, '2026-12-02', ['07:59', '23:00']), [
    counts(1, 0),
    counts(1, 0),
  ])
  assert.deepEqual(summary(sent), [`${o.due('07:19')} #1 x1`, `${o.due('22:20')} #1 x1`])
})

test('Turning Quiet hours on after a Follow-up reminder is recorded and before it is claimed drops it at send time', async () => {
  const o = await owner('2026-12-11', ['22:20'])
  const { provider, sent } = fake()
  assert.deepEqual(
    await run(provider, '2026-12-11T23:00:00+03:00', 0),
    counts(0, 0),
    'a run with no batch records the reminder without claiming it',
  )
  assert.deepEqual(await followUpState(o.ownerId), [{ reminder: 1, state: 'pending' }])

  await quiet(o.ownerId, true)
  assert.deepEqual(await runAt(provider, '2026-12-11', ['23:01']), [counts(0, 1)])
  assert.deepEqual(sent, [])
  assert.deepEqual(await followUpState(o.ownerId), [{ reminder: 1, state: 'dropped' }])
})
