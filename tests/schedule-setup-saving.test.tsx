import { act, screen, waitFor } from '@testing-library/react'
import { HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { scheduleFormDefaults } from '../src/features/schedules/schedule-form-schema'
import { seedScheduleDraft } from './helpers/schedule-draft'
import {
  setUpScheduleSetup,
  initialNow,
  capsules,
  tablets,
  client,
  api,
  openSetup,
  save,
  addTime,
  hour,
  minute,
  quantity,
  step,
  startDate,
  pickPart,
  pickTime,
  pickDate,
  typeQuantity,
} from './helpers/schedule-setup'
import { button } from './helpers/schedule-sheets'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpScheduleSetup()

const clockDraft = {
  ...scheduleFormDefaults(capsules.unit, '2035-06-15'),
  times: [{ time: '08:00', quantity: '1' }],
}

test('Set times setup confirms the same request from a Session draft and from empty inputs', async () => {
  const { posted: entered } = api(capsules)
  const ui = await openSetup(capsules.id)
  await pickTime(ui.user, 1, '08:00')
  await ui.user.click(save())
  await waitFor(() => expect(ui.onSaved).toHaveBeenCalledTimes(1))
  ui.unmount()
  client.clear()

  const { posted: restored } = api(capsules)
  seedScheduleDraft(client, capsules.id, { kind: 'times', values: clockDraft })
  const draft = await openSetup(capsules.id)
  await draft.user.click(save())
  await waitFor(() => expect(draft.onSaved).toHaveBeenCalledTimes(1))

  expect(entered).toHaveLength(1)
  expect(restored).toHaveLength(1)
  const [{ id: enteredId, ...enteredBody }] = entered
  const [{ id: restoredId, ...restoredBody }] = restored
  expect(enteredId).toEqual(expect.any(String))
  expect(restoredId).toEqual(expect.any(String))
  expect(restoredBody).toEqual(enteredBody)
})

test('known offline blocks saving and keeps the details until the connection returns', async () => {
  const { posted } = api(capsules)
  seedScheduleDraft(client, capsules.id, { kind: 'times', values: clockDraft })
  await openSetup(capsules.id)
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  act(() => {
    window.dispatchEvent(new Event('offline'))
  })
  expect(button('Connect to save')).toBeDisabled()
  expect(screen.getByText("You're offline.")).toBeVisible()
  expect(hour(1)).toHaveTextContent('08')
  onLine.mockReturnValue(true)
  act(() => {
    window.dispatchEvent(new Event('online'))
  })
  expect(save()).toBeEnabled()
  expect(screen.queryByText("You're offline.")).not.toBeInTheDocument()
  expect(hour(1)).toHaveTextContent('08')
  expect(posted).toEqual([])
})

test('a rejected save keeps the medicine and the details, and can be saved again', async () => {
  let reject = true
  const { posted } = api(capsules, [], () => {
    if (!reject) return undefined
    reject = false
    return HttpResponse.json({ error: 'validation' }, { status: 400 })
  })
  seedScheduleDraft(client, capsules.id, { kind: 'times', values: clockDraft })
  const { user, onSaved } = await openSetup(capsules.id)
  await user.click(save())
  expect(await screen.findByText("Schedule wasn't saved.")).toBeVisible()
  expect(screen.getByText(/^Omega-3 is saved without a schedule\./)).toBeVisible()
  expect(hour(1)).toHaveTextContent('08')
  expect(minute(1)).toHaveTextContent('00')
  expect(onSaved).not.toHaveBeenCalled()
  await user.click(save())
  // #377: the confirmation is a Toast with the first dose; the screen shows no status of its own.
  expect(
    await screen.findByRole('dialog', { name: 'Schedule saved for Omega-3.' }),
  ).toHaveTextContent('First dose: Sat 16 Jun at 08:00.')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(onSaved).toHaveBeenCalledTimes(1)
  expect(onSaved).toHaveBeenCalledWith(capsules)
  expect(posted).toHaveLength(2)
})

test('every dose time needs both parts, pickers lock while saving and values save unchanged', async () => {
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const { posted } = api(tablets, [], async () => {
    await held
    return undefined
  })
  const { user, onSaved } = await openSetup(tablets.id)
  await pickDate(user, '2035-06-17')
  await pickTime(user, 1, '23:45')
  await user.click(addTime())
  await pickPart(user, hour(2), '00')
  await typeQuantity(user, 2, '0.5')

  await user.click(save())
  await waitFor(() => expect(minute(2)).toHaveFocus())
  expect(hour(2)).toHaveAccessibleDescription('Choose a time.')
  expect(posted).toEqual([])
  expect(onSaved).not.toHaveBeenCalled()

  await pickPart(user, minute(2), '15')
  expect(hour(2)).toHaveTextContent('00')
  expect(minute(2)).toHaveTextContent('15')

  await user.click(save())
  await waitFor(() => expect(posted).toHaveLength(1))
  expect(button('Saving schedule...')).toBeDisabled()
  expect(startDate()).toBeDisabled()
  expect(hour(1)).toBeDisabled()
  expect(minute(1)).toBeDisabled()
  expect(hour(2)).toBeDisabled()
  expect(minute(2)).toBeDisabled()
  expect(quantity(2)).toBeDisabled()
  expect(addTime()).toBeDisabled()
  expect(button('Remove time 2')).toBeDisabled()
  release()

  expect(await screen.findByText('Schedule saved for Iron.')).toBeVisible()
  expect(posted).toEqual([
    {
      id: expect.any(String),
      medicineId: tablets.id,
      startDate: '2035-06-17',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      times: [
        { time: '23:45', quantity: 1 },
        { time: '00:15', quantity: 0.5 },
      ],
      endDate: null,
    },
  ])
})

test('a mismatched Schedule setup confirmation stays Unconfirmed and retries the same action', async () => {
  const { posted } = api(capsules, [], (payload) =>
    HttpResponse.json({
      schedules: [{ ...payload, endDate: '2035-06-20', confirmedAt: initialNow }],
    }),
  )
  const { user, onSaved } = await openSetup(capsules.id)
  await pickTime(user, 1, '08:00')
  await user.click(save())
  expect(await screen.findByRole('button', { name: 'Try saving schedule again' })).toBeEnabled()
  // Names which part might not have saved (#283 F24).
  expect(screen.getByText('Your schedule might not have saved.')).toBeVisible()
  expect(screen.getByText('Omega-3 itself is saved.')).toBeVisible()
  expect(hour(1)).toHaveTextContent('08')
  expect(onSaved).not.toHaveBeenCalled()
  await user.click(button('Try saving schedule again'))
  await waitFor(() => expect(posted).toHaveLength(2))
  expect(posted[0]).toHaveProperty('id', expect.any(String))
  expect(posted[1]).toEqual(posted[0])
})

test('an existing-schedule conflict keeps explicit recovery and does not confirm the attempt', async () => {
  api(capsules, [], () => HttpResponse.json({ error: 'conflict' }, { status: 409 }))
  seedScheduleDraft(client, capsules.id, { kind: 'times', values: clockDraft })
  const { user, onSaved } = await openSetup(capsules.id)
  await user.click(save())
  expect(await screen.findByText('Omega-3 already has a schedule.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'View schedule' })).toHaveAttribute(
    'href',
    `/medications?medicine=${capsules.id}`,
  )
  expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument()
  expect(onSaved).not.toHaveBeenCalled()
})

test('editing an unconfirmed schedule starts a new attempt', async () => {
  const { posted } = api(capsules, [], () => HttpResponse.error())
  const { user } = await openSetup(capsules.id)
  await pickTime(user, 1, '08:00')
  await user.click(save())
  await screen.findByRole('button', { name: 'Try saving schedule again' })
  await user.click(step(1, 'More'))
  await user.click(button('Try saving schedule again'))
  await waitFor(() => expect(posted).toHaveLength(2))
  expect(posted[1]).toMatchObject({ times: [{ time: '08:00', quantity: 2 }] })
  expect((posted[1] as { id: string }).id).not.toBe((posted[0] as { id: string }).id)
})
