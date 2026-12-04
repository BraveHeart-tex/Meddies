import { render, screen, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import type { DailySchedule } from '../src/features/schedules/contract'
import {
  setUpIntervalSetup,
  scheduleId,
  magnesium,
  api,
  panel,
  openSetup,
  nextDoses,
  doseLines,
  chooseEveryFewHours,
  fillIn,
} from './helpers/interval-setup'
import {
  button,
  everyRow,
  startsRow,
  takeRow,
  sheet,
  sheetClosed,
  chooseHours,
} from './helpers/schedule-sheets'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpIntervalSetup()

describe('choosing a kind of schedule', () => {
  test('212·C0 opens on Set times with the existing form', async () => {
    api()
    await openSetup()
    expect(button('Set times')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('group', { name: 'Days' })).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'Time 1 hour' })).toBeVisible()
  })

  test('212·C1 Every few hours asks Every, Starts and Take with no day picker', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    expect(everyRow()).toHaveAccessibleName('Every: Choose')
    expect(startsRow()).toHaveAccessibleName('Starts: Choose')
    expect(takeRow()).toHaveAccessibleName('Amount: 1\u00a0tablet')
    expect(screen.queryByRole('group', { name: 'Days' })).not.toBeInTheDocument()
    expect(screen.queryByText(/^Times are Istanbul time/)).not.toBeInTheDocument()
    expect(
      within(nextDoses()).getByText('Choose an interval and start time to preview doses.'),
    ).toBeVisible()
  })
})

describe('sheets', () => {
  test('212·C3, C9 offers presets and exact hours from Other', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(everyRow())
    const dialog = await sheet('Every')
    for (const name of ['4 hours', '6 hours', '8 hours', '12 hours', '24 hours', 'Other'])
      expect(within(dialog).getByRole('button', { name })).toBeVisible()
    expect(within(dialog).getByText("A late dose doesn't move later times.")).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Other' }))
    await user.type(within(dialog).getByLabelText('Exact hours'), '7')
    expect(within(dialog).getByText('Whole hours, from 1 to 24.')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    await sheetClosed('Every')
    expect(everyRow()).toHaveAccessibleName('Every: 7 hours')
  })

  test('212·C10, C11 Done stays open on an invalid answer and shows the problem', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(everyRow())
    const dialog = await sheet('Every')
    await user.click(within(dialog).getByRole('button', { name: 'Other' }))
    const hours = within(dialog).getByLabelText('Exact hours')
    await user.type(hours, '1.5')
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(await within(dialog).findByText('Use whole hours, like 8.')).toBeVisible()
    await user.clear(hours)
    expect(within(dialog).queryByText('Use whole hours, like 8.')).not.toBeInTheDocument()
    await user.type(hours, '25')
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(await within(dialog).findByText('Use 1 to 24 hours.')).toBeVisible()
    expect(screen.getByRole('dialog', { name: 'Every' })).toBeVisible()
  })

  test('Cancel restores the previous answer', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await chooseHours(user, '8 hours')
    await user.click(everyRow())
    const dialog = await sheet('Every')
    await user.click(within(dialog).getByRole('button', { name: '12 hours' }))
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await sheetClosed('Every')
    expect(everyRow()).toHaveAccessibleName('Every: 8 hours')
  })

  test('212·C14 Starts needs a first time; C5 Take shows its help', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(startsRow())
    const starts = await sheet('Starts')
    expect(within(starts).getByRole('button', { name: 'Today' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await user.click(within(starts).getByRole('button', { name: 'Done' }))
    expect(await within(starts).findByText('Choose a time.')).toBeVisible()
    await user.click(within(starts).getByRole('button', { name: 'Cancel' }))
    await sheetClosed('Starts')
    await user.click(takeRow())
    const take = await sheet('Amount')
    expect(within(take).getByLabelText('Amount')).toBeVisible()
  })

  test('Starts offers an earlier time only when the first date is today', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(startsRow())
    const starts = await sheet('Starts')
    const help = 'Doses count forward from this time.'
    expect(within(starts).getByText(`It can be earlier today. ${help}`)).toBeVisible()
    await user.click(within(starts).getByRole('button', { name: 'Tomorrow' }))
    expect(within(starts).getByText(help)).toBeVisible()
    await user.click(within(starts).getByRole('button', { name: 'Today' }))
    expect(within(starts).getByText(`It can be earlier today. ${help}`)).toBeVisible()
  })

  test('an invalid quantity keeps Take open and is explained', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(takeRow())
    const dialog = await sheet('Amount')
    await user.clear(within(dialog).getByLabelText('Amount'))
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(await within(dialog).findByText('Enter a quantity.')).toBeVisible()
  })
})

