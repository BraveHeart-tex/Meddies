import assert from 'node:assert/strict'
import { drizzle } from 'drizzle-orm/d1'
import { test } from 'vitest'
import { saveDeviceRegistration } from '../worker/device-registrations'
import { isHealthyRun, runDueReminders } from '../worker/due-reminders'
import { medicine } from './helpers/medicine-storage-runtime'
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
  startReminderRuntime,
} from './helpers/due-reminders'

// Original reminders: when they submit, claims, Delivery attempts and Device registrations.
startReminderRuntime()

test('A run at or after the due instant submits one Original reminder per Device registration', async () => {
  const o = await owner('2026-11-10', ['09:00'], 2)
  const bystander = await owner('2026-11-10', [], 1)
  const { provider, sent } = fake()

  assert.deepEqual(await run(provider, '2026-11-10T05:59:59.999Z'), {
    submitted: 0,
    dropped: 0,
    retrying: 0,
  })
  assert.equal(sent.length, 0)

  assert.deepEqual(await run(provider, '2026-11-10T06:00:00.000Z'), {
    submitted: 1,
    dropped: 0,
    retrying: 0,
  })
  const message = { dueAt: o.due('09:00'), reminder: 0, scheduleIds: [o.scheduleId] }
  assert.deepEqual(
    sent.toSorted((a, b) => a.token.localeCompare(b.token)),
    o.tokens.toSorted().map((token) => ({ ...message, token })),
  )
  assert.equal(
    sent.some((m) => bystander.tokens.includes(m.token)),
    false,
  )

  await run(provider, '2026-11-10T06:01:00.000Z')
  assert.equal(sent.length, 2, 'a submitted Original reminder is not submitted again')
})

test('Delivery attempt reads in a run and its Healthy run check search an index, never scan the table', async () => {
  // A scan grows with every Delivery attempt kept and can exhaust the D1 daily read limit (#422).
  const o = await owner('2027-02-20', ['09:00'])
  const reads: { query: string; params: unknown[] }[] = []
  const logged = drizzle(db, {
    logger: {
      logQuery: (query, params) => {
        if (/^\s*SELECT[\s\S]*FROM delivery_attempts/i.test(query)) reads.push({ query, params })
      },
    },
  })
  const at = new Date(o.due('09:00'))
  assert.deepEqual(await runDueReminders(logged, fake().provider, () => at), {
    submitted: 1,
    dropped: 0,
    retrying: 0,
  })
  assert.equal(await isHealthyRun(logged, at), true)

  const plans = await Promise.all(
    reads.map(async ({ query, params }) => {
      const { results } = await db
        .prepare(`EXPLAIN QUERY PLAN ${query}`)
        .bind(...params)
        .all<{ detail: string }>()
      return { query, plan: results.map((row) => row.detail).join('\n') }
    }),
  )
  for (const { query, plan } of plans) assert.doesNotMatch(plan, /SCAN delivery_attempts/, query)
  const planOf = (pattern: RegExp) => {
    const found = plans.find(({ query }) => pattern.test(query))
    assert.ok(found, `no query matched ${pattern}`)
    return found.plan
  }
  assert.match(planOf(/AS healthy/), /SEARCH delivery_attempts USING/)
  assert.match(
    planOf(/owner_id = \? AND due_at = \? AND reminder = \?/),
    /SEARCH delivery_attempts USING (COVERING )?INDEX \w+ \(owner_id=\? AND due_at=\? AND reminder=\?\)/,
  )
})

test('A late run submits only the latest reminder due by then, through due +80 minutes inclusive', async () => {
  const atCutoff = await owner('2026-11-11', ['09:00'])
  const pastCutoff = await owner('2026-11-12', ['09:00'])
  const delayed = await owner('2026-11-13', ['09:00'])
  const { provider, sent } = fake()

  // Delayed recovery: first check 10:05.
  assert.deepEqual(await run(provider, '2026-11-13T07:05:00.000Z'), {
    submitted: 1,
    dropped: 0,
    retrying: 0,
  })
  assert.deepEqual(
    summary(sent),
    [`${delayed.due('09:00')} #1 x1`],
    'only the 09:40 Follow-up reminder',
  )
  await run(provider, '2026-11-13T07:19:00.000Z')
  await run(provider, '2026-11-13T07:20:00.000Z')
  assert.deepEqual(
    summary(sent),
    [`${delayed.due('09:00')} #1 x1`, `${delayed.due('09:00')} #2 x1`],
    'the 10:20 one stays',
  )
  assert.deepEqual(await reminderState(delayed.ownerId), [], 'the Original reminder is never sent')

  // Exact automatic cutoff: first check 10:20.
  sent.length = 0
  await run(provider, '2026-11-11T07:20:00.000Z')
  await run(provider, '2026-11-11T07:21:00.000Z')
  assert.deepEqual(summary(sent), [`${atCutoff.due('09:00')} #2 x1`])
  assert.deepEqual(await followUpState(atCutoff.ownerId), [{ reminder: 2, state: 'submitted' }])

  // Past automatic cutoff: first check 10:20:01.
  sent.length = 0
  await run(provider, '2026-11-12T07:20:01.000Z')
  await run(provider, '2026-11-12T07:21:00.000Z')
  assert.equal(sent.length, 0, '+80:01 never submits')
  assert.deepEqual(await reminderState(pastCutoff.ownerId), [])
  assert.deepEqual(await followUpState(pastCutoff.ownerId), [])
})

