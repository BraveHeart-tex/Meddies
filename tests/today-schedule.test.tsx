import { PrivateQueryHandoff } from '@/lib/private-query-handoff'
import {
  dehydrate,
  QueryClientProvider,
  onlineManager,
  type QueryClient,
} from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Toaster } from '../src/components/ui/toast'
import type { Medicine } from '../src/features/medicines/contract'
import { medicineKeys } from '../src/features/medicines/queries'
import type { DailySchedule, DoseOutcomeRecord } from '../src/features/schedules/contract'
import { scheduleToday } from '../src/features/schedules/occurrences'
import { scheduleKeys } from '../src/features/schedules/queries'
import { SchedulePanel } from '../src/features/schedules/schedule-panel'
import { TodayDosesSection } from '../src/features/schedules/today-doses-section'
import { TodayHeader } from '../src/features/schedules/today-header'
import { createQueryClient } from '../src/lib/session-query-client'
import { server } from './helpers/msw-server'
import { firstTimeControl } from './helpers/taken-time'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

const medicine: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Morning Tablet',
  strength: null,
  unit: 'tablet',
}
const scheduleFor = (time: string): DailySchedule => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  medicineId: medicine.id,
  startDate: '2026-11-14',
  times: [{ time, quantity: 1 }],
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  confirmedAt: '2026-10-31T09:00:00.000Z',
})
// 08:55 in Istanbul (UTC+3); the dose is due at 09:00.
const initialNow = '2026-11-14T05:55:00.000Z'
const doses = () => screen.findByRole('list', { name: "Today's doses" })

/** Serves the schedules snapshot at the server scheduling time `now`, counting reads. */
function schedulesApi(now: string, schedules = [scheduleFor('09:00')]) {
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

let client: QueryClient

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1 })
  client = createQueryClient()
  client.setQueryData(medicineKeys.list(), [medicine], { updatedAt: Date.now() })
})

afterEach(() => {
  client.clear()
  onlineManager.setOnline(true)
})

/** Today's client parts as the page composes them: the shell header and the doses section. */
function Today({ now = initialNow }: { now?: string }) {
  return (
    <>
      <TodayHeader initialNow={now} />
      <SchedulePanel mode="today" initialNow={now} />
    </>
  )
}

function renderToday(now = initialNow) {
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <Today now={now} />
      </Toaster>
    </QueryClientProvider>,
  )
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
}

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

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

test('a dose row shows pressed until a scroll takes the touch', async () => {
  schedulesApi(initialNow)
  renderToday()
  const trigger = within(await doses()).getByRole('button', {
    name: 'Record dose for Morning Tablet scheduled at 09:00',
  })
  fireEvent.pointerDown(trigger)
  expect(trigger).toHaveAttribute('data-pressing')
  fireEvent.pointerCancel(trigger)
  expect(trigger).not.toHaveAttribute('data-pressing')
})

