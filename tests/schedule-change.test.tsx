import { act, render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { describe, expect, test, vi } from 'vitest'
import { ALL_WEEKDAYS } from '../src/features/schedules/weekdays'
import type { DailySchedule } from '../src/features/schedules/contract'
import { confirmScheduleSaved } from '../src/features/schedules/medication-confirmations'
import {
  setUpScheduleChange,
  initialNow,
  magnesium,
  syrup,
  drops,
  setupSearch,
  detailSearch,
  clockVersion,
  intervalVersion,
  api,
  panel,
  openChange,
  saveChanges,
  doseLines,
  addTime,
  seedAddedTime,
  renderDetail,
} from './helpers/schedule-change'
import {
  button,
  everyRow,
  startsRow,
  takeRow,
  sheet,
  pickPart,
  chooseHours,
  chooseFirstTime,
} from './helpers/schedule-sheets'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpScheduleChange()

describe('Medication detail', () => {
  test('215·A1 offers Change schedule on Manage (403·B14)', async () => {
    window.history.replaceState(null, '', `/medications${detailSearch}&manage`)
    api([clockVersion])
    render(panel('detail', vi.fn(), true))
    const change = await screen.findByRole('link', { name: 'Change schedule' })
    expect(change).toHaveAttribute('href', `/medications${setupSearch}#schedule-heading`)
    expect(screen.getByRole('link', { name: 'Edit details' })).toBeVisible()
    expect(screen.getByRole('link', { name: /^Change strength/ })).toBeVisible()
    expect(screen.getByRole('link', { name: /^Strength history/ })).toBeVisible()
  })

  test('215·S3 a changed Clock schedule reads Changed, with the next dose after saving', async () => {
    const changed: DailySchedule = {
      ...clockVersion,
      id: '00000000-0000-4000-8000-0000000000a2',
      startDate: '2026-11-09',
      times: [...clockVersion.times, { time: '14:00', quantity: 1 }],
      confirmedAt: initialNow,
      basedOnId: clockVersion.id,
    }
    renderDetail([{ ...clockVersion, replacedAt: initialNow }, changed])
    expect(await screen.findByText('Changed Mon 9 Nov')).toBeVisible()
    act(() => confirmScheduleSaved(magnesium.label, changed))
    expect(
      await screen.findByRole('dialog', { name: 'Schedule saved for Magnesium.' }),
    ).toHaveTextContent('Next dose: today at 14:00.')
    // Only the current Schedule version is shown.
    expect(screen.getAllByText('08:00')).toHaveLength(1)
    expect(screen.getByText('14:00')).toBeVisible()
  })
})

describe('changing a Clock schedule', () => {
  test('a time-only change explicitly sends and confirms the current Last day', async () => {
    const current = { ...clockVersion, endDate: '2026-11-10' }
    const { edits } = api([current])
    seedAddedTime(current)
    const { user, onSaved } = await openChange()
    await user.click(saveChanges())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(edits[0].endDate).toBe('2026-11-10')
  })

  test('215·A2 opens prefilled without a Start date, and Save changes waits for a change', async () => {
    api([clockVersion])
    await openChange()
    expect(screen.getByText('Change schedule')).toBeVisible()
    expect(button('Set times')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('combobox', { name: 'Time 1 hour' })).toHaveTextContent('08')
    expect(screen.getByRole('combobox', { name: 'Time 2 hour' })).toHaveTextContent('20')
    expect(screen.queryByText('Start date')).not.toBeInTheDocument()
    expect(saveChanges()).toBeDisabled()
    expect(doseLines()).toEqual(['20:00Today', '08:00Tue 10 Nov', '20:00Tue 10 Nov'])
    expect(
      screen.getByText(
        "Changes start when you save. Doses before then, and any you've logged, stay as they are.",
      ),
    ).toBeVisible()
  })

  test('215·A3, S1 previews the change, saves it as an edit, and confirms only from the server', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const { edits } = api([clockVersion], async () => {
      await held
      return undefined
    })
    const { user, onSaved } = await openChange()
    await addTime(user, '14:00')
    expect(doseLines()).toEqual(['14:00Today', '20:00Today', '08:00Tue 10 Nov'])
    expect(saveChanges()).toBeEnabled()
    await user.click(saveChanges())
    expect(await screen.findByRole('button', { name: 'Saving changes...' })).toBeDisabled()
    expect(button('Every few hours')).toBeDisabled()
    expect(onSaved).not.toHaveBeenCalled()
    release()
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(magnesium))
    expect(edits).toEqual([
      {
        id: expect.any(String),
        basedOnId: clockVersion.id,
        endDate: null,
        weekdays: [...ALL_WEEKDAYS],
        times: [
          { time: '08:00', quantity: 1 },
          { time: '20:00', quantity: 1 },
          { time: '14:00', quantity: 1 },
        ],
        intervalHours: null,
      },
    ])
  })

  // #265, #582: catches Change schedule stepping Liquid by other than 1 ml, or validating or
  // saving it off the 0.1 ml grid.
  test('a Liquid change steps by 1 ml, shows both ml errors and saves decimals', async () => {
    const { edits } = api(
      [
        {
          ...clockVersion,
          times: [
            { time: '08:00', quantity: 5 },
            { time: '20:00', quantity: 2.5 },
          ],
        },
      ],
      undefined,
      syrup,
    )
    const { user, onSaved } = await openChange()
    const amount = (row: number) => screen.getByLabelText(`Amount for time ${row}`)
    expect(amount(1)).toHaveValue('5')
    expect(amount(2)).toHaveValue('2.5')
    expect(amount(2)).toHaveAccessibleDescription('ml')
    await user.click(button('More: Time 2 amount'))
    expect(amount(2)).toHaveValue('3')
    await user.click(button('Fewer: Time 2 amount'))
    expect(amount(2)).toHaveValue('2')

    await user.clear(amount(1))
    await user.paste('1.25')
    await user.click(saveChanges())
    await waitFor(() => expect(amount(1)).toHaveFocus())
    expect(amount(1)).toHaveAccessibleDescription(/Use steps of 0\.1 ml, like 1\.2 ml\./)
    await user.clear(amount(1))
    await user.paste('0')
    await user.click(saveChanges())
    expect(amount(1)).toHaveAccessibleDescription(/Use 0\.1 ml or more\./)
    expect(edits).toEqual([])

    await user.clear(amount(1))
    await user.paste('4.5')
    await user.click(saveChanges())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(edits[0].times).toEqual([
      { time: '08:00', quantity: 4.5 },
      { time: '20:00', quantity: 2 },
    ])
  })

  // #265: catches a Drops change accepting fractions or misaligning singular and plural rows.
  test('a Drops change shows 1 drop and 2 drops and rejects fractions (#265)', async () => {
    const { edits } = api(
      [
        {
          ...clockVersion,
          times: [
            { time: '08:00', quantity: 1 },
            { time: '20:00', quantity: 2 },
          ],
        },
      ],
      undefined,
      drops,
    )
    const { user, onSaved } = await openChange()
    const amount = (row: number) => screen.getByLabelText(`Amount for time ${row}`)
    const unit = (row: number) => document.getElementById(`${amount(row).id}-unit`)!
    expect(amount(1)).toHaveValue('1')
    expect(amount(1)).toHaveAccessibleDescription('drop')
    expect(amount(2)).toHaveValue('2')
    expect(amount(2)).toHaveAccessibleDescription('drops')
    // Lined up: each unit slot holds a hidden plural sizer, so both inputs get the same width.
    for (const row of [1, 2]) {
      expect(unit(row).nextElementSibling).toHaveAttribute('aria-hidden', 'true')
      expect(unit(row).nextElementSibling).toHaveTextContent(/^drops$/)
    }

    await user.clear(amount(1))
    await user.paste('1.5')
    await user.click(saveChanges())
    await waitFor(() => expect(amount(1)).toHaveFocus())
    expect(amount(1)).toHaveAccessibleDescription(/Use whole drops\./)
    expect(edits).toEqual([])

    await user.clear(amount(1))
    await user.paste('3')
    await user.click(saveChanges())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(edits[0].times).toEqual([
      { time: '08:00', quantity: 3 },
      { time: '20:00', quantity: 2 },
    ])
  })

  test('215·A9 switching to Every few hours and back carries the quantity over', async () => {
    api([{ ...intervalVersion, times: [{ time: '08:00', quantity: 1.5 }] }])
    const { user } = await openChange()
    expect(saveChanges()).toBeDisabled()
    await user.click(button('Set times'))
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Time 1 hour' })).toHaveTextContent('HH'),
    )
    expect(screen.queryByRole('combobox', { name: 'Time 2 hour' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Amount for time 1')).toHaveValue('1½')
    expect(screen.getByText('Every day')).toBeVisible()
    expect(saveChanges()).toBeEnabled()
  })
})

describe('changing an Interval schedule', () => {
  test('215·A4, A5 keeps the Anchor when only the hours change', async () => {
    const { edits } = api([intervalVersion])
    const { user, onSaved } = await openChange()
    expect(button('Every few hours')).toHaveAttribute('aria-pressed', 'true')
    expect(everyRow()).toHaveAccessibleName('Every: 8 hours')
    expect(startsRow()).toHaveAccessibleName('Starts: Mon 2 Nov, 08:00')
    expect(takeRow()).toHaveAccessibleName('Amount: 1\u00a0tablet')
    expect(saveChanges()).toBeDisabled()
    await chooseHours(user, '6 hours')
    expect(doseLines()).toEqual(['14:00Today', '20:00Today', '02:00Tue 10 Nov'])
    await user.click(saveChanges())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(edits[0]).toEqual({
      id: expect.any(String),
      basedOnId: intervalVersion.id,
      endDate: null,
      weekdays: [...ALL_WEEKDAYS],
      times: [{ time: '08:00', quantity: 1 }],
      intervalHours: 6,
    })
  })

  test('215·A6 to A8 switching from set times asks for a new Anchor', async () => {
    const { edits } = api([clockVersion])
    const { user, onSaved } = await openChange()
    await user.click(button('Every few hours'))
    await waitFor(() => expect(everyRow()).toHaveAccessibleName('Every: Choose'))
    expect(startsRow()).toHaveAccessibleName('Starts: Choose')
    expect(takeRow()).toHaveAccessibleName('Amount: 1\u00a0tablet')
    await chooseHours(user, '8 hours')
    await user.click(saveChanges())
    expect(await screen.findByText('Choose a time.')).toBeVisible()
    expect(startsRow()).toHaveFocus()
    expect(edits).toEqual([])
    await chooseFirstTime(user, '12:00')
    expect(doseLines()).toEqual(['12:00Today', '20:00Today', '04:00Tue 10 Nov'])
    await user.click(saveChanges())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(edits[0]).toMatchObject({
      times: [{ time: '12:00', quantity: 1 }],
      intervalHours: 8,
      anchorDate: '2026-11-09',
    })
  })

  test('a new first time on a past Anchor needs today or a later date', async () => {
    const { edits } = api([intervalVersion])
    const { user } = await openChange()
    await user.click(startsRow())
    const dialog = await sheet('Starts')
    await pickPart(user, 'First time hour', '09')
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(await within(dialog).findByText('Choose today or a later date.')).toBeVisible()
    expect(edits).toEqual([])
  })
})

describe('recovery', () => {
  test('a response with a different Last day leaves the change unconfirmed', async () => {
    api([clockVersion], (payload) =>
      HttpResponse.json({
        schedules: [
          {
            ...clockVersion,
            ...payload,
            startDate: '2026-11-09',
            endDate: '2026-11-10',
            confirmedAt: initialNow,
          },
        ],
      }),
    )
    const { user, onSaved } = await openChange()
    await addTime(user, '14:00')
    await user.click(saveChanges())
    expect(await screen.findByText('That might not have saved.')).toBeVisible()
    expect(onSaved).not.toHaveBeenCalled()
  })

  test('215·S2 a stale conflict applies nothing and offers the current schedule', async () => {
    api([clockVersion], () => HttpResponse.json({ error: 'conflict' }, { status: 409 }))
    seedAddedTime(clockVersion)
    const { user, onSaved, unmount } = await openChange()
    await user.click(saveChanges())
    expect(await screen.findByText('This schedule changed elsewhere.')).toBeVisible()
    expect(screen.getByText("Your changes weren't saved.")).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
    await user.click(button('Review current schedule'))
    expect(window.location.search).toBe(detailSearch)
    expect(onSaved).not.toHaveBeenCalled()
    unmount()
    window.history.replaceState(null, '', `/medications${setupSearch}`)
    await openChange()
    expect(screen.queryByText('This schedule changed elsewhere.')).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Time 3 hour' })).not.toBeInTheDocument()
  })

  test('a lost response keeps the change for a retry of the same request', async () => {
    let fail = true
    const { edits } = api([clockVersion], () =>
      fail ? new HttpResponse(null, { status: 503 }) : undefined,
    )
    seedAddedTime(clockVersion)
    const { user, onSaved } = await openChange()
    await user.click(saveChanges())
    expect(await screen.findByText('That might not have saved.')).toBeVisible()
    expect(
      screen.getByText("Check your connection, then retry. Retrying won't save it twice."),
    ).toBeVisible()
    fail = false
    await user.click(button('Try saving changes again'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(edits).toHaveLength(2)
    expect(edits[1]).toEqual(edits[0])
  })

  test('Cancel after a change asks before discarding, and the Session draft survives leaving', async () => {
    api([clockVersion])
    const { user, unmount } = await openChange()
    await addTime(user, '14:00')
    unmount()
    await openChange()
    expect(screen.getByRole('combobox', { name: 'Time 3 hour' })).toHaveTextContent('14')
    expect(saveChanges()).toBeEnabled()
    await user.click(button('Cancel'))
    const dialog = await sheet('Discard these changes?')
    expect(within(dialog).getByText('Your schedule stays as it is.')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(window.location.search).toBe(detailSearch)
  })

  test('Cancel with no change leaves at once', async () => {
    api([clockVersion])
    const { user } = await openChange()
    await user.click(button('Cancel'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.location.search).toBe(detailSearch)
  })
})
