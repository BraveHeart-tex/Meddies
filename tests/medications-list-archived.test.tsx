import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { MedicationsHeader } from '../src/features/medicines/medications-header'
import { MedicationsScreen } from '../src/features/medicines/medications-screen'
import { WithRouter } from './helpers/router'
import {
  medicine,
  count,
  stale,
  medicinesApi,
  client,
  cache,
  setUpMedicationsClient,
} from './helpers/medications-list'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpMedicationsClient()

describe('Archived medications', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))
  // A full record, as the API returns: only a parsed record keeps its archivedAt.
  const archived = (n: number): Medicine => {
    const revisionId = `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`
    const details = { label: `Archived ${n}`, strength: '400 mg', unit: 'tablet' } as const
    return {
      ...medicine(n),
      ...details,
      revision: 2,
      lastActionId: null,
      currentStrengthRevisionId: revisionId,
      strengthRevisions: [
        { id: revisionId, effectiveAt: '2026-11-01T00:00:00.000Z', previousValues: [], ...details },
      ],
      everHadSchedule: true,
      everHadDose: true,
      latestTakenAt: null,
      archivedAt: '2026-11-13T09:00:00.000Z',
    }
  }
  const mixed = [medicine(1), archived(2)]
  // A new element each time: the mocked search params only update when the screen re-renders.
  const medicationsScreen = () => (
    <WithRouter>
      <QueryClientProvider client={client}>
        <MedicationsHeader />
        <MedicationsScreen initialNow="2026-11-14T08:00:00.000Z" />
      </QueryClientProvider>
    </WithRouter>
  )
  function renderAt(search: string) {
    window.history.replaceState(null, '', `/medications${search}`)
    const view = render(medicationsScreen())
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
    return { user, rerender: () => view.rerender(medicationsScreen()) }
  }

  test('Medications and its count leave out Archived medicines', async () => {
    medicinesApi(mixed)
    cache(mixed)
    renderAt('')
    expect(await screen.findByText('Medicine 1')).toBeVisible()
    expect(screen.getByText(count(1))).toBeVisible()
    expect(screen.queryByText('Archived 2')).not.toBeInTheDocument()
  })

  test('with only Archived medicines, Medications invites the first medication', async () => {
    medicinesApi([archived(2)])
    cache([archived(2)])
    renderAt('')
    expect(await screen.findByRole('heading', { name: 'No medications yet' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Archived medications' })).toBeVisible()
  })

  test('the entry opens the list of Archived medicines only', async () => {
    medicinesApi(mixed)
    cache(mixed)
    const { user, rerender } = renderAt('')
    await user.click(await screen.findByRole('link', { name: 'Archived medications' }))
    expect(window.location.search).toBe('?archived')
    rerender()
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Archived medications' }),
    ).toBeVisible()
    expect(
      screen.queryByText('Kept out of your daily list. Their doses stay in History.'),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Archived 2/ })).toHaveTextContent(
      '400 mg · tablet · Archived',
    )
    expect(screen.queryByText('Medicine 1')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Add a medication' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Medications' })).toHaveAttribute(
      'href',
      '/medications',
    )
  })

  test('with no Archived medicines, shows the empty state', async () => {
    medicinesApi([medicine(1)])
    cache([medicine(1)])
    renderAt('?archived')
    expect(await screen.findByRole('heading', { name: 'No archived medications' })).toBeVisible()
    expect(
      screen.queryByText('Medications you archive will stay here. Their doses stay in History.'),
    ).not.toBeInTheDocument()
  })

  // 238·A3: one Archived notice, Restore, then one inset group of read-only Stock and the histories.
  async function openArchived(record: Medicine) {
    medicinesApi([medicine(1), record])
    cache([medicine(1), record])
    const { user, rerender } = renderAt('?archived')
    await user.click(await screen.findByRole('link', { name: /^Archived 2/ }))
    expect(window.location.search).toBe(`?medicine=${record.id}`)
    rerender()
    expect(await screen.findByRole('heading', { level: 1, name: 'Archived 2' })).toBeVisible()
  }

  test('an Archived medicine opens read-only: Restore is its only action, with no edit, Archive or dose action', async () => {
    await openArchived(archived(2))
    expect(screen.getByRole('link', { name: 'Archived medications' })).toHaveAttribute(
      'href',
      '/medications?archived',
    )
    const notice = screen.getByRole('alert')
    expect(notice).toHaveTextContent(
      'ArchivedKept in History. The schedule has stopped, reminders are cancelled and stock is unchanged.',
    )
    // No Archived badge beside the notice.
    expect(screen.getAllByText('Archived', { exact: true })).toHaveLength(1)
    const restore = screen.getByRole('button', { name: 'Restore medication' })
    expect(notice.compareDocumentPosition(restore) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const group = screen.getByRole('list')
    expect(
      within(group)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['StockNot tracking', 'Dose history', 'Strength history'])
    expect(within(group).getByRole('link', { name: 'Dose history' })).toBeVisible()
    expect(within(group).getByRole('link', { name: 'Strength history' })).toBeVisible()
    expect(restore.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    for (const name of [/restore/i, /fix a mistake/i, /change strength/i, /archive medication/i])
      expect(screen.queryByRole('link', { name })).not.toBeInTheDocument()
    for (const name of [/archive/i, /log a dose/i, /set schedule/i, /stock/i, /track/i])
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: /Set schedule|Stock|Manage/ }),
    ).not.toBeInTheDocument()
  })

  test('an Archived medicine with stock on shows its count as a read-only Stock row', async () => {
    await openArchived({ ...archived(2), stock: { tracked: true, count: 12 } })
    const group = screen.getByRole('list')
    expect(within(group).getAllByRole('listitem')[0]).toHaveTextContent('Stock12 tablets left')
    expect(within(group).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /stock|track/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Not tracking')).not.toBeInTheDocument()
  })

  test('schedule setup does not offer an Archived medicine', async () => {
    medicinesApi(mixed)
    cache(mixed)
    renderAt(`?schedule=${archived(2).id}`)
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      "This medication isn't in your list",
    )
  })

  test('a failed refresh keeps the archived list with Retry', async () => {
    const api = medicinesApi(mixed)
    api.failNext()
    cache(mixed, stale)
    const { user } = renderAt('?archived')
    const retry = await screen.findByRole('button', { name: 'Try again' })
    expect(
      screen.getByText('Couldn’t update medications. Showing previously loaded details.'),
    ).toBeVisible()
    expect(screen.getByRole('link', { name: /^Archived 2/ })).toBeVisible()
    await user.click(retry)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument(),
    )
    expect(api.reads()).toBe(2)
  })

  test('a failed first read shows a recoverable Alert', async () => {
    const api = medicinesApi(mixed)
    api.failNext()
    const { user } = renderAt('?archived')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Your archived medications didn't load just now.",
    )
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: /^Archived 2/ })).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
