import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { DoseActions } from '@/features/schedules/dose-actions'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { SchedulingClockProvider } from '@/features/schedules/scheduling-clock'
import { createQueryClient } from '@/lib/session-query-client'
import { server } from './helpers/msw-server'

// A saved dose opens in the logging form set to what is saved (515·A1).

const record = {
  outcome: 'Taken' as const,
  scheduleId: 'schedule',
  dueAt: '2026-11-14T05:00:00.000Z',
  takenAt: '2026-11-14T05:05:42.123Z',
  quantity: 1,
  revision: 4,
}
const dose: Extract<DoseOccurrence, { status: 'Taken' }> = {
  id: 'dose',
  scheduleId: record.scheduleId,
  medicineId: 'medicine',
  dueAt: record.dueAt,
  quantity: 1,
  status: 'Taken',
  record,
}
const medicine = { id: 'medicine', label: 'Magnesium', unit: 'tablet' as const, strength: null }

async function openReview(start = dose) {
  const client = createQueryClient()
  const view = (entry = dose) => (
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow="2026-11-14T07:00:00.000Z">
        <DoseActions dose={entry} medicine={medicine} todayDate="2026-11-14" />
      </SchedulingClockProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(view(start))
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
  const dialog = screen.getByRole('dialog', { name: 'Magnesium' })
  const review = within(dialog)
  // The review is the Taken form, which loads after the drawer opens (#660).
  const amount = await review.findByRole('textbox', { name: 'Amount' })
  const footer = () => dialog.querySelector('[data-slot="drawer-footer"]')
  const takenAt = () => review.getByRole('button', { name: /^Taken at\b/ })
  const choice = (name: string) => review.getByRole('button', { name: new RegExp(`^${name}$`) })
  return {
    user,
    dialog,
    review,
    amount,
    footer,
    takenAt,
    choice,
    update: (entry: typeof dose) => rerender(view(entry)),
  }
}

// Catches review opening a summary instead of the form, a footer before any change, or Clear
// dose leaving its place under the divider.
test('a Taken review opens the logging form set to what is saved, with no footer', async () => {
  const { review, amount, footer, takenAt, choice } = await openReview()
  expect(choice('I took it')).toHaveAttribute('aria-pressed', 'true')
  expect(choice('I skipped it')).toHaveAttribute('aria-pressed', 'false')
  expect(review.queryByText(/^Saved\b/)).toBeNull()
  expect(takenAt()).toHaveTextContent('Taken at08:05 today5 min after scheduled')
  expect(takenAt()).toHaveAttribute('aria-expanded', 'false')
  expect(amount).toHaveValue('1')
  expect(review.queryByRole('button', { name: /^Save/ })).toBeNull()
  expect(footer()).toBeNull()
  const clear = review.getByRole('button', { name: 'Clear dose' })
  // Last in the drawer, after the Amount row.
  expect(clear.parentElement?.nextElementSibling).toBeNull()
  expect(amount.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

const quickPicks = (review: ReturnType<typeof within>) =>
  within(review.getByRole('group', { name: 'Taken at' }))
    .getAllByRole('button')
    .map((button) => button.textContent)

// Catches review offering fewer picks than logging, or a quick pick that leaves the row open.
test('a Taken review offers the logging quick picks; one tap picks and closes the row', async () => {
  const { user, review, takenAt } = await openReview()
  await user.click(takenAt())
  expect(quickPicks(review)).toEqual([
    'Now · 10:00',
    '10 min ago',
    '30 min ago',
    '1 hour ago',
    'At 08:00',
    'Earlier',
  ])
  await user.click(review.getByRole('button', { name: '1 hour ago' }))
  expect(takenAt()).toHaveAttribute('aria-expanded', 'false')
  expect(takenAt()).toHaveTextContent('Taken at09:00 todaySaved 08:05')
  await user.click(takenAt())
  await user.click(review.getByRole('button', { name: 'At 08:00' }))
  expect(takenAt()).toHaveAttribute('aria-expanded', 'false')
  expect(takenAt()).toHaveTextContent('Taken at08:00 todaySaved 08:05')
})

// Catches Now or "ago" picks, or a day outside the dose's allowed days, on an older dose.
test('a review where Now is not allowed offers its scheduled time, allowed days and Time', async () => {
  const dueAt = '2026-11-12T05:00:00.000Z'
  const older = {
    ...dose,
    dueAt,
    record: { ...record, dueAt, takenAt: '2026-11-12T05:20:00.000Z' },
  }
  const { user, review, takenAt } = await openReview(older)
  expect(takenAt()).toHaveTextContent('Taken at08:20 on Thu 12 Nov20 min after scheduled')
  await user.click(takenAt())
  expect(quickPicks(review)).toEqual(['At 08:00'])
  expect(review.queryByRole('button', { name: /^Now|ago$|^Earlier$/ })).toBeNull()
  const days = within(review.getByRole('group', { name: 'Day' })).getAllByRole('button')
  expect(days.map((day) => day.textContent)).toEqual(['Wed 11 Nov', 'Thu 12 Nov', 'Fri 13 Nov'])
  expect(review.getByRole('combobox', { name: 'Taken time in Istanbul hour' })).toBeVisible()
  await user.click(review.getByRole('button', { name: 'At 08:00' }))
  expect(takenAt()).toHaveAttribute('aria-expanded', 'false')
  expect(takenAt()).toHaveTextContent('Taken at08:00 on Thu 12 NovSaved 08:20 Thu 12 Nov')
})

// Catches a berry-only change or "Changed" tag in place of the saved value, a Save before any
// change, Clear dose beside unsaved changes, or Cancel leaving the change behind.
test('a change keeps the saved value under it; Cancel returns to what is saved', async () => {
  const { user, review, amount, footer, takenAt } = await openReview()
  await user.click(takenAt())
  await user.click(review.getByRole('button', { name: '30 min ago' }))
  await user.click(review.getByRole('button', { name: 'More: Amount' }))
  expect(takenAt()).toHaveTextContent('Taken at09:30 todaySaved 08:05')
  expect(amount).toHaveValue('1½')
  expect(review.getByText('Saved 1 tablet')).toBeVisible()
  expect(amount).toHaveAccessibleDescription(/Saved 1\stablet$/)
  expect(review.queryByText(/Changed/)).toBeNull()
  expect(review.queryByRole('button', { name: 'Clear dose' })).toBeNull()
  const save = within(footer() as HTMLElement).getByRole('button', { name: 'Save changes' })
  expect(save).toBeEnabled()
  await user.click(within(footer() as HTMLElement).getByRole('button', { name: 'Cancel' }))
  expect(takenAt()).toHaveTextContent('Taken at08:05 today5 min after scheduled')
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveValue('1')
  expect(review.queryByText(/^Saved\b/)).toBeNull()
  expect(footer()).toBeNull()
  expect(review.getByRole('button', { name: 'Clear dose' })).toBeVisible()
  await waitFor(() => expect(takenAt()).toHaveFocus())
})

test('a review save problem shows in the pinned footer above Save changes', async () => {
  server.use(http.patch('/api/schedules', () => HttpResponse.json({}, { status: 400 })))
  const { user, dialog, review, footer } = await openReview()
  await user.click(review.getByRole('button', { name: 'Fewer: Amount' }))
  const save = review.getByRole('button', { name: 'Save changes' })
  const body = dialog.querySelector('[data-slot="drawer-content"]')
  expect(body?.nextElementSibling).toBe(footer())
  await user.click(save)
  const problem = await review.findByText('Not saved.')
  expect(footer()).toContainElement(problem)
  expect(problem.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

// Catches the form keeping stale values before a change, or a save losing the first change's
// revision or the intake's exact instant.
test('a review starts from the latest saved dose until the first change pins it', async () => {
  const patches: unknown[] = []
  server.use(
    http.patch('/api/schedules', async ({ request }) => {
      patches.push(await request.json())
      return HttpResponse.json({}, { status: 400 })
    }),
  )
  const { user, review, update } = await openReview()
  update({ ...dose, record: { ...record, quantity: 2, revision: 3 } })
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveValue('2')
  update(dose)
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveValue('1')
  await user.click(review.getByRole('button', { name: 'More: Amount' }))
  update({ ...dose, record: { ...record, revision: 5, takenAt: '2026-11-14T05:06:00.000Z' } })
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveValue('1½')
  await user.click(review.getByRole('button', { name: 'Save changes' }))
  await waitFor(() =>
    expect(patches).toEqual([
      expect.objectContaining({
        expectedRevision: 4,
        expectedOutcome: 'Taken',
        takenAt: '2026-11-14T05:05:42.123Z',
        quantity: 1.5,
      }),
    ]),
  )
  expect(await review.findByText('Not saved.')).toBeVisible()
})

// Catches a second question, a note, or a switch that needs more than one tap.
test('tapping "I skipped it" switches a Taken review in one tap', async () => {
  const patches: unknown[] = []
  server.use(
    http.patch('/api/schedules', async ({ request }) => {
      patches.push(await request.json())
      return HttpResponse.json({}, { status: 400 })
    }),
  )
  const { user, review, footer, choice } = await openReview()
  await user.click(choice('I skipped it'))
  expect(choice('I skipped it')).toHaveAttribute('aria-pressed', 'true')
  expect(review.queryByRole('button', { name: /^Taken at\b/ })).toBeNull()
  expect(review.queryByRole('textbox', { name: 'Amount' })).toBeNull()
  expect(review.queryByRole('button', { name: 'Clear dose' })).toBeNull()
  const actions = within(footer() as HTMLElement).getAllByRole('button')
  expect(actions.map((button) => button.textContent)).toEqual(['Save as skipped', 'Cancel'])
  await user.click(actions[1]!)
  expect(choice('I took it')).toHaveAttribute('aria-pressed', 'true')
  expect(await review.findByRole('textbox', { name: 'Amount' })).toHaveValue('1')
  expect(footer()).toBeNull()
  await waitFor(() => expect(choice('I took it')).toHaveFocus())
  await user.click(choice('I skipped it'))
  await user.click(review.getByRole('button', { name: 'Save as skipped' }))
  await waitFor(() =>
    expect(patches).toEqual([
      expect.objectContaining({
        outcome: 'Skipped',
        expectedOutcome: 'Taken',
        expectedRevision: 4,
      }),
    ]),
  )
})
