import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { QueryClientProvider } from '@tanstack/react-query'
import { screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { expect, test, vi } from 'vitest'
import { ScheduleForm } from '../src/features/schedules/schedule-form'
import {
  setUpScheduleSetup,
  initialNow,
  scheduleId,
  capsules,
  tablets,
  syrup,
  client,
  api,
  panel,
  openSetup,
  save,
  addTime,
  hour,
  quantity,
  step,
  startDate,
  days,
  pickTime,
  pickDate,
  typeQuantity,
} from './helpers/schedule-setup'
import { type User, button } from './helpers/schedule-sheets'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpScheduleSetup()

test('setup opens with the medicine, Istanbul time and one row that cannot be removed', async () => {
  api(capsules)
  await openSetup(capsules.id)
  expect(screen.getByRole('heading', { name: 'Omega-3' })).toBeVisible()
  expect(
    screen.getByText('Times use Istanbul time. Only doses after saving are added.'),
  ).toBeVisible()
  expect(startDate()).toHaveTextContent('Today, Fri 15 Jun')
  expect(days()).toHaveAccessibleDescription('Every day')
  expect(quantity(1)).toHaveValue('1')
  expect(screen.queryByRole('button', { name: /^Remove time/ })).not.toBeInTheDocument()
})

test('capsules step by one and stop at one', async () => {
  api(capsules)
  const { user } = await openSetup(capsules.id)
  expect(step(1, 'Fewer')).toBeDisabled()
  await user.click(step(1, 'More'))
  expect(quantity(1)).toHaveValue('2')
  expect(quantity(1)).toHaveAccessibleDescription('capsules')
  await user.click(step(1, 'Fewer'))
  expect(quantity(1)).toHaveValue('1')
  expect(quantity(1)).toHaveAccessibleDescription('capsule')
  expect(step(1, 'Fewer')).toBeDisabled()
})

test('tablets step by half, stop at half and name the unit', async () => {
  const { posted } = api(tablets)
  const { user } = await openSetup(tablets.id)
  expect(quantity(1)).toHaveValue('1')
  expect(quantity(1)).toHaveAccessibleDescription('tablet')
  await user.click(step(1, 'Fewer'))
  expect(quantity(1)).toHaveValue('½')
  expect(step(1, 'Fewer')).toBeDisabled()
  await user.click(step(1, 'More'))
  await user.click(step(1, 'More'))
  expect(quantity(1)).toHaveValue('1½')
  expect(quantity(1)).toHaveAccessibleDescription('tablets')
  await typeQuantity(user, 1, '0')
  await pickTime(user, 1, '07:30')
  await user.click(save())
  await waitFor(() => expect(quantity(1)).toHaveFocus())
  expect(quantity(1)).toHaveAccessibleDescription(/Use ½ tablet or more\./)
  expect(posted).toEqual([])
})

// #265: catches a Clock row that steps, validates or saves Liquid off the 0.1 ml grid.
test('Liquid steps by 0.1 ml, shows both ml errors and saves decimal amounts (#265)', async () => {
  const { posted } = api(syrup)
  const { user, onSaved } = await openSetup(syrup.id)
  expect(quantity(1)).toHaveValue('1')
  expect(quantity(1)).toHaveAccessibleDescription('ml')
  await user.click(step(1, 'Fewer'))
  expect(quantity(1)).toHaveValue('0.9')
  await typeQuantity(user, 1, '0.1')
  expect(step(1, 'Fewer')).toBeDisabled()
  await user.click(step(1, 'More'))
  expect(quantity(1)).toHaveValue('0.2')
  await pickTime(user, 1, '08:00')
  await user.click(addTime())
  await pickTime(user, 2, '20:00')

  await typeQuantity(user, 2, '1.25')
  await user.click(save())
  await waitFor(() => expect(quantity(2)).toHaveFocus())
  expect(quantity(2)).toHaveAccessibleDescription(/Use steps of 0\.1 ml, like 1\.2 ml\./)
  await typeQuantity(user, 2, '0')
  await user.click(save())
  expect(quantity(2)).toHaveAccessibleDescription(/Use 0\.1 ml or more\./)
  expect(posted).toEqual([])

  await typeQuantity(user, 2, '2.5')
  await user.click(save())
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(posted).toEqual([
    expect.objectContaining({
      times: [
        { time: '08:00', quantity: 0.2 },
        { time: '20:00', quantity: 2.5 },
      ],
    }),
  ])
})

test('time row ids are the same on every render with the same data', () => {
  const html = () =>
    renderToString(
      <QueryClientProvider client={client}>
        <SchedulingClockProvider serverNow={initialNow}>
          <ScheduleForm
            medicine={capsules}
            today="2035-06-15"
            serverNow={initialNow}
            onSaved={() => {}}
            onConflict={() => {}}
          />
        </SchedulingClockProvider>
      </QueryClientProvider>,
    )
  const ids = (markup: string) => [...markup.matchAll(/id="([^"]*dose-[^"]*)"/g)].map((m) => m[1])
  const first = html()
  expect(ids(first)).not.toEqual([])
  expect(ids(html())).toEqual(ids(first))
})

/** Every Time and Quantity label targets its own row's input, and no id repeats. */
function expectRowsLinked(count: number) {
  for (let row = 1; row <= count; row++) {
    const time = screen.getByText(`Time ${row}`, { selector: 'label' }) as HTMLLabelElement
    expect(document.getElementById(time.htmlFor)).toBe(hour(row))
    expect(screen.getByLabelText(`Amount for time ${row}`)).toBe(quantity(row))
  }
  const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
  expect(new Set(ids).size).toBe(ids.length)
}

test('new rows take focus, and errors and focus follow their rows through removals', async () => {
  const { posted } = api(capsules)
  const { user } = await openSetup(capsules.id)
  await pickTime(user, 1, '08:00')
  await user.click(addTime())
  await waitFor(() => expect(hour(2)).toHaveFocus())
  await user.click(addTime())
  await waitFor(() => expect(hour(3)).toHaveFocus())
  expect(button('Remove time 3')).toBeVisible()
  expectRowsLinked(3)

  await pickTime(user, 2, '08:00')
  await typeQuantity(user, 2, '')
  await pickTime(user, 3, '20:00')
  await typeQuantity(user, 3, '1.5')
  await user.click(save())
  await waitFor(() => expect(hour(2)).toHaveFocus())
  expect(hour(2)).toHaveAccessibleDescription('08:00 is already in this schedule.')
  expect(quantity(2)).toHaveAccessibleDescription(/Enter a quantity\./)
  expect(quantity(2)).toHaveValue('')
  expect(quantity(3)).toHaveAccessibleDescription(/Use whole capsules\./)
  expect(quantity(3)).toHaveAttribute('aria-invalid', 'true')
  expect(posted).toEqual([])

  await user.click(button('Remove time 2'))
  // The row that took its place, the former Time 3, gets focus and keeps its own error.
  await waitFor(() => expect(hour(2)).toHaveFocus())
  expect(hour(2)).toHaveTextContent('20')
  expect(screen.queryByText('08:00 is already in this schedule.')).not.toBeInTheDocument()
  expect(screen.queryByText('Enter a quantity.')).not.toBeInTheDocument()
  expect(quantity(2)).toHaveValue('1.5')
  expect(quantity(2)).toHaveAccessibleDescription(/Use whole capsules\./)
  expectRowsLinked(2)

  await user.click(step(2, 'More'))
  expect(quantity(2)).toHaveValue('2')
  await waitFor(() => expect(screen.queryByText('Use whole capsules.')).not.toBeInTheDocument())

  await user.click(button('Remove time 2'))
  await waitFor(() => expect(addTime()).toHaveFocus())
  expect(screen.queryByRole('button', { name: /^Remove time/ })).not.toBeInTheDocument()
})

test('a medicine that already has a schedule opens a change to it (215·A2)', async () => {
  api(capsules, [
    {
      id: scheduleId,
      medicineId: capsules.id,
      startDate: '2035-06-15',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      times: [{ time: '08:00', quantity: 1 }],
      confirmedAt: initialNow,
    },
  ])
  await openSetup(capsules.id)
  expect(await screen.findByRole('button', { name: 'Save changes' })).toBeDisabled()
  expect(screen.getByText('Change schedule')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument()
})

test('an unknown medicine is not in the list and links back to Medications', async () => {
  api(capsules)
  await openSetup('00000000-0000-4000-8000-00000000ffff')
  expect(await screen.findByText("This medication isn't in your list")).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Open Medications' })).toHaveAttribute(
    'href',
    '/medications',
  )
})

test('no chosen weekday blocks the save, and a saved weekday shows its day and start', async () => {
  const { posted } = api(tablets)
  const { user, onSaved, rerender } = await openSetup(tablets.id)
  await pickDate(user, '2035-06-16')
  expect(startDate()).toHaveTextContent('Sat 16 Jun')
  await pickTime(user, 1, '23:59')

  for (const day of within(days()).getAllByRole('button')) await user.click(day)
  expect(within(days()).queryAllByRole('button', { pressed: true })).toHaveLength(0)
  await user.click(save())
  const monday = within(days()).getByRole('button', { name: 'Monday' })
  await waitFor(() => expect(monday).toHaveFocus())
  expect(screen.getByText('Choose at least one day.')).toBeVisible()
  expect(days()).toHaveAccessibleDescription('Choose at least one day. No days chosen')
  expect(posted).toEqual([])

  await user.click(monday)
  await waitFor(() =>
    expect(screen.queryByText('Choose at least one day.')).not.toBeInTheDocument(),
  )
  expect(days()).toHaveAccessibleDescription('Mon')
  await user.click(save())
  expect(await screen.findByText('Schedule saved for Iron.')).toBeVisible()
  expect(onSaved).toHaveBeenCalledTimes(1)

  rerender(panel(tablets.id, 'detail', onSaved))
  expect(await screen.findByText('Monday')).toBeVisible()
  expect(screen.getByText('23:59')).toBeVisible()
  expect(screen.getByText('1 tablet')).toBeVisible()
  expect(screen.getByText('Starts Sat 16 Jun')).toBeVisible()
})

const lastDay = () => button(/^Last day, /)
async function pickLastDay(user: User, date: string) {
  await user.click(lastDay())
  const calendar = await screen.findByRole('dialog', { name: 'Last day' })
  await user.click(calendar.querySelector(`button[data-day="${date}"]`)!)
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Last day' })).not.toBeInTheDocument(),
  )
}

