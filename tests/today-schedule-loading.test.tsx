import { PrivateQueryHandoff } from '@/lib/private-query-handoff'
import { dehydrate, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import { scheduleKeys } from '../src/features/schedules/queries'
import { SchedulePanel } from '../src/features/schedules/schedule-panel'
import { TodayDosesSection } from '../src/features/schedules/today-doses-section'
import { TodayHeader } from '../src/features/schedules/today-header'
import { createQueryClient } from '../src/lib/session-query-client'
import {
  setUpTodayClient,
  scheduleFor,
  initialNow,
  doses,
  schedulesApi,
  client,
  renderToday,
  advance,
} from './helpers/today-schedule'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()

describe('freshness', () => {
  test('statuses advance on the scheduling clock with no read on a timer', async () => {
    const api = schedulesApi(initialNow)
    renderToday()
    expect(await doses()).toHaveTextContent('Scheduled')
    expect(api.reads()).toBe(1)
    await advance(6 * 60_000)
    expect(await doses()).toHaveTextContent('Due now')
    await advance(5 * 60_000)
    expect(api.reads()).toBe(1)
  })

  test('a Due now row turns Not logged on the minute tick 15 minutes after its time', async () => {
    // 09:14:30 in Istanbul; the 09:00 dose is Due now until 09:15:00.
    const api = schedulesApi('2026-11-14T06:14:30.000Z')
    renderToday('2026-11-14T06:14:30.000Z')
    const list = await doses()
    expect(within(list).getByText('Due now')).toBeVisible()
    await advance(31_000)
    expect(within(list).getByText('Not logged')).toBeVisible()
    expect(within(list).queryByText('Due now')).not.toBeInTheDocument()
    expect(api.reads()).toBe(1)
  })

  test('a new day reads its own data instead of carrying the old records over', async () => {
    // 23:58 in Istanbul; today's 09:00 dose has passed.
    const lateNight = '2026-11-14T20:58:00.000Z'
    const api = schedulesApi(lateNight)
    renderToday(lateNight)
    expect(await doses()).toHaveTextContent('Not logged')
    const release = api.hold()
    api.at('2026-11-14T21:00:30.000Z')
    await advance(3 * 60_000)
    await waitFor(() => expect(api.reads()).toBe(2))
    expect(screen.queryByRole('list', { name: "Today's doses" })).not.toBeInTheDocument()
    expect(screen.getByText('Loading today’s doses')).toBeVisible()
    release()
    expect(await doses()).toHaveTextContent('Scheduled')
    expect(screen.getByText('Sunday, 15 November')).toBeVisible()
    expect(api.reads()).toBe(2)
  })
})

describe('with a cached snapshot', () => {
  /** Seeds the session cache with a snapshot read at the server time `now`. */
  function cache(now: string, schedules = [scheduleFor('09:00')]) {
    client.setQueryData(
      scheduleKeys.snapshot(),
      { schedules, records: [], now, date: '2026-11-14' },
      { updatedAt: Date.now() },
    )
  }

  // The page's server read is Today's entry read, so mounting with cached data reads nothing;
  // focus, reconnect and Refresh Today reconcile.
  const focus = () => fireEvent(window, new Event('focus'))

  test('a dose whose medication record is missing falls back to Medication', async () => {
    schedulesApi(initialNow, [scheduleFor('09:00')])
    cache(initialNow)
    client.setQueryData(medicineKeys.list(), [])
    renderToday()
    expect(await doses()).toHaveTextContent('Medication')
    expect(await doses()).not.toHaveTextContent('Medicine')
  })

  test('cached doses stay on screen while one refresh runs', async () => {
    const api = schedulesApi(initialNow, [
      scheduleFor('09:00'),
      { ...scheduleFor('10:00'), id: '00000000-0000-4000-8000-0000000000a2' },
    ])
    cache(initialNow)
    const release = api.hold()
    renderToday()
    expect(await doses()).toHaveTextContent('09:00')
    focus()
    await waitFor(() => expect(api.reads()).toBe(1))
    expect(screen.queryByText('Loading today’s doses')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeDisabled()
    release()
    expect(await doses()).toHaveTextContent('10:00')
    expect(screen.getByRole('button', { name: 'Refresh Today' })).toBeEnabled()
    expect(api.reads()).toBe(1)
  })

  test('mounting reads nothing; focus and reconnect each refresh once', async () => {
    const api = schedulesApi(initialNow)
    cache(initialNow)
    renderToday()
    expect(await doses()).toHaveTextContent('Morning Tablet')
    await advance(1_000)
    expect(api.reads()).toBe(0)
    focus()
    await waitFor(() => expect(api.reads()).toBe(1))
    fireEvent(window, new Event('offline'))
    await advance(1_000)
    expect(api.reads()).toBe(1)
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(api.reads()).toBe(2))
    await advance(5 * 60_000)
    expect(api.reads()).toBe(2)
  })

  test('a newer server time re-anchors the statuses', async () => {
    const api = schedulesApi('2026-11-14T06:16:00.000Z')
    cache(initialNow)
    const release = api.hold()
    renderToday()
    expect(await doses()).toHaveTextContent('Scheduled')
    focus()
    release()
    await waitFor(() =>
      expect(screen.getByRole('list', { name: "Today's doses" })).toHaveTextContent('Not logged'),
    )
    expect(api.reads()).toBe(1)
  })

  test('a failed refresh keeps the doses, and retry recovers', async () => {
    const api = schedulesApi(initialNow)
    api.failNext()
    cache(initialNow)
    const user = renderToday()
    focus()
    expect(
      await screen.findByText('Couldn’t update Today. Showing previously loaded details.'),
    ).toBeVisible()
    expect(await doses()).toHaveTextContent('Morning Tablet')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() =>
      expect(
        screen.queryByText('Couldn’t update Today. Showing previously loaded details.'),
      ).not.toBeInTheDocument(),
    )
    expect(await doses()).toHaveTextContent('Morning Tablet')
    expect(api.reads()).toBe(2)
  })
})

