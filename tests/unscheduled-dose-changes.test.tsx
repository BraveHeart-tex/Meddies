import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { HistoryDay } from '../src/features/schedules/history-day'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { unscheduledKeys } from '../src/features/unscheduled-doses/queries'
import { earlierTime, pickTakenTime } from './helpers/taken-time'
import {
  setUpUnscheduledDoses,
  now,
  TODAY,
  magnesium,
  ibuprofen,
  dose,
  morningIbuprofen,
  api,
  client,
  renderToday,
  rows,
  pickTime,
} from './helpers/unscheduled-doses'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpUnscheduledDoses()

test('changing an Unscheduled dose from Today saves the new intake and says so', async () => {
  const state = api()
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: 'Review dose for Ibuprofen taken at 09:30, not on a schedule',
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  expect(drawer).toHaveTextContent(/Not on a schedule, today.*Taken 09:30/)
  expect(
    within(drawer).getByRole('button', { name: 'Taken at 09:30 today, 30 min ago' }),
  ).toBeVisible()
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
  expect(await screen.findByText('Ibuprofen: Taken at 09:15, 1 tablet')).toBeVisible()
  expect(state.writes[0]).toMatchObject({
    doseId: morningIbuprofen.id,
    expectedRevision: 0,
    removed: false,
    takenAt: '2026-11-14T06:15:00.000Z',
    quantity: 1,
  })
  await waitFor(async () => expect((await rows())[2]).toMatch(/^09:15.*Ibuprofen/))
})

// Catches an Unscheduled review without how long ago it was taken, a footer before any change,
// or Remove dose leaving its last place.
test('an Unscheduled review says how long ago, and shows Save changes only after a change', async () => {
  api()
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: 'Review dose for Ibuprofen taken at 09:30, not on a schedule',
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  const row = await within(drawer).findByRole('button', { name: /^Taken at\b/ })
  expect(row).toHaveTextContent('Taken at09:30 today30 min ago')
  expect(drawer.querySelector('[data-slot="drawer-footer"]')).toBeNull()
  expect(within(drawer).queryByRole('button', { name: 'Save changes' })).toBeNull()
  const remove = within(drawer).getByRole('button', { name: 'Remove dose' })
  // Last in the drawer, after the form.
  expect(remove.parentElement?.nextElementSibling).toBeNull()
  expect(row.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await pickTakenTime(user, '1 hour ago', drawer)
  expect(row).toHaveTextContent('Taken at09:00 today1 h ago')
  expect(within(drawer).getByRole('button', { name: 'Save changes' })).toBeEnabled()
  await pickTakenTime(user, earlierTime, drawer)
  await pickTime(user, '09:30')
  expect(within(drawer).queryByRole('button', { name: 'Save changes' })).toBeNull()
})

// 715·A15: catches a changed Unscheduled dose losing its saved amount, offering Remove dose beside
// an unsaved change, or a dismissal dropping the change without asking.
test('a changed Unscheduled dose keeps its saved amount, hides Remove dose and asks on close', async () => {
  const state = api()
  const user = renderToday()
  await user.click(
    await screen.findByRole('button', {
      name: 'Review dose for Ibuprofen taken at 09:30, not on a schedule',
    }),
  )
  const drawer = await screen.findByRole('dialog', { name: 'Ibuprofen' })
  const view = within(drawer)
  const close = view.getByRole('button', { name: 'Close dose details' })
  await user.click(await view.findByRole('button', { name: 'More: Amount' }))
  expect(view.getByText(/^Saved 1\stablet$/)).toBeVisible()
  expect(view.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  expect(view.getByRole('button', { name: 'Cancel' })).toBeEnabled()
  expect(view.queryByRole('button', { name: 'Remove dose' })).toBeNull()

  await user.click(close)
  await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
  expect(view.getByLabelText(/^Amount/)).toHaveValue('1½')
  await user.click(close)
  await screen.findByRole('alertdialog')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(view.getByLabelText(/^Amount/)).toHaveValue('1½')
  await user.click(close)
  await user.click(await screen.findByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(drawer).not.toBeInTheDocument())
  expect(state.writes).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: /^Review dose for Ibuprofen/ }))
  const reopened = within(await screen.findByRole('dialog', { name: 'Ibuprofen' }))
  expect(await reopened.findByLabelText(/^Amount/)).toHaveValue('1')
  await user.click(reopened.getByRole('button', { name: 'More: Amount' }))

  // Cancel returns to what is saved; with nothing changed, Close closes at once.
  await user.click(reopened.getByRole('button', { name: 'Cancel' }))
  expect(reopened.getByLabelText(/^Amount/)).toHaveValue('1')
  expect(reopened.queryByText(/^Saved 1\stablet$/)).toBeNull()
  expect(reopened.getByRole('button', { name: 'Remove dose' })).toBeEnabled()
  await user.click(reopened.getByRole('button', { name: 'Close dose details' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(state.writes).toHaveLength(0)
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
  const row = within(drawer).getByRole('button', { name: /^Taken at 09:30 on Wed 11 Nov, / })
  expect(row).toHaveAttribute('aria-expanded', 'false')
  // Only a change shows Save changes; the saved day stays chosen.
  const amount = within(drawer).getByLabelText(/^Amount/)
  await user.clear(amount)
  await user.type(amount, '2')
  await user.click(within(drawer).getByRole('button', { name: 'Save changes' }))
  expect(await within(drawer).findByText('Choose today or yesterday.')).toBeVisible()
  expect(row).toHaveAttribute('aria-expanded', 'true')
  // An unsaved change hides Remove dose (715·A15).
  expect(within(drawer).queryByRole('button', { name: 'Remove dose' })).toBeNull()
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
  expect(await screen.findByText('Ibuprofen 09:30: now 2 tablets')).toBeVisible()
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
  expect(within(drawer).getByRole('button', { name: /^Taken at 09:30 today/ })).toBeVisible()
  expect(within(drawer).queryByRole('button', { name: 'Save changes' })).toBeNull()
  expect(state.writes).toHaveLength(0)
  await user.click(within(drawer).getByRole('button', { name: 'Remove dose' }))
  await user.click(within(drawer).getByRole('button', { name: 'Remove dose' }))
  expect(await screen.findByText('Ibuprofen 09:30: dose removed')).toBeVisible()
  expect(state.writes[0]).toEqual(
    expect.objectContaining({ doseId: morningIbuprofen.id, expectedRevision: 0, removed: true }),
  )
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: /^Review dose for Ibuprofen/ }),
    ).not.toBeInTheDocument(),
  )
  expect(screen.getByRole('heading', { name: 'Logged (1)' })).toBeVisible()
  // The row and its drawer are gone, so focus lands on Today's heading.
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Your doses' })).toHaveFocus())
})
