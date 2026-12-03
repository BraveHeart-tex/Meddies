import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { MedicinePanel } from '../src/features/medicines/medicine-panel'
import { medicationRecordHref } from '../src/features/medicines/routes'
import { MedicationsScreen } from '../src/features/medicines/medications-screen'
import { Toaster } from '../src/components/ui/toast'
import { findConfirmation } from './helpers/toasts'
import { server } from './helpers/msw-server'
import { WithRouter } from './helpers/router'
import {
  medicine,
  listOf,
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

describe('a medication detail', () => {
  function renderDetail(id: string, manage = false) {
    return render(
      <QueryClientProvider client={client}>
        <MedicinePanel
          scheduleMode="detail"
          detailMedicineId={id}
          manage={manage}
          initialNow="2026-11-14T08:00:00.000Z"
        />
      </QueryClientProvider>,
    )
  }

  test('shows that no schedule is set, and its details on Manage', async () => {
    const period = '00000000-0000-4000-8000-0000000000c1'
    const list = [{ ...medicine(1), currentStrengthRevisionId: period }]
    medicinesApi(list)
    cache(list)
    const summary = renderDetail(medicine(1).id)
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
    expect(screen.getByText('tablet')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Edit details' })).not.toBeInTheDocument()
    summary.unmount()
    // 403·B14: the Details group, each row with its consequence line as its description.
    renderDetail(medicine(1).id, true)
    const details = await screen.findByRole('region', { name: 'Details' })
    const rows = within(details).getAllByRole('link')
    expect(rows.map((row) => row.textContent)).toEqual([
      'Edit detailsUpdates doses logged at the current strength.',
      'Change strengthEarlier doses keep their saved strength.',
      'Strength history',
    ])
    const [edit, strength] = rows
    expect(edit).toHaveAccessibleName('Edit details')
    expect(edit).toHaveAccessibleDescription('Updates doses logged at the current strength.')
    expect(edit).toHaveAttribute('href', medicationRecordHref(medicine(1).id, 'fix', period))
    expect(strength).toHaveAccessibleName('Change strength')
    expect(strength).toHaveAccessibleDescription('Earlier doses keep their saved strength.')
    expect(screen.queryByRole('link', { name: /Fix a mistake/ })).not.toBeInTheDocument()
  })

  test('says when the medication is not in the list', async () => {
    medicinesApi(listOf(1))
    cache(listOf(1))
    renderDetail('00000000-0000-4000-8000-000000000999')
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      "This medication isn't in your list",
    )
  })

  test('a failed schedules read shows the detail error with its retry', async () => {
    medicinesApi(listOf(1))
    server.use(
      http.get('/api/schedules', () =>
        HttpResponse.json({ error: 'unavailable' }, { status: 503 }),
      ),
    )
    cache(listOf(1))
    renderDetail(medicine(1).id)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Medicine 1's schedule couldn't be checked.",
    )
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible()
  })
})

describe('Done for now', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  test('the empty state Add medication opens the add Drawer', async () => {
    medicinesApi([])
    window.history.replaceState(null, '', '/medications')
    const medicationsScreen = () => (
      <WithRouter>
        <QueryClientProvider client={client}>
          <MedicationsScreen initialNow="2026-11-14T08:00:00.000Z" />
        </QueryClientProvider>
      </WithRouter>
    )
    const { rerender } = render(medicationsScreen())
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
    await user.click(await screen.findByRole('link', { name: 'Add medication' }))
    expect(window.location.search).toBe('?add')
    rerender(medicationsScreen())
    expect(await screen.findByRole('dialog', { name: 'Add medication' })).toBeVisible()
  })

  test('returns to the list and focuses the saved medicine', async () => {
    let saved = { ...medicine(1), label: 'Handoff Medicine' }
    const api = medicinesApi([])
    server.use(
      http.post('/api/medicines', async ({ request }) => {
        saved = (await request.json()) as Medicine
        api.serve([saved])
        return HttpResponse.json({ medicines: [saved] })
      }),
    )
    window.history.replaceState(null, '', '/medications?add')
    // A new element each time: the mocked search params only update when the screen re-renders.
    const medicationsScreen = () => (
      <WithRouter>
        <QueryClientProvider client={client}>
          <Toaster>
            <MedicationsScreen initialNow="2026-11-14T08:00:00.000Z" />
          </Toaster>
        </QueryClientProvider>
      </WithRouter>
    )
    const { rerender } = render(medicationsScreen())
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync })
    await user.type(screen.getByRole('textbox', { name: 'Name' }), saved.label)
    await user.click(screen.getByRole('combobox', { name: 'Type' }))
    await user.click(await screen.findByRole('option', { name: 'Tablet' }))
    await user.click(screen.getByRole('button', { name: 'Save medication' }))
    await waitFor(() => expect(window.location.search).toBe(`?medicine=${saved.id}`))
    rerender(medicationsScreen())
    expect(await screen.findByRole('heading', { name: saved.label })).toHaveFocus()
    // #377: the save confirmation is a Toast, not an inline Alert.
    await findConfirmation(`${saved.label} saved.`, 'check')
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
    expect(
      screen.queryByText('Today lists its doses once it has a schedule, or when you log one.'),
    ).not.toBeInTheDocument()
    const setSchedule = screen.getByRole('link', { name: 'Set schedule' })
    const done = screen.getByRole('link', { name: 'Done for now' })
    // 238·A3: an outline action directly under Set schedule, above the Stock row.
    // eslint-disable-next-line meddies/no-cosmetic-class-assertions -- outline is its only weight signal
    expect(done).toHaveClass('border-border-strong')
    expect(
      setSchedule.compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      done.compareDocumentPosition(screen.getByRole('button', { name: 'Stock' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    await user.click(done)
    expect(window.location.pathname + window.location.search).toBe('/medications')
    rerender(medicationsScreen())
    const row = await screen.findByRole('link', { name: `View details for ${saved.label}` })
    expect(row).toHaveFocus()
    // Leaving the saved detail clears the handoff: reopening it offers no Done for now.
    await user.click(row)
    expect(window.location.search).toBe(`?medicine=${saved.id}`)
    rerender(medicationsScreen())
    expect(await screen.findByRole('link', { name: 'Set schedule' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Done for now' })).not.toBeInTheDocument()
  })
})
