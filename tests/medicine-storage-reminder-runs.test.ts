import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { test, vi } from 'vitest'
import { runDueReminders } from '../worker/due-reminders'
import { createWorker } from '../worker/index'
import { meterD1 } from '../worker/d1-budget'
import { activateRefillPushes, type RefillProvider } from '../worker/refill-pushes'
import { setMedicationNames } from '../worker/medication-names'
import { call, medicine, secret } from './helpers/medicine-storage-runtime'
import {
  db,
  fake,
  run,
  owner,
  registrations,
  reminderState,
  attemptedSchedules,
  startReminderRuntime,
} from './helpers/due-reminders'

// Runs: their triggers, D1 call budget, failed settlements and the lease cutoff.
startReminderRuntime()

const schedulerSecret = 'synthetic-scheduler-secret-at-least-32-characters'

const bindings = () => ({
  DB: db,
  MEDICINES_WORKER_SECRET: secret,
  SCHEDULER_SECRET: schedulerSecret,
})

test('The cron trigger runs the due-reminder operation, and stops before claiming without FCM secrets', async () => {
  const o = await owner('2026-11-20', ['09:00'])
  const { provider, sent } = fake()
  const cron = (at: string) =>
    createWorker(
      () => new Date(at),
      () => provider,
    ).scheduled(undefined, bindings())

  await cron('2026-11-20T05:59:00.000Z')
  assert.equal(sent.length, 0)
  await cron('2026-11-20T06:00:00.000Z')
  assert.deepEqual(sent, [
    { token: o.tokens[0], dueAt: o.due('09:00'), reminder: 0, scheduleIds: [o.scheduleId] },
  ])
  assert.deepEqual(await reminderState(o.ownerId), [{ dueAt: o.due('09:00'), state: 'submitted' }])

  const unconfigured = await owner('2026-11-21', ['09:00'])
  await assert.rejects(
    createWorker(() => new Date('2026-11-21T06:00:00.000Z')).scheduled(undefined, bindings()),
    { message: 'unavailable' },
  )
  assert.deepEqual(await reminderState(unconfigured.ownerId), [], 'no reminder is spent')
})

test('The scheduler command runs the same operation with its own secret and answers counts only', async () => {
  const o = await owner('2026-11-22', ['09:00'])
  const { provider, sent } = fake()
  const worker = createWorker(
    () => new Date('2026-11-22T06:00:00.000Z'),
    () => provider,
  )
  const command = (authorization?: string, env = bindings(), path = '/due-reminders') =>
    worker.fetch(
      new Request(`http://worker${path}`, {
        method: 'POST',
        headers: authorization ? { authorization } : {},
        body: JSON.stringify({ ownerId: o.ownerId, operation: 'list' }),
      }),
      env,
    )

  for (const authorization of [undefined, `Bearer ${secret}`, `Bearer ${schedulerSecret}x`]) {
    const refused = await command(authorization)
    assert.equal(refused.status, 401)
    assert.deepEqual(await refused.json(), { error: 'unauthorized' })
  }
  const unset = await command(`Bearer ${schedulerSecret}`, { ...bindings(), SCHEDULER_SECRET: '' })
  assert.equal(unset.status, 503)
  const ownerCommand = await command(`Bearer ${schedulerSecret}`, bindings(), '/medicines')
  assert.equal(ownerCommand.status, 401, 'the scheduler secret runs no owner command')
  assert.equal(sent.length, 0)
  assert.deepEqual(await reminderState(o.ownerId), [])

  const response = await command(`Bearer ${schedulerSecret}`)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { submitted: 1, dropped: 0, retrying: 0 })
  assert.deepEqual(
    sent.map((m) => m.token),
    o.tokens,
  )
})

test('The D1 meter counts raw statements, Drizzle calls and each batch once', async () => {
  const metered = meterD1(db)
  await metered.db.prepare('SELECT ?').bind(1).first()
  await metered.db.batch([metered.db.prepare('SELECT 1'), metered.db.prepare('SELECT 2')])
  await drizzle(metered.db).all(sql`SELECT 1`)
  await drizzle(metered.db).batch([
    drizzle(metered.db).run(sql`SELECT 1`),
    drizzle(metered.db).run(sql`SELECT 2`),
  ])
  assert.equal(metered.used(), 4)
})

