import { QueryClientProvider, onlineManager, type QueryClient } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Medicine } from '../../src/features/medicines/contract'
import { MedicinePanel } from '../../src/features/medicines/medicine-panel'
import { MedicationsHeader } from '../../src/features/medicines/medications-header'
import { medicineKeys } from '../../src/features/medicines/queries'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'

export const medicine = (n: number): Medicine => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  label: `Medicine ${n}`,
  strength: null,
  unit: 'tablet',
})
export const listOf = (length: number) => Array.from({ length }, (_, i) => medicine(i + 1))
export const count = (n: number) => `${n} ${n === 1 ? 'medication' : 'medications'}`
// Just past `createQueryClient`'s 30s stale time.
export const stale = 31_000
export const refreshFailed = /Couldn’t update medications\. Showing details loaded at \d\d:\d\d\./
export const unavailable =
  "Your medications didn't load just now. Check your connection and try again."

/** Serves the medicine list and schedules snapshot, counting medicine reads. */
export function medicinesApi(initial: Medicine[]) {
  let list = initial
  let reads = 0
  let failures = 0
  let gate: Promise<void> | null = null
  server.use(
    http.get('/api/medicines', async () => {
      reads++
      if (gate) await gate
      if (failures > 0) {
        failures--
        return HttpResponse.json({ error: 'unavailable' }, { status: 503 })
      }
      return HttpResponse.json({ medicines: list })
    }),
    http.get('/api/schedules', () =>
      HttpResponse.json({
        schedules: [],
        records: [],
        today: { date: '2026-11-14', now: '2026-11-14T08:00:00.000Z', doses: [], next: null },
      }),
    ),
  )
  return {
    reads: () => reads,
    serve: (next: Medicine[]) => (list = next),
    failNext: () => failures++,
    /** Holds reads until the returned release runs. */
    hold: () => {
      let release = () => {}
      gate = new Promise((resolve) => (release = resolve))
      return () => {
        gate = null
        release()
      }
    },
  }
}

export const snapshot = {
  schedules: [],
  records: [],
  date: '2026-11-14',
  now: '2026-11-14T08:00:00.000Z',
}

export let client: QueryClient

/** Seeds the session cache with a list confirmed `age` ms ago. */
export function cache(list: Medicine[], age = 0) {
  client.setQueryData(medicineKeys.list(), list, { updatedAt: Date.now() - age })
}

export function renderList() {
  render(
    <QueryClientProvider client={client}>
      <MedicationsHeader />
      <MedicinePanel scheduleMode="list" initialNow="2026-11-14T08:00:00.000Z" />
    </QueryClientProvider>,
  )
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
}

export const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Starts every test from a clean state. */
export function setUpMedicationsClient() {
  beforeEach(() => {
    // Query's stale time follows the faked clock; timers still run so React and MSW settle.
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 })
    client = createQueryClient()
  })

  afterEach(() => {
    client.clear()
    // Query's online state is global; a failed reconnect test must not pause later reads.
    onlineManager.setOnline(true)
  })
}
