import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll } from 'vitest'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { createWorker } from '../../worker/index'
import { applyD1Migrations } from './d1-migrations.mjs'
import { secret } from './medicine-storage-runtime'

// Shared runtime for the Liquid suites.
let runtime: Miniflare
export let db: D1Database
export const now = new Date('2026-11-16T12:00:00.000Z')
const handler = createWorker(() => now)

export function medicine(unit = 'liquid') {
  return { id: randomUUID(), label: 'Amoxicillin', strength: '250 mg/5 ml', unit }
}

export async function request(path: string, command: object, ownerId: string) {
  const response = await handler.fetch(
    new Request(`http://worker/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify({ ...command, ownerId }),
    }),
    { DB: db, MEDICINES_WORKER_SECRET: secret },
  )
  const body = await response.json()
  if (!response.ok) throw new Error(`${response.status}: ${JSON.stringify(body)}`)
  return body as Record<string, Record<string, unknown>[]>
}

export function startLiquidRuntime(afterMigration?: (file: string) => Promise<void>) {
  beforeAll(async () => {
    runtime = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        scriptPath: '.worker-build/index.js',
        compatibilityDate: '2026-11-03',
        d1Databases: ['DB'],
        bindings: { MEDICINES_WORKER_SECRET: secret },
      }),
    )
    db = (await runtime.getD1Database('DB')) as unknown as D1Database
    await applyD1Migrations(db, { afterMigration })
  })
  afterAll(async () => {
    await runtime?.dispose()
  })
}
