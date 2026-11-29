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

async function openReview() {
  const client = createQueryClient()
  const view = (entry = dose) => (
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow="2026-11-14T07:00:00.000Z">
        <DoseActions dose={entry} medicine={medicine} todayDate="2026-11-14" />
      </SchedulingClockProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(view())
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
  const dialog = screen.getByRole('dialog', { name: 'Magnesium' })
  const review = within(dialog)
  const amount = () => review.getByRole('button', { name: /^Amount\b/ })
  return { user, dialog, review, amount, update: (entry: typeof dose) => rerender(view(entry)) }
}

test('opening Amount focuses its stepper and collapsing preserves the draft', async () => {
  const { user, amount, review } = await openReview()
  await user.click(amount())
  expect(amount()).toHaveAttribute('aria-expanded', 'true')
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveFocus()
  await user.click(review.getByRole('button', { name: 'Fewer: Amount' }))
  await user.click(amount())
  expect(amount()).toHaveAttribute('aria-expanded', 'false')
  expect(amount()).toHaveAccessibleName(/^Amount ½\s+tablet$/)
  await user.click(amount())
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveFocus()
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveValue('½')
})

test('the Amount draft shows save problems in the pinned footer and Cancel restores the review', async () => {
  server.use(http.patch('/api/schedules', () => HttpResponse.json({}, { status: 400 })))
  const { user, dialog, amount, review } = await openReview()
  const switchAction = () => review.queryByRole('button', { name: /^I skipped it instead/ })
  expect(switchAction()).toBeVisible()
  await user.click(amount())
  await user.click(review.getByRole('button', { name: 'Fewer: Amount' }))
  expect(switchAction()).not.toBeInTheDocument()
  const save = review.getByRole('button', { name: 'Save changes' })
  const cancel = review.getByRole('button', { name: 'Cancel' })
  const footer = save.closest('[data-slot="drawer-footer"]')
  const body = dialog.querySelector('[data-slot="drawer-content"]')
  expect(footer).toContainElement(cancel)
  expect(body?.nextElementSibling).toBe(footer)
  await user.click(save)
  const problem = await review.findByText('Not saved.')
  expect(footer).toContainElement(problem)
  expect(problem.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await user.click(cancel)
  expect(dialog).toBeVisible()
  expect(amount()).toHaveAccessibleName(/^Amount 1\s+tablet$/)
  expect(amount()).toHaveFocus()
  expect(switchAction()).toBeVisible()
  expect(save).not.toBeInTheDocument()
})

test('Amount save uses the first tap revision and preserves the exact intake instant', async () => {
  const patches: unknown[] = []
  server.use(
    http.patch('/api/schedules', async ({ request }) => {
      patches.push(await request.json())
      return HttpResponse.json({}, { status: 400 })
    }),
  )
  const { user, review, amount, update } = await openReview()
  await user.click(amount())
  await user.click(amount())
  update({ ...dose, record: { ...record, revision: 5, takenAt: '2026-11-14T05:06:00.000Z' } })
  await user.click(amount())
  await user.click(review.getByRole('button', { name: 'More: Amount' }))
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
