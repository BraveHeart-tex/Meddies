import { act, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, test, vi } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import { confirmScheduleSaved } from '../src/features/schedules/medication-confirmations'
import { Toaster } from '../src/components/ui/toast'
import {
  magnesium,
  unknownId,
  schedule,
  unchecked,
  stale,
  api,
  gate,
  client,
  renderDetail,
  backRow,
  setSchedule,
  identity,
  placeholders,
  seedCache,
  setUpSubScreenClient,
} from './helpers/medication-sub-screens'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

setUpSubScreenClient()

test.each([
  { startDate: '2035-06-15', weekdays: [5], expected: 'First dose: today at 20:00.' },
  { startDate: '2035-06-18', weekdays: [1], expected: 'First dose: Mon 18 Jun at 08:00.' },
])(
  'the saved Toast uses the first eligible dose: $expected',
  async ({ startDate, weekdays, expected }) => {
    render(<Toaster />)
    act(() =>
      confirmScheduleSaved('Magnesium', {
        ...schedule,
        startDate,
        weekdays,
        times: [
          { time: '08:00', quantity: 1 },
          { time: '20:00', quantity: 0.5 },
        ],
      }),
    )
    expect(
      await screen.findByRole('dialog', { name: 'Schedule saved for Magnesium.' }),
    ).toHaveTextContent(expected)
  },
)

test('the schedule card separates product strength from each time and dose quantity', async () => {
  api({
    schedules: [
      {
        ...schedule,
        times: [
          { time: '08:00', quantity: 1 },
          { time: '20:00', quantity: 0.5 },
        ],
      },
    ],
  })
  renderDetail()
  const card = await screen.findByRole('group', { name: 'Schedule' })
  expect(within(card).getByText('08:00').parentElement).toHaveTextContent('1 tablet')
  expect(within(card).getByText('20:00').parentElement).toHaveTextContent('½ tablet')
  expect(card).not.toHaveTextContent('200 mg')
  expect(card).toHaveTextContent('Started Fri 15 Jun')
})

