import { render, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { describe, expect, test, vi } from 'vitest'
import { seedScheduleDraft } from './helpers/schedule-draft'
import {
  setUpIntervalSetup,
  magnesium,
  syrup,
  inhaler,
  client,
  api,
  panel,
  openSetup,
  chooseEveryFewHours,
  fillIn,
} from './helpers/interval-setup'
import {
  type User,
  button,
  everyRow,
  startsRow,
  takeRow,
  sheet,
  sheetClosed,
  pickPart,
  chooseHours,
} from './helpers/schedule-sheets'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpIntervalSetup()

const intervalDraft = {
  kind: 'interval',
  values: { hours: '8', date: '2026-11-09', time: '08:00', quantity: '1', lastDay: null },
} as const

describe('saving', () => {
  test('Every few hours setup confirms the same request from a Session draft and from empty inputs', async () => {
    const { posted } = api()
    const { user, onSaved, unmount } = await openSetup()
    await fillIn(user)
    await user.click(button('Save schedule'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({
      medicineId: magnesium.id,
      startDate: '2026-11-09',
      intervalHours: 8,
      times: [{ time: '08:00', quantity: 1 }],
    })

    unmount()
    client.clear()
    const { posted: restored } = api()
    seedScheduleDraft(client, magnesium.id, intervalDraft)
    const draft = await openSetup()
    await draft.user.click(button('Save schedule'))
    await waitFor(() => expect(draft.onSaved).toHaveBeenCalledTimes(1))

    expect(restored).toHaveLength(1)
    const [{ id: enteredId, ...enteredBody }] = posted
    const [{ id: restoredId, ...restoredBody }] = restored
    expect(enteredId).toEqual(expect.any(String))
    expect(restoredId).toEqual(expect.any(String))
    expect(restoredBody).toEqual(enteredBody)
  })

  // #265, #582: catches the Amount sheet stepping Liquid by other than 1 ml, or validating or
  // saving it off the 0.1 ml grid.
  test('the Amount sheet steps Liquid by 1 ml, shows both ml errors and saves decimals', async () => {
    const { posted } = api([], undefined, syrup)
    const { user, onSaved } = await openSetup()
    await fillIn(user)
    expect(takeRow()).toHaveAccessibleName(/^Amount: 1\sml/)
    await user.click(takeRow())
    const dialog = await sheet('Amount')
    const amount = within(dialog).getByLabelText('Amount')
    const done = within(dialog).getByRole('button', { name: 'Done' })
    expect(amount).toHaveAccessibleDescription(/^ml/)
    await user.click(within(dialog).getByRole('button', { name: 'More: Amount' }))
    expect(amount).toHaveValue('2')
    await user.click(within(dialog).getByRole('button', { name: 'Fewer: Amount' }))
    expect(amount).toHaveValue('1')
    await user.clear(amount)
    await user.paste('1.25')
    await user.click(done)
    expect(await within(dialog).findByText('Use steps of 0.1 ml, like 1.2 ml.')).toBeVisible()
    await user.clear(amount)
    await user.paste('0')
    await user.click(done)
    expect(await within(dialog).findByText('Use 0.1 ml or more.')).toBeVisible()
    await user.clear(amount)
    await user.paste('2.5')
    await user.click(done)
    await sheetClosed('Amount')
    expect(takeRow()).toHaveAccessibleName(/^Amount: 2\.5\sml/)

    await user.click(button('Save schedule'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(posted[0]).toMatchObject({ intervalHours: 8, times: [{ time: '08:00', quantity: 2.5 }] })
  })

  // #265: catches the Amount sheet accepting fractional puffs or wording them off the policy.
  test('the Amount sheet reads "2 puffs" for an Inhaler and rejects 1.5 puffs (#265)', async () => {
    const { posted } = api([], undefined, inhaler)
    const { user, onSaved } = await openSetup()
    await fillIn(user)
    expect(takeRow()).toHaveAccessibleName(/^Amount: 1\spuff\b/)
    await user.click(takeRow())
    const dialog = await sheet('Amount')
    const amount = within(dialog).getByLabelText('Amount')
    const done = within(dialog).getByRole('button', { name: 'Done' })
    expect(amount).toHaveAccessibleDescription(/^puff\b/)
    await user.click(within(dialog).getByRole('button', { name: 'More: Amount' }))
    expect(amount).toHaveValue('2')
    expect(amount).toHaveAccessibleDescription(/^puffs/)
    await user.clear(amount)
    await user.paste('1.5')
    await user.click(done)
    expect(await within(dialog).findByText('Use whole puffs.')).toBeVisible()
    await user.clear(amount)
    await user.paste('2')
    await user.click(done)
    await sheetClosed('Amount')
    expect(takeRow()).toHaveAccessibleName(/^Amount: 2\spuffs/)

    await user.click(button('Save schedule'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(posted[0]).toMatchObject({ intervalHours: 8, times: [{ time: '08:00', quantity: 2 }] })
  })

  test('an unconfirmed retry keeps the values and repeats the same attempt', async () => {
    let offline = true
    const { posted } = api([], () =>
      offline ? new HttpResponse(null, { status: 503 }) : undefined,
    )
    seedScheduleDraft(client, magnesium.id, intervalDraft)
    const { user, onSaved } = await openSetup()
    await user.click(button('Save schedule'))
    const retry = await screen.findByRole('button', { name: 'Try saving schedule again' })
    expect(everyRow()).toHaveAccessibleName('Every: 8 hours')
    offline = false
    await user.click(retry)
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(posted).toHaveLength(2)
    expect(posted[1]).toEqual(posted[0])
  })

  test('an unconfirmed Interval save reopens on Every few hours', async () => {
    api([], () => new HttpResponse(null, { status: 503 }))
    const { user, unmount } = await openSetup()
    await fillIn(user)
    await user.click(button('Save schedule'))
    await screen.findByRole('button', { name: 'Try saving schedule again' })
    unmount()
    render(panel('setup'))
    expect(await screen.findByRole('button', { name: 'Try saving schedule again' })).toBeVisible()
    expect(everyRow()).toHaveAccessibleName('Every: 8 hours')
  })

  test('a session draft restores the kind and the interval values', async () => {
    api()
    const { user, unmount } = await openSetup()
    await chooseEveryFewHours(user)
    await chooseHours(user, '12 hours')
    unmount()
    render(panel('setup'))
    await screen.findByRole('button', { name: 'Save schedule' })
    await waitFor(() => expect(everyRow()).toHaveAccessibleName('Every: 12 hours'))
    expect(screen.getByText('Unsaved details restored.')).toBeVisible()
  })
})

describe('Cancel', () => {
  const detailSearch = `?medicine=${magnesium.id}`

  test('leaves straight away with no edits', async () => {
    api()
    const { user } = await openSetup()
    await chooseEveryFewHours(user)
    await user.click(button('Cancel'))
    expect(window.location.search).toBe(detailSearch)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('212·C7 asks first with edits, and Keep editing stays', async () => {
    api()
    const { user } = await openSetup()
    await fillIn(user)
    await user.click(button('Cancel'))
    const dialog = await sheet('Discard this schedule?')
    expect(
      within(dialog).queryByText("The details you entered won't be saved."),
    ).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    await sheetClosed('Discard this schedule?')
    expect(window.location.search).toBe(`?schedule=${magnesium.id}`)
    expect(everyRow()).toHaveAccessibleName('Every: 8 hours')
  })

  test('asks first for edits on Set times too', async () => {
    api()
    const { user } = await openSetup()
    await pickPart(user, 'Time 1 hour', '08')
    await user.click(button('Cancel'))
    expect(await sheet('Discard this schedule?')).toBeVisible()
  })

  test('Discard clears the draft and an unconfirmed save, then leaves', async () => {
    api([], () => new HttpResponse(null, { status: 503 }))
    const { user, unmount } = await openSetup()
    await fillIn(user)
    await user.click(button('Save schedule'))
    await screen.findByRole('button', { name: 'Try saving schedule again' })
    await user.click(button('Cancel'))
    const dialog = await sheet('Discard this schedule?')
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(window.location.search).toBe(detailSearch)
    unmount()
    render(panel('setup'))
    await screen.findByRole('button', { name: 'Save schedule' })
    expect(button('Set times')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('Unsaved details restored.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try saving schedule again' })).toBeNull()
  })
})

describe('the Last day', () => {
  const lastDayRow = () => button(/^Last day:/)
  async function chooseLastDay(user: User, date: string | null) {
    await user.click(lastDayRow())
    const dialog = await sheet('Last day')
    if (date) await user.click(dialog.querySelector(`button[data-day="${date}"]`)!)
    else await user.click(within(dialog).getByRole('button', { name: 'No last day' }))
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    await sheetClosed('Last day')
  }

  test('227·A4, A6 the sheet sets it, the preview stops at it, and it saves', async () => {
    const { posted } = api()
    const { user, onSaved } = await openSetup()
    await fillIn(user)
    expect(lastDayRow()).toHaveAccessibleName('Last day: None')
    await user.click(lastDayRow())
    const dialog = await sheet('Last day')
    expect(
      within(dialog).queryByText('No last day. It keeps going until you change it.'),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'No last day' })).toBeDisabled()
    await user.click(dialog.querySelector('button[data-day="2026-11-10"]')!)
    expect(within(dialog).getByText('Includes doses on Tue 10 Nov.')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await sheetClosed('Last day')
    expect(lastDayRow()).toHaveAccessibleName('Last day: None')

    await chooseLastDay(user, '2026-11-09')
    expect(lastDayRow()).toHaveAccessibleName('Last day: Mon 9 Nov')
    const preview = screen.getByRole('region', { name: 'Next dose' })
    expect(
      within(preview)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['16:00Today'])
    expect(within(preview).getByText('No doses after Mon 9 Nov.')).toBeVisible()
    await user.click(button('Save schedule'))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(posted[0]).toMatchObject({ startDate: '2026-11-09', endDate: '2026-11-09' })
  })

  test('No last day clears it', async () => {
    api()
    const { user } = await openSetup()
    await fillIn(user)
    await chooseLastDay(user, '2026-11-10')
    expect(screen.getByRole('region', { name: 'Next 3 doses' })).toHaveTextContent(
      'No doses after Tue 10 Nov.',
    )
    await chooseLastDay(user, null)
    expect(lastDayRow()).toHaveAccessibleName('Last day: None')
    expect(screen.queryByText(/^No doses after/)).not.toBeInTheDocument()
  })

  test('227·A5 a Last day before a later first date shows its error on the row', async () => {
    const { posted } = api()
    const { user } = await openSetup()
    await fillIn(user)
    await chooseLastDay(user, '2026-11-09')
    await user.click(startsRow())
    const dialog = await sheet('Starts')
    await user.click(within(dialog).getByRole('button', { name: 'Tomorrow' }))
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    await sheetClosed('Starts')
    expect(screen.getByRole('region', { name: 'Next doses' })).toBeVisible()
    await user.click(button('Save schedule'))
    expect(await screen.findByText('Choose Tue 10 Nov or a later date.')).toBeVisible()
    expect(lastDayRow()).toHaveFocus()
    expect(lastDayRow()).toHaveAccessibleDescription('Choose Tue 10 Nov or a later date.')
    expect(posted).toEqual([])
  })
})
