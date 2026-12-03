import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Toaster } from '../src/components/ui/toast'
import type { Medicine } from '../src/features/medicines/contract'
import { MedicinePanel } from '../src/features/medicines/medicine-panel'
import type {
  DailySchedule,
  DoseOccurrence,
  DoseOutcomeRecord,
} from '../src/features/schedules/contract'
import { HistoryDay } from '../src/features/schedules/history-day'
import { scheduleHistoryDay, scheduleToday } from '../src/features/schedules/occurrences'
import { SchedulePanel } from '../src/features/schedules/schedule-panel'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import type { UnscheduledDose } from '../src/features/unscheduled-doses/contract'
import { unscheduledKeys } from '../src/features/unscheduled-doses/queries'
import { istanbulDate } from '../src/lib/calendar-date'
import { createQueryClient } from '../src/lib/session-query-client'
import { server } from './helpers/msw-server'
import { earlierTime, openTakenTimes, pickTakenTime } from './helpers/taken-time'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

// 10:00 on Saturday 14 November in Istanbul.
const now = '2026-11-14T07:00:00.000Z'
const TODAY = '2026-11-14'
const YESTERDAY = '2026-11-13'
const magnesium: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Magnesium',
  strength: null,
  unit: 'tablet',
}
const ibuprofen: Medicine = {
  id: '00000000-0000-4000-8000-000000000002',
  label: 'Ibuprofen',
  strength: '200 mg',
  unit: 'tablet',
}
const schedule: DailySchedule = {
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
const dose = (n: number, takenAt: string, quantity = 1): UnscheduledDose => ({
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
const morningIbuprofen = dose(1, '2026-11-14T06:30:00.000Z')

type Reply = 'ok' | 'lost' | 'reject'

/**
 * A fake server keeping each Unscheduled dose's latest revision. An action ID it has seen
 * returns the saved dose, as the Worker does. `replies` answers each write in turn; 'lost'
 * stores the write and loses the response.
 */
function api({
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

let client: QueryClient
beforeEach(() => {
  client = createQueryClient()
})
afterEach(() => client.clear())

function renderToday() {
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <SchedulePanel mode="today" initialNow={now} />
      </Toaster>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

function renderDetail(medicine = ibuprofen) {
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
const rows = async () =>
  within(await screen.findByRole('list', { name: "Today's doses", hidden: true }))
    .getAllByRole('listitem', { hidden: true })
    .map((row) => row.textContent ?? '')

async function pickTime(user: ReturnType<typeof userEvent.setup>, time: string) {
  for (const [part, value] of [
    ['hour', time.slice(0, 2)],
    ['minute', time.slice(3)],
  ] as const) {
    await user.click(screen.getByRole('combobox', { name: `Taken time in Istanbul ${part}` }))
    await user.click(await screen.findByRole('option', { name: value }))
  }
}

test('Today lists an Unscheduled dose in Logged by its taken time, marked and never next', async () => {
  api()
  renderToday()
  // Later today's 20:00, then Logged: 08:00 by due time, 09:30 by taken time.
  await waitFor(async () => expect(await rows()).toHaveLength(3))
  const shown = await rows()
  expect(shown[0]).toMatch(/^20:00.*Magnesium/)
  expect(shown[1]).toMatch(/^08:00.*Magnesium/)
  expect(shown[2]).toMatch(/^09:30.*Ibuprofen.*200 mg · 1\u00a0tablet · Not on a schedule.*Taken/)
  expect(screen.getByRole('heading', { name: 'Logged · 2' })).toBeVisible()
  expect(
    screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot=card]'),
  ).toHaveTextContent('Magnesium')
})

test('a Today with only Unscheduled doses lists them instead of its empty state', async () => {
  api({
    schedules: [],
    records: [],
    doses: [morningIbuprofen, dose(2, '2026-11-14T04:15:00.000Z', 2)],
  })
  renderToday()
  expect(await screen.findByRole('heading', { name: 'Logged · 2' })).toBeVisible()
  expect((await rows())[0]).toMatch(/^07:15.*2\u00a0tablets/)
  expect(screen.queryByText('No scheduled doses')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Up next' })).not.toBeInTheDocument()
})

test('History shows Unscheduled doses in time order and counts scheduled doses only', () => {
  const doses = scheduleHistoryDay([schedule], YESTERDAY, new Date(now), [])
  client.setQueryData(unscheduledKeys.day(YESTERDAY), [
    dose(3, '2026-11-13T20:30:00.000Z', 0.5),
    dose(4, '2026-11-13T12:10:00.000Z'),
    // Taken today, so it belongs to today's History date.
    morningIbuprofen,
  ])
  render(
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow={now}>
        <HistoryDay
          date={YESTERDAY}
          today={TODAY}
          result={{
            status: 'loaded',
            doses: doses as DoseOccurrence[],
            medicines: [magnesium, ibuprofen],
          }}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  const shown = within(screen.getByRole('list', { name: /^Doses for/ }))
    .getAllByRole('listitem')
    .map((row) => row.textContent ?? '')
  expect(shown).toHaveLength(4)
  expect(shown.map((row) => row.slice(0, 5))).toEqual(['08:00', '15:10', '20:00', '23:30'])
  expect(shown[3]).toMatch(/Ibuprofen.*½\u00a0tablet · Not on a schedule/)
  expect(screen.getByText('0 of 2 scheduled doses logged')).toBeVisible()
})

// Catches '0 of 0 scheduled doses logged' on a day with nothing scheduled (#282).
test('a History day with only Unscheduled doses shows no logged count', () => {
  client.setQueryData(unscheduledKeys.day(YESTERDAY), [dose(3, '2026-11-13T20:30:00.000Z')])
  render(
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow={now}>
        <HistoryDay
          date={YESTERDAY}
          today={TODAY}
          result={{ status: 'loaded', doses: [], medicines: [magnesium, ibuprofen] }}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  expect(screen.getByText(/Not on a schedule/)).toBeVisible()
  expect(screen.queryByText(/ of \d+ scheduled doses logged$/)).not.toBeInTheDocument()
})

test('Log a dose sits under the schedule with or without one and lists no past doses', async () => {
  api()
  const user = renderDetail()
  expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Log a dose' })).toBeVisible()
  expect(screen.queryByText(/Not on a schedule/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Log a dose' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  expect(drawer).toHaveTextContent('Not on a schedule')
  await openTakenTimes(user, drawer)
  expect(within(drawer).getByRole('button', { name: 'Now · 10:00' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(within(drawer).queryByRole('button', { name: /^At / })).not.toBeInTheDocument()
  expect(within(drawer).getByLabelText(/^Amount/)).toHaveValue('1')
})

test('Log a dose shows field errors, then saves another minute yesterday and names the day', async () => {
  const state = api()
  const user = renderDetail()
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  await screen.findByRole('dialog', { name: 'Ibuprofen' })
  await pickTakenTime(user, earlierTime)
  const days = within(screen.getByRole('group', { name: 'Day' })).getAllByRole('button')
  expect(days.map((day) => [day.textContent, day.getAttribute('aria-label')])).toEqual([
    ['Fri 13 Nov', 'Friday, 13 November'],
    ['Sat 14 Nov', 'Saturday, 14 November'],
  ])
  // Earlier starts on today.
  expect(days[1]).toHaveAttribute('aria-pressed', 'true')
  await pickTime(user, '11:00')
  await user.click(screen.getByRole('button', { name: 'Taken at 11:00 today' }))
  await user.click(screen.getByRole('button', { name: 'Save as taken' }))
  // An error in the closed Taken at row opens it.
  expect(await screen.findByText('Choose a time that has passed.')).toBeVisible()
  expect(screen.getByRole('combobox', { name: /hour$/ })).toHaveFocus()
  expect(state.writes).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Friday, 13 November' }))
  await pickTime(user, '23:30')
  await user.click(screen.getByLabelText('Fewer: Amount'))
  await user.click(screen.getByRole('button', { name: 'Save as taken' }))
  expect(
    await screen.findByText('Ibuprofen · Taken at 23:30 on Fri 13 Nov, ½ tablet'),
  ).toBeVisible()
  expect(state.writes[0]).toMatchObject({
    medicineId: ibuprofen.id,
    takenAt: '2026-11-13T20:30:00.000Z',
    quantity: 0.5,
  })
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Ibuprofen' })).not.toBeInTheDocument(),
  )
})

// Regression: a quick time needing a scheduled dose, or saving the current minute.
test('Log a dose saves a quick time', async () => {
  const state = api({ doses: [] })
  const user = renderDetail()
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  await pickTakenTime(user, '10 min ago', drawer)
  await user.click(within(drawer).getByRole('button', { name: 'Save as taken' }))
  expect(await screen.findByText('Ibuprofen · Taken at 09:50, 1 tablet')).toBeVisible()
  expect(state.writes[0]).toMatchObject({ takenAt: '2026-11-14T06:50:00.000Z', quantity: 1 })
})

test('a lost response keeps the details and retries the same attempt, so one dose is saved', async () => {
  const state = api({ doses: [], replies: ['lost', 'ok'] })
  const user = renderDetail()
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  expect(await within(drawer).findByText('That might not have saved.')).toBeVisible()
  expect(drawer).toHaveTextContent('Might not have saved')
  await user.click(within(drawer).getByRole('button', { name: 'Try saving as taken again' }))
  expect(await screen.findByText('Ibuprofen · Taken at 10:00, 1 tablet')).toBeVisible()
  expect(state.writes).toHaveLength(2)
  expect(state.writes[1]).toEqual(state.writes[0])
  expect(state.doses).toHaveLength(1)
})

// Regression (#47): the Stock row kept the count from before the save.
test('a confirmed log shows the new Stock count on Medication detail', async () => {
  const state = api({ doses: [] })
  server.use(
    http.get('/api/medicines', () =>
      HttpResponse.json({
        medicines: [
          magnesium,
          {
            ...ibuprofen,
            stock: { tracked: true, count: 24 - state.doses.length },
            revision: 1,
            lastActionId: null,
            currentStrengthRevisionId: ibuprofen.id,
            strengthRevisions: [
              { ...ibuprofen, effectiveAt: '0001-01-01T00:00:00.000Z', previousValues: [] },
            ],
            everHadSchedule: true,
            everHadDose: false,
            latestTakenAt: null,
            archivedAt: null,
          },
        ],
      }),
    ),
  )
  const user = renderDetail()
  expect(await screen.findByText('24 tablets left')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Log a dose' }))
  await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
  expect(await screen.findByText('Ibuprofen · Taken at 10:00, 1 tablet')).toBeVisible()
  expect(await screen.findByText('23 tablets left', {}, { timeout: 3000 })).toBeInTheDocument()
})

test('a rejected save shows Not saved and keeps the drawer open', async () => {
  api({ replies: ['reject'] })
  const user = renderDetail()
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  expect(await within(drawer).findByText('Not saved.')).toBeVisible()
  expect(within(drawer).getByRole('button', { name: 'Save as taken' })).toBeEnabled()
})

test('changing an Unscheduled dose from Today saves the new intake and says so', async () => {
  const state = api()
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: 'Review dose for Ibuprofen taken at 09:30, not on a schedule',
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  expect(drawer).toHaveTextContent(/Not on a schedule · today.*Taken 09:30/)
  expect(within(drawer).getByRole('button', { name: 'Taken at 09:30 today' })).toBeVisible()
  await pickTakenTime(user, earlierTime, drawer)
  // A change starts on its saved day; the other choice is yesterday.
  expect(within(drawer).getByRole('button', { name: 'Saturday, 14 November' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(within(drawer).getByRole('button', { name: 'Friday, 13 November' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await pickTime(user, '09:15')
  await user.click(within(drawer).getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText('Ibuprofen · Taken at 09:15, 1 tablet')).toBeVisible()
  expect(state.writes[0]).toMatchObject({
    doseId: morningIbuprofen.id,
    expectedRevision: 0,
    removed: false,
    takenAt: '2026-11-14T06:15:00.000Z',
    quantity: 1,
  })
  await waitFor(async () => expect((await rows())[2]).toMatch(/^09:15.*Ibuprofen/))
})

// Regression: the closed Taken at row hid why an older Unscheduled dose can't be changed.
test("changing an Unscheduled dose from before yesterday opens Taken at and says it can't", async () => {
  const state = api()
  const date = '2026-11-11'
  client.setQueryData(unscheduledKeys.day(date), [dose(5, '2026-11-11T06:30:00.000Z')])
  render(
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow={now}>
        <HistoryDay
          date={date}
          today={TODAY}
          result={{ status: 'loaded', doses: [], medicines: [magnesium, ibuprofen] }}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Review dose for Ibuprofen/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  const row = within(drawer).getByRole('button', { name: 'Taken at 09:30 on Wed 11 Nov' })
  expect(row).toHaveAttribute('aria-expanded', 'false')
  await user.click(within(drawer).getByRole('button', { name: 'Save changes' }))
  expect(await within(drawer).findByText('Choose today or yesterday.')).toBeVisible()
  expect(row).toHaveAttribute('aria-expanded', 'true')
  expect(within(drawer).getByRole('button', { name: 'Remove dose' })).toBeEnabled()
  expect(state.writes).toHaveLength(0)
})

// Catches an amount-only change reading as a change of time (#283 F16).
test('changing only the amount of an Unscheduled dose names the new amount', async () => {
  api()
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: 'Review dose for Ibuprofen taken at 09:30, not on a schedule',
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  const amount = within(drawer).getByLabelText(/^Amount/)
  await user.clear(amount)
  await user.type(amount, '2')
  await user.click(within(drawer).getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText('Ibuprofen 09:30 · now 2 tablets')).toBeVisible()
})

test('Remove dose asks first, then the dose leaves Today with its Toast', async () => {
  const state = api()
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: 'Review dose for Ibuprofen taken at 09:30, not on a schedule',
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  await user.click(within(drawer).getByRole('button', { name: 'Remove dose' }))
  expect(drawer).toHaveTextContent('Remove this dose?1 tablet at 09:30 leaves Today and History.')
  await user.click(within(drawer).getByRole('button', { name: 'Keep dose' }))
  expect(within(drawer).getByRole('button', { name: 'Save changes' })).toBeVisible()
  expect(state.writes).toHaveLength(0)
  await user.click(within(drawer).getByRole('button', { name: 'Remove dose' }))
  await user.click(within(drawer).getByRole('button', { name: 'Remove dose' }))
  expect(await screen.findByText('Ibuprofen 09:30 · dose removed')).toBeVisible()
  expect(state.writes[0]).toEqual(
    expect.objectContaining({ doseId: morningIbuprofen.id, expectedRevision: 0, removed: true }),
  )
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: /^Review dose for Ibuprofen/ }),
    ).not.toBeInTheDocument(),
  )
  expect(screen.getByRole('heading', { name: 'Logged · 1' })).toBeVisible()
  // The row and its drawer are gone, so focus lands on Today's heading.
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Your doses' })).toHaveFocus())
})
