import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import type { DoseOccurrence } from '../src/features/schedules/contract'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { TakenForm } from '../src/features/schedules/taken-form'
import { createQueryClient } from '../src/lib/session-query-client'
import { earlierTime, pickTakenTime } from './helpers/taken-time'

// 14:00 on Saturday 14 November in Istanbul (UTC+3).
const serverNow = '2026-11-14T11:00:00.000Z'
const medicine: Medicine = { id: 'medicine', label: 'Iron', strength: null, unit: 'tablet' }
const notLogged = (dueAt: string): DoseOccurrence => ({
  id: 'dose',
  scheduleId: 'schedule',
  medicineId: 'medicine',
  dueAt,
  quantity: 1,
  status: 'Not logged',
})
const dueToday = notLogged('2026-11-14T06:00:00.000Z')
const dueThreeDaysAgo = notLogged('2026-11-11T06:00:00.000Z')

function renderForm(dose: DoseOccurrence, mode: 'record' | 'edit' = 'record') {
  const onSubmit = vi.fn(async () => {})
  render(
    <QueryClientProvider client={createQueryClient()}>
      <SchedulingClockProvider serverNow={serverNow}>
        <TakenForm
          dose={dose}
          medicine={medicine}
          open
          saving={false}
          problem={null}
          onOpen={() => {}}
          onSubmit={onSubmit}
          mode={mode}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), onSubmit }
}

/** The day choices as [visible text, accessible name, pressed]. */
const dayChoices = () =>
  within(screen.getByRole('group', { name: /^(Day|Taken date)$/ }))
    .getAllByRole('button')
    .map((day) => [day.textContent, day.getAttribute('aria-label'), day.ariaPressed])

// Regression: another time's date offered a whole calendar, or started with no day chosen.
test('Earlier after Now starts on today and names today beside Day', async () => {
  const { user } = renderForm(dueToday)
  await pickTakenTime(user, earlierTime)
  expect(dayChoices()).toEqual([
    ['Fri 13 Nov', 'Friday, 13 November', 'false'],
    ['Sat 14 Nov', 'Saturday, 14 November', 'true'],
  ])
  expect(screen.getByRole('group', { name: 'Day' })).toHaveAccessibleDescription(
    'Today is Sat 14 Nov',
  )
})

// Regression: a quick time that left the row open, or saved the current minute.
test('10 min ago closes the row and saves that time with the changed amount', async () => {
  const { user, onSubmit } = renderForm(dueToday)
  await pickTakenTime(user, '10 min ago')
  const row = screen.getByRole('button', { name: /^Taken at 13:50 today, / })
  expect(row).toHaveAttribute('aria-expanded', 'false')
  expect(row).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'More: Amount' }))
  await user.click(screen.getByRole('button', { name: 'More: Amount' }))
  await user.click(screen.getByRole('button', { name: 'Save as taken' }))
  expect(onSubmit).toHaveBeenCalledWith(
    { takenAt: '2026-11-14T10:50:00.000Z', quantity: 2 },
    expect.anything(),
  )
})

test('a dose due three days ago offers its due day and the days either side', async () => {
  const { user } = renderForm(dueThreeDaysAgo)
  await pickTakenTime(user, earlierTime)
  expect(dayChoices().map(([, name]) => name)).toEqual([
    'Tuesday, 10 November',
    'Wednesday, 11 November',
    'Thursday, 12 November',
  ])
})

// Regression: a new record pre-filled a day, so it could save a day the user never chose.
test('a new record saves only once a day is chosen', async () => {
  const { user, onSubmit } = renderForm(dueThreeDaysAgo)
  await pickTakenTime(user, earlierTime)
  await user.click(screen.getByRole('button', { name: 'Save as taken' }))
  expect(await screen.findByText('Choose a date.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Tuesday, 10 November' })).toHaveFocus()
  expect(onSubmit).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Wednesday, 11 November' }))
  await user.click(screen.getByRole('button', { name: 'Save as taken' }))
  // Another time starts at the current time: 14:00 on 11 November in Istanbul.
  expect(onSubmit).toHaveBeenCalledWith(
    { takenAt: '2026-11-11T11:00:00.000Z', quantity: 1 },
    expect.anything(),
  )
})

test('a change starts on its saved day', () => {
  renderForm(
    {
      ...dueThreeDaysAgo,
      status: 'Taken',
      record: {
        outcome: 'Taken',
        scheduleId: 'schedule',
        dueAt: dueThreeDaysAgo.dueAt,
        takenAt: '2026-11-12T05:30:00.000Z',
        quantity: 1,
        revision: 0,
      },
    } as DoseOccurrence,
    'edit',
  )
  expect(screen.getByRole('button', { name: 'Thursday, 12 November' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(screen.getByRole('button', { name: 'Wednesday, 11 November' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})
