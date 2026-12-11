import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import type { DoseOccurrence } from '../src/features/schedules/contract'
import { HistoryDay } from '../src/features/schedules/history-day'
import { scheduleHistoryDay } from '../src/features/schedules/occurrences'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { unscheduledKeys } from '../src/features/unscheduled-doses/queries'
import { server } from './helpers/msw-server'
import { earlierTime, openTakenTimes, pickTakenTime } from './helpers/taken-time'
import {
  setUpUnscheduledDoses,
  now,
  TODAY,
  YESTERDAY,
  magnesium,
  ibuprofen,
  schedule,
  dose,
  morningIbuprofen,
  api,
  client,
  renderToday,
  renderDetail,
  rows,
  pickTime,
} from './helpers/unscheduled-doses'
import { doseFacts } from './helpers/dose-facts'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpUnscheduledDoses()

test('Today lists an Unscheduled dose in Logged by its taken time, marked and never next', async () => {
  api()
  renderToday()
  // Later today's 20:00, then Logged: 08:00 by due time, 09:30 by taken time.
  await waitFor(async () => expect(await rows()).toHaveLength(3))
  const shown = await rows()
  expect(shown[0]).toMatch(/^20:00.*Magnesium/)
  expect(shown[1]).toMatch(/^08:00.*Magnesium/)
  // A dash, not a time, in the time column, and the taken time in the badge (238·A1).
  expect(shown[2]).toMatch(/^09:30 · Not on a schedule · Ibuprofen200 mg1\u00a0tabletTaken 09:30$/)
  const card = screen.getByRole('heading', { name: /^09:30 · Not on a schedule · ?Ibuprofen$/ })
  expect(doseFacts(card.closest('li')!)).toEqual(['200 mg · 1 tablet'])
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
  expect(shown[3]).toMatch(/^23:30 · Not on a schedule · Ibuprofen200 mg½\u00a0tabletTaken 23:30$/)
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
  expect(
    screen.getByRole('heading', { name: /^23:30 · Not on a schedule · ?Ibuprofen$/ }),
  ).toBeVisible()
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

// Regression #593: choosing Not on a schedule must keep the separate Unscheduled dose save.
test('Not on a schedule logs Now without recording the offered scheduled dose', async () => {
  const state = api({ doses: [] })
  const user = renderDetail(magnesium)
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  await user.click(screen.getByRole('button', { name: 'Not on a schedule' }))
  const drawer = screen.getByRole('dialog', { name: 'Magnesium' })
  expect(drawer).toHaveTextContent('Not on a schedule')
  expect(within(drawer).queryByText('Which dose did you take?')).not.toBeInTheDocument()
  await user.click(within(drawer).getByRole('button', { name: 'Save as taken' }))
  expect(await screen.findByText('Magnesium · Taken at 10:00, 1 tablet')).toBeVisible()
  expect(state.writes).toEqual([
    expect.objectContaining({
      medicineId: magnesium.id,
      takenAt: now,
      quantity: 1,
    }),
  ])
})

// Pausing or ending a schedule must not offer its earlier unresolved doses.
test.each(['all logged', 'paused', 'Ended', 'tomorrow'] as const)(
  'Log a dose skips the choice when the schedule is %s',
  async (state) => {
    api({
      schedules: [
        {
          ...schedule,
          times: [{ time: '08:00', quantity: 1 }],
          ...(state === 'paused' ? { pausedAt: '2026-11-14T06:00:00.000Z' } : {}),
          ...(state === 'Ended' ? { stoppedAt: '2026-11-14T06:00:00.000Z' } : {}),
          ...(state === 'tomorrow' ? { startDate: '2026-11-15' } : {}),
        },
      ],
      ...(state === 'all logged' ? {} : { records: [] }),
    })
    const user = renderDetail(magnesium)
    await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
    const drawer = await screen.findByRole('dialog', { name: 'Magnesium' })
    expect(drawer).toHaveTextContent('Not on a schedule')
    expect(within(drawer).queryByText('Which dose did you take?')).not.toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'Save as taken' })).toBeEnabled()
  },
)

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
  // No dose to be within a day of: the cause is unknown (#718).
  expect(within(drawer).getByText('Check the details and save again.')).toBeVisible()
  expect(within(drawer).queryByText(/within a day of the dose/)).not.toBeInTheDocument()
  expect(within(drawer).getByRole('button', { name: 'Save as taken' })).toBeEnabled()
})
