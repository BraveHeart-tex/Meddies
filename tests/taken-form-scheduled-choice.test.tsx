import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import type { DoseOccurrence } from '../src/features/schedules/contract'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { TakenForm } from '../src/features/schedules/taken-form'
import { createQueryClient } from '../src/lib/session-query-client'
import {
  earlierTime,
  nowTime,
  openTakenTimes,
  pickTakenTime,
  queryTakenTime,
} from './helpers/taken-time'

const medicine: Medicine = { id: 'medicine', label: 'Iron', strength: null, unit: 'tablet' }
const dose: DoseOccurrence = {
  id: 'dose',
  scheduleId: 'schedule',
  medicineId: 'medicine',
  dueAt: '2026-11-05T06:00:00.000Z',
  quantity: 1,
  status: 'Due now',
}
const beforeTheMinute = '2026-11-05T05:59:00.000Z'
const duringTheMinute = '2026-11-05T06:00:30.000Z'
const afterTheMinute = '2026-11-05T06:01:00.000Z'
const earlyAlert = 'Saving now records an early dose.'

/** The form with its Taken time choices in view. */
async function renderForm(serverNow: string, restore?: Parameters<typeof TakenForm>[0]['restore']) {
  const client = createQueryClient()
  const ui = (at: string) => (
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow={at}>
        <TakenForm
          dose={dose}
          medicine={medicine}
          open
          saving={false}
          problem={null}
          onOpen={() => {}}
          onSubmit={async () => {}}
          restore={restore}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>
  )
  const view = render(ui(serverNow))
  const user = userEvent.setup()
  await openTakenTimes(user)
  return { user, moveClockTo: (at: string) => view.rerender(ui(at)) }
}

const scheduledChoice = () => queryTakenTime('At 09:00')

test('before the scheduled minute the form warns and hides the scheduled choice', async () => {
  await renderForm(beforeTheMinute)
  expect(screen.getByText(earlyAlert)).toBeVisible()
  expect(scheduledChoice()).not.toBeInTheDocument()
})

test('during the scheduled minute the form offers Now and another time, not the scheduled one, with no warning', async () => {
  await renderForm(duringTheMinute)
  expect(queryTakenTime(nowTime)).toBeVisible()
  expect(queryTakenTime(earlierTime)).toBeVisible()
  expect(scheduledChoice()).not.toBeInTheDocument()
  expect(screen.queryByText(earlyAlert)).not.toBeInTheDocument()
})

test('the scheduled choice appears from the next minute without changing the selection', async () => {
  const { moveClockTo } = await renderForm(duringTheMinute)
  expect(scheduledChoice()).not.toBeInTheDocument()
  moveClockTo(afterTheMinute)
  await waitFor(() => expect(scheduledChoice()).toBeVisible())
  expect(scheduledChoice()).toHaveAttribute('aria-pressed', 'false')
  expect(queryTakenTime(nowTime)).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByText(earlyAlert)).not.toBeInTheDocument()
})

test('a restored scheduled choice keeps rendering during the scheduled minute', async () => {
  await renderForm(duringTheMinute, {
    values: { when: 'scheduled', date: '', time: '', quantity: '1' },
    now: '2026-11-05T09:00',
  })
  expect(scheduledChoice()).toHaveAttribute('aria-pressed', 'true')
})

/** Picks the hour of the Earlier time; the minute stays as chosen last. */
async function pickHour(user: ReturnType<typeof userEvent.setup>, hour: string) {
  await user.click(screen.getByRole('combobox', { name: 'Taken time in Istanbul hour' }))
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: hour }))
}

const futureError = 'Choose a time that has passed.'

// Regression: the early-dose alert followed the clock, so it stayed beside another chosen time.
test('the early-dose alert shows only while Now is chosen', async () => {
  const { user } = await renderForm(beforeTheMinute)
  expect(screen.getByText(earlyAlert)).toBeVisible()
  await pickTakenTime(user, '10 min ago')
  expect(screen.queryByText(earlyAlert)).not.toBeInTheDocument()
  await pickTakenTime(user, nowTime)
  expect(screen.getByText(earlyAlert)).toBeVisible()
  await pickTakenTime(user, earlierTime)
  expect(screen.queryByText(earlyAlert)).not.toBeInTheDocument()
})

// Regression: a future Earlier time was rejected only after Save.
test('a future Earlier time shows its error as soon as it is picked, and a past one clears it', async () => {
  const { user } = await renderForm(beforeTheMinute)
  // Earlier starts from Now, 08:59 today.
  await pickTakenTime(user, earlierTime)
  await pickHour(user, '10')
  expect(screen.getByText(futureError)).toBeVisible()
  expect(screen.queryByText(earlyAlert)).not.toBeInTheDocument()
  await pickHour(user, '08')
  expect(screen.queryByText(futureError)).not.toBeInTheDocument()
})

test('an Earlier day that makes the time future shows its error as soon as it is picked', async () => {
  const { user } = await renderForm(beforeTheMinute)
  await pickTakenTime(user, earlierTime)
  await user.click(screen.getByRole('button', { name: 'Wednesday, 4 November' }))
  await pickHour(user, '10')
  expect(screen.queryByText(futureError)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Thursday, 5 November' }))
  expect(screen.getByText(futureError)).toBeVisible()
})