test('An Occurrence with Taken or Skipped recorded gets no Original reminder', async () => {
  const o = await owner('2026-11-14', ['09:00', '09:10', '09:20'])
  const failing = fake(() => ({ outcome: 'transient', code: 'UNAVAILABLE' }))
  await run(failing.provider, '2026-11-14T06:00:00.000Z')
  assert.equal(failing.sent.length, 1)

  o.setNow('2026-11-14T06:05:00.000Z')
  await o.operations.recordSkipped({ scheduleId: o.ids('09:00')[0], dueAt: o.due('09:00') })
  await o.operations.recordTaken({
    scheduleId: o.ids('09:10')[0],
    dueAt: o.due('09:10'),
    takenAt: '2026-11-14T06:05:00.000Z',
    quantity: 1,
  })

  const { provider, sent } = fake()
  assert.deepEqual(await run(provider, '2026-11-14T06:20:00.000Z'), {
    submitted: 1,
    dropped: 2,
    retrying: 0,
  })
  assert.deepEqual(sent, [
    { token: o.tokens[0], dueAt: o.due('09:20'), reminder: 0, scheduleIds: o.ids('09:20') },
  ])
})

// #32: the recheck runs per due instant after the claim, so an outcome that reaches the server
// while the run submits an earlier instant still stops a later claimed one.
test('Taken or Skipped recorded after a run claims an Original reminder stops it, dropped with no Delivery attempt', async () => {
  const o = await owner('2026-12-04', ['09:00', '09:10', '09:20'])
  const claimedBeforeOutcome: (string | null)[] = []
  const { provider, sent } = fake(async (message) => {
    if (message.dueAt !== o.due('09:00')) return { outcome: 'accepted' }
    claimedBeforeOutcome.push(
      ...(await claimTokens('original_reminders', o.ownerId, o.due('09:10'))),
      ...(await claimTokens('original_reminders', o.ownerId, o.due('09:20'))),
    )
    o.setNow('2026-12-04T06:20:00.000Z')
    await o.operations.recordSkipped({ scheduleId: o.ids('09:10')[0], dueAt: o.due('09:10') })
    await o.operations.recordTaken({
      scheduleId: o.ids('09:20')[0],
      dueAt: o.due('09:20'),
      takenAt: '2026-12-04T06:20:00.000Z',
      quantity: 1,
    })
    return { outcome: 'accepted' }
  })

  assert.deepEqual(await run(provider, '2026-12-04T06:20:00.000Z'), {
    submitted: 1,
    dropped: 2,
    retrying: 0,
  })
  assert.equal(claimedBeforeOutcome.length, 2)
  assert.ok(
    claimedBeforeOutcome.every(Boolean),
    'the later instants were claimed before the outcome arrived',
  )
  assert.deepEqual(summary(sent), [`${o.due('09:00')} #0 x1`])
  assert.deepEqual(await reminderState(o.ownerId), [
    { dueAt: o.due('09:00'), state: 'submitted' },
    { dueAt: o.due('09:10'), state: 'dropped' },
    { dueAt: o.due('09:20'), state: 'dropped' },
  ])
  for (const time of ['09:10', '09:20'])
    assert.deepEqual(
      await attemptedSchedules(o.ownerId, o.due(time), 0),
      [],
      `no attempt at ${time}`,
    )
})

test('Overlapping runs submit each Original reminder once and an abandoned claim is recovered after its lease', async () => {
  const o = await owner('2026-11-15', ['09:00', '09:30'], 2)
  const { provider, sent } = fake()
  await Promise.all([
    run(provider, '2026-11-15T06:00:00.000Z'),
    run(provider, '2026-11-15T06:00:00.000Z'),
    run(provider, '2026-11-15T06:00:30.000Z'),
  ])
  assert.equal(sent.length, 2, 'one submission per Device registration across overlapping runs')

  // A run claims 09:30 and stalls inside the provider, abandoning its claim.
  let resume!: () => void
  const stalled = new Promise<void>((resolve) => (resume = resolve))
  let reached!: () => void
  const claimedByStalledRun = new Promise<void>((resolve) => (reached = resolve))
  const stalling = fake(async () => {
    reached()
    await stalled
    return { outcome: 'accepted' }
  })
  const abandoned = run(stalling.provider, '2026-11-15T06:30:00.000Z')
  await claimedByStalledRun

  sent.length = 0
  await run(provider, '2026-11-15T06:34:59.999Z')
  assert.equal(sent.length, 0, 'a leased claim is not taken by another run')

  assert.deepEqual(await run(provider, '2026-11-15T06:35:00.000Z'), {
    submitted: 1,
    dropped: 0,
    retrying: 0,
  })
  assert.equal(sent.length, 2, 'the expired lease is reclaimed and submitted')

  resume()
  assert.deepEqual(await abandoned, { submitted: 0, dropped: 0, retrying: 0 })
  await run(provider, '2026-11-15T06:39:00.000Z')
  assert.equal(sent.length, 2)
  assert.deepEqual(await reminderState(o.ownerId), [
    { dueAt: o.due('09:00'), state: 'submitted' },
    { dueAt: o.due('09:30'), state: 'submitted' },
  ])
})

