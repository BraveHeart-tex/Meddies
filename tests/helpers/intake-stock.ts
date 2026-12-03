import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createWorker } from '../../worker/index'
import { createScheduleOperations } from '../../src/features/schedules/operations'
import type { ScheduleCommand, ScheduleResponse } from '../../src/features/schedules/contract'
import type { MedicineRecord } from '../../src/features/medicines/contract'
import { secret, runtime } from './medicine-storage-runtime'

// Shared setup for the intake and refill stock suites.

// Istanbul 09:00-20:00 on 2026-11-19 is 06:00Z-17:00Z; stock starts at 10:00:40Z.
export const due = (hourUtc: number) => `2026-11-19T${String(hourUtc).padStart(2, '0')}:00:00.000Z`

export async function fixture(unit: 'tablet' | 'liquid' = 'tablet', startingCount = 30) {
  let now = new Date('2026-11-19T04:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = `google:${randomUUID()}`
  const medicineId = randomUUID()
  const env = { DB: db, MEDICINES_WORKER_SECRET: secret }
  const post = async (path: string, command: object) => {
    const response = await handler.fetch(
      new Request(`http://worker/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}` },
        body: JSON.stringify({ ownerId, ...command }),
      }),
      env,
    )
    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }
  const medicines = async () =>
    ((await post('medicines', { operation: 'list' })).body.medicines as MedicineRecord[])[0]
  const operations = createScheduleOperations({
    requireUser: async () => ({ id: ownerId }),
    send: async <C extends ScheduleCommand>(command: C) => {
      const { status, body } = await post('schedules', command)
      if (status !== 200) throw Object.assign(new Error(body.error as string), { status })
      return body as ScheduleResponse<C>
    },
    now: () => now,
  })
  await post('medicines', {
    operation: 'save',
    medicine: { id: medicineId, label: 'Example', strength: null, unit },
  })
  const [schedule] = await operations.save({
    id: randomUUID(),
    medicineId,
    startDate: '2026-11-19',
    times: Array.from({ length: 12 }, (_, index) => ({
      time: `${String(index + 9).padStart(2, '0')}:00`,
      quantity: 1,
    })),
  })
  const stockAt = async (count: number | null, at: string) => {
    now = new Date(at)
    const { revision } = await medicines()
    const result = await post('medicines', {
      operation: count === null ? 'stockOff' : 'stockOn',
      stock: {
        actionId: randomUUID(),
        medicineId,
        expectedRevision: revision,
        ...(count === null ? {} : { unit, startingCount: count }),
      },
    })
    assert.equal(result.status, 200)
  }
  await stockAt(startingCount, '2026-11-19T10:00:40.000Z')
  now = new Date('2026-11-19T17:30:00.000Z')
  const occurrence = (hourUtc: number) => ({ scheduleId: schedule.id, dueAt: due(hourUtc) })
  const taken = (hourUtc: number, quantity = 1, takenAt = due(hourUtc)) =>
    operations.recordTaken({ ...occurrence(hourUtc), takenAt, quantity })
  const unscheduled = (takenAt: string, quantity = 1) =>
    operations.saveUnscheduled({ actionId: randomUUID(), medicineId, takenAt, quantity })
  const stock = async () => (await medicines()).stock
  const stored = async () =>
    (
      await db
        .prepare('SELECT stock_count AS count FROM user_medications WHERE owner_id=? AND id=?')
        .bind(ownerId, medicineId)
        .first<{ count: number | null }>()
    )?.count
  const movements = async () =>
    (
      await db
        .prepare(
          'SELECT count_change AS change FROM intake_stock_movements WHERE owner_id=? ORDER BY rowid',
        )
        .bind(ownerId)
        .all<{ change: number }>()
    ).results.map((row) => row.change)
  return {
    db,
    ownerId,
    medicineId,
    post,
    setNow: (at: string) => {
      now = new Date(at)
    },
    medicines,
    operations,
    occurrence,
    taken,
    unscheduled,
    stock,
    stored,
    movements,
    stockAt,
  }
}
