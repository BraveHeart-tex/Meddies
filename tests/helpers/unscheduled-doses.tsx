import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach } from 'vitest'
import { Toaster } from '../../src/components/ui/toast'
import type { Medicine } from '../../src/features/medicines/contract'
import { MedicinePanel } from '../../src/features/medicines/medicine-panel'
import type { DailySchedule, DoseOutcomeRecord } from '../../src/features/schedules/contract'
import { scheduleToday } from '../../src/features/schedules/occurrences'
import { SchedulePanel } from '../../src/features/schedules/schedule-panel'
import type { UnscheduledDose } from '../../src/features/unscheduled-doses/contract'
import { istanbulDate } from '../../src/lib/calendar-date'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'

// 10:00 on Saturday 14 November in Istanbul.
export const now = '2026-11-14T07:00:00.000Z'
export const TODAY = '2026-11-14'
export const YESTERDAY = '2026-11-13'
export const magnesium: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Magnesium',
  strength: null,
  unit: 'tablet',
}
export const ibuprofen: Medicine = {
  id: '00000000-0000-4000-8000-000000000002',
  label: 'Ibuprofen',
  strength: '200 mg',
  unit: 'tablet',
}
export const schedule: DailySchedule = {
  id: '00000000-0000-4000-8000-0000000000a1',
  medicineId: magnesium.id,
  startDate: '2026-11-01',
  times: [
    { time: '08:00', quantity: 1 },
    { time: '20:00', quantity: 1 },
  ],
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  confirmedAt: '2026-10-31T09:00:00.000Z',
}
// 08:00 taken at 08:05.
const morning: DoseOutcomeRecord = {
  outcome: 'Taken',
  scheduleId: schedule.id,
  dueAt: '2026-11-14T05:00:00.000Z',
  takenAt: '2026-11-14T05:05:00.000Z',
  quantity: 1,
  revision: 0,
}
export const dose = (n: number, takenAt: string, quantity = 1): UnscheduledDose => ({
  id: `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`,
  actionId: `88888888-8888-4888-8888-${String(n).padStart(12, '0')}`,
  medicineId: ibuprofen.id,
  takenAt,
  quantity,
  outcome: 'Taken',
  revision: 0,
  removed: false,
})
// 09:30 today.
export const morningIbuprofen = dose(1, '2026-11-14T06:30:00.000Z')

type Reply = 'ok' | 'lost' | 'reject'

/**
 * A fake server keeping each Unscheduled dose's latest revision. An action ID it has seen
 * returns the saved dose, as the Worker does. `replies` answers each write in turn; 'lost'
 * stores the write and loses the response.
 */
export function api({
  // Starts today, so no unresolved dose from yesterday joins Today's To log (#275).
  schedules = [{ ...schedule, startDate: '2026-11-14' }],
  records = [morning],
  doses = [morningIbuprofen],
  replies = [] as Reply[],
} = {}) {
  const state = { doses: [...doses], writes: [] as Record<string, unknown>[] }
  const day = (date: string) =>
    state.doses.filter((item) => !item.removed && istanbulDate(new Date(item.takenAt)) === date)
  const write = (body: Record<string, unknown>) => {
    state.writes.push(body)
    const reply = replies.shift() ?? 'ok'
    if (reply === 'reject') return HttpResponse.json({ error: 'validation' }, { status: 400 })
    let saved = state.doses.find((item) => item.actionId === body.actionId)
    if (!saved) {
      const current = state.doses.find((item) => item.id === body.doseId)
      saved = current
        ? {
            ...current,
            actionId: String(body.actionId),
            revision: current.revision + 1,
            removed: Boolean(body.removed),
            ...(body.removed
              ? {}
              : { takenAt: String(body.takenAt), quantity: Number(body.quantity) }),
          }
        : {
            id: String(body.actionId),
            actionId: String(body.actionId),
            medicineId: String(body.medicineId),
            takenAt: String(body.takenAt),
            quantity: Number(body.quantity),
            outcome: 'Taken',
            revision: 0,
            removed: false,
          }
      state.doses = [...state.doses.filter((item) => item.id !== saved!.id), saved]
    }
    return reply === 'lost' ? HttpResponse.error() : HttpResponse.json({ dose: saved })
  }
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [magnesium, ibuprofen] })),
    http.get('/api/schedules', () =>
      HttpResponse.json({
        schedules,
        records,
        unscheduledDoses: day(TODAY),
        today: scheduleToday(schedules, new Date(now), records),
      }),
    ),
    http.post('/api/schedules/unscheduled', async ({ request }) =>
      write((await request.json()) as Record<string, unknown>),
    ),
    http.patch('/api/schedules/unscheduled', async ({ request }) =>
      write((await request.json()) as Record<string, unknown>),
    ),
  )
  return state
}

export let client: QueryClient

export function renderToday() {
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <SchedulePanel mode="today" initialNow={now} />
      </Toaster>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

export function renderDetail(medicine = ibuprofen) {
  window.history.replaceState(null, '', `/medications?medicine=${medicine.id}`)
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <MedicinePanel scheduleMode="detail" detailMedicineId={medicine.id} initialNow={now} />
      </Toaster>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

// The open drawer hides the page from the accessibility tree.
export const rows = async () =>
  within(await screen.findByRole('list', { name: "Today's doses", hidden: true }))
    .getAllByRole('listitem', { hidden: true })
    .map((row) => row.textContent ?? '')

export async function pickTime(user: ReturnType<typeof userEvent.setup>, time: string) {
  for (const [part, value] of [
    ['hour', time.slice(0, 2)],
    ['minute', time.slice(3)],
  ] as const) {
    await user.click(screen.getByRole('combobox', { name: `Taken time in Istanbul ${part}` }))
    await user.click(await screen.findByRole('option', { name: value }))
  }
}

/** Starts every test from a clean state. */
export function setUpUnscheduledDoses() {
  beforeEach(() => {
    client = createQueryClient()
  })
  afterEach(() => client.clear())
}