test('A saturated scheduler invocation stays within 50 D1 calls with activation, refill pushes and the Healthy run check', async () => {
  await activateRefillPushes(db)
  const o = await owner(
    '2027-04-01',
    ['08:15', '08:20', '08:25', '09:00', '09:10', '09:20'],
    12,
    12,
  )
  await setMedicationNames(
    drizzle(db),
    o.ownerId,
    { actionId: randomUUID(), medicationNames: true },
    new Date('2027-04-01T04:00:00Z'),
  )
  // Three low-stock episodes with twelve Device registrations each: 36 refill targets.
  for (let index = 0; index < 3; index++) {
    const id = randomUUID()
    const saved = await call({
      operation: 'save',
      ownerId: o.ownerId,
      medicine: { ...medicine, id, startingCount: 2 },
    })
    assert.equal(saved.status, 200)
    const low = await call({
      operation: 'stockThreshold',
      ownerId: o.ownerId,
      stock: {
        actionId: randomUUID(),
        medicineId: id,
        expectedRevision: 0,
        unit: 'tablet',
        threshold: 5,
      },
    })
    assert.equal(low.status, 200, await low.text())
  }
  const at = new Date('2027-04-01T06:30:00.000Z')
  const { provider, sent } = fake((message) =>
    message.token === o.tokens[0]
      ? { outcome: 'rejected', code: 'UNREGISTERED' }
      : { outcome: 'accepted' },
  )
  const refills: string[] = []
  const submitRefill: RefillProvider['submitRefill'] = async (begin) => {
    const message = await begin()
    if (!message) return
    refills.push(message.token)
    return 'accepted'
  }
  const heartbeat = vi.fn(async () => new Response(null))
  vi.stubGlobal('fetch', heartbeat)
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    const invocation = async () => {
      const binding = meterD1(db)
      const pings: Promise<unknown>[] = []
      await createWorker(
        () => at,
        () => ({ ...provider, submitRefill }),
      ).scheduled(
        undefined,
        { ...bindings(), DB: binding.db, HEARTBEAT_URL: 'https://heartbeat.invalid/ping' },
        { waitUntil: (ping) => pings.push(ping) },
      )
      await Promise.all(pings)
      return binding.used()
    }
    const calls = await invocation()
    assert.ok(calls <= 50, `${calls} D1 calls exceed the Workers Free limit`)
    const submitted = () => log.mock.calls.at(-1)?.[0].submitted
    assert.equal(submitted(), 36, 'three whole instants, each covering twelve Occurrences')
    assert.equal(new Set(sent.map((message) => message.dueAt)).size, 3)
    assert.ok(sent.every((message) => message.labels?.length === 12))
    assert.equal((await registrations(o.ownerId)).length, 11)
    assert.ok(refills.length > 0, 'leftover capacity still submits refill pushes')
    assert.ok(refills.length < 36, 'the budget defers the remaining refill targets')
    const attempts = await db
      .prepare('SELECT outcome, COUNT(*) AS n FROM refill_delivery_attempts GROUP BY outcome')
      .all<{ outcome: string; n: number }>()
    assert.deepEqual(attempts.results, [{ outcome: 'accepted', n: refills.length }])
    assert.equal(heartbeat.mock.calls.length, 1, 'the Healthy run check ran and pinged')

    const second = await invocation()
    assert.ok(second <= 50, `${second} D1 calls exceed the Workers Free limit`)
    assert.equal(submitted(), 36, 'remaining Follow-up reminders wait for the next run')
  } finally {
    log.mockRestore()
    vi.unstubAllGlobals()
  }
})

test('A failed settlement rolls back Delivery attempts and Device registration removals while other instants deliver', async () => {
  const o = await owner('2027-04-02', ['09:00', '09:10'], 2, 2)
  await db
    .prepare(
      `CREATE TRIGGER fail_reminder_settlement BEFORE UPDATE ON original_reminders
    WHEN NEW.owner_id = '${o.ownerId}' AND NEW.due_at = '${o.due('09:00')}' AND NEW.state = 'submitted'
    BEGIN SELECT RAISE(ABORT, 'injected settlement failure'); END`,
    )
    .run()
  const { provider, sent } = fake((message) =>
    message.dueAt === o.due('09:00') && message.token === o.tokens[0]
      ? { outcome: 'rejected', code: 'UNREGISTERED' }
      : { outcome: 'accepted' },
  )
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    const worker = createWorker(
      () => new Date('2027-04-02T06:20:00.000Z'),
      () => provider,
    )
    await worker.scheduled(undefined, bindings())
    assert.equal(log.mock.calls.length, 1)
    const [[{ durationMs, ...event }]] = log.mock.calls
    assert.equal(typeof durationMs, 'number')
    assert.deepEqual(event, {
      kind: 'scheduler',
      origin: 'cron',
      status: 'completed',
      errorCode: null,
      cause: null,
      submitted: 2,
      dropped: 0,
      retrying: 0,
      settlementFailures: 1,
    })
    assert.equal(sent.length, 4, 'provider accepted before the failed database write')
    assert.deepEqual(await attemptedSchedules(o.ownerId, o.due('09:00'), 0), [])
    assert.equal((await registrations(o.ownerId)).length, 2, 'registration removal rolled back')
    assert.deepEqual(
      (await reminderState(o.ownerId)).map((row) => row.state),
      ['pending', 'pending', 'submitted', 'submitted'],
    )
    assert.equal((await attemptedSchedules(o.ownerId, o.due('09:10'), 0)).length, 4)
  } finally {
    log.mockRestore()
    await db.prepare('DROP TRIGGER fail_reminder_settlement').run()
  }
  assert.equal(
    (await run(fake().provider, '2027-04-02T06:25:00.000Z')).submitted,
    2,
    'the failed instant can be retried once its lease expires',
  )
})

test('A slow provider reaches the lease cutoff without starting another instant, which a later run delivers', async () => {
  const o = await owner('2027-04-03', ['09:00', '09:10', '09:20'])
  let now = new Date('2027-04-03T06:20:00.000Z')
  const slow = fake(() => {
    now = new Date(now.getTime() + 270_000)
    return { outcome: 'accepted' }
  })
  assert.deepEqual(await runDueReminders(drizzle(db), slow.provider, () => now), {
    submitted: 1,
    dropped: 0,
    retrying: 0,
  })
  assert.deepEqual(
    slow.sent.map((message) => message.dueAt),
    [o.due('09:00')],
  )
  assert.deepEqual(
    (await reminderState(o.ownerId)).map((row) => row.state),
    ['submitted', 'pending', 'pending'],
  )
  assert.deepEqual(await attemptedSchedules(o.ownerId, o.due('09:10'), 0), [])
  now = new Date('2027-04-03T06:25:00.000Z')
  const later = fake(() => {
    now = new Date(now.getTime() + 360_000)
    return { outcome: 'accepted' }
  })
  assert.equal((await runDueReminders(drizzle(db), later.provider, () => now)).submitted, 1)
  assert.deepEqual(
    later.sent.map((message) => message.dueAt),
    [o.due('09:10')],
  )
  assert.equal((await run(fake().provider, '2027-04-03T06:31:00.000Z')).submitted, 1)
})
