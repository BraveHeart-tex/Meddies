import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import { scheduleToday } from '../src/features/schedules/occurrences'
import { server } from './helpers/msw-server'
import { threeDue } from './helpers/group-dose-fixture'
import { client, renderToday, schedulesApi, setUpTodayClient } from './helpers/today-schedule'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))
setUpTodayClient()
const now = '2026-11-09T07:00:00.000Z'

function setup() {
  const { medicines, snapshot } = threeDue.fixtures
  schedulesApi(now, snapshot.schedules)
  server.use(http.get('/api/medicines', () => HttpResponse.json({ medicines })))
  client.setQueryData(medicineKeys.list(), medicines)
  return renderToday(now)
}

// Catches counting a pending dose in the group action and opening an outcome without Save.
test('the group action excludes saving doses and disappears below two eligible doses', async () => {
  const user = setup()
  await user.click(await screen.findByRole('button', { name: 'I took all 3' }))
  const group = await screen.findByRole('dialog', { name: '3 doses' })
  await waitFor(() =>
    expect(within(group).getByRole('button', { name: /^Taken at/ })).toHaveFocus(),
  )
  await user.click(within(group).getByRole('button', { name: 'Close dose details' }))
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  server.use(
    http.put('/api/schedules', async () => {
      await gate
      return HttpResponse.error()
    }),
  )
  for (const [label, remaining] of [
    ['Zinc', 'I took both'],
    ['Cetirizine', null],
  ] as const) {
    await user.click(screen.getByRole('button', { name: new RegExp(`^Record dose for ${label}`) }))
    const dialog = await screen.findByRole('dialog', { name: label })
    await user.click(within(dialog).getByRole('button', { name: 'I took it' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save as taken' }))
    // The pending drawer refuses dismissal; navigation is covered by the dose save lifetime tests.
    if (remaining)
      expect(screen.getByRole('button', { name: remaining, hidden: true })).toBeInTheDocument()
    else
      expect(screen.queryByRole('button', { name: /^I took (all|both)/, hidden: true })).toBeNull()
    release()
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Close dose details' })).toBeEnabled(),
    )
    await user.click(within(dialog).getByRole('button', { name: 'Close dose details' }))
    if (remaining) {
      await user.click(screen.getByRole('button', { name: 'I took both' }))
      const both = await screen.findByRole('dialog', { name: '2 doses' })
      expect(within(both).getByRole('button', { name: 'Save both as taken' })).toBeVisible()
      await user.click(within(both).getByRole('button', { name: 'Close dose details' }))
    }
  }
})

// Catches premature writes, dropped per-dose amounts and one Toast per request.
test('one Save records each chosen amount at the shared chosen time and announces one receipt', async () => {
  const user = setup()
  const requests: Record<string, unknown>[] = []
  server.use(
    http.put('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      requests.push(body)
      return HttpResponse.json({ record: { ...body, revision: 0 } })
    }),
  )
  await user.click(await screen.findByRole('button', { name: 'I took all 3' }))
  let dialog = await screen.findByRole('dialog', { name: '3 doses' })
  await user.click(within(dialog).getByRole('button', { name: /^Taken at/ }))
  await user.click(within(dialog).getByRole('button', { name: 'At 09:55' }))
  await user.click(within(dialog).getByRole('button', { name: /Cetirizine/ }))
  const amount = within(dialog).getByRole('textbox', { name: /^Amount of Cetirizine/ })
  await user.clear(amount)
  await user.type(amount, '1.5')
  expect(requests).toEqual([])
  cleanup()
  renderToday(now)
  dialog = await screen.findByRole('dialog', { name: '3 doses' })
  expect(within(dialog).getByText(/restored/i)).toBeVisible()
  await user.click(within(dialog).getByRole('button', { name: /Cetirizine/ }))
  expect(within(dialog).getByRole('textbox', { name: /^Amount of Cetirizine/ })).toHaveValue('1.5')
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  expect(within(dialog).getByRole('button', { name: 'Connect to save' })).toBeDisabled()
  online.mockReturnValue(true)
  fireEvent(window, new Event('online'))
  expect(requests).toEqual([])
  await user.click(within(dialog).getByRole('button', { name: 'Save all 3 as taken' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '3 doses' })).toBeNull())
  expect(requests).toHaveLength(3)
  expect(requests.map(({ takenAt }) => takenAt)).toEqual(Array(3).fill('2026-11-09T06:55:00.000Z'))
  expect(requests.map(({ quantity }) => quantity).sort()).toEqual([1, 1, 1.5])
  expect(screen.getByText('3 doses 09:55 · Taken at 09:55')).toBeVisible()
  expect(screen.queryByText(/Zinc 09:55 · Taken/)).toBeNull()
  expect(screen.queryByText(/Cetirizine 09:55 · Taken/)).toBeNull()
})

// Catches writing on the outcome switch and losing the single group receipt for skips.
test('switching to skipped waits for Save and confirms all skips with one receipt', async () => {
  const user = setup()
  const requests: Record<string, unknown>[] = []
  server.use(
    http.put('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      requests.push(body)
      return HttpResponse.json({ record: { ...body, recordedAt: now, revision: 0 } })
    }),
  )
  await user.click(await screen.findByRole('button', { name: 'I took all 3' }))
  const dialog = await screen.findByRole('dialog', { name: '3 doses' })
  await user.click(within(dialog).getByRole('button', { name: 'I skipped all 3 instead' }))
  expect(within(dialog).getByText('Skip all 3?')).toBeVisible()
  expect(requests).toEqual([])
  await user.click(within(dialog).getByRole('button', { name: 'Save all 3 as skipped' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '3 doses' })).toBeNull())
  expect(requests).toHaveLength(3)
  for (const request of requests) {
    expect(request.outcome).toBe('Skipped')
    expect(request).not.toHaveProperty('quantity')
    expect(request).not.toHaveProperty('takenAt')
  }
  expect(screen.getByText('3 doses 09:55 Skipped')).toBeVisible()
})

