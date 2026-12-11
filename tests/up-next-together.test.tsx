import { screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import type { DailySchedule } from '../src/features/schedules/contract'
import { server } from './helpers/msw-server'
import {
  advance,
  client,
  doses,
  medicine,
  renderToday,
  scheduleFor,
  schedulesApi,
  setUpTodayClient,
} from './helpers/today-schedule'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()

// 09:05 in Istanbul (UTC+3).
const now = '2026-11-14T06:05:00.000Z'

/** Today at 09:05 with one medication per entry, each taken once a day at its time. */
async function today(times: Record<string, string>) {
  const entries = Object.entries(times).map(([label, time], index) => {
    const id = `00000000-0000-4000-8000-00000000000${index + 1}`
    const schedule: DailySchedule = {
      ...scheduleFor(time),
      id: `00000000-0000-4000-8000-0000000000a${index + 1}`,
      medicineId: id,
    }
    return { medicine: { ...medicine, id, label }, schedule }
  })
  const medicines = entries.map((entry) => entry.medicine)
  schedulesApi(
    now,
    entries.map((entry) => entry.schedule),
  )
  server.use(http.get('/api/medicines', () => HttpResponse.json({ medicines })))
  client.setQueryData(medicineKeys.list(), medicines, { updatedAt: Date.now() })
  const user = renderToday(now)
  return { user, list: await doses() }
}

const trigger = (label: string) =>
  screen.getByRole('button', { name: new RegExp(`^(Record|Review) dose for ${label} `) })
const headings = (list: HTMLElement) =>
  within(list)
    .getAllByRole('heading')
    .map((heading) => heading.textContent)

// Catches a dose named both in the card and below it, and an emptied To log staying on screen.
test('238·A1: the card names each dose due together and the lists leave them out', async () => {
  const { list } = await today({ Zinc: '09:00', Cetirizine: '09:00', Iron: '20:00' })
  expect(headings(list)).toEqual([
    'Up next',
    '09:00 · Zinc',
    '09:00 · Cetirizine',
    'Later today · 1',
    '20:00 · Iron',
  ])
  expect(trigger('Zinc')).toHaveAccessibleDescription('Due now · 09:00')
})

test("238·A1: a dose's row in the card opens its own drawer and gets focus back", async () => {
  const { user } = await today({ Zinc: '09:00', Cetirizine: '09:00' })
  await user.click(trigger('Cetirizine'))
  const dialog = await screen.findByRole('dialog', { name: 'Cetirizine' })
  expect(within(dialog).getByText('What happened?')).toBeVisible()
  await user.click(within(dialog).getByRole('button', { name: 'Close dose details' }))
  await waitFor(() => expect(trigger('Cetirizine')).toHaveFocus())
})

// Catches the row remounting on its way out of the card, which closes the drawer.
test('an open drawer stays open when a later dose takes over the card', async () => {
  const { user } = await today({ Zinc: '09:00', Cetirizine: '09:00', Iron: '09:10' })
  await user.click(trigger('Cetirizine'))
  const dialog = await screen.findByRole('dialog', { name: 'Cetirizine' })
  await user.click(within(dialog).getByRole('button', { name: 'I took it' }))
  await advance(6 * 60_000)
  expect(screen.getByRole('heading', { name: 'To log · 3', hidden: true })).toBeInTheDocument()
  expect(dialog).toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'Save as taken' })).toBeVisible()
  await user.click(within(dialog).getByRole('button', { name: 'Close dose details' }))
  await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(trigger('Cetirizine')).toHaveFocus())
})

// Catches focus falling to the page once the button that opened the drawer is gone.
test('closing a drawer opened from Up next returns focus to the row after the card takes rows', async () => {
  const { user } = await today({ Zinc: '09:00', Cetirizine: '09:10', Iron: '09:10' })
  await user.click(screen.getByRole('button', { name: 'I took it, Zinc at 09:00' }))
  const dialog = await screen.findByRole('dialog', { name: 'Zinc' })
  await advance(6 * 60_000)
  expect(screen.queryByRole('button', { name: /^I took it, /, hidden: true })).toBeNull()
  await user.click(within(dialog).getByRole('button', { name: 'Close dose details' }))
  await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(trigger('Zinc')).toHaveFocus())
})

test("saving a dose from the card moves focus to that dose's row in Logged", async () => {
  const { user, list } = await today({ Zinc: '09:00', Cetirizine: '09:00', Iron: '09:00' })
  await user.click(trigger('Zinc'))
  await user.click(await screen.findByRole('button', { name: 'I skipped it' }))
  await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Zinc' })).toBeNull())
  expect(headings(list)).toEqual([
    'Up next',
    '09:00 · Cetirizine',
    '09:00 · Iron',
    'Logged · 1',
    '09:00 · Zinc',
  ])
  await waitFor(() => expect(trigger('Zinc')).toHaveFocus())
  expect(trigger('Zinc')).toHaveAccessibleName(/^Review dose/)
})
