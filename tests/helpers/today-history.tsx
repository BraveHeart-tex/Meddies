import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { afterEach, beforeEach, vi } from 'vitest'
import { Toaster } from '../../src/components/ui/toast'
import type { Medicine } from '../../src/features/medicines/contract'
import { medicineKeys } from '../../src/features/medicines/queries'
import type {
  DailySchedule,
  DoseOccurrence,
  DoseOutcomeRecord,
} from '../../src/features/schedules/contract'
import { HistoryResults } from '../../src/features/schedules/history-results'
import { scheduleKeys } from '../../src/features/schedules/queries'
import { SchedulePanel } from '../../src/features/schedules/schedule-panel'
import { SchedulingClockProvider } from '../../src/features/schedules/scheduling-clock'
import { TodayHeader } from '../../src/features/schedules/today-header'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'
import { formatLongDay } from '../../src/lib/calendar-date'

export let search = new URLSearchParams()

const medicine: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Morning Tablet',
  strength: null,
  unit: 'tablet',
}
export const schedule: DailySchedule = {
  id: '00000000-0000-4000-8000-0000000000a1',
  medicineId: medicine.id,
  startDate: '2026-11-01',
  times: [{ time: '09:00', quantity: 1 }],
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  confirmedAt: '2026-10-31T09:00:00.000Z',
}
// Fri 6 Nov, 09:05 in Istanbul (UTC+3); each day's dose is due at 09:00.
export const today = '2026-11-06'
export const now = '2026-11-06T06:05:00.000Z'
export const dueOn = (date: string) => new Date(`${date}T09:00:00+03:00`).toISOString()
export const takenRecord = (date: string, revision = 0): DoseOutcomeRecord => ({
  scheduleId: schedule.id,
  dueAt: dueOn(date),
  outcome: 'Taken',
  takenAt: dueOn(date),
  quantity: 1,
  revision,
})

type Reply = (body: Record<string, unknown>, record: DoseOutcomeRecord) => Promise<Response | null>
/**
 * One stored record per dose across all dates. A write stores its record, then `reply` may
 * answer instead of the stored record (null keeps the normal answer).
 */
export function api({
  records = [] as DoseOutcomeRecord[],
  reply = (async () => null) as Reply,
  store = true,
} = {}) {
  const state = {
    records,
    reads: { today: 0, history: [] as string[] },
    writes: [] as Record<string, unknown>[],
    store,
  }
  const dose = (date: string): DoseOccurrence => {
    const record = state.records.find((item) => item.dueAt === dueOn(date))
    const base = {
      id: `${schedule.id}:${dueOn(date)}`,
      scheduleId: schedule.id,
      medicineId: medicine.id,
      dueAt: dueOn(date),
      quantity: 1,
    }
    return (
      record ? { ...base, status: record.outcome, record } : { ...base, status: 'Not logged' }
    ) as DoseOccurrence
  }
  const write = async (request: Request, method: 'PUT' | 'PATCH') => {
    const body = (await request.json()) as Record<string, unknown>
    state.writes.push(body)
    const record = {
      scheduleId: body.scheduleId,
      dueAt: body.dueAt,
      outcome: body.outcome,
      ...(body.outcome === 'Taken'
        ? { takenAt: body.takenAt, quantity: body.quantity }
        : { recordedAt: now }),
      revision: method === 'PATCH' ? Number(body.expectedRevision) + 1 : 0,
      ...(method === 'PATCH' ? { actionId: body.actionId } : {}),
    } as DoseOutcomeRecord
    if (state.store)
      state.records = [...state.records.filter((item) => item.dueAt !== record.dueAt), record]
    return (await reply(body, record)) ?? HttpResponse.json({ record })
  }
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
    http.get('/api/schedules', () => {
      state.reads.today++
      return HttpResponse.json({
        schedules: [schedule],
        records: state.records.filter((item) => item.dueAt === dueOn(today)),
        today: { now, date: today },
      })
    }),
    http.get('/api/schedules/history', ({ request }) => {
      const date = new URL(request.url).searchParams.get('date')!
      state.reads.history.push(date)
      return HttpResponse.json({ doses: [dose(date)] })
    }),
    http.put('/api/schedules', ({ request }) => write(request, 'PUT')),
    http.patch('/api/schedules', ({ request }) => write(request, 'PATCH')),
  )
  return { state, dose }
}

export function deferred() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => (release = resolve))
  return { promise, release }
}

export let client: QueryClient

type View = 'today' | 'history' | 'medications'
/** One session: the Toast host stays while Today, History and Medications swap like routes. */
export function session(
  seed: {
    history?: Record<string, DoseOccurrence[]>
    today?: boolean
    view?: View
    /** The History date in the URL. */
    date?: string
  } = {},
) {
  search = new URLSearchParams(`date=${seed.date ?? today}`)
  for (const [date, doses] of Object.entries(seed.history ?? {}))
    client.setQueryData(scheduleKeys.history(date), doses)
  // Today's snapshot as its server prefetch left it, with the stored records due today.
  if (seed.today)
    client.setQueryData(scheduleKeys.snapshot(), {
      schedules: [schedule],
      records: Object.values(seed.history ?? {})
        .flat()
        .flatMap((dose) => ('record' in dose && dose.dueAt === dueOn(today) ? [dose.record] : [])),
      now,
      date: today,
    })
  let go!: (view: View) => void
  function App() {
    const [{ view }, setView] = useState<{ view: View }>({ view: seed.view ?? 'today' })
    // A fresh object re-renders even for the same view, so a new URL date is read.
    go = (next) => setView({ view: next })
    return (
      <QueryClientProvider client={client}>
        <Toaster>
          {view === 'today' ? (
            <>
              <TodayHeader initialNow={now} />
              <SchedulePanel mode="today" initialNow={now} />
            </>
          ) : view === 'history' ? (
            <SchedulingClockProvider serverNow={now}>
              <HistoryResults today={today} />
            </SchedulingClockProvider>
          ) : (
            <p>Medications</p>
          )}
        </Toaster>
      </QueryClientProvider>
    )
  }
  render(<App />)
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
  return {
    user,
    open: (view: View, date = today) =>
      act(() => {
        search = new URLSearchParams(`date=${date}`)
        go(view)
      }),
  }
}

// The open drawer hides the page from the accessibility tree.
export const todayRow = async () =>
  within(await screen.findByRole('list', { name: "Today's doses", hidden: true })).getByRole(
    'listitem',
    { hidden: true },
  )
export const historyRow = async (date: string) =>
  within(
    await screen.findByRole('list', {
      name: `Doses for ${formatLongDay(date, today)}`,
      hidden: true,
    }),
  ).getByRole('listitem', { hidden: true })

export async function correctToSkipped(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /^Review dose for Morning Tablet/ }))
  await user.click(await screen.findByRole('button', { name: /^I skipped it instead, / }))
  await user.click(screen.getByRole('button', { name: 'I skipped it' }))
  await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
}

/** Starts every test from a clean state. */
export function setUpTodayHistory() {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 })
    client = createQueryClient()
    client.setQueryData(medicineKeys.list(), [medicine], { updatedAt: Date.now() })
    search = new URLSearchParams()
  })
  afterEach(() => {
    client.clear()
  })
}
