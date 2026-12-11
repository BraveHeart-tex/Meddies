import { act, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { readFreshHistoryDay, scheduleKeys } from '../src/features/schedules/queries'
import { endSessionSaves } from '../src/lib/session-saves'
import { server } from './helpers/msw-server'
import {
  api,
  client,
  deferred,
  session,
  setUpTodayHistory,
  search,
  today,
  todayRow,
  historyRow,
  takenRecord,
} from './helpers/today-history'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => search,
}))
setUpTodayHistory()

async function openClear(user: ReturnType<typeof session>['user']) {
  await user.click(await screen.findByRole('button', { name: /^Review dose for Morning Tablet/ }))
  await user.click(await screen.findByRole('button', { name: 'Clear dose' }))
  expect(await screen.findByText('Clear this dose?')).toBeVisible()
}
const receipt = (body: Record<string, unknown>) => ({
  scheduleId: body.scheduleId,
  dueAt: body.dueAt,
  actionId: body.actionId,
  revision: Number(body.expectedRevision) + 1,
  clearedAt: '2026-11-06T06:05:00.000Z',
})

test('Today and History offer Clear for recorded doses, naming what goes; Cancel sends nothing and preserves the outcome', async () => {
  const { state, dose } = api({ records: [takenRecord(today)] })
  const writes: Record<string, unknown>[] = []
  server.use(
    http.delete('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      writes.push(body)
      state.records = []
      return HttpResponse.json({ record: receipt(body) })
    }),
  )
  const app = session({ today: true, history: { [today]: [dose(today)] } })
  await openClear(app.user)
  // The confirm names what goes (715·A13).
  expect(
    screen.getByText('Its time (09:00) and amount go, and you can log it again afterwards.'),
  ).toBeVisible()
  await app.user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(writes).toEqual([])
  expect(await todayRow()).toHaveTextContent('Taken')
  await app.user.click(screen.getByRole('button', { name: 'Close dose details' }))
  state.records = [
    { ...takenRecord(today, 1), outcome: 'Skipped', recordedAt: '2026-11-06T06:05:00.000Z' },
  ]
  await act(async () => {
    await readFreshHistoryDay(client, today)
  })
  app.open('history')
  await openClear(app.user)
  expect(screen.getByText('Its skip goes, and you can log it again afterwards.')).toBeVisible()
  await app.user.click(screen.getByRole('button', { name: 'Clear dose' }))
  expect(await screen.findByText('Morning Tablet 09:00 · Cleared')).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({ expectedOutcome: 'Skipped' })
  expect(client.getQueryData(scheduleKeys.history(today))).toEqual([
    expect.objectContaining({ status: 'Not logged' }),
  ])
})

test('a rejected or missing clear receipt publishes nothing; an absent outcome never confirms and retry resends the original preconditions', async () => {
  const { state } = api({ records: [takenRecord(today, 3)] })
  const writes: Record<string, unknown>[] = []
  server.use(
    http.delete('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      writes.push(body)
      if (writes.length === 1) return new HttpResponse(null, { status: 400 })
      if (writes.length === 2) {
        state.records = []
        return HttpResponse.json({ record: { ...receipt(body), actionId: crypto.randomUUID() } })
      }
      return HttpResponse.json({ record: receipt(body) })
    }),
  )
  const app = session()
  await openClear(app.user)
  await app.user.click(screen.getByRole('button', { name: 'Clear dose' }))
  expect(await screen.findByText('Not saved.')).toBeVisible()
  expect(await todayRow()).toHaveTextContent('Taken')
  await app.user.click(screen.getByRole('button', { name: 'Clear dose' }))
  expect(await screen.findByText('That might not have saved.')).toBeVisible()
  act(() => window.dispatchEvent(new Event('focus')))
  await waitFor(() => expect(state.reads.today).toBeGreaterThan(1))
  expect(screen.queryByText('Morning Tablet 09:00 · Cleared')).not.toBeInTheDocument()
  await app.user.click(screen.getByRole('button', { name: 'Try clearing again' }))
  expect(await screen.findByText('Morning Tablet 09:00 · Cleared')).toBeVisible()
  expect(writes[2]).toEqual(writes[1])
  expect(writes[2]).toMatchObject({ expectedOutcome: 'Taken', expectedRevision: 3 })
})

test('clear stays pending and unconfirmed across navigation; session end drops a late response and receipt', async () => {
  const held = deferred()
  const { dose } = api({ records: [takenRecord(today)] })
  let attempts = 0
  server.use(
    http.delete('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      if (++attempts === 1) return new HttpResponse(null, { status: 503 })
      await held.promise
      return HttpResponse.json({ record: receipt(body) })
    }),
  )
  const app = session({ history: { [today]: [dose(today)] } })
  await openClear(app.user)
  await app.user.click(screen.getByRole('button', { name: 'Clear dose' }))
  expect(await screen.findByText('That might not have saved.')).toBeVisible()
  server.use(http.get('/api/schedules/history', () => HttpResponse.json({ doses: [] })))
  app.open('history')
  await act(async () => {
    await readFreshHistoryDay(client, today)
  })
  expect(client.getQueryData(scheduleKeys.history(today))).toHaveLength(1)
  await act(async () => {
    await readFreshHistoryDay(client, '2026-11-05')
  })
  expect(client.getQueryData(scheduleKeys.history('2026-11-05'))).toEqual([])
  expect(await historyRow(today)).toHaveTextContent('Might not have saved')
  app.open('today')
  expect(await todayRow()).toHaveTextContent('Might not have saved')
  await app.user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
  await app.user.click(await screen.findByRole('button', { name: 'Try clearing again' }))
  expect(await todayRow()).toHaveTextContent('Clearing')
  app.open('medications')
  app.open('today')
  expect(await todayRow()).toHaveTextContent('Clearing')
  app.open('medications')
  endSessionSaves(client)
  client.clear()
  await act(async () => held.release())
  await waitFor(() => expect(attempts).toBe(2))
  expect(client.getQueryCache().getAll()).toHaveLength(0)
  expect(screen.queryByText('Morning Tablet 09:00 · Cleared')).not.toBeInTheDocument()
})

test('a stale clear refreshes the current outcome and requires explicit review before another change', async () => {
  const { state } = api({ records: [takenRecord(today)] })
  let attempts = 0
  server.use(
    http.delete('/api/schedules', () => {
      attempts++
      state.records = [
        { ...takenRecord(today, 1), outcome: 'Skipped', recordedAt: '2026-11-06T06:05:00.000Z' },
      ]
      return new HttpResponse(null, { status: 409 })
    }),
  )
  const app = session()
  await openClear(app.user)
  await app.user.click(screen.getByRole('button', { name: 'Clear dose' }))
  expect(await screen.findByRole('button', { name: "Check what's saved" })).toBeVisible()
  expect(await todayRow()).toHaveTextContent('Skipped')
  await app.user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
  expect(screen.queryByRole('button', { name: 'Clear dose' })).not.toBeInTheDocument()
  await app.user.click(screen.getByRole('button', { name: "Check what's saved" }))
  expect(attempts).toBe(1)
})
