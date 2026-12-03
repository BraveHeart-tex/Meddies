import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/d1'
import { test } from 'vitest'
import { runDueReminders } from '../worker/due-reminders'
import { snoozeDose } from '../worker/snoozes'
import { archiveMedicine } from '../worker/medicines'
import {
  db,
  fake,
  run,
  anotherMedicine,
  schedule,
  owner,
  followUpState,
  summary,
  reminderState,
  attemptedSchedules,
  ist,
  snooze,
  snoozeState,
  runIst,
  startReminderRuntime,
} from './helpers/due-reminders'

// Reminders dropped unsent: a newer dose, a pause or archive, and the Last day.
startReminderRuntime()

// #34: a Medicine's next Occurrence drops its older Occurrences' unsent reminders, at equality too.
test("Once a Medicine's next Occurrence is due, its older Occurrence's reminders drop unsent, record no Dose outcome and leave other Medicines' reminders", async () => {
  const date = '2026-12-06'
  const o = await owner(date, ['08:00'])
  const other = o.scheduleId
  const tablet = await schedule(o, date, await anotherMedicine(o.ownerId), ['08:00', '08:40'])
  const { provider, sent } = fake()
  await run(provider, `${date}T05:00:00.000Z`)
  assert.deepEqual(sent, [
    { token: o.tokens[0], dueAt: o.due('08:00'), reminder: 0, scheduleIds: [other, tablet].sort() },
  ])

  sent.length = 0
  assert.deepEqual(await run(provider, `${date}T05:40:00.000Z`), {
    submitted: 2,
    dropped: 0,
    retrying: 0,
  })
  assert.deepEqual(
    sent.map((m) => [m.dueAt, m.reminder, m.scheduleIds]).toSorted(),
    [
      [o.due('08:00'), 1, [other]],
      [o.due('08:40'), 0, [tablet]],
    ],
    "only the 08:40 Original reminder and the other Medicine's Follow-up reminder submit",
  )

  sent.length = 0
  await run(provider, `${date}T06:20:00.000Z`)
  assert.deepEqual(sent.map((m) => [m.dueAt, m.reminder, m.scheduleIds]).toSorted(), [
    [o.due('08:00'), 2, [other]],
    [o.due('08:40'), 1, [tablet]],
  ])
  assert.deepEqual(
    await attemptedSchedules(o.ownerId, o.due('08:00'), 1),
    [other],
    'no Delivery attempt for the older Occurrence',
  )
  const outcomes = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM dose_records WHERE owner_id=?1 AND schedule_id=?2)
        + (SELECT COUNT(*) FROM skipped_dose_records WHERE owner_id=?1 AND schedule_id=?2) AS n`,
    )
    .bind(o.ownerId, tablet)
    .first<{ n: number }>()
  assert.equal(outcomes?.n, 0, 'the 08:00 Occurrence stays Not logged')
})

test('A transient answer, an abandoned claim or a claim processed after the next Occurrence is due never submits the older reminder', async () => {
  // Transient answer at 08:00; the 08:03 run submits only the 08:03 Original reminder.
  const transient = await owner('2026-12-07', [])
  await schedule(transient, '2026-12-07', transient.medicineId, ['08:00', '08:03'])
  const failing = fake(() => ({ outcome: 'transient', code: 'UNAVAILABLE' }))
  await run(failing.provider, '2026-12-07T05:00:00.000Z')
  assert.equal(failing.sent.length, 1)
  const later = fake()
  assert.deepEqual(await run(later.provider, '2026-12-07T05:03:00.000Z'), {
    submitted: 1,
    dropped: 1,
    retrying: 0,
  })
  assert.deepEqual(summary(later.sent), [`${transient.due('08:03')} #0 x1`])
  assert.deepEqual(await reminderState(transient.ownerId), [
    { dueAt: transient.due('08:00'), state: 'dropped' },
    { dueAt: transient.due('08:03'), state: 'submitted' },
  ])

  // A claim abandoned at 08:00 whose lease expires at 08:05, after 08:03 is due.
  const abandoned = await owner('2026-12-08', [])
  await schedule(abandoned, '2026-12-08', abandoned.medicineId, ['08:00', '08:03'])
  let resume!: () => void
  const stalled = new Promise<void>((resolve) => (resume = resolve))
  let reached!: () => void
  const claimed = new Promise<void>((resolve) => (reached = resolve))
  const stalling = fake(async () => {
    reached()
    await stalled
    return { outcome: 'accepted' }
  })
  const stalledRun = run(stalling.provider, '2026-12-08T05:00:00.000Z')
  await claimed
  const { provider, sent } = fake()
  await run(provider, '2026-12-08T05:03:00.000Z')
  assert.deepEqual(await run(provider, '2026-12-08T05:05:00.000Z'), {
    submitted: 0,
    dropped: 1,
    retrying: 0,
  })
  resume()
  assert.deepEqual(await stalledRun, { submitted: 0, dropped: 0, retrying: 0 })
  assert.deepEqual(summary(sent), [`${abandoned.due('08:03')} #0 x1`])

  // A run claims at 08:02:59 and processes the claim at 08:03:00.
  const crossing = await owner('2026-12-09', [])
  await schedule(crossing, '2026-12-09', crossing.medicineId, ['08:00', '08:03'])
  await run(failing.provider, '2026-12-09T05:00:00.000Z')
  const times = ['2026-12-09T05:02:59.000Z']
  const slow = fake()
  assert.deepEqual(
    await runDueReminders(
      drizzle(db),
      slow.provider,
      () => new Date(times.shift() ?? '2026-12-09T05:03:00.000Z'),
    ),
    { submitted: 0, dropped: 1, retrying: 0 },
  )
  assert.deepEqual(slow.sent, [])
})

