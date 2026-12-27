import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { DoseActions } from '@/features/schedules/dose-actions'
import type { DoseOccurrence, DoseOutcomeRecord } from '@/features/schedules/contract'
import { SchedulingClockProvider } from '@/features/schedules/scheduling-clock'
import { createQueryClient } from '@/lib/session-query-client'
import { server } from './helpers/msw-server'

// Save states in the Dose review footer (#519): a change in the review form (515·A1) saves with
// the same badges, Alerts and primary labels as every dose save, pinned above the primary action.

const record: DoseOutcomeRecord = {
  outcome: 'Taken',
  scheduleId: 'schedule',
  dueAt: '2026-11-14T05:00:00.000Z',
  takenAt: '2026-11-14T05:05:42.123Z',
  quantity: 1,
  revision: 4,
}
type TakenDose = Extract<DoseOccurrence, { status: 'Taken' }>
const doseFor = (saved: DoseOutcomeRecord): TakenDose => ({
  id: 'dose',
  scheduleId: saved.scheduleId,
  medicineId: 'medicine',
  dueAt: saved.dueAt,
  quantity: 1,
  status: 'Taken',
  record: saved as TakenDose['record'],
})
const medicine = { id: 'medicine', label: 'Magnesium', unit: 'tablet' as const, strength: null }

type Patch = { actionId: string; expectedRevision: number; quantity: number }

/** PATCHes answer through `respond`; the follow-up read returns `saved`. */
function api(respond: (body: Patch, count: number) => Promise<Response> | Response) {
  const state = { patches: [] as Patch[], saved: record }
  server.use(
    http.patch('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Patch
      state.patches.push(body)
      return respond(body, state.patches.length)
    }),
    http.get('/api/schedules', () =>
      HttpResponse.json({
        schedules: [],
        records: [state.saved],
        today: { now: '2026-11-14T07:00:00.000Z', date: '2026-11-14' },
      }),
    ),
  )
  return state
}

