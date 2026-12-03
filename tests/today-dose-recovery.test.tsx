import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, test, vi } from 'vitest'
import type { DoseOutcomeRecord } from '../src/features/schedules/contract'
import { server } from './helpers/msw-server'
import {
  setUpTodayClient,
  scheduleFor,
  initialNow,
  doses,
  schedulesApi,
  renderToday,
  advance,
} from './helpers/today-schedule'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()

describe('recording a dose', () => {
  test('a different Taken record does not confirm an uncertain attempt or discard its details', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    await doses()
    server.use(http.put('/api/schedules', () => HttpResponse.json({}, { status: 503 })))
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(await screen.findByRole('button', { name: 'I took it' }))
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [
            {
              scheduleId: scheduleFor('09:00').id,
              dueAt: '2026-11-14T06:00:00.000Z',
              outcome: 'Taken',
              takenAt: '2026-11-14T05:50:00.000Z',
              quantity: 2,
              revision: 0,
            },
          ],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(await screen.findByText("This dose has changed. Check what's saved now.")).toBeVisible()
    expect(screen.getByRole('button', { name: "Check what's saved" })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Try saving as taken again' })).toBeDisabled()
  })

  test('an unconfirmed Now retry keeps the exact time and amount and makes one fresh check', async () => {
    const api = schedulesApi(initialNow)
    const payloads: Record<string, unknown>[] = []
    server.use(
      http.put('/api/schedules', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        payloads.push(body)
        if (payloads.length === 1) return HttpResponse.json({}, { status: 503 })
        return HttpResponse.json({ record: { ...body, revision: 0 } })
      }),
    )
    const user = renderToday()
    const list = await doses()
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(await screen.findByRole('button', { name: 'I took it' }))
    await user.click(await screen.findByRole('button', { name: 'Save as taken' }))
    expect(await screen.findByText(/Check your connection, then retry/)).toBeVisible()
    expect(api.reads()).toBe(2)
    expect(list).toHaveTextContent('Might not have saved')
    await advance(2 * 60_000)
    expect(api.reads()).toBe(2)
    await user.click(screen.getByRole('button', { name: 'Try saving as taken again' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
    )
    expect(payloads).toHaveLength(2)
    expect(payloads[1]).toEqual(payloads[0])
    expect(payloads[1].takenAt).toBe('2026-11-14T05:55:00.000Z')
    expect(list).toHaveTextContent('Taken')
  })

  test.each([200, 400])(
    'a correction response %s retains a newer confirmed outcome',
    async (status) => {
      schedulesApi(initialNow)
      const original: DoseOutcomeRecord = {
        scheduleId: scheduleFor('09:00').id,
        dueAt: '2026-11-14T06:00:00.000Z',
        outcome: 'Taken',
        takenAt: initialNow,
        quantity: 1,
        revision: 0,
      }
      const newer: DoseOutcomeRecord = {
        ...original,
        quantity: 2,
        revision: 2,
        actionId: '00000000-0000-4000-8000-000000000099',
      }
      let current = original
      let release = () => {}
      const gate = new Promise<void>((resolve) => (release = resolve))
      server.use(
        http.get('/api/schedules', () =>
          HttpResponse.json({
            schedules: [scheduleFor('09:00')],
            records: [current],
            today: { now: initialNow, date: '2026-11-14' },
          }),
        ),
        http.patch('/api/schedules', async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          await gate
          return status === 400
            ? HttpResponse.json({}, { status })
            : HttpResponse.json({
                record: {
                  scheduleId: original.scheduleId,
                  dueAt: original.dueAt,
                  outcome: 'Skipped',
                  recordedAt: initialNow,
                  revision: 1,
                  actionId: body.actionId,
                },
              })
        }),
      )
      const user = renderToday()
      const list = await doses()
      const row = within(list).getByRole('listitem')
      await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
      await user.click(screen.getByRole('button', { name: /^I skipped it instead, / }))
      await user.click(screen.getByRole('button', { name: 'I skipped it' }))
      await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
      expect(row).toHaveTextContent('Saving · Skipped')
      expect(screen.getByRole('heading', { name: 'Logged · 1', hidden: true })).toBeInTheDocument()
      current = newer
      fireEvent(window, new Event('focus'))
      await waitFor(() => expect(row).toHaveTextContent('took 2 tablets'))
      expect(row).toHaveTextContent('Saving · Skipped')
      release()
      await waitFor(() => expect(row).not.toHaveTextContent('Saving · Skipped'))
      expect(row).toHaveTextContent('Taken')
      expect(row).toHaveTextContent('took 2 tablets')
      if (status === 200) {
        expect(
          await screen.findByText(
            'Your earlier save went through. This dose has changed since then.',
          ),
        ).toBeVisible()
      } else {
        expect(screen.getByRole('dialog', { name: 'Morning Tablet' })).toBeVisible()
        expect(screen.getByRole('button', { name: 'Save as skipped' })).toBeEnabled()
        expect(screen.getByText('Not saved.')).toBeVisible()
      }
    },
  )

  test('a rejected Taken attempt keeps entered values and unrelated confirmed work', async () => {
    const first = scheduleFor('09:00')
    const second = { ...scheduleFor('10:00'), id: '00000000-0000-4000-8000-0000000000a2' }
    schedulesApi(initialNow, [first, second])
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.put('/api/schedules', async () => {
        await gate
        return HttpResponse.json({}, { status: 400 })
      }),
    )
    const user = renderToday()
    const list = await doses()
    const rows = within(list).getAllByRole('listitem')
    await user.click(within(rows[0]).getByRole('button'))
    await user.click(screen.getByRole('button', { name: 'I took it' }))
    const amount = screen.getByLabelText(/^Amount/)
    await user.clear(amount)
    await user.type(amount, '2')
    await user.click(screen.getByRole('button', { name: 'Save as taken' }))
    const unrelated: DoseOutcomeRecord = {
      scheduleId: second.id,
      dueAt: '2026-11-14T07:00:00.000Z',
      outcome: 'Skipped',
      recordedAt: initialNow,
      revision: 0,
    }
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [first, second],
          records: [unrelated],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(rows[1]).toHaveTextContent('Skipped'))
    release()
    expect(await screen.findByText('Not saved.')).toBeVisible()
    expect(amount).toHaveValue('2')
    expect(rows[0]).not.toHaveTextContent('Saving')
    expect(rows[0]).toHaveTextContent('Scheduled')
    expect(rows[1]).toHaveTextContent('Skipped')
    expect(screen.getByRole('heading', { name: 'Logged · 1', hidden: true })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close dose details' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(rows[0]).toHaveTextContent(
      'Not saved. The time taken has to be in the past and within a day of the dose. Change the time and save again.',
    )
  })

  test('an unconfirmed correction retries its action and preconditions after learning a newer outcome', async () => {
    schedulesApi(initialNow)
    let record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Taken',
      takenAt: initialNow,
      quantity: 1,
      revision: 0,
    }
    const payloads: Record<string, unknown>[] = []
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [record],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
      http.patch('/api/schedules', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        payloads.push(body)
        if (payloads.length === 1) return HttpResponse.json({}, { status: 503 })
        return HttpResponse.json({
          record: {
            scheduleId: record.scheduleId,
            dueAt: record.dueAt,
            outcome: 'Skipped',
            recordedAt: initialNow,
            revision: 1,
            actionId: body.actionId,
          },
        })
      }),
    )
    const user = renderToday()
    const list = await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    await user.click(screen.getByRole('button', { name: /^I skipped it instead, / }))
    await user.click(screen.getByRole('button', { name: 'I skipped it' }))
    await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
    await screen.findByRole('button', { name: 'Try saving as skipped again' })
    expect(screen.queryByText(/can't find it yet/)).not.toBeInTheDocument()
    record = {
      ...record,
      quantity: 2,
      revision: 2,
      actionId: '00000000-0000-4000-8000-000000000099',
    }
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(list).toHaveTextContent('took 2 tablets'))
    await user.click(screen.getByRole('button', { name: 'Try saving as skipped again' }))
    expect(
      await screen.findByText('Your earlier save went through. This dose has changed since then.'),
    ).toBeVisible()
    expect(payloads).toHaveLength(2)
    expect(payloads[1]).toEqual(payloads[0])
    expect(payloads[1]).toMatchObject({
      expectedRevision: 0,
      expectedOutcome: 'Taken',
      outcome: 'Skipped',
    })
    expect(list).toHaveTextContent('took 2 tablets')
  })

  test('an uncertain correction shows the current intake beside its preserved recovery details', async () => {
    schedulesApi(initialNow)
    let record: DoseOutcomeRecord = {
      scheduleId: scheduleFor('09:00').id,
      dueAt: '2026-11-14T06:00:00.000Z',
      outcome: 'Taken',
      takenAt: initialNow,
      quantity: 1,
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
      http.patch('/api/schedules', () => {
        record = {
          ...record,
          outcome: 'Taken',
          takenAt: initialNow,
          quantity: 2,
          revision: 2,
          actionId: '00000000-0000-4000-8000-000000000099',
        }
        return HttpResponse.json({}, { status: 503 })
      }),
    )
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: /^Review dose for Morning Tablet/ }))
    await user.click(screen.getByRole('button', { name: /^I skipped it instead, / }))
    await user.click(screen.getByRole('button', { name: 'I skipped it' }))
    await user.click(screen.getByRole('button', { name: 'Save as skipped' }))
    const dialog = screen.getByRole('dialog', { name: 'Morning Tablet' })
    expect(
      await within(dialog).findByText("This dose has changed. Check what's saved now."),
    ).toBeVisible()
    // The latest saved facts show once, and Taken at stays shut until she checks what's saved.
    const [takenAt, amount] = within(within(dialog).getByRole('list')).getAllByRole('listitem')
    expect(takenAt).toHaveTextContent('Taken at08:55 today5 min before scheduled')
    expect(amount).toHaveTextContent('Amount2 tablets')
    expect(within(dialog).getByRole('button', { name: /^Taken at / })).toBeDisabled()
    expect(dialog).not.toHaveTextContent(/Taken 2.tablets at/)
    expect(
      within(dialog).getByRole('button', { name: 'Try saving as skipped again' }),
    ).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: "Check what's saved" }))
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    expect(await doses()).toHaveTextContent('took 2 tablets')
  })

  test('a 409 applies no attempted outcome and offers explicit review after closing', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    const list = await doses()
    server.use(
      http.put('/api/schedules', () => HttpResponse.json({}, { status: 409 })),
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [scheduleFor('09:00')],
          records: [
            {
              scheduleId: scheduleFor('09:00').id,
              dueAt: '2026-11-14T06:00:00.000Z',
              outcome: 'Skipped',
              recordedAt: initialNow,
              revision: 0,
            },
          ],
          today: { now: initialNow, date: '2026-11-14' },
        }),
      ),
    )
    await user.click(screen.getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await user.click(screen.getByRole('button', { name: 'I took it' }))
    await user.click(screen.getByRole('button', { name: 'Save as taken' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Morning Tablet' })).not.toBeInTheDocument(),
    )
    expect(list).toHaveTextContent('Skipped')
    expect(list).not.toHaveTextContent('Taken')
    expect(list).toHaveTextContent("This dose is already logged. Check what's saved.")
    expect(within(list).getByRole('button', { name: "Check what's saved" })).toBeVisible()
  })
})
