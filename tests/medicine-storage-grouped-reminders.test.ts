import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/d1'
import { test } from 'vitest'
import { setMedicationNames } from '../worker/medication-names'
import { call } from './helpers/medicine-storage-runtime'
import {
  db,
  fake,
  run,
  owner,
  registrations,
  summary,
  runAt,
  counts,
  startReminderRuntime,
} from './helpers/due-reminders'

// What one submission holds: doses sharing a due instant, and Medicine labels.
startReminderRuntime()

const names = (ownerId: string, medicationNames: boolean) =>
  setMedicationNames(
    drizzle(db),
    ownerId,
    { actionId: randomUUID(), medicationNames },
    new Date('2026-11-17T10:00:00.000Z'),
  )

/** Renames the Medicine of `scheduleId` through the Worker's detail correction. */
async function relabel(ownerId: string, scheduleId: string, label: string) {
  const row = await db
    .prepare(
      `SELECT m.id, m.revision FROM daily_schedules s JOIN user_medications m
        ON m.owner_id = s.owner_id AND m.id = s.medicine_id WHERE s.owner_id=? AND s.id=?`,
    )
    .bind(ownerId, scheduleId)
    .first<{ id: string; revision: number }>()
  const corrected = await call({
    operation: 'correctDetails',
    ownerId,
    correction: {
      actionId: randomUUID(),
      medicineId: row!.id,
      expectedRevision: row!.revision,
      strengthRevisionId: row!.id,
      label,
      strength: '1000 IU',
      unit: 'tablet',
    },
  })
  assert.equal(corrected.status, 200)
}

test('Doses due at the same instant go out as one submission per Device registration, with a Delivery attempt per Occurrence', async () => {
  const o = await owner('2026-11-23', ['09:00'], 2, 3)
  const [failingToken, acceptedToken] = o.tokens
  const installations = await registrations(o.ownerId)
  const installation = (token: string) => installations.find((row) => row.token === token)!.id
  const answers = fake((message) =>
    message.token === failingToken
      ? { outcome: 'transient', code: 'UNAVAILABLE' }
      : { outcome: 'accepted' },
  )
  assert.deepEqual(await run(answers.provider, '2026-11-23T06:00:00.000Z'), {
    submitted: 0,
    dropped: 0,
    retrying: 3,
  })
  const message = { dueAt: o.due('09:00'), reminder: 0, scheduleIds: o.scheduleIds }
  assert.deepEqual(
    answers.sent.toSorted((a, b) => a.token.localeCompare(b.token)),
    o.tokens.toSorted().map((token) => ({ ...message, token })),
    'one submission per Device registration covering every dose due at the instant',
  )

  const retry = fake()
  assert.deepEqual(await run(retry.provider, '2026-11-23T06:01:00.000Z'), {
    submitted: 3,
    dropped: 0,
    retrying: 0,
  })
  assert.deepEqual(
    retry.sent,
    [{ ...message, token: failingToken }],
    'the group is retried only to the Device registration without a final answer',
  )

  const attempts = (
    await db
      .prepare(
        'SELECT schedule_id AS scheduleId, installation_id AS installationId, outcome, attempted_at AS attemptedAt FROM delivery_attempts WHERE owner_id=?',
      )
      .bind(o.ownerId)
      .all<Record<string, string>>()
  ).results
  const key = (row: Record<string, string>) => Object.values(row).join()
  const expected = o.scheduleIds.flatMap((scheduleId) => [
    {
      scheduleId,
      installationId: installation(acceptedToken),
      outcome: 'accepted',
      attemptedAt: '2026-11-23T06:00:00.000Z',
    },
    {
      scheduleId,
      installationId: installation(failingToken),
      outcome: 'transient',
      attemptedAt: '2026-11-23T06:00:00.000Z',
    },
    {
      scheduleId,
      installationId: installation(failingToken),
      outcome: 'accepted',
      attemptedAt: '2026-11-23T06:01:00.000Z',
    },
  ])
  assert.deepEqual(
    attempts.map(key).toSorted(),
    expected.map(key).toSorted(),
    'each covered Occurrence records the submission answer per Device registration',
  )
})