test("An Occurrence of a successor Schedule version suppresses the earlier version's reminders", async () => {
  const date = '2026-12-10'
  const o = await owner(date, [])
  const first = await schedule(o, date, o.medicineId, ['08:00', '12:00'])
  await run(
    fake(() => ({ outcome: 'transient', code: 'UNAVAILABLE' })).provider,
    `${date}T05:00:00.000Z`,
  )
  o.setNow(`${date}T05:10:00.000Z`)
  const successor = randomUUID()
  await o.operations.edit({
    id: successor,
    basedOnId: first,
    endDate: date,
    times: [
      { time: '08:30', quantity: 1 },
      { time: '12:00', quantity: 1 },
    ],
  })
  const { provider, sent } = fake()
  assert.deepEqual(await run(provider, `${date}T05:30:00.000Z`), {
    submitted: 1,
    dropped: 1,
    retrying: 0,
  })
  await run(provider, `${date}T05:40:00.000Z`)
  assert.deepEqual(sent, [
    { token: o.tokens[0], dueAt: o.due('08:30'), reminder: 0, scheduleIds: [successor] },
  ])
})

test('A pause or archive after a dose is due drops its pending reminders unsent', async () => {
  for (const [day, action] of [
    ['2027-03-21', 'pause'],
    ['2027-03-22', 'archive'],
    ['2027-03-23', 'archive-snooze'],
  ] as const) {
    const o = await owner(day, ['09:00'])
    const { provider, sent } = fake()
    await runIst(provider, day, ['09:00'])
    assert.equal(sent.length, 1, 'the Original reminder sends before the change')
    sent.length = 0
    if (action === 'archive-snooze') {
      assert.deepEqual(await snooze(o, ist(day, '09:10')), {
        outcome: 'snoozed',
        targetAt: ist(day, '09:50'),
      })
    }
    o.setNow(ist(day, '09:20'))
    if (action === 'pause') {
      await o.operations.pause({ id: randomUUID(), basedOnId: o.scheduleId })
    } else {
      await archiveMedicine(
        drizzle(db),
        o.ownerId,
        { actionId: randomUUID(), medicineId: o.medicineId, expectedRevision: 0 },
        new Date(ist(day, '09:20')),
      )
    }
    await runIst(provider, day, ['09:40', '09:50', '10:20'])
    assert.deepEqual(sent, [], `${action} suppresses reminders of the earlier dose`)
    assert.deepEqual(await followUpState(o.ownerId), [
      { reminder: 1, state: 'dropped' },
      { reminder: 2, state: 'dropped' },
    ])
    if (action === 'archive-snooze') {
      assert.deepEqual(await snoozeState(o.ownerId), [
        { reminder: 1, targetAt: ist(day, '09:50'), state: 'dropped' },
      ])
    }
  }
})

test('Last day drops Follow-up reminders and Snoozes from midnight without recording a Dose outcome', async () => {
  const day = '2027-03-01'
  const next = '2027-03-02'
  const automatic = await owner(day, ['23:00', '23:30'])
  const boundary = await owner(day, ['23:00'])
  const later = await owner(day, ['23:30'])
  for (const [o, time, acceptedAt, targetAt] of [
    [boundary, '23:00', '23:20', '00:00'],
    [later, '23:30', '23:40', '00:20'],
  ] as const) {
    assert.deepEqual(
      await snoozeDose(
        drizzle(db),
        o.ownerId,
        { actionId: randomUUID(), scheduleId: o.scheduleId, dueAt: o.due(time) },
        new Date(ist(day, acceptedAt)),
      ),
      { outcome: 'snoozed', targetAt: ist(next, targetAt) },
    )
  }
  const { provider, sent } = fake()
  // Four claimable instants need two runs under the shared three-instant budget.
  await run(provider, ist(day, '23:40'))
  await run(provider, ist(day, '23:40'))
  assert.deepEqual(summary(sent), [
    `${automatic.due('23:00')} #1 x1`,
    `${automatic.due('23:30')} #0 x1`,
  ])
  sent.length = 0
  await runIst(provider, next, ['00:00', '00:10', '00:20', '00:50'])
  assert.deepEqual(sent, [])
  assert.deepEqual(await followUpState(automatic.ownerId), [
    { reminder: 1, state: 'submitted' },
    { reminder: 2, state: 'dropped' },
    { reminder: 1, state: 'dropped' },
    { reminder: 2, state: 'dropped' },
  ])
  for (const o of [boundary, later])
    assert.deepEqual(
      (await snoozeState(o.ownerId)).map((row) => row.state),
      ['dropped'],
    )
  for (const o of [automatic, boundary, later]) {
    const outcomes = await db
      .prepare(
        `SELECT
      (SELECT COUNT(*) FROM dose_records WHERE owner_id=?1)
      + (SELECT COUNT(*) FROM skipped_dose_records WHERE owner_id=?1) AS n`,
      )
      .bind(o.ownerId)
      .first<{ n: number }>()
    assert.equal(outcomes?.n, 0, 'the Occurrences stay Not logged')
  }
})
