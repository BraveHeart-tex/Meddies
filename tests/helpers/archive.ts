import { randomUUID } from 'node:crypto'
import { createWorker } from '../../worker/index'
import { createMedicineOperations } from '../../src/features/medicines/operations'
import { createScheduleOperations } from '../../src/features/schedules/operations'
import type { Medicine } from '../../src/features/medicines/contract'
import { runtime, secret } from './medicine-storage-runtime'

// Shared setup for the archive and restore suites.
export async function fixture() {
  let now = new Date('2026-11-02T04:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = `google:${randomUUID()}`
  const post = async (path: string, command: object) => {
    const response = await handler.fetch(
      new Request(`http://worker/${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}` },
        body: JSON.stringify(command),
      }),
      { DB: db, MEDICINES_WORKER_SECRET: secret },
    )
    const body = (await response.json()) as Record<string, unknown>
    if (!response.ok) throw new Error(String(body.error ?? response.status))
    return body
  }
  const operationsFor = (owner: string) => ({
    medicines: createMedicineOperations({
      requireUser: async () => ({ id: owner }),
      send: async (command) => (await post('medicines', command)).medicines as Medicine[],
    }),
    schedules: createScheduleOperations({
      requireUser: async () => ({ id: owner }),
      send: (async (command: object) => post('schedules', command)) as never,
      now: () => now,
    }),
  })
  const { medicines, schedules } = operationsFor(ownerId)
  const medicineId = randomUUID()
  await medicines.save({ id: medicineId, label: 'Example', strength: '200 mg', unit: 'tablet' })
  const scheduleId = randomUUID()
  const record = async () => {
    const list = (await medicines.list()) as { id: string; revision?: number }[]
    return list.find((item) => item.id === medicineId) as Awaited<
      ReturnType<typeof medicines.archive>
    >[0]
  }
  const archive = async (actionId = randomUUID(), expectedRevision?: number) =>
    (
      await medicines.archive({
        actionId,
        medicineId,
        expectedRevision: expectedRevision ?? (await record()).revision,
      })
    )[0]
  const row = (sql: string, ...values: unknown[]) =>
    db
      .prepare(sql)
      .bind(...values)
      .first<Record<string, unknown>>()
  return {
    db,
    ownerId,
    medicines,
    schedules,
    operationsFor,
    medicineId,
    scheduleId,
    record,
    archive,
    row,
    setNow(value: string) {
      now = new Date(value)
    },
    saveDaily: () =>
      schedules.save({
        id: scheduleId,
        medicineId,
        startDate: '2026-11-02',
        times: [
          { time: '08:00', quantity: 1 },
          { time: '20:00', quantity: 1 },
        ],
      }),
  }
}

export const doses = (snapshot: { today: { doses: { dueAt: string; status: string }[] } }) =>
  snapshot.today.doses.map((d) => [d.dueAt, d.status])