describe('recording a dose', () => {
  test.each(['Taken', 'Skipped'] as const)(
    'a pending %s keeps row order, Up next and logged count until confirmation',
    async (outcome) => {
      schedulesApi(initialNow, [
        {
          ...scheduleFor('09:00'),
          times: [
            { time: '09:00', quantity: 1 },
            { time: '10:00', quantity: 1 },
          ],
        },
      ])
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      server.use(
        http.put('/api/schedules', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          await gate
          return HttpResponse.json({
            record: {
              ...body,
              ...(outcome === 'Skipped' ? { recordedAt: initialNow } : {}),
              revision: 0,
            },
          })
        }),
      )
      const user = renderToday()
      const list = await doses()
      const row = within(list).getAllByRole('listitem')[0]
      await user.click(within(row).getByRole('button', { name: /^Record dose for Morning Tablet/ }))
      await user.click(
        await screen.findByRole('button', {
          name: outcome === 'Taken' ? 'I took it' : 'I skipped it',
        }),
      )
      await user.click(
        await screen.findByRole('button', {
          name: outcome === 'Taken' ? 'Save as taken' : 'Save as skipped',
        }),
      )
      expect(row).toHaveTextContent(`Saving · ${outcome}`)
      expect(within(list).getAllByRole('listitem', { hidden: true })[0]).toBe(row)
      expect(
        screen.getByRole('heading', { name: 'Later today · 2', hidden: true }),
      ).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Up next', hidden: true })).toBeInTheDocument()
      expect(client.getQueryData<{ records: unknown[] }>(scheduleKeys.snapshot())?.records).toEqual(
        [],
      )
      release()
      await waitFor(() => expect(row).not.toHaveTextContent(`Saving · ${outcome}`))
      expect(row).toHaveTextContent(outcome)
      expect(screen.getByRole('heading', { name: 'Logged · 1' })).toBeVisible()
      expect(screen.getByRole('heading', { name: 'Later today · 1' })).toBeVisible()
    },
  )

  describe('focus after the drawer opened from Up next', () => {
    const twoDoses = () =>
      schedulesApi(initialNow, [
        {
          ...scheduleFor('09:00'),
          times: [
            { time: '09:00', quantity: 1 },
            { time: '10:00', quantity: 1 },
          ],
        },
      ])
    const drawerClosed = async () => {
      // Named, because a Toast is also a dialog.
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
      )
      // Return focus runs after the close; let it settle before reading where focus ended.
      await advance(100)
    }

    test('dismissing without saving returns focus to the Up next button', async () => {
      twoDoses()
      const user = renderToday()
      await doses()
      const taken = screen.getByRole('button', { name: 'I took it, Morning Tablet at 09:00' })
      await user.click(taken)
      await user.click(await screen.findByRole('button', { name: 'Close dose details' }))
      await drawerClosed()
      expect(taken).toHaveFocus()
    })
  })

  test('a different Taken record does not confirm an uncertain attempt or discard its details', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    await doses()
    server.use(http.put('/api/schedules', () => HttpResponse.json({}, { status: 503 })))
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(await screen.findByRole('button', { name: 'I took it' }))
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [
            {
              scheduleId: scheduleFor('09:00').id,
              dueAt: '2026-11-14T06:00:00.000Z',
              outcome: 'Taken',
              takenAt: '2026-11-14T05:50:00.000Z',
              quantity: 2,
              revision: 0,
            },
          ],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(await screen.findByText("This dose has changed. Check what's saved now.")).toBeVisible()
    expect(screen.getByRole('button', { name: "Check what's saved" })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try saving as taken again' })).toBeDisabled()
  })

  test('an unconfirmed Now retry keeps the exact time and amount and makes one fresh check', async () => {
    const api = schedulesApi(initialNow)
    const payloads: Record<string, unknown>[] = []
    server.use(
      http.put('/api/schedules', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        payloads.push(body)
        if (payloads.length === 1) return HttpResponse.json({}, { status: 503 })
        return HttpResponse.json({ record: { ...body, revision: 0 } })
      }),
    )
    const user = renderToday()
    const list = await doses()
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(await screen.findByRole('button', { name: 'I took it' }))
    await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
    expect(await screen.findByText(/Check your connection, then retry/)).toBeVisible()
    expect(api.reads()).toBe(2)
    expect(list).toHaveTextContent('Might not have saved')
    await advance(2 * 60_000)
    expect(api.reads()).toBe(2)
    await user.click(screen.getByRole('button', { name: 'Try saving as taken again' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
    )
    expect(payloads).toHaveLength(2)
    expect(payloads[1]).toEqual(payloads[0])
    expect(payloads[1].takenAt).toBe('2026-11-14T05:55:00.000Z')
    expect(list).toHaveTextContent('Taken')
  })

  test.each([200, 400])(
    'a correction response %s retains a newer confirmed outcome',
    async (status) => {
      schedulesApi(initialNow)
      const original: DoseOutcomeRecord = {
        scheduleId: scheduleFor('09:00').id,
        dueAt: '2026-11-14T06:00:00.000Z',
        outcome: 'Taken',
        takenAt: initialNow,
        quantity: 1,
        revision: 0,
      }
      const newer: DoseOutcomeRecord = {
        ...original,
        quantity: 2,
        revision: 2,
        actionId: '00000000-0000-4000-8000-000000000099',
      }
      let current = original
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      server.use(
        http.get('/api/schedules', () =>
          HttpResponse.json({
            schedules: [scheduleFor('09:00')],
            records: [current],
            today: { now: initialNow, date: '2026-11-14' },
          }),
        ),
        http.patch('/api/schedules', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          await gate
          return status === 400
            ? HttpResponse.json({}, { status })
            : HttpResponse.json({
                record: {
                  scheduleId: original.scheduleId,
                  dueAt: original.dueAt,
                  outcome: 'Skipped',
                  recordedAt: initialNow,
                  revision: 1,
                  actionId: body.actionId,
                },
              })
        }),
      )
      const user = renderToday()
      const list = await doses()
      const row = within(list).getByRole('listitem')
      await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
      await user.click(screen.getByRole('button', { name: /^I skipped it instead, / }))
      await user.click(screen.getByRole('button', { name: 'I skipped it' }))
      await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
      expect(row).toHaveTextContent('Saving · Skipped')
      expect(screen.getByRole('heading', { name: 'Logged · 1', hidden: true })).toBeInTheDocument()
      current = newer
      fireEvent(window, new Event('focus'))
      await waitFor(() => expect(row).toHaveTextContent('took 2 tablets'))
      expect(row).toHaveTextContent('Saving · Skipped')
      release()
      await waitFor(() => expect(row).not.toHaveTextContent('Saving · Skipped'))
      expect(row).toHaveTextContent('Taken')
      expect(row).toHaveTextContent('took 2 tablets')
      if (status === 200) {
        expect(
          await screen.findByText(
            'Your earlier save went through. This dose has changed since then.',
          ),
        ).toBeVisible()
      } else {
        expect(screen.getByRole('dialog', { name: 'Morning Tablet' })).toBeVisible()
        expect(screen.getByRole('button', { name: 'Save as skipped' })).toBeEnabled()
        expect(screen.getByText('Not saved.')).toBeVisible()
      }
    },
  )

  test('a rejected Taken attempt keeps entered values and unrelated confirmed work', async () => {
    const first = scheduleFor('09:00')
    const second = { ...scheduleFor('10:00'), id: '00000000-0000-4000-8000-0000000000a2' }
    schedulesApi(initialNow, [first, second])
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.put('/api/schedules', async () => {
        await gate
        return HttpResponse.json({}, { status: 400 })
      }),
    )
    const user = renderToday()
    const list = await doses()
    const rows = within(list).getAllByRole('listitem')
    await user.click(within(rows[0]).getByRole('button'))
    await user.click(screen.getByRole('button', { name: 'I took it' }))
    const amount = screen.getByLabelText(/^Amount/)
    await user.clear(amount)
    await user.type(amount, '2')
    await user.click(screen.getByRole('button', { name: 'Save as taken' }))
    const unrelated: DoseOutcomeRecord = {
      scheduleId: second.id,
      dueAt: '2026-11-14T07:00:00.000Z',
      outcome: 'Skipped',
      recordedAt: initialNow,
      revision: 0,
    }
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [first, second],
          records: [unrelated],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(rows[1]).toHaveTextContent('Skipped'))
    release()
    expect(await screen.findByText('Not saved.')).toBeVisible()
    expect(amount).toHaveValue('2')
    expect(rows[0]).not.toHaveTextContent('Saving')
    expect(rows[0]).toHaveTextContent('Scheduled')
    expect(rows[1]).toHaveTextContent('Skipped')
    expect(screen.getByRole('heading', { name: 'Logged · 1', hidden: true })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close dose details' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(rows[0]).toHaveTextContent(
      'Not saved. The time taken has to be in the past and within a day of the dose. Change the time and save again.',
    )
  })

  test.each(['Taken', 'Skipped'] as const)(
    'one fresh read can establish an initial %s receipt',
    async (outcome) => {
      schedulesApi(initialNow)
      const user = renderToday()
      await doses()
      let stored: Record<string, unknown> | null = null
      let checks = 0
      server.use(
        http.put('/api/schedules', async ({ request }) => {
          stored = {
            ...((await request.json()) as Record<string, unknown>),
            revision: 0,
            ...(outcome === 'Skipped' ? { recordedAt: initialNow } : {}),
          }
          return HttpResponse.json({}, { status: 503 })
        }),
        http.get('/api/schedules', () => {
          checks++
          return HttpResponse.json({
            schedules: [scheduleFor('09:00')],
            records: stored ? [stored] : [],
            today: { now: initialNow, date: '2026-11-14' },
          })
        }),
      )
      await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
      await user.click(
        screen.getByRole('button', { name: outcome === 'Taken' ? 'I took it' : 'I skipped it' }),
      )
      await user.click(
        screen.getByRole('button', {
          name: outcome === 'Taken' ? 'Save as taken' : 'Save as skipped',
        }),
      )
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
      )
      await waitFor(() => expect(checks).toBe(2)) // receipt check, then confirmed reconciliation
      expect(await doses()).toHaveTextContent(outcome)
    },
  )

  test('an unconfirmed correction retries its action and preconditions after learning a newer outcome', async () => {
    schedulesApi(initialNow)
    let record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Taken',
      takenAt: initialNow,
      quantity: 1,
      revision: 0,
    }
    const payloads: Record<string, unknown>[] = []
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
      http.patch('/api/schedules', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        payloads.push(body)
        if (payloads.length === 1) return HttpResponse.json({}, { status: 503 })
        return HttpResponse.json({
          record: {
            scheduleId: record.scheduleId,
            dueAt: record.dueAt,
            outcome: 'Skipped',
            recordedAt: initialNow,
            revision: 1,
            actionId: body.actionId,
          },
        })
      }),
    )
    const user = renderToday()
    const list = await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    await user.click(screen.getByRole('button', { name: /^I skipped it instead, / }))
    await user.click(screen.getByRole('button', { name: 'I skipped it' }))
    await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
    await screen.findByRole('button', { name: 'Try saving as skipped again' })
    expect(screen.queryByText(/can't find it yet/)).not.toBeInTheDocument()
    record = {
      ...record,
      quantity: 2,
      revision: 2,
      actionId: '00000000-0000-4000-8000-000000000099',
    }
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(list).toHaveTextContent('took 2 tablets'))
    await user.click(screen.getByRole('button', { name: 'Try saving as skipped again' }))
    expect(
      await screen.findByText('Your earlier save went through. This dose has changed since then.'),
    ).toBeVisible()
    expect(payloads).toHaveLength(2)
    expect(payloads[1]).toEqual(payloads[0])
    expect(payloads[1]).toMatchObject({
      expectedRevision: 0,
      expectedOutcome: 'Taken',
      outcome: 'Skipped',
    })
    expect(list).toHaveTextContent('took 2 tablets')
  })

  test('recording a dose reads in plain wording', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    expect(within(dialog).getByText('What happened?')).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Choose what happened' })).toBeDisabled()
    expect(within(dialog).queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'I skipped it' }))
    expect(within(dialog).queryByText('What happened?')).not.toBeInTheDocument()
    expect(within(dialog).getByRole('heading', { name: 'Morning Tablet' })).toHaveFocus()
    expect(within(dialog).getByRole('group', { name: 'Skip Morning Tablet' })).toHaveTextContent(
      'Skip this dose?',
    )
    await user.click(within(dialog).getByRole('button', { name: 'I took it instead' }))
    expect(
      within(dialog).getByRole('group', { name: 'What you took: Morning Tablet' }),
    ).toBeVisible()
  })

  // Catches the review losing its single fact group or Taken at not opening the saved values
  // (515·A1, #283 F6).
  test('a Taken review shows each saved fact once and Taken at opens the saved values', async () => {
    const now = '2026-11-14T07:00:00.000Z'
    schedulesApi(now)
    const record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Taken',
      takenAt: '2026-11-14T05:50:00.000Z',
      quantity: 1,
      revision: 3,
    }
    let reject = true
    let correction: Record<string, unknown> | undefined
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now, date: '2026-11-14' },
        }),
      ),
      http.patch('/api/schedules', async ({ request }) => {
        correction = (await request.json()) as Record<string, unknown>
        if (reject) return HttpResponse.json({ error: 'validation' }, { status: 400 })
        return HttpResponse.json({
          record: {
            ...record,
            takenAt: correction.takenAt,
            quantity: correction.quantity,
            revision: 4,
            actionId: correction.actionId,
          },
        })
      }),
    )
    client.setQueryData(medicineKeys.list(), [
      {
        ...medicine,
        strengthRevisions: [
          {
            id: 'early',
            strength: '250 mg',
            effectiveAt: '2026-11-13T00:00:00.000Z',
            label: medicine.label,
            unit: medicine.unit,
            previousValues: [],
          },
          {
            id: 'late',
            strength: '400 mg',
            effectiveAt: '2026-11-13T21:00:00.000Z',
            label: medicine.label,
            unit: medicine.unit,
            previousValues: [],
          },
        ],
      },
    ])
    const user = renderToday(now)
    await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    expect(within(dialog).getAllByRole('heading')).toHaveLength(1)
    expect(within(dialog).getByText('Taken', { selector: '[data-slot=badge]' })).toBeVisible()
    expect(dialog).toHaveTextContent('Scheduled 09:00 today')
    const facts = within(dialog).getByRole('list')
    const [takenAt, amount] = within(facts).getAllByRole('listitem')
    expect(takenAt).toHaveTextContent('Taken at08:50 today10 min before scheduled')
    expect(amount).toHaveTextContent('Amount1 tablet')
    expect(within(amount).getByRole('button', { name: /^Amount 1\s+tablet$/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(dialog).not.toHaveTextContent(/Taken 1.tablet at/)
    expect(
      within(dialog).queryByRole('button', { name: /^Change time or amount/ }),
    ).not.toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: 'I skipped it instead, Morning Tablet at 09:00' }),
    ).toHaveTextContent('I skipped it instead')
    await user.click(within(takenAt).getByRole('button', { name: /^Taken at 08:50 today/ }))
    const day = within(dialog).getByRole('button', { name: 'Saturday, 14 November' })
    await waitFor(() => expect(day).toHaveFocus())
    expect(day).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(dialog).getByRole('combobox', { name: 'Taken time in Istanbul hour' }),
    ).toHaveTextContent('08')
    expect(
      within(dialog).getByRole('combobox', { name: 'Taken time in Istanbul minute' }),
    ).toHaveTextContent('50')
    await user.keyboard('{Escape}')
    const trigger = within(takenAt).getByRole('button', { name: /^Taken at 08:50 today/ })
    expect(trigger).toHaveFocus()
    await user.click(trigger)
    await user.click(within(dialog).getByRole('button', { name: 'At 09:00' }))
    expect(takenAt).toHaveTextContent('09:00 todaySame as scheduled')
    expect(within(dialog).getByRole('button', { name: /^Now · / })).toBeVisible()
    expect(within(dialog).queryByText('250 mg')).not.toBeInTheDocument()
    const yesterday = within(dialog).getByRole('button', { name: 'Friday, 13 November' })
    await user.click(yesterday)
    expect(within(dialog).getByRole('button', { name: 'At 09:00' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(within(dialog).getByText('250 mg')).toBeVisible()
    await user.click(within(amount).getByRole('button', { name: /^Amount/ }))
    await user.click(within(amount).getByRole('button', { name: 'More: Amount' }))
    await user.click(within(amount).getByRole('button', { name: 'More: Amount' }))
    await user.click(within(amount).getByRole('button', { name: 'Amount' }))
    await user.click(within(takenAt).getByRole('button', { name: /^Taken at 09:00 on/ }))
    expect(within(amount).getByRole('button', { name: /^Amount 2/ })).toBeVisible()
    expect(takenAt).toHaveTextContent('24 h before scheduled')
    const save = within(dialog).getByRole('button', { name: 'Save changes' })
    await user.click(save)
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Not saved.')
    expect(alert).toHaveTextContent('time taken')
    expect(alert.nextElementSibling).toBe(save)
    expect(within(takenAt).getByRole('button', { name: /^Taken at 09:00 on/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(correction).toMatchObject({
      outcome: 'Taken',
      expectedOutcome: 'Taken',
      expectedRevision: 3,
      takenAt: '2026-11-13T06:00:00.000Z',
      quantity: 2,
    })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(takenAt).toHaveTextContent('08:50 today10 min before scheduled')
    expect(amount).toHaveTextContent('1 tablet')
    reject = false
    await user.click(trigger)
    await user.click(within(dialog).getByRole('button', { name: 'At 09:00' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(correction).toMatchObject({ takenAt: record.dueAt, quantity: 1 })
  })

  test('a Skipped dose shows one status and scheduled time before opening the record flow', async () => {
    schedulesApi(initialNow)
    const record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Skipped',
      recordedAt: initialNow,
      revision: 0,
    }
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    expect(within(dialog).getByText('Skipped', { exact: true })).toBeVisible()
    expect(within(dialog).queryByText('Skipped.')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Scheduled', { exact: true })).toBeVisible()
    expect(within(dialog).getByText('09:00 today', { exact: true })).toHaveAttribute(
      'datetime',
      record.dueAt,
    )
    const change = within(dialog).getByRole('button', {
      name: 'I took it instead, Morning Tablet at 09:00',
    })
    expect(change).toHaveTextContent('I took it instead')
    await user.click(change)
    expect(within(dialog).getByText('What happened?')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'I took it' }))
    // Skipped to Taken saves like every other Taken save (#283 F16).
    expect(within(dialog).getByRole('button', { name: 'Save as taken' })).toBeVisible()
  })

  test('an uncertain correction shows the current intake beside its preserved recovery details', async () => {
    schedulesApi(initialNow)
    let record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Taken',
      takenAt: initialNow,
      quantity: 1,
      revision: 0,
    }
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
      http.patch('/api/schedules', () => {
        record = {
          ...record,
          outcome: 'Taken',
          takenAt: initialNow,
          quantity: 2,
          revision: 2,
          actionId: '00000000-0000-4000-8000-000000000099',
        }
        return HttpResponse.json({}, { status: 503 })
      }),
    )
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    await user.click(screen.getByRole('button', { name: /^I skipped it instead, / }))
    await user.click(screen.getByRole('button', { name: 'I skipped it' }))
    await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
    const dialog = screen.getByRole('dialog', { name: 'Morning Tablet' })
    expect(
      await within(dialog).findByText("This dose has changed. Check what's saved now."),
    ).toBeVisible()
    // The latest saved facts show once, and Taken at stays shut until she checks what's saved.
    const [takenAt, amount] = within(within(dialog).getByRole('list')).getAllByRole('listitem')
    expect(takenAt).toHaveTextContent('Taken at08:55 today5 min before scheduled')
    expect(amount).toHaveTextContent('Amount2 tablets')
    expect(within(dialog).getByRole('button', { name: /^Taken at / })).toBeDisabled()
    expect(dialog).not.toHaveTextContent(/Taken 2.tablets at/)
    expect(
      within(dialog).getByRole('button', { name: 'Try saving as skipped again' }),
    ).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: "Check what's saved" }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(await doses()).toHaveTextContent('took 2 tablets')
  })

  test('a 409 applies no attempted outcome and offers explicit review after closing', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    const list = await doses()
    server.use(
      http.put('/api/schedules', () => HttpResponse.json({}, { status: 409 })),
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [
            {
              scheduleId: scheduleFor('09:00').id,
              dueAt: '2026-11-14T06:00:00.000Z',
              outcome: 'Skipped',
              recordedAt: initialNow,
              revision: 0,
            },
          ],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(screen.getByRole('button', { name: 'I took it' }))
    await user.click(screen.getByRole('button', { name: 'Save as taken' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
    )
    expect(list).toHaveTextContent('Skipped')
    expect(list).not.toHaveTextContent('Taken')
    expect(list).toHaveTextContent("This dose is already logged. Check what's saved.")
    expect(within(list).getByRole('button', { name: "Check what's saved" })).toBeVisible()
  })

  test('a read started before the save cannot overwrite the confirmed outcome', async () => {
    const api = schedulesApi(initialNow)
    const user = renderToday()
    expect(await doses()).toHaveTextContent('Scheduled')
    // A focus refresh starts before the save and answers after it, without the record.
    const release = api.hold()
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(api.reads()).toBe(2))
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(await screen.findByRole('button', { name: 'I skipped it' }))
    await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
    await waitFor(() =>
      expect(screen.getByRole('list', { name: "Today's doses" })).toHaveTextContent('Skipped'),
    )
    release()
    await waitFor(() => expect(api.reads()).toBe(3))
    await advance(1_000)
    expect(screen.getByRole('list', { name: "Today's doses" })).toHaveTextContent('Skipped')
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

describe('wording', () => {
  const failMedicines = () =>
    server.use(http.get('/api/medicines', () => HttpResponse.json({}, { status: 503 })))

  // Catches Today writing raw decimals ('took 1.5 tablets', '0.5 tablets') unlike History (#282).
  test('dose amounts use the half glyph, like History and the save toast', async () => {
    const schedule: DailySchedule = {
      ...scheduleFor('09:00'),
      times: [
        { time: '08:00', quantity: 1 },
        { time: '09:00', quantity: 0.5 },
      ],
    }
    const record: DoseOutcomeRecord = {
      scheduleId: schedule.id,
      dueAt: '2026-11-14T05:00:00.000Z',
      outcome: 'Taken',
      takenAt: '2026-11-14T05:10:00.000Z',
      quantity: 1.5,
      revision: 0,
    }
    server.use(
      http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [schedule],
          records: [record],
          today: scheduleToday([schedule], new Date(initialNow), [record]),
        }),
      ),
    )
    renderToday()
    const rows = within(await doses()).getAllByRole('listitem')
    const taken = rows.find((row) => row.textContent?.startsWith('08:00'))
    const planned = rows.find((row) => row.textContent?.startsWith('09:00'))
    expect(taken).toHaveTextContent('took 1½ tablets')
    expect(planned).toHaveTextContent('½ tablet')
    expect(planned).not.toHaveTextContent('0.5')
    const upNext = screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot="card"]')
    expect(upNext).toHaveTextContent('½ tablet')
    expect(upNext).not.toHaveTextContent('0.5')
  })

  test('medications that never loaded say Today cannot show doses', async () => {
    schedulesApi(initialNow)
    failMedicines()
    client.removeQueries({ queryKey: medicineKeys.list() })
    renderToday()
    expect(
      await screen.findByText('Couldn’t load medications. Check your connection.'),
    ).toBeVisible()
  })

  test('a failed medication refresh says the last list is showing', async () => {
    schedulesApi(initialNow)
    failMedicines()
    client.setQueryData(medicineKeys.list(), [medicine], { updatedAt: 0 })
    renderToday()
    expect(
      await screen.findByText(
        'Couldn’t update medication details. Showing previously loaded details.',
      ),
    ).toBeVisible()
  })
})

describe('focus when the drawer opens', () => {
  test('Taken on Up next focuses the first time control', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: 'I took it, Morning Tablet at 09:00' }))
    await waitFor(() => expect(firstTimeControl()).toHaveFocus())
  })

  test('a row with nothing preselected focuses the title', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    const list = await doses()
    await user.click(within(list).getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Morning Tablet' })).toHaveFocus(),
    )
  })
})