describe('saving with answers missing', () => {
  test('212·C6 shows each problem on its row, focuses the first and posts nothing', async () => {
    const { posted } = api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(button('Save schedule'))
    expect(await screen.findByText('Choose how many hours.')).toBeVisible()
    expect(screen.getByText('Choose a time.')).toBeVisible()
    expect(everyRow()).toHaveFocus()
    expect(everyRow()).toHaveAccessibleDescription('Choose how many hours.')
    expect(posted).toHaveLength(0)
  })
})

describe('next 3 doses', () => {
  test('212·C2 shows the first real dose after a first time earlier today', async () => {
    api()
    const { user } = await openSetup()
    await fillIn(user)
    expect(startsRow()).toHaveAccessibleName('Starts: Today, 08:00')
    expect(doseLines()).toEqual(['16:00Today', '00:00Tue 10 Nov', '08:00Tue 10 Nov'])
    expect(within(nextDoses()).getByText('Includes a dose overnight, at 00:00.')).toBeVisible()
    expect(within(nextDoses()).getAllByLabelText('Overnight')).toHaveLength(1)
  })

  test('212·C15 starts from a future first time, updating as values change', async () => {
    api()
    const { user } = await openSetup()
    await fillIn(user, '4 hours', '12:00')
    expect(within(nextDoses()).getByText('Includes doses overnight, from 00:00.')).toBeVisible()
    expect(doseLines()).toEqual(['12:00Today', '16:00Today', '20:00Today'])
    await chooseHours(user, '6 hours')
    expect(doseLines()).toEqual(['12:00Today', '18:00Today', '00:00Tue 10 Nov'])
  })

  test('212·C16 lists doses after midnight on their own day', async () => {
    api()
    const { user } = await openSetup()
    await fillIn(user, '6 hours', '20:00')
    expect(doseLines()).toEqual(['20:00Today', '02:00Tue 10 Nov', '08:00Tue 10 Nov'])
  })
})

function intervalSchedule(hours: number, startDate: string, time: string): DailySchedule {
  return {
    id: scheduleId,
    medicineId: magnesium.id,
    startDate,
    times: [{ time, quantity: 1 }],
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    intervalHours: hours,
    endDate: null,
    confirmedAt: '2026-11-03T18:00:00.000Z',
  }
}

describe('showing an Interval schedule', () => {
  function renderMode(mode: 'list' | 'detail') {
    window.history.replaceState(null, '', '/medications')
    render(panel(mode))
  }

  test('212·M1 the row names the hours and a next dose today', async () => {
    api([intervalSchedule(7, '2026-11-03', '22:00')])
    renderMode('list')
    expect(await screen.findByText('Every 7 hours · Next at 11:00')).toBeVisible()
  })

  test('212·M1 the row names the day when the next dose is not today', async () => {
    api([intervalSchedule(24, '2026-11-10', '09:00')])
    renderMode('list')
    expect(await screen.findByText('Every 24 hours · Next Tue 10 Nov at 09:00')).toBeVisible()
  })

  test('212·D1 the detail card lists doses without a drift note when hours divide 24', async () => {
    api([intervalSchedule(8, '2026-11-09', '08:00')])
    renderMode('detail')
    expect(await screen.findByText('Every 8 hours')).toBeVisible()
    expect(screen.getByText('Next 3 doses')).toBeVisible()
    expect(screen.getByText('1 tablet each time')).toBeVisible()
    expect(screen.getByText('Started Mon 9 Nov at 08:00')).toBeVisible()
    expect(screen.queryByText(/These times move/)).not.toBeInTheDocument()
  })

  test('212·D2 explains why the times move when hours do not divide 24', async () => {
    api([intervalSchedule(7, '2026-11-03', '22:00')])
    renderMode('detail')
    expect(await screen.findByText('Every 7 hours')).toBeVisible()
    expect(screen.getByText('Started Tue 3 Nov at 22:00')).toBeVisible()
    expect(
      screen.getByText(
        "These times move through the day, because 7 hours doesn't fit evenly into 24.",
      ),
    ).toBeVisible()
  })
})