describe('the medication page', () => {
  test('names the medication in its identity header below a Back row to Medications', async () => {
    api()
    renderDetail()
    await identity('Magnesium')
    expect(screen.getByText('200 mg · tablet')).toBeVisible()
    expect(backRow('Medications')).toHaveAttribute('href', '/medications')
    expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Medications' })).not.toBeInTheDocument()
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
    expect(setSchedule()).toBeVisible()
  })

  test('shows only the unit when the medication has no strength', async () => {
    api({ medicines: [{ ...magnesium, strength: null }] })
    renderDetail()
    await identity('Magnesium')
    expect(screen.getByText('tablet')).toBeVisible()
  })

  test('the medication page fallback holds the Back row, header and schedule card with one status', async () => {
    const reads = api()
    const held = gate()
    reads.beforeMedicines = held.wait
    reads.beforeSchedules = held.wait
    renderDetail()
    expect(backRow('Medications')).toBeVisible()
    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status')).toHaveTextContent('Loading medication')
    // The tile, two identity lines and one schedule card, never a placeholder per section.
    expect(placeholders()).toHaveLength(4)
    expect(backRow('Medications')).toHaveAttribute('href', '/medications')
    for (const placeholder of placeholders())
      expect(placeholder).toHaveAttribute('aria-hidden', 'true')
    held.release()
    await identity('Magnesium')
    await waitFor(() => expect(placeholders()).toHaveLength(0))
  })

  test('a known medication keeps its identity while only the schedule loads', async () => {
    const reads = api()
    const held = gate()
    reads.beforeSchedules = held.wait
    client.setQueryData(medicineKeys.list(), [magnesium])
    renderDetail()
    await identity('Magnesium')
    expect(screen.getByRole('status')).toHaveTextContent('Loading schedule')
    expect(screen.getByRole('button', { name: 'Log a dose' })).toBeDisabled()
    expect(setSchedule()).not.toBeInTheDocument()
    held.release()
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Log a dose' })).toBeEnabled()
  })

  test('not found offers Open Medications and no Set schedule', async () => {
    api()
    renderDetail(unknownId)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("This medication isn't in your list")
    expect(alert).toHaveTextContent('It may be a link from another account or an old link.')
    expect(alert.querySelector('svg.lucide-info')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      "This medication isn't in your list",
    )
    const open = screen.getByRole('link', { name: 'Open Medications' })
    expect(open).toHaveAttribute('href', '/medications')
    expect(alert).not.toContainElement(open)
    expect(backRow('Medications')).toBeVisible()
    expect(setSchedule()).not.toBeInTheDocument()
  })

  /* eslint-disable meddies/no-cosmetic-class-assertions -- which action is the page's primary
     follows whether the medication has a schedule; the variant class is its only signal. */
  test('a medication with no schedule reads No schedule and leads with Log a dose (#275)', async () => {
    api()
    renderDetail()
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
    expect(screen.queryByText(/No schedule yet|As needed/)).not.toBeInTheDocument()
    expect(
      screen.queryByText('Today lists its doses once it has a schedule, or when you log one.'),
    ).not.toBeInTheDocument()
    const logDose = screen.getByRole('button', { name: 'Log a dose' })
    const set = setSchedule()
    expect(logDose).toHaveClass('bg-primary', 'min-h-13')
    expect(set).toHaveClass('border-border-strong', 'min-h-13')
    expect(set).not.toHaveClass('bg-primary')
    expect(set).toHaveAttribute('href', `/medications?schedule=${magnesium.id}#schedule-heading`)
    // 238·A3: then the Stock and Dose history group, then Manage medication in its own group.
    const stock = screen.getByRole('button', { name: 'Stock' })
    const doses = screen.getByRole('link', { name: 'Dose history' })
    const manage = screen.getByRole('link', { name: /^Manage medication/ })
    const order = [logDose, set!, stock, doses, manage]
    for (const [index, item] of order.slice(1).entries())
      expect(
        order[index].compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    expect(stock.closest('section')).toContainElement(doses)
    expect(stock.closest('section')).not.toContainElement(manage)
    expect(screen.queryByRole('link', { name: 'Done for now' })).not.toBeInTheDocument()
  })

  test('a scheduled medication keeps Log a dose soft (238·A3)', async () => {
    api({ schedules: [schedule] })
    renderDetail()
    await screen.findByRole('group', { name: 'Schedule' })
    const logDose = screen.getByRole('button', { name: 'Log a dose' })
    expect(logDose).toHaveClass('bg-accent')
    expect(logDose).not.toHaveClass('bg-primary')
    expect(setSchedule()).not.toBeInTheDocument()
  })
  /* eslint-enable meddies/no-cosmetic-class-assertions */

  test('not found does not wait for the schedule read, or show its failure', async () => {
    const reads = api()
    reads.failSchedules = true
    renderDetail(unknownId)
    expect(await screen.findByText("This medication isn't in your list")).toBeVisible()
    expect(screen.queryByText(/couldn't be checked/)).not.toBeInTheDocument()
  })

  test('a failed schedule read keeps the identity and hides Set schedule until Retry succeeds', async () => {
    const reads = api()
    reads.failSchedules = true
    const user = renderDetail()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(unchecked)
    await identity('Magnesium')
    expect(setSchedule()).not.toBeInTheDocument()
    expect(screen.queryByText('No schedule', { exact: true })).not.toBeInTheDocument()
    // Only the card is replaced; everything that doesn't need the schedule stays.
    expect(screen.queryByRole('group', { name: 'Schedule' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log a dose' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Stock' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Dose history' })).toBeVisible()
    expect(screen.getByRole('link', { name: /^Manage medication/ })).toBeVisible()

    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(unchecked)
    expect(setSchedule()).not.toBeInTheDocument()

    reads.failSchedules = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('No schedule', { exact: true })).toBeVisible()
    expect(setSchedule()).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('Retry showing a saved schedule never offers Set schedule', async () => {
    const reads = api({ schedules: [schedule] })
    reads.failSchedules = true
    const user = renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    reads.failSchedules = false
    await user.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Started /)).toBeVisible()
    expect(setSchedule()).not.toBeInTheDocument()
  })

  test('a failed medication read keeps the Back row and retries', async () => {
    const reads = api()
    reads.failMedicines = true
    const user = renderDetail()
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load medication.')
    expect(backRow('Medications')).toBeVisible()
    expect(setSchedule()).not.toBeInTheDocument()
    reads.failMedicines = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await identity('Magnesium')
  })
})

describe('refreshes', () => {
  test('a stale page keeps its content, with no skeleton, while it refreshes', async () => {
    const reads = api()
    const held = gate()
    reads.beforeMedicines = held.wait
    reads.beforeSchedules = held.wait
    seedCache([magnesium], stale)
    renderDetail()
    await identity('Magnesium')
    expect(screen.getByText('No schedule', { exact: true })).toBeVisible()
    await waitFor(() => expect(reads.medicineReads).toBe(1))
    expect(placeholders()).toHaveLength(0)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    held.release()
  })

  test('a failed refresh keeps the page and Set schedule, and adds a notice', async () => {
    const reads = api()
    reads.failMedicines = true
    seedCache([magnesium], stale)
    renderDetail()
    expect(await screen.findByText(/Couldn’t update/)).toBeVisible()
    expect(screen.getByRole('heading', { level: 1, name: 'Magnesium' })).toBeVisible()
    expect(setSchedule()).toBeVisible()
  })
})

describe('a failed refresh of the medication or its schedule', () => {
  const notice = 'Couldn’t update Magnesium. Showing previously loaded details.'
  test.each([
    { failMedicines: true, failSchedules: false },
    { failMedicines: false, failSchedules: true },
    { failMedicines: true, failSchedules: true },
  ])(
    'medicines $failMedicines, schedules $failSchedules: one notice, and Try again retries both',
    async ({ failMedicines, failSchedules }) => {
      const reads = api()
      Object.assign(reads, { failMedicines, failSchedules })
      seedCache([magnesium], stale)
      const user = renderDetail()
      expect(await screen.findByText(notice)).toBeVisible()
      // Both settled, so a second notice would be on screen by now.
      await waitFor(() => expect(reads.medicineReads + reads.scheduleReads).toBe(2))
      expect(screen.getAllByText(/Couldn’t update/)).toHaveLength(1)
      expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1)
      await identity('Magnesium')
      expect(screen.getByText('No schedule', { exact: true })).toBeVisible()

      Object.assign(reads, { failMedicines: false, failSchedules: false })
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(screen.queryByText(notice)).not.toBeInTheDocument())
      expect(reads.medicineReads).toBe(2)
      expect(reads.scheduleReads).toBe(2)
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { level: 1, name: 'Magnesium' })).toBeVisible()
    },
  )
})