// Catches resending confirmed doses or changing an unconfirmed attempt's identity on retry.
test.each([
  { failed: ['Cetirizine'], recovery: 'retry' },
  { failed: ['Zinc', 'Cetirizine'], recovery: 'retry' },
  { failed: ['Cetirizine'], recovery: 'read' },
])(
  'a partial save retries only $failed with identical details, or confirms by $recovery',
  async ({ failed, recovery }) => {
    const user = setup()
    const requests: Record<string, unknown>[] = []
    const failedIds = threeDue.group
      .filter(({ medicineId }) =>
        failed.includes(threeDue.fixtures.medicines.find(({ id }) => id === medicineId)!.label),
      )
      .map(({ scheduleId }) => scheduleId)
    let fail = true
    server.use(
      http.put('/api/schedules', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        requests.push(body)
        if (fail && failedIds.includes(String(body.scheduleId))) return HttpResponse.error()
        return HttpResponse.json({ record: { ...body, revision: 0 } })
      }),
    )
    await user.click(await screen.findByRole('button', { name: 'I took all 3' }))
    const dialog = await screen.findByRole('dialog', { name: '3 doses' })
    await user.click(within(dialog).getByRole('button', { name: 'Save all 3 as taken' }))
    const names = failed.join(' and ')
    const retry = await within(dialog).findByRole('button', { name: `Try saving ${names} again` })
    expect(within(dialog).getByText(`${names} might not have saved.`)).toBeVisible()
    expect(within(dialog).getAllByText('Taken 10:00')).toHaveLength(3 - failed.length)
    expect(
      screen.getByText(
        failed.length === 1
          ? '2 doses 09:55 · Taken at 10:00'
          : 'Omega 3 09:55 · Taken at 10:00, 1 capsule',
      ),
    ).toBeVisible()
    fail = false
    if (recovery === 'retry') {
      await user.click(retry)
      await waitFor(() => expect(screen.queryByRole('dialog', { name: '3 doses' })).toBeNull())
      expect(requests).toHaveLength(3 + failed.length)
      for (const retried of requests.slice(3))
        expect(retried).toEqual(
          requests.find(({ scheduleId }) => scheduleId === retried.scheduleId),
        )
      expect(
        screen.getByText(
          failed.length === 1
            ? 'Cetirizine 09:55 · Taken at 10:00, 1 tablet'
            : '2 doses 09:55 · Taken at 10:00',
        ),
      ).toBeVisible()
    } else {
      const records = requests.map((body) => ({
        ...body,
        revision: 0,
      })) as unknown as import('../src/features/schedules/contract').DoseOutcomeRecord[]
      const schedules = threeDue.fixtures.snapshot.schedules
      server.use(
        http.get('/api/schedules', () =>
          HttpResponse.json({
            schedules,
            records,
            today: scheduleToday(schedules, new Date(now), records),
          }),
        ),
      )
      fireEvent(window, new Event('online'))
      await waitFor(() => expect(screen.queryByRole('dialog', { name: '3 doses' })).toBeNull())
      expect(requests).toHaveLength(3)
      expect(
        screen.getByText('Cetirizine 09:55 · already saved as taken at 10:00, 1 tablet'),
      ).toBeVisible()
    }
  },
)

// Catches overwriting an outcome recorded elsewhere and offering retry instead of explicit review.
test('a conflict has no invented outcome and Check what is saved reads the current dose without overwriting it', async () => {
  const user = setup()
  const failedDose = threeDue.group.find(
    ({ medicineId }) =>
      medicineId === threeDue.fixtures.medicines.find(({ label }) => label === 'Cetirizine')!.id,
  )!
  const requests: Record<string, unknown>[] = []
  const external = {
    outcome: 'Skipped' as const,
    scheduleId: failedDose.scheduleId,
    dueAt: failedDose.dueAt,
    recordedAt: now,
    revision: 0,
  }
  let conflicted = false
  server.use(
    http.put('/api/schedules', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      requests.push(body)
      if (body.scheduleId === failedDose.scheduleId) conflicted = true
      return body.scheduleId === failedDose.scheduleId
        ? HttpResponse.json({ error: 'conflict' }, { status: 409 })
        : HttpResponse.json({ record: { ...body, revision: 0 } })
    }),
    http.get('/api/schedules', () =>
      HttpResponse.json({
        schedules: threeDue.fixtures.snapshot.schedules,
        records: conflicted ? [external] : [],
        today: scheduleToday(
          threeDue.fixtures.snapshot.schedules,
          new Date(now),
          conflicted ? [external] : [],
        ),
      }),
    ),
  )
  await user.click(await screen.findByRole('button', { name: 'I took all 3' }))
  const dialog = await screen.findByRole('dialog', { name: '3 doses' })
  await user.click(within(dialog).getByRole('button', { name: 'Save all 3 as taken' }))
  const review = await within(dialog).findByRole('button', { name: "Check what's saved" })
  expect(within(dialog).getByText("Cetirizine wasn't saved.")).toBeVisible()
  const row = within(dialog).getByText('Cetirizine').closest('li')!
  expect(within(row).queryByText(/Taken|Skipped|Might not/)).toBeNull()
  await user.click(review)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: '3 doses' })).toBeNull())
  expect(requests).toHaveLength(3)
  await user.click(screen.getByRole('button', { name: /^Review dose for Cetirizine/ }))
  expect(await screen.findByRole('dialog', { name: 'Cetirizine' })).toHaveTextContent('Skipped')
})
