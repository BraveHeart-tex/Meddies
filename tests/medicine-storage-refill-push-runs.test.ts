import assert from 'node:assert/strict'
import { test } from 'vitest'
import { createWorker } from '../worker/index'
import { meterD1 } from '../worker/d1-budget'
import { activateRefillPushes, type RefillProvider } from '../worker/refill-pushes'
import { runtime } from './helpers/medicine-storage-runtime'
import { now, fixture, startRefillPushRuntime } from './helpers/refill-pushes'

// Scheduler runs that send refill pushes.
startRefillPushRuntime()

function scheduler(f: Awaited<ReturnType<typeof fixture>>) {
  let time = now
  const sent: string[] = []
  let beforeSubmission = async () => {}
  const provider: RefillProvider = {
    async submitRefill(begin) {
      await beforeSubmission()
      const message = await begin()
      if (!message) return
      sent.push(message.token)
      return 'accepted'
    },
  }
  const worker = createWorker(
    () => time,
    () => ({ ...provider, submit: async () => ({ outcome: 'accepted' }) }),
  )
  const env = { ...f.env, SCHEDULER_SECRET: 'synthetic-scheduler-secret-at-least-32-characters' }
  return {
    sent,
    clock: () => time,
    beforeSubmission: (hook: () => Promise<void>) => (beforeSubmission = hook),
    at: (instant: string) => (time = new Date(instant)),
    cron: () => worker.scheduled(undefined, env),
    command: async () => {
      const response = await worker.fetch(
        new Request('http://worker/due-reminders', {
          method: 'POST',
          headers: { authorization: `Bearer ${env.SCHEDULER_SECRET}` },
          body: '{}',
        }),
        env,
      )
      assert.equal(response.status, 200, await response.text())
    },
  }
}

test('Overlapping first scheduler runs exclude prelaunch low episodes and preserve later budgets', async () => {
  const f = await fixture()
  await f.register('prelaunch')
  const run = scheduler(f)
  await Promise.all([run.cron(), run.command()])
  assert.deepEqual(run.sent, [])
  assert.equal((await f.currentEpisode())?.id, f.episodeId)
  assert.equal((await f.currentEpisode())?.pushEligible, 0)

  await f.correctCount(5, 1)
  await f.correctCount(2, 2)
  assert.equal((await f.currentEpisode())?.pushEligible, 1)
  const restarted = scheduler(f)
  await restarted.command()
  await run.cron()
  assert.deepEqual(restarted.sent, ['prelaunch'])
  assert.deepEqual(run.sent, [])
})

test('Both scheduler paths defer target selection and recheck Quiet hours before submission', async () => {
  const run = scheduler(await fixture())
  await run.cron()
  const morning = await fixture(run.clock)
  const changed = await fixture(run.clock)
  await Promise.all([morning.quietHours(true), changed.quietHours(true)])
  await morning.register('old-morning')
  await changed.register('changed')

  run.at('2026-11-21T20:00:00.000Z') // 23:00 in Istanbul
  await run.cron()
  run.at('2026-11-22T04:59:00.000Z') // 07:59
  await run.command()
  assert.deepEqual(run.sent, [])

  await morning.remove('old-morning')
  await morning.register('morning')
  await changed.quietHours(false)
  let reachedSubmission = false
  run.beforeSubmission(async () => {
    reachedSubmission = true
    await changed.quietHours(true)
  })
  await run.command()
  assert.equal(reachedSubmission, true)
  assert.deepEqual(run.sent, [])

  run.beforeSubmission(async () => {})
  await changed.quietHours(false)
  await run.cron()
  assert.deepEqual(run.sent, ['changed'])

  run.at('2026-11-22T05:00:00.000Z') // 08:00
  await run.command()
  assert.deepEqual(run.sent, ['changed', 'morning'])

  // After a missed 08:00 check, a pending episode can still be submitted on recovery.
  run.at('2026-11-22T20:30:00.000Z')
  const recovery = await fixture(run.clock)
  await recovery.quietHours(true)
  await recovery.register('recovery')
  await run.cron()
  run.at('2026-11-23T07:15:00.000Z')
  await run.command()
  assert.deepEqual(run.sent, ['changed', 'morning', 'recovery'])
})

test('At 08:00, equality leaves only the replacement episode eligible, and submission spends it', async () => {
  const run = scheduler(await fixture())
  await run.cron()
  const canceled = await fixture(run.clock)
  const replaced = await fixture(run.clock)
  await Promise.all([canceled.quietHours(true), replaced.quietHours(true)])
  await Promise.all([canceled.register('canceled'), replaced.register('replaced')])

  run.at('2026-11-21T20:00:00.000Z')
  await run.command()
  await Promise.all([canceled.correctCount(5, 1), replaced.correctCount(5, 1)])
  assert.equal(await canceled.currentEpisode(), null)
  assert.equal(await replaced.currentEpisode(), null)
  await replaced.correctCount(2, 2)
  const current = await replaced.currentEpisode()
  assert.ok(current)
  assert.notEqual(current.id, replaced.episodeId)

  run.at('2026-11-22T05:00:00.000Z')
  await run.cron()
  await run.command()
  assert.deepEqual(run.sent, ['replaced'])
  assert.deepEqual(await canceled.attempts(), [])
  assert.deepEqual(await replaced.attempts(), [])
})

test('A scheduler run settles every admitted refill submission within 50 D1 calls and defers the rest unclaimed', async () => {
  const db = await runtime.getD1Database('DB')
  await activateRefillPushes(db)
  const f = await fixture()
  const installations = Array.from({ length: 25 }, (_, index) => `device-${index}`)
  for (const id of installations) await f.register(id)
  const sent: string[] = []
  const worker = createWorker(
    () => now,
    () => ({
      submit: async () => ({ outcome: 'accepted' }),
      async submitRefill(begin) {
        const message = await begin()
        if (!message) return
        sent.push(message.token)
        return 'accepted'
      },
    }),
  )
  const invocation = async () => {
    const binding = meterD1(db)
    await worker.scheduled(undefined, { ...f.env, DB: binding.db })
    return binding.used()
  }
  const deferred = async () =>
    (
      await db
        .prepare('SELECT installation_id FROM eligible_refill_targets WHERE episode_id = ?')
        .bind(f.episodeId)
        .all<{ installation_id: string }>()
    ).results.map((row) => row.installation_id)

  const calls = await invocation()
  assert.ok(calls <= 50, `${calls} D1 calls exceed the Workers Free limit`)
  assert.ok(calls >= 49, 'the run stops only when another target no longer fits')
  assert.ok(sent.length > 0 && sent.length < installations.length)
  const attempts = await f.attempts()
  assert.deepEqual(
    attempts.map((row) => [row.installation_id, row.outcome]),
    sent.map((token) => [token, 'accepted']),
    'every started submission, including the last, has its settlement persisted',
  )
  const waiting = installations.filter((id) => !sent.includes(id))
  assert.deepEqual(
    (await deferred()).toSorted(),
    waiting.toSorted(),
    'deferred targets stay eligible',
  )

  assert.ok((await invocation()) <= 50)
  assert.deepEqual(sent.toSorted(), installations.toSorted())
  assert.ok((await f.attempts()).every((row) => row.outcome === 'accepted'))
  assert.equal((await f.attempts()).length, installations.length)
  assert.deepEqual(await deferred(), [])
})
