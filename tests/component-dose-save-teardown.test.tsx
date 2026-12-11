import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { doseSaveKey, doseSaves, isUnconfirmed } from '@/features/schedules/dose-saves'
import { createQueryClient } from '@/lib/session-query-client'
import { teardownComponent } from './helpers/component-setup'
import { server } from './helpers/msw-server'

const dose = {
  id: 'scheduled-dose-for-teardown',
  scheduleId: '00000000-0000-4000-8000-000000000001',
  medicineId: 'medicine',
  dueAt: '2026-11-14T06:00:00.000Z',
} as DoseOccurrence

function submitDose() {
  const client = createQueryClient()
  const saves = doseSaves(client)
  const key = doseSaveKey(dose)
  const submission = saves.submit(key, {
    dose,
    command: { outcome: 'Skipped' },
    correction: null,
    medicine: { label: 'Tablet', unit: 'tablet' },
    today: () => '2026-11-14',
    now: () => new Date(),
  })
  return { client, saves, key, submission }
}

test('component teardown names the dose with a pending save and isolates the next test', async () => {
  const started = Promise.withResolvers<void>()
  const response = Promise.withResolvers<Response>()
  server.use(
    http.put('/api/schedules', () => {
      started.resolve()
      return response.promise
    }),
  )
  const { saves, key, submission } = submitDose()
  await started.promise
  try {
    expect(() => teardownComponent()).toThrow(/save.*scheduled-dose-for-teardown/i)
    expect(saves.get(key)).toBeUndefined()
    expect(() => teardownComponent()).not.toThrow()
  } finally {
    response.resolve(new HttpResponse(null, { status: 500 }))
    await submission
  }
  expect(saves.get(key)).toBeUndefined()
})

test('component teardown names the dose with a pending Unconfirmed save check and cancels it', async () => {
  const started = Promise.withResolvers<AbortSignal>()
  const response = Promise.withResolvers<Response>()
  let reads = 0
  server.use(
    http.put('/api/schedules', () => new HttpResponse(null, { status: 500 })),
    http.get('/api/schedules', ({ request }) => {
      if (++reads === 1) {
        return HttpResponse.json({
          schedules: [],
          records: [],
          today: { now: dose.dueAt, date: '2026-11-14' },
        })
      }
      started.resolve(request.signal)
      return response.promise
    }),
  )
  const { saves, key, submission } = submitDose()
  await submission
  expect(isUnconfirmed(saves.get(key))).toBe(true)

  window.dispatchEvent(new Event('online'))
  const signal = await started.promise
  try {
    expect(() => teardownComponent()).toThrow(/save check.*scheduled-dose-for-teardown/i)
    expect(signal.aborted).toBe(true)
    expect(saves.get(key)).toBeUndefined()
    expect(() => teardownComponent()).not.toThrow()
  } finally {
    response.resolve(new HttpResponse(null, { status: 500 }))
  }
})
