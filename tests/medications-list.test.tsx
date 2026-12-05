import { QueryClientProvider, dehydrate } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { MedicinePanel } from '../src/features/medicines/medicine-panel'
import { medicineKeys } from '../src/features/medicines/queries'
import type { DailySchedule } from '../src/features/schedules/contract'
import { scheduleKeys } from '../src/features/schedules/queries'
import { PrivateQueryHandoff } from '@/lib/private-query-handoff'
import { createQueryClient } from '../src/lib/session-query-client'
import { server } from './helpers/msw-server'
import {
  listOf,
  count,
  stale,
  refreshFailed,
  unavailable,
  medicinesApi,
  snapshot,
  client,
  cache,
  renderList,
  advance,
  setUpMedicationsClient,
} from './helpers/medications-list'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpMedicationsClient()

describe('Clock schedules in Medications', () => {
  function renderClockRows(overrides: Partial<DailySchedule>[]) {
    vi.setSystemTime(new Date(snapshot.now)) // Saturday 14 Nov, 11:00 in Istanbul.
    const medicines = listOf(overrides.length)
    const schedules = medicines.map<DailySchedule>((medicine, index) => ({
      id: `schedule-${index}`,
      medicineId: medicine.id,
      confirmedAt: '2026-11-10T08:00:00.000Z',
      startDate: '2026-11-10',
      weekdays: [1, 3, 6],
      times: [{ time: '11:00', quantity: 1 }],
      ...overrides[index],
    }))
    cache(medicines)
    client.setQueryData(scheduleKeys.snapshot(), { ...snapshot, schedules })
    renderList()
  }

  test('keeps weekdays and times and adds the first future dose today or on a selected weekday', () => {
    renderClockRows([
      {
        endDate: '2026-11-14',
        times: [
          { time: '11:00', quantity: 1 },
          { time: '13:30', quantity: 1 },
        ],
      },
      {},
    ])
    expect(screen.getByText('Mon, Wed, Sat · 11:00, 13:30 · Next at 13:30')).toBeVisible()
    expect(screen.getByText('Mon, Wed, Sat · 11:00 · Next Mon 16 Nov at 11:00')).toBeVisible()
  })

  test('omits the next dose before start, while paused, when Ended or with none left on the Last day', () => {
    renderClockRows([
      { startDate: '2026-11-16' },
      { pausedAt: '2026-11-13T12:00:00.000Z' },
      { endDate: '2026-11-13' },
      { endDate: '2026-11-14' },
    ])
    expect(screen.getAllByText('Mon, Wed, Sat · 11:00')).toHaveLength(2)
    expect(screen.getByText('Paused since Fri 13 Nov')).toBeVisible()
    expect(screen.getByText('Ended Fri 13 Nov')).toBeVisible()
    expect(screen.queryByText(/\bNext\b/)).not.toBeInTheDocument()
  })
})

