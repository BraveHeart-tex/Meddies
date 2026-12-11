import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, test, vi } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import type { DoseOutcomeRecord } from '../src/features/schedules/contract'
import { scheduleKeys } from '../src/features/schedules/queries'
import { server } from './helpers/msw-server'
import {
  setUpTodayClient,
  medicine,
  scheduleFor,
  initialNow,
  doses,
  schedulesApi,
  client,
  renderToday,
  advance,
} from './helpers/today-schedule'
import { findLoadedButton } from './helpers/dose-forms'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()

describe('recording a dose', () => {
  test.each(['Taken', 'Skipped'] as const)(
    'a pending %s keeps row order, Up next and logged count until confirmation',
    async (outcome) => {
      schedulesApi(initialNow, [
        {
          ...scheduleFor('09:00'),
          times: [
            { time: '09:00', quantity: 1 },
            { time: '10:00', quantity: 1 },
          ],
        },
      ])
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      server.use(
        http.put('/api/schedules', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          await gate
          return HttpResponse.json({
            record: {
              ...body,
              ...(outcome === 'Skipped' ? { recordedAt: initialNow } : {}),
              revision: 0,
            },
          })
        }),
      )
      const user = renderToday()
      const list = await doses()
      const row = within(list).getAllByRole('listitem')[0]
      await user.click(within(row).getByRole('button', { name: /^Record dose for Morning Tablet/ }))
      await user.click(
        await screen.findByRole('button', {
          name: outcome === 'Taken' ? 'I took it' : 'I skipped it',
        }),
      )
      await user.click(
        await findLoadedButton(outcome === 'Taken' ? 'Save as taken' : 'Save as skipped'),
      )
      expect(row).toHaveTextContent(`Saving · ${outcome}`)
      expect(within(list).getAllByRole('listitem', { hidden: true })[0]).toBe(row)
      expect(
        screen.getByRole('heading', { name: 'Later today · 2', hidden: true }),
      ).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Up next', hidden: true })).toBeInTheDocument()
      expect(client.getQueryData<{ records: unknown[] }>(scheduleKeys.snapshot())?.records).toEqual(
        [],
      )
      release()
      await waitFor(() => expect(row).not.toHaveTextContent(`Saving · ${outcome}`))
      expect(row).toHaveTextContent(outcome)
      expect(screen.getByRole('heading', { name: 'Logged · 1' })).toBeVisible()
      expect(screen.getByRole('heading', { name: 'Later today · 1' })).toBeVisible()
    },
  )

  describe('focus after the drawer opened from Up next', () => {
    const twoDoses = () =>
      schedulesApi(initialNow, [
        {
          ...scheduleFor('09:00'),
          times: [
            { time: '09:00', quantity: 1 },
            { time: '10:00', quantity: 1 },
          ],
        },
      ])
    const drawerClosed = async () => {
      // Named, because a Toast is also a dialog.
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
      )
      // Return focus runs after the close; let it settle before reading where focus ended.
      await advance(100)
    }

    test('dismissing without saving returns focus to the Up next button', async () => {
      twoDoses()
      const user = renderToday()
      await doses()
      const taken = screen.getByRole('button', { name: 'I took it, Morning Tablet at 09:00' })
      await user.click(taken)
      await user.click(await screen.findByRole('button', { name: 'Close dose details' }))
      // A started log asks before it goes (715·A9).
      expect(await screen.findByText('Discard changes?')).toHaveFocus()
      expect(screen.getByText('Nothing has been saved for this dose.')).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Discard' }))
      await drawerClosed()
      expect(taken).toHaveFocus()
    })
  })

  test.each(['Taken', 'Skipped'] as const)(
    'one fresh read can establish an initial %s receipt',
    async (outcome) => {
      schedulesApi(initialNow)
      const user = renderToday()
      await doses()
      let stored: Record<string, unknown> | null = null
      let checks = 0
      server.use(
        http.put('/api/schedules', async ({ request }) => {
          stored = {
            ...((await request.json()) as Record<string, unknown>),
            revision: 0,
            ...(outcome === 'Skipped' ? { recordedAt: initialNow } : {}),
          }
          return HttpResponse.json({}, { status: 503 })
        }),
        http.get('/api/schedules', () => {
          checks++
          return HttpResponse.json({
            schedules: [scheduleFor('09:00')],
            records: stored ? [stored] : [],
            today: { now: initialNow, date: '2026-11-14' },
          })
        }),
      )
      await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
      await user.click(
        screen.getByRole('button', { name: outcome === 'Taken' ? 'I took it' : 'I skipped it' }),
      )
      await user.click(
        screen.getByRole('button', {
          name: outcome === 'Taken' ? 'Save as taken' : 'Save as skipped',
        }),
      )
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
      )
      await waitFor(() => expect(checks).toBe(2)) // receipt check, then confirmed reconciliation
      expect(await doses()).toHaveTextContent(outcome)
    },
  )

  // Catches a disabled Save placeholder, the question leaving with its answer, an "instead"
  // button, or the skip Alert coming back (#721).
  test('logging keeps the answer on screen, and the other answer changes it', async () => {
    const dueNow = '2026-11-14T06:10:00.000Z' // 09:10, 10 min after the 09:00 dose
    schedulesApi(dueNow)
    const user = renderToday(dueNow)
    await doses()
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    const took = () => within(dialog).getByRole('button', { name: 'I took it' })
    const skipped = () => within(dialog).getByRole('button', { name: 'I skipped it' })
    const noLoggingExtras = () => {
      expect(within(dialog).queryByRole('button', { name: /instead/ })).not.toBeInTheDocument()
      expect(within(dialog).queryByText('Choose what happened')).not.toBeInTheDocument()
      expect(within(dialog).queryByText('Skip this dose?')).not.toBeInTheDocument()
    }

    expect(within(dialog).getByText('What happened?')).toBeVisible()
    expect(took()).toHaveAttribute('aria-pressed', 'false')
    expect(skipped()).toHaveAttribute('aria-pressed', 'false')
    expect(within(dialog).queryByRole('button', { name: /^Save/ })).not.toBeInTheDocument()
    expect(
      within(dialog).getByRole('button', { name: /^Snooze dose for Morning Tablet/ }),
    ).toHaveTextContent('Snooze 40 min')
    noLoggingExtras()

    await user.click(took())
    expect(within(dialog).getByText('What happened?')).toBeVisible()
    expect(took()).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(dialog).getByRole('group', { name: 'What you took: Morning Tablet' }),
    ).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Save as taken' })).toBeEnabled()
    expect(within(dialog).queryByRole('button', { name: /^Snooze/ })).not.toBeInTheDocument()
    noLoggingExtras()

    await user.click(skipped())
    expect(within(dialog).getByText('What happened?')).toBeVisible()
    expect(skipped()).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(dialog).queryByRole('group', { name: 'What you took: Morning Tablet' }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save as skipped' })).toBeEnabled()
    expect(within(dialog).queryByRole('button', { name: 'Save as taken' })).not.toBeInTheDocument()
    noLoggingExtras()
  })

  // Catches the early-dose note coming back on a Later today dose (#721).
  test('a Later today dose answered Taken shows no early-dose note', async () => {
    schedulesApi(initialNow) // 08:55, before the 09:00 dose
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    await user.click(within(dialog).getByRole('button', { name: 'I took it' }))
    expect(within(dialog).getByRole('button', { name: 'Save as taken' })).toBeEnabled()
    expect(within(dialog).queryByText(/early dose/i)).not.toBeInTheDocument()
    expect(within(dialog).queryByText('Due now')).not.toBeInTheDocument()
  })

  // Catches the review losing the logging form's rows, Taken at not opening the saved values, or a
  // change losing its saved value (515·A1; #283 F6).
  test('a Taken review opens the logging form at the saved values and saves a change', async () => {
    const now = '2026-11-14T07:00:00.000Z'
    schedulesApi(now)
    const record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Taken',
      takenAt: '2026-11-14T05:50:00.000Z',
      quantity: 1,
      revision: 3,
    }
    let reject = true
    let correction: Record<string, unknown> | undefined
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now, date: '2026-11-14' },
        }),
      ),
      http.patch('/api/schedules', async ({ request }) => {
        correction = (await request.json()) as Record<string, unknown>
        if (reject) return HttpResponse.json({ error: 'validation' }, { status: 400 })
        return HttpResponse.json({
          record: {
            ...record,
            takenAt: correction.takenAt,
            quantity: correction.quantity,
            revision: 4,
            actionId: correction.actionId,
          },
        })
      }),
    )
    client.setQueryData(medicineKeys.list(), [
      {
        ...medicine,
        strengthRevisions: [
          {
            id: 'early',
            strength: '250 mg',
            effectiveAt: '2026-11-13T00:00:00.000Z',
            label: medicine.label,
            unit: medicine.unit,
            previousValues: [],
          },
          {
            id: 'late',
            strength: '400 mg',
            effectiveAt: '2026-11-13T21:00:00.000Z',
            label: medicine.label,
            unit: medicine.unit,
            previousValues: [],
          },
        ],
      },
    ])
    const user = renderToday(now)
    await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    expect(within(dialog).getAllByRole('heading')).toHaveLength(1)
    expect(within(dialog).getByText('Taken', { selector: '[data-slot=badge]' })).toBeVisible()
    expect(dialog).toHaveTextContent('Scheduled 09:00 today')
    const trigger = await within(dialog).findByRole('button', { name: /^Taken at 08:50 today/ })
    const amount = () => within(dialog).getByRole('textbox', { name: 'Amount' })
    expect(trigger).toHaveTextContent('Taken at08:50 today10 min before scheduled')
    expect(amount()).toHaveValue('1')
    expect(dialog).not.toHaveTextContent(/Taken 1.tablet at/)
    expect(within(dialog).queryByRole('button', { name: /instead/ })).not.toBeInTheDocument()
    await user.click(trigger)
    // A saved minute that matches no quick time opens on Earlier, with its day and time.
    expect(within(dialog).getByRole('button', { name: 'Earlier' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(dialog).getByRole('button', { name: 'Saturday, 14 November' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      within(dialog).getByRole('combobox', { name: 'Taken time in Istanbul hour' }),
    ).toHaveTextContent('08')
    expect(
      within(dialog).getByRole('combobox', { name: 'Taken time in Istanbul minute' }),
    ).toHaveTextContent('50')
    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await user.click(trigger)
    await user.click(within(dialog).getByRole('button', { name: 'At 09:00' }))
    expect(trigger).toHaveTextContent('Taken at09:00 todaySaved 08:50')
    expect(within(dialog).queryByText('250 mg')).not.toBeInTheDocument()
    await user.click(trigger)
    await user.click(within(dialog).getByRole('button', { name: 'Earlier' }))
    await user.click(within(dialog).getByRole('button', { name: 'Friday, 13 November' }))
    expect(within(dialog).getByText('250 mg')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'More: Amount' }))
    await user.click(within(dialog).getByRole('button', { name: 'More: Amount' }))
    expect(amount()).toHaveValue('2')
    expect(within(dialog).getByText('Saved 1 tablet')).toBeVisible()
    expect(trigger).toHaveTextContent('Taken at09:00 on Fri 13 NovSaved 08:50')
    const save = within(dialog).getByRole('button', { name: 'Save changes' })
    await user.click(save)
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Not saved.')
    // The new time is inside the Taken time window, so the rejection names no cause (#718).
    expect(alert).toHaveTextContent('Check the details and save again.')
    expect(alert.nextElementSibling).toBe(save)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(correction).toMatchObject({
      outcome: 'Taken',
      expectedOutcome: 'Taken',
      expectedRevision: 3,
      takenAt: '2026-11-13T06:00:00.000Z',
      quantity: 2,
    })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(trigger).toHaveTextContent('08:50 today10 min before scheduled')
    expect(amount()).toHaveValue('1')
    reject = false
    await user.click(trigger)
    await user.click(within(dialog).getByRole('button', { name: 'At 09:00' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(correction).toMatchObject({ takenAt: record.dueAt, quantity: 1 })
  })

  // Catches a Skipped review losing its answer, or "I took it" needing a second step.
  test('a Skipped review switches to Taken in one tap, with Now and Save as taken', async () => {
    schedulesApi(initialNow)
    const record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Skipped',
      recordedAt: initialNow,
      revision: 0,
    }
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Morning Tablet' })
    expect(within(dialog).getByText('Skipped', { exact: true })).toBeVisible()
    expect(within(dialog).queryByText('Skipped.')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Scheduled', { exact: true })).toBeVisible()
    expect(within(dialog).getByText('09:00 today', { exact: true })).toHaveAttribute(
      'datetime',
      record.dueAt,
    )
    const footer = () => dialog.querySelector('[data-slot="drawer-footer"]')
    expect(within(dialog).getByRole('button', { name: 'I skipped it' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(within(dialog).queryByRole('button', { name: /^Taken at/ })).not.toBeInTheDocument()
    expect(footer()).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Clear dose' })).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'I took it' }))
    const takenAt = await within(dialog).findByRole('button', { name: /^Taken at/ })
    expect(takenAt).toHaveTextContent('Taken atNow · 08:55')
    expect(takenAt).toHaveAttribute('aria-expanded', 'false')
    expect(within(dialog).getByRole('textbox', { name: 'Amount' })).toHaveValue('1')
    expect(within(dialog).queryByRole('button', { name: 'Clear dose' })).not.toBeInTheDocument()
    // Skipped to Taken saves like every other Taken save (#283 F16).
    const actions = within(footer() as HTMLElement).getAllByRole('button')
    expect(actions.map((button) => button.textContent)).toEqual(['Save as taken', 'Cancel'])
    await user.click(actions[1]!)
    expect(within(dialog).queryByRole('button', { name: /^Taken at/ })).not.toBeInTheDocument()
    expect(footer()).toBeNull()
  })

  test('a read started before the save cannot overwrite the confirmed outcome', async () => {
    const api = schedulesApi(initialNow)
    const user = renderToday()
    expect(await doses()).toHaveTextContent('Scheduled')
    // A focus refresh starts before the save and answers after it, without the record.
    const release = api.hold()
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(api.reads()).toBe(2))
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(await screen.findByRole('button', { name: 'I skipped it' }))
    await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
    await waitFor(() =>
      expect(screen.getByRole('list', { name: "Today's doses" })).toHaveTextContent('Skipped'),
    )
    release()
    await waitFor(() => expect(api.reads()).toBe(3))
    await advance(1_000)
    expect(screen.getByRole('list', { name: "Today's doses" })).toHaveTextContent('Skipped')
  })
})
