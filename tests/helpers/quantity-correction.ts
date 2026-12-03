import { randomUUID } from 'node:crypto'
import { createWorker } from '../../worker/index'
import { parseTypeCorrectionReview } from '../../src/features/medicines/type-correction-contract'
import { runtime, secret } from './medicine-storage-runtime'

// Shared setup for the quantity correction suites.
export const date = '2026-11-05'
export const dueAt = date + 'T06:00:00.000Z'
export const earlier = date + 'T05:00:00.000Z'

export async function fixture(startingCount?: number, target = 'capsule', source = 'tablet') {
  let now = new Date('2026-11-05T04:00:00.000Z')
  const handler = createWorker(() => now)
  const db = await runtime.getD1Database('DB')
  const ownerId = 'google:' + randomUUID()
  const medicineId = randomUUID()
  const scheduleId = randomUUID()
  const request = async (path: string, command: object, owner = ownerId, database = db) => {
    const response = await handler.fetch(
      new Request('http://worker/' + path, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
        body: JSON.stringify({ ...command, ownerId: owner }),
      }),
      { DB: database, MEDICINES_WORKER_SECRET: secret },
    )
    const body = await response.json()
    if (!response.ok) throw Object.assign(new Error(body.error), { status: response.status })
    return body
  }
  const medicines = (command: { operation: string; [key: string]: unknown }, owner?: string) =>
    request(
      ['reviewTypeCorrection', 'correctType'].includes(command.operation)
        ? 'medicine-type-correction'
        : 'medicines',
      command,
      owner,
    )
  const schedules = (command: object) => request('schedules', command)
  await medicines({
    operation: 'save',
    medicine: {
      id: medicineId,
      label: 'Example',
      strength: '200 mg',
      unit: source,
      startingCount,
    },
  })
  const schedule = {
    id: scheduleId,
    medicineId,
    startDate: date,
    times: [{ time: '09:00', quantity: 0.5 }],
  }
  const saveSchedule = () => schedules({ operation: 'save', schedule })
  await saveSchedule()
  now = new Date(date + 'T12:00:00.000Z')
  const preflight = async () =>
    parseTypeCorrectionReview(
      (
        await medicines({
          operation: 'reviewTypeCorrection',
          review: { medicineId, unit: target },
        })
      ).review,
    )
  const read = () => schedules({ operation: 'listOutcomes', date })
  const list = async () => (await medicines({ operation: 'list' })).medicines[0]
  return {
    db,
    ownerId,
    medicineId,
    scheduleId,
    medicines,
    schedules,
    saveSchedule,
    target,
    preflight,
    read,
    list,
    request,
    setNow: (instant: string) => {
      now = new Date(instant)
    },
  }
}

type Fixture = Awaited<ReturnType<typeof fixture>>
export async function reviewedCorrection(f: Fixture, stockCount: number | null = null) {
  const review = await f.preflight()
  return {
    medicineId: f.medicineId,
    unit: f.target,
    actionId: randomUUID(),
    expectedRevision: review.revision,
    reviewVersion: review.reviewVersion,
    repairs: review.conflicts.map(({ key }: { key: string }) => ({ key, quantity: 2 })),
    stockCount,
  }
}