test('227·A1, A2 the optional Last day saves with the schedule and can be removed', async () => {
  const { posted } = api(capsules)
  const { user, onSaved } = await openSetup(capsules.id)
  expect(screen.getByText('Last day (optional)')).toBeVisible()
  expect(lastDay()).toHaveAccessibleName('Last day, not set')
  expect(lastDay()).toHaveAccessibleDescription('Leave it empty to keep going.')
  await pickLastDay(user, '2035-06-20')
  expect(lastDay()).toHaveAccessibleDescription('Doses on this day still count.')
  await user.click(button('Remove last day'))
  expect(lastDay()).toHaveAccessibleName('Last day, not set')
  expect(lastDay()).toHaveFocus()
  await pickLastDay(user, '2035-06-20')
  await pickTime(user, 1, '20:00')
  await user.click(save())
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(posted[0]).toMatchObject({ startDate: '2035-06-15', endDate: '2035-06-20' })
})

test('227·A3 a Last day before a later Start date shows its error after Save', async () => {
  const { posted } = api(capsules)
  const { user } = await openSetup(capsules.id)
  await pickTime(user, 1, '20:00')
  await pickLastDay(user, '2035-06-16')
  await pickDate(user, '2035-06-17')
  expect(screen.queryByText('Choose Sun 17 Jun or a later date.')).not.toBeInTheDocument()
  await user.click(save())
  expect(await screen.findByText('Choose Sun 17 Jun or a later date.')).toBeVisible()
  expect(lastDay()).toHaveAttribute('aria-invalid', 'true')
  expect(lastDay()).toHaveFocus()
  expect(posted).toEqual([])
})
