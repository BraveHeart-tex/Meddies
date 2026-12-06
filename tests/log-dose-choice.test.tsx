import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import type { DoseOutcomeRecord } from '../src/features/schedules/contract'
import { server } from './helpers/msw-server'
import { openTakenTimes } from './helpers/taken-time'
import {
  api,
  magnesium,
  renderDetail,
  renderToday,
  schedule,
  setUpUnscheduledDoses,
} from './helpers/unscheduled-doses'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpUnscheduledDoses()

// Regression #593: Log a dose hid unresolved scheduled doses and always logged an extra one.
test('Log a dose offers today’s unresolved doses and only the next Scheduled dose', async () => {
  const records: DoseOutcomeRecord[] = []
  const state = api({
    schedules: [
      {
        ...schedule,
        times: ['08:00', '09:55', '14:00', '20:00'].map((time) => ({ time, quantity: 1 })),
      },
    ],
    records,
  })
  server.use(
    http.put('/api/schedules', async ({ request }) => {
      const record = {
        ...((await request.json()) as Record<string, unknown>),
        revision: 0,
      } as DoseOutcomeRecord
      records.push(record)
      return HttpResponse.json({ record })
    }),
  )
  const user = renderDetail(magnesium)
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  const drawer = await screen.findByRole('dialog', { name: 'Magnesium' })
  expect(within(drawer).getByRole('group', { name: 'Which dose did you take?' })).toBeVisible()
  for (const time of ['08:00', '09:55', '14:00']) {
    expect(within(drawer).getByRole('button', { name: `The ${time} dose` })).toBeVisible()
  }
  expect(within(drawer).queryByRole('button', { name: 'The 20:00 dose' })).not.toBeInTheDocument()
  expect(within(drawer).getByRole('button', { name: 'Not on a schedule' })).toBeVisible()
  expect(within(drawer).getByRole('button', { name: 'Choose a dose' })).toBeDisabled()
  expect(within(drawer).queryByRole('button', { name: /skip/i })).not.toBeInTheDocument()
  within(drawer).getByRole('button', { name: 'The 08:00 dose' }).focus()
  await user.keyboard('{ArrowDown}{ArrowDown}')
  expect(within(drawer).getByRole('button', { name: 'The 14:00 dose' })).toHaveFocus()
  await user.keyboard('{Enter}')
  const taken = await screen.findByRole('dialog', { name: 'Magnesium' })
  expect(within(taken).queryByText('Which dose did you take?')).not.toBeInTheDocument()
  expect(within(taken).queryByRole('button', { name: /skip/i })).not.toBeInTheDocument()
  await within(taken).findByRole('button', { name: /^Taken at/ })
  await openTakenTimes(user, taken)
  await user.click(within(taken).getByRole('button', { name: 'Earlier' }))
  expect(within(taken).getByRole('group', { name: 'Day' })).toHaveTextContent(
    'Fri 13 NovSat 14 Nov',
  )
  await user.click(within(taken).getByRole('button', { name: 'Now · 10:00' }))
  await user.click(within(taken).getByRole('button', { name: 'Save as taken' }))
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Magnesium' })).not.toBeInTheDocument(),
  )
  expect(records).toEqual([
    expect.objectContaining({
      scheduleId: schedule.id,
      dueAt: '2026-11-14T11:00:00.000Z',
      outcome: 'Taken',
      takenAt: '2026-11-14T07:00:00.000Z',
      quantity: 1,
    }),
  ])
  expect(state.writes).toHaveLength(0)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Log a dose' })).toHaveFocus())
})

// The chosen occurrence and its details survive navigation; confirmation away ends the draft.
test('a scheduled Log a dose draft returns to Taken and a save away does not reopen it', async () => {
  const records: DoseOutcomeRecord[] = []
  api({ schedules: [{ ...schedule, times: [{ time: '14:00', quantity: 1 }] }], records })
  let confirm!: () => void
  let started = false
  const held = new Promise<void>((resolve) => {
    confirm = resolve
  })
  server.use(
    http.put('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      started = true
      await held
      const record = { ...body, revision: 0 } as DoseOutcomeRecord
      records.push(record)
      return HttpResponse.json({ record })
    }),
  )
  const user = renderDetail(magnesium)
  await user.click(await screen.findByRole('button', { name: 'Log a dose' }))
  await user.click(screen.getByRole('button', { name: 'The 14:00 dose' }))
  await user.click(await screen.findByRole('button', { name: 'More: Amount' }))
  cleanup()
  const returning = renderDetail(magnesium)
  const drawer = await screen.findByRole('dialog', { name: 'Magnesium' })
  expect(within(drawer).getByLabelText(/^Amount/)).toHaveValue('1½')
  expect(within(drawer).queryByText('Which dose did you take?')).not.toBeInTheDocument()
  await returning.click(within(drawer).getByRole('button', { name: 'Save as taken' }))
  await waitFor(() => expect(started).toBe(true))
  cleanup()
  renderToday()
  confirm()
  expect(
    await screen.findByRole('button', { name: /^Review dose for Magnesium scheduled at 14:00/ }),
  ).toBeVisible()
  cleanup()
  renderDetail(magnesium)
  await screen.findByRole('button', { name: 'Log a dose' })
  expect(screen.queryByRole('dialog', { name: 'Magnesium' })).not.toBeInTheDocument()
})