test('Each submission records a Delivery attempt with the provider answer and no token or medication name', async () => {
  const o = await owner('2026-11-16', ['09:00'], 3)
  const [acceptedToken, rejectedToken, failingToken] = o.tokens
  const installations = await registrations(o.ownerId)
  const installation = (token: string) => installations.find((row) => row.token === token)!.id
  const answers = fake((message) => {
    if (message.token === rejectedToken) return { outcome: 'rejected', code: 'UNREGISTERED' }
    if (message.token === failingToken) throw new Error(`provider echoed ${failingToken}`)
    return { outcome: 'accepted' }
  })
  assert.equal((await run(answers.provider, '2026-11-16T06:00:00.000Z')).retrying, 1)
  assert.equal(answers.sent.length, 3)

  const retry = fake()
  assert.equal((await run(retry.provider, '2026-11-16T06:01:00.000Z')).submitted, 1)
  assert.deepEqual(
    retry.sent.map((m) => m.token),
    [failingToken],
    'only the transient Device registration is submitted again',
  )

  const attempts = (
    await db
      .prepare('SELECT * FROM delivery_attempts WHERE owner_id=? ORDER BY attempted_at, outcome')
      .bind(o.ownerId)
      .all<Record<string, unknown>>()
  ).results
  const occurrence = {
    owner_id: o.ownerId,
    schedule_id: o.scheduleId,
    due_at: o.due('09:00'),
    reminder: 0,
  }
  assert.deepEqual(
    attempts.map(({ id, ...row }) => (assert.ok(id), row)),
    [
      {
        ...occurrence,
        installation_id: installation(acceptedToken),
        outcome: 'accepted',
        code: null,
        attempted_at: '2026-11-16T06:00:00.000Z',
      },
      {
        ...occurrence,
        installation_id: installation(rejectedToken),
        outcome: 'rejected',
        code: 'UNREGISTERED',
        attempted_at: '2026-11-16T06:00:00.000Z',
      },
      {
        ...occurrence,
        installation_id: installation(failingToken),
        outcome: 'transient',
        code: 'ERROR',
        attempted_at: '2026-11-16T06:00:00.000Z',
      },
      {
        ...occurrence,
        installation_id: installation(failingToken),
        outcome: 'accepted',
        code: null,
        attempted_at: '2026-11-16T06:01:00.000Z',
      },
    ].toSorted(
      (a, b) => a.attempted_at.localeCompare(b.attempted_at) || a.outcome.localeCompare(b.outcome),
    ),
  )
  const stored = JSON.stringify(attempts)
  for (const token of o.tokens) assert.equal(stored.includes(token), false)
  assert.equal(stored.includes(medicine.label), false)
})

test('An UNREGISTERED or NOT_FOUND answer removes that Device registration unless it was renewed', async () => {
  const o = await owner('2026-11-18', ['09:00'], 5)
  const [unregistered, notFound, invalid, renewed, kept] = o.tokens
  const renewedId = (await registrations(o.ownerId)).find((row) => row.token === renewed)!.id
  const answers = fake(async (message) => {
    if (message.token === unregistered) return { outcome: 'rejected', code: 'UNREGISTERED' }
    if (message.token === notFound) return { outcome: 'rejected', code: 'NOT_FOUND' }
    if (message.token === invalid) return { outcome: 'rejected', code: 'INVALID_ARGUMENT' }
    if (message.token === renewed) {
      // The device renews its token while the stale one is being submitted.
      await saveDeviceRegistration(
        drizzle(db),
        o.ownerId,
        { installationId: renewedId, token: 'token-renewed' },
        new Date('2026-11-18T06:00:00.000Z'),
      )
      return { outcome: 'rejected', code: 'UNREGISTERED' }
    }
    return { outcome: 'accepted' }
  })
  assert.equal((await run(answers.provider, '2026-11-18T06:00:00.000Z')).submitted, 1)

  assert.deepEqual(
    (await registrations(o.ownerId)).map((row) => row.token).toSorted(),
    [invalid, 'token-renewed', kept].toSorted(),
  )
})

test('A run processes a bounded batch and leaves the rest for the next run', async () => {
  const o = await owner('2026-11-17', ['09:00', '09:10', '09:20'])
  const { provider, sent } = fake()
  assert.equal((await run(provider, '2026-11-17T06:30:00.000Z', 2)).submitted, 2)
  assert.deepEqual(
    sent.map((m) => m.dueAt),
    [o.due('09:00'), o.due('09:10')],
  )
  assert.equal((await run(provider, '2026-11-17T06:31:00.000Z', 2)).submitted, 1)
  assert.deepEqual(sent.at(-1)?.dueAt, o.due('09:20'))
})
