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

function renderForm(dose: DoseOccurrence) {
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
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  return { user: userEvent.setup(), onSubmit }
}

/** The day choices as [visible text, accessible name, pressed]. */
const dayChoices = () =>
  within(screen.getByRole('group', { name: 'Day' }))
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

// Regression: an older dose offered a Now or "ago" time it can't save, or started on a guessed one.
test('an older dose offers its allowed days and saves only once a time is chosen', async () => {
  const { user, onSubmit } = renderForm(dueThreeDaysAgo)
  expect(screen.getByRole('button', { name: 'Taken at Choose a time' })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  expect(screen.queryByRole('button', { name: /^Now|ago$|^Earlier$/ })).not.toBeInTheDocument()
  expect(dayChoices()).toEqual([
    ['Tue 10 Nov', 'Tuesday, 10 November', 'false'],
    ['Wed 11 Nov', 'Wednesday, 11 November', 'false'],
    ['Thu 12 Nov', 'Thursday, 12 November', 'false'],
  ])
  expect(screen.getByRole('button', { name: 'Choose when you took it' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Thursday, 12 November' }))
  expect(screen.getByRole('button', { name: 'Choose when you took it' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'At 09:00' }))
  // The scheduled time fills the day and time, so either can still change.
  await user.click(screen.getByRole('button', { name: /^Taken at 09:00 on Wed 11 Nov, / }))
  await user.click(screen.getByRole('button', { name: 'Thursday, 12 November' }))
  await user.click(screen.getByRole('button', { name: 'Save as taken' }))
  expect(onSubmit).toHaveBeenCalledWith(
    { takenAt: '2026-11-12T06:00:00.000Z', quantity: 1 },
    expect.anything(),
  )
})
