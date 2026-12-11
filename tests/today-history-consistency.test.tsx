import { PrivateQueryHandoff } from '@/lib/private-query-handoff'
import { dehydrate, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { scheduleKeys } from '../src/features/schedules/queries'
import { createQueryClient } from '../src/lib/session-query-client'
import { server } from './helpers/msw-server'
import {
  setUpTodayHistory,
  search,
  schedule,
  today,
  now,
  dueOn,
  takenRecord,
  api,
  deferred,
  client,
  session,
  todayRow,
  historyRow,
  correctToSkipped,
} from './helpers/today-history'
import { findLoadedButton } from './helpers/dose-forms'

vi.mock('next/navigation', () => ({
  useSearchParams: () => search,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayHistory()

test('a save confirmed on Today shows on its cached History date without a reload', async () => {
  const { dose } = api()
  const app = session({ history: { [today]: [dose(today)] } })
  await app.user.click(
    await screen.findByRole('button', { name: /^Record dose for Morning Tablet/ }),
  )
  await app.user.click(await screen.findByRole('button', { name: 'I took it' }))
  // The Taken form loads after Today's first render (#660).
  await app.user.click(await findLoadedButton('Save as taken'))
  expect(await screen.findByText(/Morning Tablet 09:00 · Taken at 09:05/)).toBeVisible()
  // Held so the History view shows its cache, not a fresh read.
  server.use(http.get('/api/schedules/history', () => new Promise<Response>(() => {})))
  app.open('history')
  expect(await historyRow(today)).toHaveTextContent('Taken')
  expect(await historyRow(today)).not.toHaveTextContent('Not logged')
})

test('a correction confirmed on History updates Today and its own date without a reload', async () => {
  const { dose } = api({ records: [takenRecord(today)] })
  const app = session({ view: 'history', today: true, history: { [today]: [dose(today)] } })
  await correctToSkipped(app.user)
  expect(await screen.findByText(/Morning Tablet 09:00 · Changed to Skipped/)).toBeVisible()
  expect(await historyRow(today)).toHaveTextContent('Skipped')
  // Held so Today shows its cached snapshot, not a fresh read.
  server.use(http.get('/api/schedules', () => new Promise<Response>(() => {})))
  app.open('today')
  expect(await todayRow()).toHaveTextContent('Skipped')
})

test('a pending then unconfirmed save shows its badge on both Today and History (#127)', async () => {
  const held = deferred()
  const { dose } = api({
    store: false,
    reply: async () => {
      await held.promise
      return HttpResponse.json({}, { status: 503 })
    },
  })
  const app = session({ history: { [today]: [dose(today)] } })
  await app.user.click(
    await screen.findByRole('button', { name: /^Record dose for Morning Tablet/ }),
  )
  await app.user.click(await screen.findByRole('button', { name: 'I took it' }))
  await app.user.click(screen.getByRole('button', { name: 'Save as taken' }))
  expect(await todayRow()).toHaveTextContent('Saving · Taken')
  app.open('history')
  expect(await historyRow(today)).toHaveTextContent('Saving · Taken')
  app.open('today')
  expect(await todayRow()).toHaveTextContent('Saving · Taken')
  app.open('history')
  await act(async () => held.release())
  await waitFor(async () =>
    expect(await historyRow(today)).toHaveTextContent('Might not have saved'),
  )
  app.open('today')
  expect(await todayRow()).toHaveTextContent('Might not have saved')
})

test('a lost History correction response checks that date and confirms without a duplicate', async () => {
  const yesterday = '2026-11-05'
  const { state, dose } = api({
    records: [takenRecord(yesterday)],
    reply: async () => HttpResponse.json({}, { status: 503 }),
  })
  const app = session({
    view: 'history',
    date: yesterday,
    history: { [yesterday]: [dose(yesterday)] },
  })
  await correctToSkipped(app.user)
  expect(
    await screen.findByText(/Morning Tablet 09:00 on Thu 5 Nov · Changed to Skipped/),
  ).toBeVisible()
  expect(await historyRow(yesterday)).toHaveTextContent('Skipped')
  expect(await historyRow(yesterday)).not.toHaveTextContent('Might not have saved')
  expect(new Set(state.reads.history)).toEqual(new Set([yesterday]))
  expect(state.writes).toHaveLength(1)
})

test('any later read of a past History date confirms its unconfirmed correction once', async () => {
  const yesterday = '2026-11-05'
  const { state, dose } = api({
    records: [takenRecord(yesterday)],
    store: false,
    reply: async () => HttpResponse.json({}, { status: 503 }),
  })
  const app = session({
    view: 'history',
    date: yesterday,
    history: { [yesterday]: [dose(yesterday)] },
  })
  await correctToSkipped(app.user)
  expect(await screen.findByText('That might not have saved.')).toBeVisible()
  await app.user.click(screen.getByRole('button', { name: 'Close dose details' }))
  expect(await historyRow(yesterday)).toHaveTextContent('Might not have saved')
  // The first attempt did reach the server after all.
  state.records = [
    {
      scheduleId: schedule.id,
      dueAt: dueOn(yesterday),
      outcome: 'Skipped',
      recordedAt: now,
      revision: 1,
      actionId: String(state.writes[0].actionId),
    },
  ]
  app.open('medications')
  fireEvent(window, new Event('offline'))
  fireEvent(window, new Event('online'))
  expect(
    await screen.findByText('Morning Tablet 09:00 on Thu 5 Nov · already saved as skipped'),
  ).toBeVisible()
  expect(state.reads.history.filter((date) => date === yesterday).length).toBeGreaterThan(1)
  app.open('history', yesterday)
  expect(await historyRow(yesterday)).toHaveTextContent('Skipped')
  expect(await historyRow(yesterday)).not.toHaveTextContent('Might not have saved')
  expect(screen.getAllByText(/already saved as skipped/)).toHaveLength(1)
  expect(state.writes).toHaveLength(1)
})

test('a result with no drawer watching names Today for a dose due today', async () => {
  const held = deferred()
  api({
    store: false,
    reply: async () => {
      await held.promise
      return HttpResponse.json({}, { status: 503 })
    },
  })
  const app = session()
  await app.user.click(
    await screen.findByRole('button', { name: /^Record dose for Morning Tablet/ }),
  )
  await app.user.click(await screen.findByRole('button', { name: 'I took it' }))
  await app.user.click(screen.getByRole('button', { name: 'Save as taken' }))
  app.open('medications')
  await act(async () => held.release())
  expect(
    await screen.findByText('Morning Tablet 09:00 · might not have saved. Open Today to try again'),
  ).toBeVisible()
})

test.each([
  [503, 'might not have saved. Open History for Thu 5 Nov to try again'],
  [409, "not saved. Open History for Thu 5 Nov to check what's saved"],
])(
  'a %i with no drawer watching names the History date of a past dose',
  async (status, message) => {
    const yesterday = '2026-11-05'
    const held = deferred()
    const { dose } = api({
      records: [takenRecord(yesterday)],
      store: false,
      reply: async () => {
        await held.promise
        return HttpResponse.json({}, { status })
      },
    })
    const app = session({
      view: 'history',
      date: yesterday,
      history: { [yesterday]: [dose(yesterday)] },
    })
    await correctToSkipped(app.user)
    app.open('medications')
    await act(async () => held.release())
    expect(await screen.findByText(`Morning Tablet 09:00 · ${message}`)).toBeVisible()
  },
)

test('a definite rejection clears only that save and writes no cache', async () => {
  const yesterday = '2026-11-05'
  const held = deferred()
  const { state, dose } = api({
    records: [takenRecord(yesterday)],
    store: false,
    reply: async (body) => {
      if (body.dueAt === dueOn(yesterday)) return HttpResponse.json({}, { status: 400 })
      await held.promise
      return null
    },
  })
  const history = { [yesterday]: [dose(yesterday)], [today]: [dose(today)] }
  const app = session({ history })
  await app.user.click(
    await screen.findByRole('button', { name: /^Record dose for Morning Tablet/ }),
  )
  await app.user.click(await screen.findByRole('button', { name: 'I took it' }))
  await app.user.click(screen.getByRole('button', { name: 'Save as taken' }))
  app.open('history', yesterday)
  await correctToSkipped(app.user)
  expect(await screen.findByText(/can't be skipped any more/)).toBeVisible()
  expect(await historyRow(yesterday)).toHaveTextContent('Taken')
  expect(await historyRow(yesterday)).not.toHaveTextContent(/Saving|Might not have saved|Skipped/)
  expect(client.getQueryData(scheduleKeys.history(yesterday))).toEqual(history[yesterday])
  // Today's own save is still pending, untouched by the rejection.
  app.open('history', today)
  expect(await historyRow(today)).toHaveTextContent('Saving · Taken')
  await act(async () => held.release())
  await waitFor(async () => expect(await historyRow(today)).toHaveTextContent('Taken 09:05'))
  expect(state.writes).toHaveLength(2)
})

test('a server-streamed History date confirms a matching unconfirmed correction', async () => {
  const yesterday = '2026-11-05'
  const { state, dose } = api({
    records: [takenRecord(yesterday)],
    store: false,
    reply: async () => HttpResponse.json({}, { status: 503 }),
  })
  const app = session({
    view: 'history',
    date: yesterday,
    history: { [yesterday]: [dose(yesterday)] },
  })
  await correctToSkipped(app.user)
  expect(await screen.findByText('That might not have saved.')).toBeVisible()
  await app.user.click(screen.getByRole('button', { name: 'Close dose details' }))
  expect(await historyRow(yesterday)).toHaveTextContent('Might not have saved')
  // The History page streams this date again from the server, now with the first attempt's record.
  state.records = [
    {
      scheduleId: schedule.id,
      dueAt: dueOn(yesterday),
      outcome: 'Skipped',
      recordedAt: now,
      revision: 1,
      actionId: String(state.writes[0].actionId),
    },
  ]
  const streamed = createQueryClient()
  streamed.setQueryData(scheduleKeys.history(yesterday), [dose(yesterday)], {
    updatedAt: Date.now() + 1_000,
  })
  render(
    <QueryClientProvider client={client}>
      <PrivateQueryHandoff state={dehydrate(streamed)}>
        <span />
      </PrivateQueryHandoff>
    </QueryClientProvider>,
  )
  expect(
    await screen.findByText('Morning Tablet 09:00 on Thu 5 Nov · already saved as skipped'),
  ).toBeVisible()
  expect(await historyRow(yesterday)).not.toHaveTextContent('Might not have saved')
  expect(state.writes).toHaveLength(1)
  streamed.clear()
})