describe('streamed section fallback', () => {
  const renderFallback = () =>
    render(
      <QueryClientProvider client={client}>
        <TodayDosesSection initialNow={initialNow} />
      </QueryClientProvider>,
    )

  test('shows the session’s cached doses while the server reads', async () => {
    const api = schedulesApi(initialNow)
    client.setQueryData(scheduleKeys.snapshot(), {
      schedules: [scheduleFor('09:00')],
      records: [],
      now: initialNow,
      date: '2026-11-14',
    })
    renderFallback()
    expect(await doses()).toHaveTextContent('Morning Tablet')
    expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0)
    await advance(1_000)
    expect(api.reads()).toBe(0)
  })

  test('shows the skeleton without starting a read when nothing is cached', async () => {
    const api = schedulesApi(initialNow)
    renderFallback()
    expect(screen.getByRole('status')).toHaveTextContent(/^Loading today’s doses$/)
    await advance(1_000)
    expect(api.reads()).toBe(0)
    expect(client.getQueryCache().find({ queryKey: scheduleKeys.snapshot() })).toBeUndefined()
  })
})

describe('server hydration', () => {
  test('a streamed snapshot updates the mounted header without render-phase updates', async () => {
    schedulesApi(initialNow)
    const serverClient = createQueryClient()
    serverClient.setQueryData(scheduleKeys.snapshot(), {
      schedules: [],
      records: [],
      now: '2026-11-14T16:00:00.000Z',
      date: '2026-11-14',
    })
    client.clear()
    const errors = vi.spyOn(console, 'error')
    const shell = (streamed: boolean) => (
      <QueryClientProvider client={client}>
        <TodayHeader initialNow={initialNow} />
        {streamed && (
          <PrivateQueryHandoff state={dehydrate(serverClient)}>
            <SchedulePanel mode="today" initialNow={initialNow} />
          </PrivateQueryHandoff>
        )}
      </QueryClientProvider>
    )
    try {
      const view = render(shell(false))
      view.rerender(shell(true))
      expect(await screen.findByRole('heading', { name: 'Good evening' })).toBeVisible()
      expect(errors.mock.calls.flat().join(' ')).not.toContain('Cannot update a component')
    } finally {
      errors.mockRestore()
      serverClient.clear()
    }
  })

  test('a snapshot the server just read renders without a browser read', async () => {
    const api = schedulesApi(initialNow)
    const serverClient = createQueryClient()
    serverClient.setQueryData(scheduleKeys.snapshot(), {
      schedules: [scheduleFor('09:00')],
      records: [],
      now: initialNow,
      date: '2026-11-14',
    })
    client.clear()
    render(
      <QueryClientProvider client={client}>
        {/* As the page composes it: the shell header outside the streamed section's boundary. */}
        <TodayHeader initialNow={initialNow} />
        <PrivateQueryHandoff state={dehydrate(serverClient)}>
          <SchedulePanel mode="today" initialNow={initialNow} />
        </PrivateQueryHandoff>
      </QueryClientProvider>,
    )
    expect(await doses()).toHaveTextContent('Scheduled')
    await advance(1_000)
    expect(api.reads()).toBe(0)
  })
})

describe('with no cache', () => {
  test('the first read holds the doses section with its skeleton and one status', async () => {
    const api = schedulesApi(initialNow)
    const release = api.hold()
    renderToday()
    await waitFor(() => expect(api.reads()).toBe(1))
    const section = screen.getByRole('region', { name: 'Your doses' })
    expect(within(section).getByRole('status')).toHaveTextContent(/^Loading today’s doses$/)
    const placeholders = section.querySelectorAll('[data-slot="skeleton"]')
    expect(placeholders).toHaveLength(5)
    for (const placeholder of placeholders)
      expect(placeholder).toHaveAttribute('aria-hidden', 'true')
    release()
    expect(await doses()).toHaveTextContent('Scheduled')
    expect(section.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0)
  })

  test('a failed first read shows the error, and retry loads Today', async () => {
    const api = schedulesApi(initialNow)
    api.failNext()
    const user = renderToday()
    expect(await screen.findByText('Couldn’t load Today. Check your connection.')).toBeVisible()
    expect(screen.queryByRole('list', { name: "Today's doses" })).not.toBeInTheDocument()
    expect(screen.queryByText('Loading today’s doses')).not.toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await doses()).toHaveTextContent('Scheduled')
    expect(api.reads()).toBe(2)
  })
})
