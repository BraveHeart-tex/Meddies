import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import type { DailySchedule, DoseOutcomeRecord } from '../src/features/schedules/contract'
import { scheduleKeys } from '../src/features/schedules/queries'
import { server } from './helpers/msw-server'
import {
  setUpTodayClient,
  scheduleFor,
  initialNow,
  doses,
  schedulesApi,
  client,
  renderToday,
} from './helpers/today-schedule'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()

describe('next actions', () => {
  test('groups saved statuses in time order, with status and time in the hero eyebrow', async () => {
    const now = '2026-11-14T06:00:00.000Z'
    schedulesApi(now, [
      {
        ...scheduleFor('09:00'),
        times: [
          { time: '10:00', quantity: 1 },
          { time: '09:00', quantity: 1 },
          { time: '08:00', quantity: 1 },
        ],
      },
    ])
    renderToday(now)
    const list = await doses()
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual(['To log (2)', 'Later today (1)'])
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.slice(0, 5)),
    ).toEqual(['08:00', '09:00', '10:00'])
    expect(screen.queryByRole('heading', { name: /^Logged/ })).not.toBeInTheDocument()
    expect(screen.getByText('Due now at', { exact: false })).toHaveTextContent(/^Due now at 09:00$/)
  })

  describe('done-for-today line', () => {
    const skipped = (schedule: DailySchedule, dueAt: string): DoseOutcomeRecord => ({
      scheduleId: schedule.id,
      dueAt,
      outcome: 'Skipped',
      recordedAt: dueAt,
    })
    /** Today at `now` from a snapshot holding `records`. */
    function seed(now: string, schedule: DailySchedule, records: DoseOutcomeRecord[] = []) {
      schedulesApi(now, [schedule])
      client.setQueryData(
        scheduleKeys.snapshot(),
        { date: '2026-11-14', schedules: [schedule], records },
        { updatedAt: Date.now() },
      )
      renderToday(now)
    }
    const hero = () => screen.queryByRole('heading', { name: 'Up next', hidden: true })
    /** The line's whole slot: its chip and its text. */
    const line = () =>
      screen.queryAllByText(/^(All logged for today|Next is )/)[0]?.parentElement?.parentElement
    const lineIcon = () => line()?.querySelector('svg')

    // Catches tomorrow's dose taking the hero once today is all logged.
    test('373·B1: at 23:50 with every dose today logged, the line names the 00:30 dose tomorrow', async () => {
      const schedule = {
        ...scheduleFor('00:30'),
        times: [
          { time: '00:30', quantity: 1 },
          { time: '20:00', quantity: 1 },
        ],
      }
      seed('2026-11-14T20:50:00.000Z', schedule, [
        skipped(schedule, '2026-11-13T21:30:00.000Z'),
        skipped(schedule, '2026-11-14T17:00:00.000Z'),
      ])
      expect(await screen.findByRole('heading', { name: 'Logged (2)' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.getByText('All logged for today')).toBeVisible()
      expect(screen.getByText('Next is Morning Tablet on Sun 15 Nov at 00:30.')).toBeVisible()
      expect(lineIcon()).toHaveClass('lucide-check')
      expect(line()?.querySelector('a, button, h1, h2, h3, h4, [role=status]')).toBeNull()
    })

    test('373·B2: a next dose days away is named with its short day', async () => {
      const schedule = { ...scheduleFor('09:00'), weekdays: [2, 6] }
      seed('2026-11-14T18:00:00.000Z', schedule, [skipped(schedule, '2026-11-14T06:00:00.000Z')])
      expect(await screen.findByText('All logged for today')).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.getByText('Next is Morning Tablet on Tue 17 Nov at 09:00.')).toBeVisible()
    })

    test('373·B3: with no next dose the line is only "All logged for today"', async () => {
      const schedule = { ...scheduleFor('09:00'), endDate: '2026-11-14' }
      seed('2026-11-14T18:00:00.000Z', schedule, [skipped(schedule, '2026-11-14T06:00:00.000Z')])
      expect(await screen.findByText('All logged for today')).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.queryByText(/^Next is /)).not.toBeInTheDocument()
    })

    // Fri 13 Nov 22:00 still unlogged at Sat 10:30, past the 80-minute Up next window.
    const fridays = { ...scheduleFor('22:00'), startDate: '2026-11-01', weekdays: [5] }

    test("373·B4: with only yesterday's old To log doses, the line names only the next dose", async () => {
      seed('2026-11-14T07:30:00.000Z', fridays)
      expect(await screen.findByRole('heading', { name: 'To log (1)' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(screen.queryByText('All logged for today')).not.toBeInTheDocument()
      expect(screen.getByText('Next is Morning Tablet on Fri 20 Nov at 22:00.')).toBeVisible()
      expect(lineIcon()).toHaveClass('lucide-calendar')
    })

    test("373·B3, B4: with only yesterday's To log doses and no next dose, neither shows", async () => {
      seed('2026-11-14T07:30:00.000Z', { ...fridays, endDate: '2026-11-14' })
      expect(await screen.findByRole('heading', { name: 'To log (1)' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(line()).toBeUndefined()
    })

    test('never shows while a dose due today is unresolved past the Up next window', async () => {
      seed('2026-11-14T08:00:00.000Z', scheduleFor('09:00'))
      expect(await screen.findByRole('heading', { name: 'To log (1)' })).toBeVisible()
      expect(hero()).not.toBeInTheDocument()
      expect(line()).toBeUndefined()
    })

    // Catches the hero lingering, or animating out, after today's last dose is logged.
    test("logging today's last dose swaps the hero for the line at once", async () => {
      schedulesApi('2026-11-14T17:05:00.000Z', [scheduleFor('20:00')])
      const user = renderToday('2026-11-14T17:05:00.000Z')
      await doses()
      expect(hero()).toBeVisible()
      await user.click(
        screen.getByRole('button', { name: 'I skipped it, Morning Tablet at 20:00' }),
      )
      await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
      await waitFor(() => expect(screen.getByText('All logged for today')).toBeVisible())
      expect(hero()).not.toBeInTheDocument()
      expect(screen.getByText('Next is Morning Tablet on Sun 15 Nov at 20:00.')).toBeVisible()
    })
  })

  describe('Up next choice', () => {
    // 09:00 and 10:00; at 09:05 Up next is 09:00, Due now (#275).
    const twoDoses = () =>
      schedulesApi('2026-11-14T06:05:00.000Z', [
        {
          ...scheduleFor('09:00'),
          times: [
            { time: '09:00', quantity: 1 },
            { time: '10:00', quantity: 1 },
          ],
        },
      ])
    const button = (name: string) =>
      within(screen.getByRole('dialog', { name: 'Morning Tablet' })).getByRole('button', { name })

    // Catches the hero saving on tap, opening with nothing chosen, or a locked answer.
    test.each([
      ['I took it', 'Save as taken', 'I skipped it', 'Save as skipped'],
      ['I skipped it', 'Save as skipped', 'I took it', 'Save as taken'],
    ])(
      '%s opens the drawer with that answer chosen, and the other answer changes it, saving nothing',
      async (tapped, save, other, otherSave) => {
        twoDoses()
        const writes: string[] = []
        server.events.on('request:start', ({ request }) => {
          if (request.method !== 'GET') writes.push(`${request.method} ${request.url}`)
        })
        const user = renderToday('2026-11-14T06:05:00.000Z')
        await doses()
        await user.click(screen.getByRole('button', { name: `${tapped}, Morning Tablet at 09:00` }))
        await screen.findByRole('dialog', { name: 'Morning Tablet' })
        expect(button(save)).toBeEnabled()
        expect(button(tapped)).toHaveAttribute('aria-pressed', 'true')
        expect(screen.queryByRole('button', { name: /instead/ })).not.toBeInTheDocument()
        await user.click(button(other))
        expect(button(other)).toHaveAttribute('aria-pressed', 'true')
        expect(button(otherSave)).toBeEnabled()
        expect(screen.queryByRole('button', { name: save })).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Close dose details' }))
        await user.click(screen.getByRole('button', { name: 'Discard' }))
        await waitFor(() =>
          expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
        )
        server.events.removeAllListeners('request:start')
        expect(writes).toEqual([])
        expect(screen.getByRole('heading', { name: 'To log (1)' })).toBeVisible()
      },
    )
  })

  // Catches the hero pulling its dose out of the list, or a count leaving it out.
  test.each([
    ['a Due now', '2026-11-14T06:35:00.000Z', /^Due now at 09:30$/],
    ['a Scheduled', '2026-11-14T08:00:00.000Z', /^Scheduled at 20:00$/],
  ])('%s featured dose stays in its group and its count', async (_, now, eyebrow) => {
    schedulesApi(now, [
      {
        ...scheduleFor('09:00'),
        times: [
          { time: '09:00', quantity: 1 },
          { time: '09:30', quantity: 1 },
          { time: '20:00', quantity: 1 },
        ],
      },
    ])
    renderToday(now)
    const list = await doses()
    const hero = screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot=card]')
    expect(within(hero as HTMLElement).getByText(/^(Due now|Scheduled) at/)).toHaveTextContent(
      eyebrow,
    )
    expect(
      within(list)
        .getAllByRole('heading', { level: 3 })
        .map((item) => item.textContent),
    ).toEqual(['To log (2)', 'Later today (1)'])
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.slice(0, 5)),
    ).toEqual(['09:00', '09:30', '20:00'])
  })

  describe("yesterday's doses", () => {
    // #275 "Across midnight": Fri 13 Nov 23:30 unresolved, now Sat 14 Nov 00:10.
    const now = '2026-11-13T21:10:00.000Z'
    const lateNight = () =>
      schedulesApi(now, [{ ...scheduleFor('23:30'), startDate: '2026-11-13' }])

    // Catches the hero hiding its buttons for a dose due before today.
    test('To log shows its short day and the hero offers its buttons', async () => {
      lateNight()
      renderToday(now)
      const list = await doses()
      const hero = screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot=card]')
      expect(within(hero as HTMLElement).getByText(/^Not logged at/)).toHaveTextContent(
        /^Not logged at 23:30 on Fri 13 Nov$/,
      )
      expect(
        screen.getByRole('button', { name: 'I took it, Morning Tablet at 23:30' }),
      ).toBeVisible()
      expect(
        screen.getByRole('button', { name: 'I skipped it, Morning Tablet at 23:30' }),
      ).toBeVisible()
      expect(
        within(list)
          .getAllByRole('heading', { level: 3 })
          .map((item) => item.textContent),
      ).toEqual(['To log (1)', 'Later today (1)'])
      expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(
        // The short day sits under the badge, not in the dosage line (238·A1).
        /^23:30.*Morning Tablet1 tabletNot loggedFri 13 NovRecord dose/,
      )
    })

    // Catches a save from Today naming no day, or leaving the dose on Today.
    test('saving it names its History date and removes it from Today', async () => {
      lateNight()
      const user = renderToday(now)
      await doses()
      await user.click(
        screen.getByRole('button', { name: 'I skipped it, Morning Tablet at 23:30' }),
      )
      await user.click(await screen.findByRole('button', { name: 'Save as skipped' }))
      expect(await screen.findByText('Morning Tablet 23:30 on Fri 13 Nov: Skipped')).toBeVisible()
      await waitFor(() =>
        expect(screen.queryByRole('heading', { name: /^To log/ })).not.toBeInTheDocument(),
      )
      // Logged lists only today's doses.
      expect(
        within(await doses())
          .getAllByRole('heading', { level: 3 })
          .map((item) => item.textContent),
      ).toEqual(['Later today (1)'])
    })
  })

  test('an empty day hides Up next even when a future dose exists', async () => {
    schedulesApi(initialNow, [{ ...scheduleFor('09:00'), startDate: '2026-11-15' }])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No doses scheduled today' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Up next' })).not.toBeInTheDocument()
  })
})
