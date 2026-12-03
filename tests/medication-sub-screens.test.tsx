import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime'
import type { NextRouter } from 'next/router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { MedicationsFallback } from '../src/features/medicines/medications-fallback'
import { MedicationsHeader } from '../src/features/medicines/medications-header'
import { MedicationsScreen } from '../src/features/medicines/medications-screen'
import { MedicinePanel } from '../src/features/medicines/medicine-panel'
import {
  initialNow,
  magnesium,
  unknownId,
  unchecked,
  draftRestored,
  stale,
  api,
  gate,
  client,
  backRow,
  identity,
  placeholders,
  hour,
  pickHour,
  seedCache,
  setUpSubScreenClient,
} from './helpers/medication-sub-screens'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpSubScreenClient()

describe('schedule setup', () => {
  function renderSetup(id = magnesium.id) {
    window.history.replaceState(null, '', `/medications?schedule=${id}`)
    render(
      <QueryClientProvider client={client}>
        <MedicationsHeader />
        <MedicinePanel scheduleMode="setup" scheduleMedicineId={id} initialNow={initialNow} />
      </QueryClientProvider>,
    )
    return userEvent.setup()
  }

  test('212·C0 names the medication in a full-screen header with Cancel', async () => {
    api()
    renderSetup()
    await identity('Magnesium')
    expect(screen.getByText('Set schedule', { selector: 'p' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()
    expect(document.querySelector('[data-covers-tab-bar]')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Back' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Medications' })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Save schedule' })).toBeVisible()
  })

  test('a long name stays whole in the heading', async () => {
    const label = 'Levothyroxine sodium extended release 75 micrograms'
    api({ medicines: [{ ...magnesium, label }] })
    renderSetup()
    await identity(label)
  })

  test('loading reuses the header above a form block, with no generic Back', async () => {
    const reads = api()
    const held = gate()
    reads.beforeMedicines = held.wait
    reads.beforeSchedules = held.wait
    renderSetup()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Loading schedule setup')
    expect(placeholders().length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /back/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument()
    held.release()
    expect(await screen.findByRole('button', { name: 'Save schedule' })).toBeVisible()
    expect(placeholders()).toHaveLength(0)
  })

  test('not found has the same card and way out', async () => {
    api()
    renderSetup(unknownId)
    expect(await screen.findByText("This medication isn't in your list")).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open Medications' })).toBeVisible()
    expect(backRow('Medications')).toHaveAttribute('href', '/medications')
    expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument()
  })

  test('a failed schedule read keeps the identity and shows no form until Retry succeeds', async () => {
    const reads = api()
    reads.failSchedules = true
    const user = renderSetup()
    expect(await screen.findByRole('alert')).toHaveTextContent(unchecked)
    await identity('Magnesium')
    expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument()
    reads.failSchedules = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Save schedule' })).toBeVisible()
  })

  test('a late refresh leaves a draft being typed alone', async () => {
    const reads = api()
    const held = gate()
    reads.beforeMedicines = held.wait
    reads.beforeSchedules = held.wait
    seedCache([magnesium], stale)
    const user = renderSetup()
    await identity('Magnesium')
    await pickHour(user, '08')
    held.release()
    await waitFor(() => expect(reads.scheduleReads).toBe(1))
    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(hour()).toHaveTextContent('08')
    expect(screen.queryByText(draftRestored)).not.toBeInTheDocument()
  })
})

describe('the mounted screen', () => {
  // Outside Next's bundler, next/link is the Pages version; it ignores clicks without a router.
  const router = { prefetch: async () => {} } as unknown as NextRouter
  const iron: Medicine = { ...magnesium, id: unknownId, label: 'Iron' }
  beforeEach(() => {
    // jsdom has no layout; setup links scroll to their heading.
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => window.history.replaceState(null, '', '/'))

  // A new element each time: the mocked search params only update when the screen re-renders.
  const screenAt = () => (
    <RouterContext.Provider value={router}>
      <QueryClientProvider client={client}>
        <MedicationsScreen initialNow={initialNow} />
      </QueryClientProvider>
    </RouterContext.Provider>
  )

  test('a read that lands late cannot replace a newer selection', async () => {
    const reads = api({ medicines: [magnesium, iron] })
    const held = gate()
    reads.beforeMedicines = held.wait
    window.history.replaceState(null, '', `/medications?medicine=${magnesium.id}`)
    const { rerender } = render(screenAt())
    window.history.replaceState(null, '', `/medications?medicine=${iron.id}`)
    rerender(screenAt())
    held.release()
    await identity('Iron')
    expect(screen.queryByRole('heading', { name: 'Magnesium' })).not.toBeInTheDocument()
  })

  test('navigating back from setup and returning restores the session draft', async () => {
    api()
    seedCache([magnesium])
    window.history.replaceState(null, '', `/medications?schedule=${magnesium.id}`)
    const { rerender } = render(screenAt())
    const user = userEvent.setup()
    await identity('Magnesium')
    await pickHour(user, '08')

    // Browser Back: only Cancel asks before leaving.
    window.history.replaceState(null, '', `/medications?medicine=${magnesium.id}`)
    rerender(screenAt())
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()

    await user.click(screen.getByRole('link', { name: 'Set schedule' }))
    expect(window.location.search).toBe(`?schedule=${magnesium.id}`)
    rerender(screenAt())
    await identity('Magnesium')
    expect(hour()).toHaveTextContent('08')
    expect(screen.getByText(draftRestored)).toBeVisible()
  })
})

describe('the Suspense fallback', () => {
  function renderFallback(search: string) {
    window.history.replaceState(null, '', `/medications?${search}`)
    render(
      <QueryClientProvider client={client}>
        <MedicationsFallback />
      </QueryClientProvider>,
    )
  }

  test.each([
    [`medicine=${magnesium.id}`, 'Loading medication'],
    [`schedule=${magnesium.id}`, 'Loading schedule setup'],
  ])('%s without a cache shows its own skeleton and starts no read', async (search, label) => {
    const reads = api()
    renderFallback(search)
    expect(await screen.findByRole('status')).toHaveTextContent(label)
    expect(screen.queryByText('Loading medications')).not.toBeInTheDocument()
    expect(reads.medicineReads + reads.scheduleReads).toBe(0)
  })

  test('with cached data shows the page, not a skeleton, and starts no read', async () => {
    const reads = api()
    seedCache([magnesium], stale)
    renderFallback(`medicine=${magnesium.id}`)
    await identity('Magnesium')
    expect(placeholders()).toHaveLength(0)
    expect(reads.medicineReads + reads.scheduleReads).toBe(0)
  })

  test('a cached list without this medication waits for the server, never a false not-found', async () => {
    api()
    seedCache([magnesium])
    renderFallback(`medicine=${unknownId}`)
    expect(await screen.findByRole('status')).toHaveTextContent('Loading medication')
    expect(screen.queryByText("This medication isn't in your list")).not.toBeInTheDocument()
  })
})