/** Opens the review and taps minus once on its open Amount stepper, to 0.5. */
async function changeAmount() {
  const client = createQueryClient()
  const view = (entry: TakenDose) => (
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow="2026-11-14T07:00:00.000Z">
        <DoseActions dose={entry} medicine={medicine} todayDate="2026-11-14" />
      </SchedulingClockProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(view(doseFor(record)))
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
  const dialog = screen.getByRole('dialog', { name: 'Magnesium' })
  const review = within(dialog)
  const amount = () => review.getByRole('textbox', { name: 'Amount' })
  // The review is the Taken form, which loads after the drawer opens (#660).
  await user.click(await review.findByRole('button', { name: 'Fewer: Amount' }))
  const footer = () => dialog.querySelector('[data-slot="drawer-footer"]') as HTMLElement
  const primary = () => within(footer()).getAllByRole('button')[0]
  return {
    user,
    dialog,
    review,
    amount,
    footer,
    primary,
    update: (saved: DoseOutcomeRecord) => rerender(view(doseFor(saved))),
  }
}

/** The Alert sits in the pinned footer, directly above the primary action. */
function expectAbovePrimary(alert: HTMLElement, footer: HTMLElement, primary: HTMLElement) {
  expect(footer).toContainElement(alert.closest('[data-slot="alert"]') as HTMLElement)
  expect(alert.compareDocumentPosition(primary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
}

test('while saving, the pending badge takes the status slot and the review is locked', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  const state = api(async () => {
    await held
    return HttpResponse.json({}, { status: 400 })
  })
  const { user, dialog, review, amount, primary } = await changeAmount()
  await user.click(review.getByRole('button', { name: 'Save changes' }))
  expect(await review.findByText('Saving: Taken')).toBeVisible()
  expect(review.queryByText(/^Taken\b/, { selector: '[data-slot="badge"]' })).toBeNull()
  expect(primary()).toHaveTextContent('Saving...')
  expect(primary()).toBeDisabled()
  expect(amount()).toBeDisabled()
  expect(review.getByRole('button', { name: /^Taken at\b/ })).toBeDisabled()
  expect(review.getByRole('button', { name: 'More: Amount' })).toBeDisabled()
  expect(review.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  expect(review.getByRole('button', { name: 'Close dose details' })).toBeDisabled()
  await user.keyboard('{Escape}')
  expect(dialog).toBeVisible()
  release()
  expect(await review.findByText('Not saved.')).toBeVisible()
  expect(state.patches).toHaveLength(1)
})

// 715·A9: catches a dismissal that drops a review change without asking, asks with nothing
// changed, or saves on Discard.
test('closing a changed review asks first; Discard keeps what is saved, unchanged closes at once', async () => {
  const state = api(() => HttpResponse.json({}, { status: 503 }))
  const { user, dialog, review, amount, footer } = await changeAmount()
  const close = review.getByRole('button', { name: 'Close dose details' })
  await user.click(close)
  const alert = await screen.findByRole('alertdialog', { name: 'Discard changes?' })
  expect(alert).toHaveAccessibleDescription('What’s saved stays as it is.')
  expect(footer()).toHaveTextContent('Save changes')
  const keep = within(alert).getByRole('button', { name: 'Keep editing' })
  await waitFor(() => expect(keep).toHaveFocus())
  await user.tab()
  await waitFor(() => expect(within(alert).getByRole('button', { name: 'Discard' })).toHaveFocus())
  await user.tab({ shift: true })
  await waitFor(() => expect(keep).toHaveFocus())
  await user.click(keep)
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
  expect(dialog).toBeVisible()
  expect(amount()).toHaveValue('½')
  expect(review.getByRole('button', { name: 'Save changes' })).toBeEnabled()

  // Escape asks the same way; Discard closes and keeps what is saved.
  await user.keyboard('{Escape}')
  await user.click(await screen.findByRole('button', { name: 'Discard' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(state.patches).toHaveLength(0)

  // Reopened, the review starts from what is saved, and Close closes at once.
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
  const reopened = within(screen.getByRole('dialog', { name: 'Magnesium' }))
  expect(await reopened.findByRole('textbox', { name: 'Amount' })).toHaveValue('1')
  await user.click(reopened.getByRole('button', { name: 'Close dose details' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('an unconfirmed save offers the same save again; a changed value starts a new one', async () => {
  const state = api(() => HttpResponse.json({}, { status: 503 }))
  const { user, review, footer, primary } = await changeAmount()
  await user.click(review.getByRole('button', { name: 'Save changes' }))
  const alert = await review.findByText('That might not have saved.')
  // A correction keeps the saved badge beside its own tag (715·A12).
  expect(review.getByText(/^Taken$/, { selector: '[data-slot="badge"]' })).toBeVisible()
  expect(review.getByText('Change might not have saved')).toBeVisible()
  expect(
    within(footer()).getByText("Check your connection, then retry. Retrying won't save it twice."),
  ).toBeVisible()
  expect(primary()).toHaveTextContent('Try saving again')
  expect(within(footer()).getByRole('button', { name: 'Cancel' })).toBeEnabled()
  expectAbovePrimary(alert, footer(), primary())

  await user.click(primary())
  await waitFor(() => expect(state.patches).toHaveLength(2))
  await review.findByText('That might not have saved.')
  expect(state.patches[1]!.actionId).toBe(state.patches[0]!.actionId)

  await user.clear(review.getByRole('textbox', { name: 'Amount' }))
  await user.type(review.getByRole('textbox', { name: 'Amount' }), '2')
  expect(within(footer()).getByText('Changing details starts a new save.')).toBeVisible()
  expect(primary()).toHaveTextContent('Save changes')
  await user.click(primary())
  await waitFor(() => expect(state.patches).toHaveLength(3))
  await review.findByText('That might not have saved.')
  expect(state.patches[2]).toMatchObject({ quantity: 2 })
  expect(state.patches[2]!.actionId).not.toBe(state.patches[0]!.actionId)
})

test('known offline, Save waits for a connection and then saves the retained draft', async () => {
  const state = api((body) =>
    HttpResponse.json({ record: { ...record, ...body, revision: 5, recordedAt: record.takenAt } }),
  )
  const { user, review, footer, primary } = await changeAmount()
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  act(() => void fireEvent(window, new Event('offline')))
  const alert = within(footer()).getByText(
    "You're offline. Keep Meddies open to retain these details. Reconnect to save.",
  )
  expect(primary()).toHaveTextContent('Connect to save')
  expect(primary()).toBeDisabled()
  expectAbovePrimary(alert, footer(), primary())

  online.mockRestore()
  act(() => void fireEvent(window, new Event('online')))
  expect(primary()).toHaveTextContent('Save changes')
  expect(primary()).toBeEnabled()
  expect(review.getByRole('textbox', { name: 'Amount' })).toHaveValue('½')
  await user.click(primary())
  await waitFor(() => expect(state.patches).toEqual([expect.objectContaining({ quantity: 0.5 })]))
})

test('a conflict keeps the review open and read-only until she checks what is saved', async () => {
  const state = api((_, count) =>
    count === 1 ? HttpResponse.json({}, { status: 409 }) : HttpResponse.json({}, { status: 400 }),
  )
  const newer = { ...record, quantity: 2, revision: 5 }
  state.saved = newer
  const { user, dialog, review, amount, footer, primary, update } = await changeAmount()
  await user.click(review.getByRole('button', { name: 'Save changes' }))
  const alert = await within(footer()).findByText("This dose has changed. Check what's saved now.")
  update(newer)
  expect(dialog).toBeVisible()
  // The review form keeps the draft, locked, as approved.
  expect(amount()).toBeDisabled()
  expect(amount()).toHaveValue('½')
  expect(review.getByRole('button', { name: /^Taken at\b/ })).toBeDisabled()
  expect(primary()).toHaveTextContent("Check what's saved")
  const save = within(footer()).getByRole('button', { name: 'Save changes' })
  expect(save).toBeDisabled()
  expectAbovePrimary(alert, footer(), save)

  await user.click(primary())
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  // Recovery ended on the current record: a new change starts from its revision.
  await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
  const reopened = within(screen.getByRole('dialog', { name: 'Magnesium' }))
  expect(reopened.queryByText("This dose has changed. Check what's saved now.")).toBeNull()
  await user.click(await reopened.findByRole('button', { name: 'Fewer: Amount' }))
  await user.click(reopened.getByRole('button', { name: 'Save changes' }))
  await reopened.findByText('Not saved.')
  expect(state.patches[1]).toMatchObject({ expectedRevision: 5, quantity: 1.5 })
})
