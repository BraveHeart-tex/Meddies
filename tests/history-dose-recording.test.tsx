import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import {
  setUpTodayHistory,
  search,
  schedule,
  now,
  dueOn,
  api,
  session,
  historyRow,
} from './helpers/today-history'
import { findLoadedButton } from './helpers/dose-forms'

vi.mock('next/navigation', () => ({
  useSearchParams: () => search,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayHistory()

const yesterday = '2026-11-05'
const recordFromHistory = async (
  user: ReturnType<typeof userEvent.setup>,
  outcome: 'Taken' | 'Skipped',
) => {
  await user.click(
    await screen.findByRole('button', {
      name: 'Record dose for Morning Tablet scheduled at 09:00 on Thu 5 Nov',
    }),
  )
  await user.click(
    await screen.findByRole('button', { name: outcome === 'Taken' ? 'I took it' : 'I skipped it' }),
  )
  await user.click(
    await findLoadedButton(outcome === 'Taken' ? 'Save as taken' : 'Save as skipped'),
  )
}

test.each([
  ['Taken', /^Morning Tablet 09:00 on Thu 5 Nov · Taken at \d\d:\d\d on Fri 6 Nov, 1 tablet$/],
  ['Skipped', /^Morning Tablet 09:00 on Thu 5 Nov · Skipped$/],
] as const)(
  'saving %s from a past History row updates that date and names its day (#278)',
  async (outcome, toast) => {
    const { state, dose } = api()
    const app = session({
      view: 'history',
      date: yesterday,
      history: { [yesterday]: [dose(yesterday)] },
    })
    expect(await screen.findByText('0 of 1 scheduled doses logged')).toBeVisible()
    await recordFromHistory(app.user, outcome)
    expect(await screen.findByText(toast)).toBeVisible()
    await waitFor(async () => expect(await historyRow(yesterday)).toHaveTextContent(outcome))
    expect(await historyRow(yesterday)).not.toHaveTextContent('Not logged')
    expect(screen.getByText('1 of 1 scheduled doses logged')).toBeVisible()
    expect(state.writes).toEqual([expect.objectContaining({ dueAt: dueOn(yesterday), outcome })])
  },
)

test('an unconfirmed save from a past History row shows Might not have saved, as on Today', async () => {
  const { dose } = api({ store: false, reply: async () => HttpResponse.json({}, { status: 503 }) })
  const app = session({
    view: 'history',
    date: yesterday,
    history: { [yesterday]: [dose(yesterday)] },
  })
  await recordFromHistory(app.user, 'Taken')
  expect(await screen.findByText('That might not have saved.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Try saving as taken again' })).toBeVisible()
  await app.user.click(screen.getByRole('button', { name: 'Close dose details' }))
  expect(await historyRow(yesterday)).toHaveTextContent('Might not have saved')
  expect(screen.getByText('0 of 1 scheduled doses logged')).toBeVisible()
})

test('a conflict from a past History row applies nothing and offers review, as on Today', async () => {
  const { state, dose } = api({
    store: false,
    reply: async () => {
      // Logged elsewhere first.
      state.records = [
        {
          scheduleId: schedule.id,
          dueAt: dueOn(yesterday),
          outcome: 'Skipped',
          recordedAt: now,
          revision: 0,
        },
      ]
      return HttpResponse.json({}, { status: 409 })
    },
  })
  const app = session({
    view: 'history',
    date: yesterday,
    history: { [yesterday]: [dose(yesterday)] },
  })
  await recordFromHistory(app.user, 'Taken')
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
  )
  const row = await historyRow(yesterday)
  await waitFor(() => expect(row).toHaveTextContent('Skipped'))
  expect(row).not.toHaveTextContent('Taken')
  expect(row).toHaveTextContent("This dose is already logged. Check what's saved.")
  expect(within(row).getByRole('button', { name: "Check what's saved" })).toBeVisible()
})