describe('next actions', () => {
  test('groups saved statuses in time order, with status and time in the hero eyebrow', async () => {
    const now = '2026-11-14T06:00:00.000Z'
    schedulesApi(now, [
      {
        ...scheduleFor('09:00'),
        times: [
          { time: '10:00', quantity: 1 },
          { time: '09:00', quantity: 1 },
          { time: '08:00', quantity: 1 },
        ],
      },
    ])
    renderToday(now)
    const list = await doses()
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual(['To log · 2', 'Later today · 1'])
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.slice(0, 5)),
    ).toEqual(['08:00', '09:00', '10:00'])
    expect(screen.queryByRole('heading', { name: /^Logged/ })).not.toBeInTheDocument()
    expect(screen.getByText('Due now ·', { exact: false })).toHaveTextContent(/^Due now · 09:00$/)
  })

  describe('done-for-today line', () => {
    const skipped = (schedule: DailySchedule, dueAt: string): DoseOutcomeRecord => ({
      scheduleId: schedule.id,
      dueAt,
      outcome: 'Skipped',
      recordedAt: dueAt,
    })
    /** Today at `now` from a snapshot holding `records`. */
    function seed(now: string, schedule: DailySchedule, records: DoseOutcomeRecord[] = []) {
      schedulesApi(now, [schedule])
      client.setQueryData(
        scheduleKeys.snapshot(),
        { date: '2026-11-14', schedules: [schedule], records },
        { updatedAt: Date.now() },
      )
      renderToday(now)
    }
    const hero = () => screen.queryByRole('heading', { name: 'Up next', hidden: true })
    /** The line's whole slot: its chip and its text. */
    const line = () =>
      screen.queryAllByText(/^(All logged for today|Next is )/)[0]?.parentElement?.parentElement
    const lineIcon = () => line()?.querySelector('svg')

    // Catches tomorrow's dose taking the hero once today is all logged.
    test('373·B1: at 23:50 with every dose today logged, the line names the 00:30 dose tomorrow', async () => {
      const schedule = {
        ...scheduleFor('00:30'),
        times: [
          { time: '00:30', quantity: 1 },
          { time: '20:00', quantity: 1 },
        ],
      }
      seed('2026-11-14T20:50:00.000Z', schedule, [
        skipped(schedule, '2026-11-13T21:30:00.000Z'),
        skipped(schedule, '2026-11-14T17:00:00.000Z'),
      ])
      expect(await screen.findByRole('heading', { name: 'Logged · 2' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.getByText('All logged for today')).toBeVisible()
      expect(screen.getByText('Next is Morning Tablet on Sun 15 Nov at 00:30.')).toBeVisible()
      expect(lineIcon()).toHaveClass('lucide-check')
      expect(line()?.querySelector('a, button, h1, h2, h3, h4, [role=status]')).toBeNull()
    })

    test('373·B2: a next dose days away is named with its short day', async () => {
      const schedule = { ...scheduleFor('09:00'), weekdays: [2, 6] }
      seed('2026-11-14T18:00:00.000Z', schedule, [skipped(schedule, '2026-11-14T06:00:00.000Z')])
      expect(await screen.findByText('All logged for today')).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.getByText('Next is Morning Tablet on Tue 17 Nov at 09:00.')).toBeVisible()
    })

    test('373·B3: with no next dose the line is only "All logged for today"', async () => {
      const schedule = { ...scheduleFor('09:00'), endDate: '2026-11-14' }
      seed('2026-11-14T18:00:00.000Z', schedule, [skipped(schedule, '2026-11-14T06:00:00.000Z')])
      expect(await screen.findByText('All logged for today')).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.queryByText(/^Next is /)).not.toBeInTheDocument()
    })

    // Fri 13 Nov 22:00 still unlogged at Sat 10:30, past the 80-minute Up next window.
    const fridays = { ...scheduleFor('22:00'), startDate: '2026-11-01', weekdays: [5] }

    test("373·B4: with only yesterday's old To log doses, the line names only the next dose", async () => {
      seed('2026-11-14T07:30:00.000Z', fridays)
      expect(await screen.findByRole('heading', { name: 'To log · 1' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.queryByText('All logged for today')).not.toBeInTheDocument()
      expect(screen.getByText('Next is Morning Tablet on Fri 20 Nov at 22:00.')).toBeVisible()
      expect(lineIcon()).toHaveClass('lucide-calendar')
    })

    test("373·B3, B4: with only yesterday's To log doses and no next dose, neither shows", async () => {
      seed('2026-11-14T07:30:00.000Z', { ...fridays, endDate: '2026-11-14' })
      expect(await screen.findByRole('heading', { name: 'To log · 1' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(line()).toBeUndefined()
    })

    test('never shows while a dose due today is unresolved past the Up next window', async () => {
      seed('2026-11-14T08:00:00.000Z', scheduleFor('09:00'))
      expect(await screen.findByRole('heading', { name: 'To log · 1' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(line()).toBeUndefined()
    })

    // Catches the hero lingering, or animating out, after today's last dose is logged.
    test("logging today's last dose swaps the hero for the line at once", async () => {
      schedulesApi('2026-11-14T17:05:00.000Z', [scheduleFor('20:00')])
      const user = renderToday('2026-11-14T17:05:00.000Z')
      await doses()
      expect(hero()).toBeVisible()
      await user.click(
        screen.getByRole('button', { name: 'I skipped it, Morning Tablet at 20:00' }),
      )
      await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
      await waitFor(() => expect(screen.getByText('All logged for today')).toBeVisible())
      expect(hero()).not.toBeInTheDocument()
      expect(screen.getByText('Next is Morning Tablet on Sun 15 Nov at 20:00.')).toBeVisible()
    })
  })

  describe('Up next choice', () => {
    // 09:00 and 10:00; at 09:05 Up next is 09:00, Due now (#275).
    const twoDoses = () =>
      schedulesApi('2026-11-14T06:05:00.000Z', [
        {
          ...scheduleFor('09:00'),
          times: [
            { time: '09:00', quantity: 1 },
            { time: '10:00', quantity: 1 },
          ],
        },
      ])
    const button = (name: string) =>
      within(screen.getByRole('dialog', { name: 'Morning Tablet' })).getByRole('button', { name })

    // Catches the hero saving on tap, asking again, or opening with a locked answer.
    test.each([
      ['I took it', 'Save as taken', 'I skipped it instead', 'Save as skipped'],
      ['I skipped it', 'Save as skipped', 'I took it instead', 'Save as taken'],
    ])(
      '%s opens the drawer without asking again, and the answer can change, saving nothing',
      async (tapped, save, instead, otherSave) => {
        twoDoses()
        const writes: string[] = []
        server.events.on('request:start', ({ request }) => {
          if (request.method !== 'GET') writes.push(`${request.method} ${request.url}`)
        })
        const user = renderToday('2026-11-14T06:05:00.000Z')
        await doses()
        await user.click(screen.getByRole('button', { name: `${tapped}, Morning Tablet at 09:00` }))
        await screen.findByRole('dialog', { name: 'Morning Tablet' })
        expect(button(save)).toBeEnabled()
        expect(screen.queryByText('What happened?')).not.toBeInTheDocument()
        await user.click(button(instead))
        expect(button(otherSave)).toBeEnabled()
        expect(screen.queryByRole('button', { name: save })).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Close dose details' }))
        await waitFor(() =>
          expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
        )
        server.events.removeAllListeners('request:start')
        expect(writes).toEqual([])
        expect(screen.getByRole('heading', { name: 'To log · 1' })).toBeVisible()
      },
    )
  })

  // Catches the hero pulling its dose out of the list, or a count leaving it out.
  test.each([
    ['a Due now', '2026-11-14T06:35:00.000Z', /^Due now · 09:30$/],
    ['a Scheduled', '2026-11-14T08:00:00.000Z', /^Scheduled · 20:00$/],
  ])('%s featured dose stays in its group and its count', async (_, now, eyebrow) => {
    schedulesApi(now, [
      {
        ...scheduleFor('09:00'),
        times: [
          { time: '09:00', quantity: 1 },
          { time: '09:30', quantity: 1 },
          { time: '20:00', quantity: 1 },
        ],
      },
    ])
    renderToday(now)
    const list = await doses()
    const hero = screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot=card]')
    expect(within(hero as HTMLElement).getByText(/^(Due now|Scheduled) ·/)).toHaveTextContent(
      eyebrow,
    )
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual(['To log · 2', 'Later today · 1'])
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.slice(0, 5)),
    ).toEqual(['09:00', '09:30', '20:00'])
  })

  describe("yesterday's doses", () => {
    // #275 "Across midnight": Fri 13 Nov 23:30 unresolved, now Sat 14 Nov 00:10.
    const now = '2026-11-13T21:10:00.000Z'
    const lateNight = () =>
      schedulesApi(now, [{ ...scheduleFor('23:30'), startDate: '2026-11-13' }])

    // Catches the hero hiding its buttons for a dose due before today.
    test('To log shows its short day and the hero offers its buttons', async () => {
      lateNight()
      renderToday(now)
      const list = await doses()
      const hero = screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot=card]')
      expect(within(hero as HTMLElement).getByText(/^Not logged ·/)).toHaveTextContent(
        /^Not logged · 23:30 on Fri 13 Nov$/,
      )
      expect(
        screen.getByRole('button', { name: 'I took it, Morning Tablet at 23:30' }),
      ).toBeVisible()
      expect(
        screen.getByRole('button', { name: 'I skipped it, Morning Tablet at 23:30' }),
      ).toBeVisible()
      expect(
        within(list)
          .getAllByRole('heading', { level: 3 })
          .map((item) => item.textContent),
      ).toEqual(['To log · 1', 'Later today · 1'])
      expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(
        /^23:30.*Morning Tablet.*Fri 13 Nov · 1 tablet/,
      )
    })

    // Catches a save from Today naming no day, or leaving the dose on Today.
    test('saving it names its History date and removes it from Today', async () => {
      lateNight()
      const user = renderToday(now)
      await doses()
      await user.click(
        screen.getByRole('button', { name: 'I skipped it, Morning Tablet at 23:30' }),
      )
      await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
      expect(await screen.findByText('Morning Tablet 23:30 on Fri 13 Nov · Skipped')).toBeVisible()
      await waitFor(() =>
        expect(screen.queryByRole('heading', { name: /^To log/ })).not.toBeInTheDocument(),
      )
      // Logged lists only today's doses.
      expect(
        within(await doses())
          .getAllByRole('heading', { level: 3 })
          .map((item) => item.textContent),
      ).toEqual(['Later today · 1'])
    })
  })

  test('an empty day hides Up next even when a future dose exists', async () => {
    schedulesApi(initialNow, [{ ...scheduleFor('09:00'), startDate: '2026-11-15' }])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No doses scheduled today' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Up next' })).not.toBeInTheDocument()
  })
})

