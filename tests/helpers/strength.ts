import { randomUUID } from 'node:crypto'
import { createWorker } from '../../worker/index'
import { parseMedicineRecord } from '../../src/features/medicines/contract'
import { runtime, secret } from './medicine-storage-runtime'

// Shared setup for the Strength and Quantity unit suites.
export async function fixture() {
  let now = new Date('2026-11-05T12:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = `google:${randomUUID()}`
  async function request(path: string, command: object, owner = ownerId) {
    const response = await handler.fetch(
      new Request(`http://worker/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}` },
        body: JSON.stringify({ ...command, ownerId: owner }),
      }),
      { DB: db, MEDICINES_WORKER_SECRET: secret },
    )
    const body = await response.json()
    if (!response.ok) throw new Error(String(response.status))
    return body as Record<string, unknown>
  }
  const medicine = { id: randomUUID(), label: 'Example', strength: '200 mg', unit: 'tablet' }
  const list = async (owner = ownerId) => {
    const result = await request('medicines', { operation: 'list' }, owner)
    return (result.medicines as unknown[]).map(parseMedicineRecord)
  }
  await request('medicines', { operation: 'save', medicine })
  return {
    request,
    list,
    medicine,
    setNow(value: string) {
      now = new Date(value)
    },
  }
}
