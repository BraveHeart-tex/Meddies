import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach } from 'vitest'
import { createWorker } from '../../worker/index'
import { runRefillPushes, type RefillProvider } from '../../worker/refill-pushes'
import { clearD1Database } from './d1-migrations.mjs'
import {
  readLowStockEpisode,
  runtime,
  secret,
  startWorkerRuntime,
} from './medicine-storage-runtime'

// Shared setup for the refill push suites: each case starts from an empty D1.
export function startRefillPushRuntime() {
  startWorkerRuntime()
  afterEach(async () => clearD1Database(await runtime.getD1Database('DB')))
}

export const now = new Date('2026-11-21T08:00:00.000Z')

export async function fixture(clock: () => Date = () => now) {
  const db = await runtime.getD1Database('DB')
  const ownerId = `google:${randomUUID()}`
  const medicineId = randomUUID()
  const worker = createWorker(clock)
  const env = { DB: db, MEDICINES_WORKER_SECRET: secret }
  const command = async (path: string, data: object) => {
    const response = await worker.fetch(
      new Request(`http://worker/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}` },
        body: JSON.stringify({ ownerId, ...data }),
      }),
      env,
    )
    assert.equal(response.status, 200, await response.text())
  }
  await command('medicines', {
    operation: 'save',
    medicine: {
      id: medicineId,
      label: 'Original label',
      strength: '10 mg',
      unit: 'tablet',
      startingCount: 2,
    },
  })
  await command('medicines', {
    operation: 'stockThreshold',
    stock: {
      actionId: randomUUID(),
      medicineId,
      expectedRevision: 0,
      unit: 'tablet',
      threshold: 5,
    },
  })
  const episode = await readLowStockEpisode(ownerId, medicineId)
  assert.equal(episode?.pushEligible, 1)
  const execute = (sql: string, ...values: string[]) =>
    db
      .prepare(sql)
      .bind(...values)
      .run()
  return {
    env,
    quietHours: (quietHours: boolean) =>
      command('quiet-hours', { operation: 'set', change: { actionId: randomUUID(), quietHours } }),
    currentEpisode: () => readLowStockEpisode(ownerId, medicineId),
    correctCount: (count: number, expectedRevision: number) =>
      command('medicines', {
        operation: 'stockCorrection',
        stock: { actionId: randomUUID(), medicineId, expectedRevision, unit: 'tablet', count },
      }),
    episodeId: episode.id,
    run: (provider: RefillProvider) => runRefillPushes(db, provider, clock),
    register: (id: string, token = id) =>
      execute(
        'INSERT INTO device_registrations VALUES (?, ?, ?, ?)',
        id,
        ownerId,
        token,
        clock().toISOString(),
      ),
    remove: (id: string) =>
      execute('DELETE FROM device_registrations WHERE installation_id = ?', id),
    updateMedicine: (set: string) =>
      execute(
        `UPDATE user_medications SET ${set} WHERE owner_id = ? AND id = ?`,
        ownerId,
        medicineId,
      ),
    enableNames: () =>
      execute(
        'INSERT INTO account_preferences (owner_id, updated_at, medication_names) VALUES (?, ?, 1)',
        ownerId,
        clock().toISOString(),
      ),
    attempts: async () =>
      (
        await db
          .prepare('SELECT * FROM refill_delivery_attempts WHERE episode_id = ?')
          .bind(episode.id)
          .all()
      ).results,
  }
}