describe('empty states', () => {
  const otherMedicineId = '00000000-0000-4000-8000-000000000002'
  const emptyStateIcon = (name: string) =>
    document.querySelector(`[data-slot="empty-state"] .lucide-${name}`)
  const serveMedicines = (medicines: Medicine[]) => {
    client.setQueryData(medicineKeys.list(), medicines)
    server.use(http.get('/api/medicines', () => HttpResponse.json({ medicines })))
  }

  test('no medicines goes straight to the add Drawer', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No medications yet' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Add medication' })).toHaveAttribute(
      'href',
      '/medications?add',
    )
    expect(emptyStateIcon('pill')).toBeInTheDocument()
  })

  test('one medicine with no schedule points to logging and links to its setup', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([medicine])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No scheduled doses' })).toBeVisible()
    expect(screen.getByText('You can log a dose from Medications.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Set schedule' })).toHaveAttribute(
      'href',
      `/medications?schedule=${medicine.id}#schedule-heading`,
    )
    expect(emptyStateIcon('clock')).toBeInTheDocument()
  })

  test('several medicines with no schedule point to Medications', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([medicine, { ...medicine, id: otherMedicineId, label: 'Evening Tablet' }])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No scheduled doses' })).toBeVisible()
    expect(screen.getByText('You can log a dose from Medications.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open Medications' })).toHaveAttribute(
      'href',
      '/medications',
    )
    expect(emptyStateIcon('clock')).toBeInTheDocument()
  })

  test('a day with no dose says when the next one is, with no action', async () => {
    schedulesApi(initialNow, [{ ...scheduleFor('09:00'), startDate: '2026-11-15' }])
    serveMedicines([medicine])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No doses scheduled today' })).toBeVisible()
    expect(screen.getByText('Next is Morning Tablet on Sun 15 Nov at 09:00.')).toBeVisible()
    expect(emptyStateIcon('calendar')).toBeInTheDocument()
    expect(document.querySelector('[data-slot="empty-state-action"]')).not.toBeInTheDocument()
  })

  test('a day with no dose and no next dose shows only the heading', async () => {
    schedulesApi(initialNow, [{ ...scheduleFor('09:00'), confirmedAt: '2027-01-01T00:00:00.000Z' }])
    serveMedicines([medicine])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No doses scheduled today' })).toBeVisible()
    expect(screen.queryByText(/Next is/)).not.toBeInTheDocument()
  })

  test('Today drops the time zone line and keeps Refresh Today', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([medicine])
    renderToday()
    await screen.findByRole('heading', { name: 'No scheduled doses' })
    expect(screen.queryByText(/Istanbul time/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh Today' })).toBeVisible()
  })
})
