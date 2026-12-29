import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { Toaster } from '../src/components/ui/toast'
import { ReminderLinkProvider } from '../src/features/schedules/reminder-link-provider'
import { TodayPanel } from '../src/features/schedules/today-panel'
import {
  client,
  initialNow,
  medicine,
  scheduleFor,
  schedulesApi,
  setUpTodayClient,
} from './helpers/today-schedule'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()
afterEach(() => window.history.replaceState(null, '', '/'))

const schedule = {
  ...scheduleFor('09:00'),
  times: [
    { time: '09:00', quantity: 1 },
    { time: '09:30', quantity: 1 },
  ],
}
const first = `${schedule.id}:2026-11-14T06:00:00.000Z`
const second = `${schedule.id}:2026-11-14T06:30:00.000Z`

/** Today, with `follow` standing in for the server render a tapped link brings. */
function renderToday(schedules = [schedule]) {
  schedulesApi(initialNow, schedules)
  const today = (occurrence: string | null) => (
    <QueryClientProvider client={client}>
      <Toaster>
        <ReminderLinkProvider link={{ occurrence }}>
          <TodayPanel initialNow={initialNow} />
        </ReminderLinkProvider>
      </Toaster>
    </QueryClientProvider>
  )
  const { rerender } = render(today(null))
  return {
    user: userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync }),
    follow: (occurrence: string | null) => rerender(today(occurrence)),
  }
}

const drawer = () => screen.findByRole('dialog', { name: medicine.label })
const drawerClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

test('a second Reminder link to the same dose reopens the drawer she closed', async () => {
  const { user, follow } = renderToday()
  await screen.findByRole('list', { name: "Today's doses" })
  follow(first)
  await user.click(within(await drawer()).getByRole('button', { name: 'Close dose details' }))
  await drawerClosed()

  follow(first)
  expect(await drawer()).toHaveTextContent('09:00')
})

test('a Reminder link to another dose replaces the open drawer and keeps its draft', async () => {
  const { user, follow } = renderToday()
  await user.click(await screen.findByRole('button', { name: /^Record dose .* at 09:00/ }))
  await user.click(within(await drawer()).getByRole('button', { name: 'I took it' }))
  await user.click(await within(await drawer()).findByRole('button', { name: /^More: / }))

  follow(second)
  await waitFor(() => {
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog')).toHaveTextContent('09:30')
  })
  await waitFor(() =>
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement),
  )
  await user.click(within(await drawer()).getByRole('button', { name: 'Close dose details' }))
  await drawerClosed()

  await user.click(screen.getByRole('button', { name: /^Record dose .* at 09:00/ }))
  expect(within(await drawer()).getByRole('button', { name: 'I took it' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(await within(await drawer()).findByText('Unsaved details restored.')).toBeVisible()
  expect(within(await drawer()).getByRole('textbox', { name: /Amount/ })).toHaveValue('1½')
})

test('a Reminder link replaces the group drawer, whose button restores its draft', async () => {
  const together = { ...scheduleFor('09:00'), id: '00000000-0000-4000-8000-0000000000a2' }
  const { user, follow } = renderToday([schedule, together])
  await user.click(await screen.findByRole('button', { name: 'I took both' }))
  await screen.findByRole('dialog', { name: '2 doses' })
  follow(second)
  expect(await drawer()).toHaveTextContent('09:30')
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  await user.click(within(await drawer()).getByRole('button', { name: 'Close dose details' }))
  await drawerClosed()
  await user.click(screen.getByRole('button', { name: 'I took both' }))
  const group = await screen.findByRole('dialog', { name: '2 doses' })
  expect(await within(group).findByText('Unsaved details restored.')).toBeVisible()
})

test('a link that names no dose closes the open drawer', async () => {
  const { user, follow } = renderToday()
  await user.click(await screen.findByRole('button', { name: /^Record dose .* at 09:00/ }))
  await drawer()
  follow(null)
  await drawerClosed()
})