describe('with a cached list', () => {
  test('names the list and its add link with medication', async () => {
    medicinesApi(listOf(1))
    cache(listOf(1))
    renderList()
    expect(await screen.findByRole('region', { name: 'Your medications' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Add a medication' })).toBeVisible()
  })

  test('a Medications row shows pressed until a scroll takes the touch', async () => {
    medicinesApi(listOf(1))
    cache(listOf(1))
    renderList()
    const link = await screen.findByRole('link', { name: 'View details for Medicine 1' })
    fireEvent.pointerDown(link)
    expect(link).toHaveAttribute('data-pressing')
    fireEvent.pointerCancel(link)
    expect(link).not.toHaveAttribute('data-pressing')
  })

  test('a fresh cache shows at once with no read', async () => {
    const api = medicinesApi(listOf(2))
    cache(listOf(1))
    renderList()
    expect(screen.getByText(count(1))).toBeVisible()
    expect(await screen.findByText('Medicine 1')).toBeVisible()
    await advance(1_000)
    expect(api.reads()).toBe(0)
  })

  test('a stale cache refreshes once on entry while the cached list stays', async () => {
    const api = medicinesApi(listOf(2))
    cache(listOf(1), stale)
    const release = api.hold()
    renderList()
    await waitFor(() => expect(api.reads()).toBe(1))
    expect(screen.getByText(count(1))).toBeVisible()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    release()
    expect(await screen.findByText(count(2))).toBeVisible()
    expect(api.reads()).toBe(1)
  })

  test('window focus refreshes a stale list exactly once', async () => {
    const api = medicinesApi(listOf(1))
    cache(listOf(1))
    renderList()
    api.serve(listOf(2))
    await advance(stale)
    expect(api.reads()).toBe(0)
    fireEvent(window, new Event('focus'))
    expect(await screen.findByText(count(2))).toBeVisible()
    await advance(1_000)
    expect(api.reads()).toBe(1)
  })

  test('reconnect refreshes a stale list exactly once', async () => {
    const api = medicinesApi(listOf(1))
    cache(listOf(1))
    renderList()
    api.serve(listOf(2))
    fireEvent(window, new Event('offline'))
    await advance(stale)
    expect(api.reads()).toBe(0)
    fireEvent(window, new Event('online'))
    expect(await screen.findByText(count(2))).toBeVisible()
    await advance(1_000)
    expect(api.reads()).toBe(1)
  })

  test('five minutes open makes no read', async () => {
    const api = medicinesApi(listOf(2))
    cache(listOf(1))
    renderList()
    await advance(5 * 60_000)
    expect(screen.getByText(count(1))).toBeVisible()
    expect(api.reads()).toBe(0)
  })

  test('a failed refresh keeps the list, and retry recovers and clears the alert', async () => {
    const api = medicinesApi(listOf(1))
    api.failNext()
    cache(listOf(1), stale)
    const user = renderList()
    expect(await screen.findByText(refreshFailed)).toBeVisible()
    expect(screen.getByText(count(1))).toBeVisible()
    expect(screen.getByText('Medicine 1')).toBeVisible()
    api.serve(listOf(2))
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(count(2))).toBeVisible()
    expect(screen.queryByText(refreshFailed)).not.toBeInTheDocument()
    expect(api.reads()).toBe(2)
  })

  test('the alert times the older read, in Istanbul', async () => {
    vi.setSystemTime(new Date('2026-11-14T10:40:00.000Z'))
    const api = medicinesApi(listOf(1))
    api.failNext()
    cache(listOf(1), stale)
    renderList()
    // 10:39:29 UTC is 13:39 in Istanbul, however the machine's zone is set.
    expect(await screen.findByText(/Showing details loaded at 13:39\./)).toBeVisible()
  })

  test('a failed schedules refresh is the same single alert, and keeps rows and Add', async () => {
    medicinesApi(listOf(1))
    client.setQueryData(scheduleKeys.snapshot(), snapshot, { updatedAt: Date.now() - stale })
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({ error: 'unavailable' }, { status: 503 }),
      ),
    )
    cache(listOf(1))
    renderList()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(refreshFailed)
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
    expect(screen.getByText('Medicine 1')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Add a medication' })).toBeVisible()
  })

  test('a newer confirmed medicine survives a late hydration of an older list', async () => {
    medicinesApi(listOf(2))
    cache(listOf(2))
    // The server read finished after the save but saw the list from before it.
    const request = createQueryClient()
    request.setQueryData(medicineKeys.list(), listOf(1), { updatedAt: Date.now() + 1_000 })
    const late = dehydrate(request)
    render(
      <QueryClientProvider client={client}>
        <PrivateQueryHandoff state={late}>
          <MedicinePanel scheduleMode="list" initialNow="2026-11-14T08:00:00.000Z" serverEntry />
        </PrivateQueryHandoff>
      </QueryClientProvider>,
    )
    await advance(1_000)
    expect(client.getQueryState(medicineKeys.list())?.dataUpdatedAt).toBeGreaterThan(
      Date.now() - 500,
    )
    expect(await screen.findByText('Medicine 2')).toBeVisible()
  })

  test('a server-read entry starts no browser read of stale data', async () => {
    const api = medicinesApi(listOf(1))
    cache(listOf(1), stale)
    client.setQueryData(scheduleKeys.snapshot(), snapshot, { updatedAt: Date.now() - stale })
    render(
      <QueryClientProvider client={client}>
        <MedicinePanel scheduleMode="list" initialNow="2026-11-14T08:00:00.000Z" serverEntry />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Medicine 1')).toBeVisible()
    await advance(1_000)
    expect(api.reads()).toBe(0)
  })
})

describe('with no cache', () => {
  test('a loading state shows while the first read is pending', async () => {
    const api = medicinesApi(listOf(1))
    const release = api.hold()
    renderList()
    expect(await screen.findByRole('status')).toHaveTextContent('Loading medications')
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(document.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(4)
    expect(screen.getByRole('link', { name: 'Add a medication' })).toBeVisible()
    expect(screen.queryByText(count(0))).not.toBeInTheDocument()
    release()
    expect(await screen.findByText(count(1))).toBeVisible()
    expect(screen.queryByText('Loading medications')).not.toBeInTheDocument()
    expect(api.reads()).toBe(1)
  })

  test('a failed first read shows the load error, and retry recovers', async () => {
    const api = medicinesApi(listOf(1))
    api.failNext()
    const user = renderList()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(unavailable)
    expect(screen.queryByText(count(0))).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add a medication' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(count(1))).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(api.reads()).toBe(2)
  })

  test('an empty list invites the first medication', async () => {
    medicinesApi([])
    renderList()
    const heading = await screen.findByRole('heading', { name: 'No medications yet' })
    expect(heading).toBeVisible()
    const emptyState = heading.closest('[data-slot="empty-state"]')
    expect(emptyState?.querySelector('svg.lucide-pill')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('link', { name: 'Add medication' })).toHaveAttribute(
      'href',
      '/medications?add',
    )
    expect(screen.getByRole('link', { name: 'Add a medication' })).toBeVisible()
    expect(screen.queryByText(count(0))).not.toBeInTheDocument()
  })

  /* eslint-disable meddies/no-cosmetic-class-assertions -- the header Add's emphasis follows
     whether the list is known to be empty; its variant class is the only observable signal. */
  test('the header Add is soft only while the list is known to be empty', async () => {
    medicinesApi([])
    renderList()
    await screen.findByRole('heading', { name: 'No medications yet' })
    const add = screen.getByRole('link', { name: 'Add a medication' })
    expect(add).toHaveClass('bg-accent')
    expect(add).not.toHaveClass('bg-primary')
    expect(screen.getByRole('link', { name: 'Add medication' })).toHaveClass('bg-primary')
  })

  test('the header Add stays primary with medications, and before the list is known', async () => {
    medicinesApi(listOf(1))
    renderList()
    expect(screen.getByRole('link', { name: 'Add a medication' })).toHaveClass('bg-primary')
    expect(await screen.findByText(count(1))).toBeVisible()
    expect(screen.getByRole('link', { name: 'Add a medication' })).toHaveClass('bg-primary')
  })
  /* eslint-enable meddies/no-cosmetic-class-assertions */

  test('a medication with no schedule uses the group heading without repeating it (#275)', async () => {
    medicinesApi(listOf(1))
    renderList()
    const group = await screen.findByRole('region', { name: 'No schedule' })
    expect(within(group).getByRole('heading', { name: 'No schedule' })).toBeVisible()
    expect(within(group).getByRole('listitem')).not.toHaveTextContent('No schedule')
    expect(screen.queryByText(/No schedule yet|As needed/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View details for Medicine 1' })).toBeVisible()
    expect(screen.queryByRole('link', { name: /Set schedule/ })).not.toBeInTheDocument()
  })

  // Regression: the count missing from a tracked row, or a line added to an untracked one.
  test('a tracked row shows its count under the facts; an untracked row is unchanged', async () => {
    // Full records, as the API returns: only a parsed record keeps its stock.
    const record = (details: Medicine, stock: Medicine['stock']): Medicine => {
      const revisionId = `11111111-1111-4111-8111-${details.id.slice(-12)}`
      return {
        ...details,
        stock,
        revision: 1,
        lastActionId: null,
        currentStrengthRevisionId: revisionId,
        strengthRevisions: [
          {
            id: revisionId,
            effectiveAt: '2026-11-01T00:00:00.000Z',
            previousValues: [],
            label: details.label,
            strength: details.strength,
            unit: details.unit,
          },
        ],
        everHadSchedule: false,
        everHadDose: false,
        latestTakenAt: null,
        archivedAt: null,
      }
    }
    const [tablets, liquid, untracked] = listOf(3)
    medicinesApi([
      record({ ...tablets, strength: '500 mg' }, { tracked: true, count: 12.5 }),
      record({ ...liquid, unit: 'liquid' }, { tracked: true, count: 150 }),
      record(untracked, { tracked: false }),
    ])
    renderList()
    const group = await screen.findByRole('region', { name: 'No schedule' })
    const [first, second, third] = within(group).getAllByRole('listitem')
    expect(first).toHaveTextContent(/^Medicine 1500 mg · tablet12½ tablets leftView details$/)
    expect(second).toHaveTextContent(/^Medicine 2liquid150 ml leftView details$/)
    expect(third).toHaveTextContent(/^Medicine 3tabletView details$/)
  })

  test('a failed schedules read shows the load error with its retry', async () => {
    medicinesApi(listOf(1))
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({ error: 'unavailable' }, { status: 503 }),
      ),
    )
    renderList()
    expect(await screen.findByRole('alert')).toHaveTextContent(unavailable)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
    // Unknown schedules never read as no schedule, and no rows or groups are invented.
    expect(screen.queryByText('No schedule yet.')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'No schedule' })).not.toBeInTheDocument()
    expect(screen.queryByText('Medicine 1')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add a medication' })).toBeVisible()
  })
})