test("Overlapping runs and a batch limit never split one owner's due instant", async () => {
  const o = await owner('2026-11-24', ['09:00', '09:10'], 1, 3)
  const { provider, sent } = fake()
  const runs = await Promise.all([
    run(provider, '2026-11-24T06:10:00.000Z', 1),
    run(provider, '2026-11-24T06:10:00.000Z', 1),
    run(provider, '2026-11-24T06:10:00.000Z', 1),
  ])
  assert.equal(
    runs.reduce((total, result) => total + result.submitted, 0),
    6,
  )
  assert.deepEqual(
    sent.toSorted((a, b) => a.dueAt.localeCompare(b.dueAt)),
    ['09:00', '09:10'].map((time) => ({
      token: o.tokens[0],
      dueAt: o.due(time),
      reminder: 0,
      scheduleIds: o.ids(time),
    })),
    'a batch of one due instant claims all three doses due at it',
  )
})

test('A due instant with one Occurrence left after Taken or Skipped submits the single-dose reminder', async () => {
  const o = await owner('2026-11-25', ['09:00'], 1, 3)
  const failing = fake(() => ({ outcome: 'transient', code: 'UNAVAILABLE' }))
  await run(failing.provider, '2026-11-25T06:00:00.000Z')
  assert.equal(failing.sent[0].scheduleIds.length, 3)

  const [skipped, taken, left] = o.scheduleIds
  o.setNow('2026-11-25T06:05:00.000Z')
  await o.operations.recordSkipped({ scheduleId: skipped, dueAt: o.due('09:00') })
  await o.operations.recordTaken({
    scheduleId: taken,
    dueAt: o.due('09:00'),
    takenAt: '2026-11-25T06:05:00.000Z',
    quantity: 1,
  })

  const { provider, sent } = fake()
  assert.deepEqual(await run(provider, '2026-11-25T06:06:00.000Z'), {
    submitted: 1,
    dropped: 2,
    retrying: 0,
  })
  assert.deepEqual(sent, [
    { token: o.tokens[0], dueAt: o.due('09:00'), reminder: 0, scheduleIds: [left] },
  ])
})

test('With Medication names off, single and grouped Original and Follow-up reminders hand the provider no Medicine label', async () => {
  const single = await owner('2026-12-12', ['09:00'])
  const grouped = await owner('2026-12-12', ['09:00'], 1, 2)
  await relabel(single.ownerId, single.scheduleId, 'Aspirin')
  for (const [index, scheduleId] of grouped.scheduleIds.entries())
    await relabel(grouped.ownerId, scheduleId, ['Metformin', 'Vitamin D'][index])
  await names(grouped.ownerId, true)
  await names(grouped.ownerId, false)
  const { provider, sent } = fake()
  await runAt(provider, '2026-12-12', ['09:00', '09:40'])

  assert.deepEqual(summary(sent), [
    `${single.due('09:00')} #0 x1`,
    `${single.due('09:00')} #0 x2`,
    `${single.due('09:00')} #1 x1`,
    `${single.due('09:00')} #1 x2`,
  ])
  for (const message of sent) {
    assert.ok(!('labels' in message), 'no labels field')
    assert.doesNotMatch(JSON.stringify(message), /Aspirin|Metformin|Vitamin/)
  }
})

test('Turning Medication names on, or renaming the Medicine, after a reminder is recorded and before it is claimed sends the current labels, never stored in Delivery attempts', async () => {
  const o = await owner('2026-12-13', ['09:00'], 1, 2)
  const [first, second] = o.scheduleIds
  await relabel(o.ownerId, first, 'Metformin')
  await relabel(o.ownerId, second, 'Aspirin')
  const { provider, sent } = fake()
  assert.deepEqual(
    await run(provider, '2026-12-13T09:00:00+03:00', 0),
    counts(0, 0),
    'a run with no batch records the Original reminder without claiming it',
  )
  await names(o.ownerId, true)
  await run(provider, '2026-12-13T09:01:00+03:00')

  assert.deepEqual(await run(provider, '2026-12-13T09:40:00+03:00', 0), counts(0, 0))
  await relabel(o.ownerId, second, 'Vitamin D')
  await run(provider, '2026-12-13T09:41:00+03:00')

  assert.deepEqual(
    sent.map((m) => ({ reminder: m.reminder, labels: m.labels })),
    [
      { reminder: 0, labels: ['Aspirin', 'Metformin'] },
      { reminder: 1, labels: ['Metformin', 'Vitamin D'] },
    ],
    'each Medicine once, in label order, as labelled when sent',
  )
  const attempts = (
    await db
      .prepare('SELECT * FROM delivery_attempts WHERE owner_id=?')
      .bind(o.ownerId)
      .all<Record<string, unknown>>()
  ).results
  assert.equal(attempts.length, 4)
  assert.doesNotMatch(JSON.stringify(attempts), /Aspirin|Metformin|Vitamin/)
})
