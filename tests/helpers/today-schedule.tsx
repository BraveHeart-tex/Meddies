import { QueryClientProvider, onlineManager, type QueryClient } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, vi } from 'vitest'
import { Toaster } from '../../src/components/ui/toast'
import type { Medicine } from '../../src/features/medicines/contract'
import { medicineKeys } from '../../src/features/medicines/queries'
import type { DailySchedule, DoseOutcomeRecord } from '../../src/features/schedules/contract'
import { scheduleToday } from '../../src/features/schedules/occurrences'
import { SchedulePanel } from '../../src/features/schedules/schedule-panel'
import { TodayHeader } from '../../src/features/schedules/today-header'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'

export const medicine: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Morning Tablet',
  strength: null,
  unit: 'tablet',
}
export const scheduleFor = (time: string): DailySchedule => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  medicineId: medicine.id,
  startDate: '2026-11-14',
  times: [{ time, quantity: 1 }],
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  confirmedAt: '2026-10-31T09:00:00.000Z',
})
// 08:55 in Istanbul (UTC+3); the dose is due at 09:00.
export const initialNow = '2026-11-14T05:55:00.000Z'
export const doses = () => screen.findByRole('list', { name: "Today's doses" })

/** Serves the schedules snapshot at the server scheduling time `now`, counting reads. */
export function schedulesApi(now: string, schedules = [scheduleFor('09:00')]) {
  let serverNow = now
  let records: DoseOutcomeRecord[] = []
  let reads = 0
  let failures = 0
  let gate: Promise<void> | null = null
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
    http.get('/api/schedules', async () => {
      reads++
      // The read sees the records stored when it arrived, however late it answers.
      const seen = records
      if (gate) await gate
      if (failures > 0) {
        failures--
        return HttpResponse.json({ error: 'unavailable' }, { status: 503 })
      }
      return HttpResponse.json({
        schedules,
        records: seen,
        today: scheduleToday(schedules, new Date(serverNow), seen),
      })
    }),
    http.put('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as { scheduleId: string; dueAt: string }
      const record: DoseOutcomeRecord = {
        outcome: 'Skipped',
        scheduleId: body.scheduleId,
        dueAt: body.dueAt,
        recordedAt: serverNow,
      }
      records = [record]
      return HttpResponse.json({ record })
    }),
  )
  return {
    reads: () => reads,
    /** Moves the server scheduling clock. */
    at: (next: string) => (serverNow = next),
    failNext: () => failures++,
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

export let client: QueryClient

/** Today's client parts as the page composes them: the shell header and the doses section. */
function Today({ now = initialNow }: { now?: string }) {
  return (
    <>
      <TodayHeader initialNow={now} />
      <SchedulePanel mode="today" initialNow={now} />
    </>
  )
}

export function renderToday(now = initialNow) {
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <Today now={now} />
      </Toaster>
    </QueryClientProvider>,
  )
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
}

export const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Starts every test from a clean state. */
export function setUpTodayClient() {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 })
    client = createQueryClient()
    client.setQueryData(medicineKeys.list(), [medicine], { updatedAt: Date.now() })
  })
  afterEach(() => {
    client.clear()
    onlineManager.setOnline(true)
  })
}
