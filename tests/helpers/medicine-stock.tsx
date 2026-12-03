import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect } from 'vitest'
import type { MedicineRecord } from '@/features/medicines/contract'
import { MedicationsScreen } from '@/features/medicines/medications-screen'
import { medicineKeys } from '@/features/medicines/queries'
import { scheduleKeys, type ScheduleSnapshot } from '@/features/schedules/queries'
import { createQueryClient } from '@/lib/session-query-client'
import { server } from './msw-server'

export const now = '2035-06-15T06:00:00.000Z'
export const tablets: MedicineRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  label: 'Magnesium',
  unit: 'tablet',
  strength: '400 mg',
  stock: { tracked: false },
  revision: 1,
  everHadSchedule: true,
  everHadDose: false,
  lastActionId: null,
  latestTakenAt: null,
  archivedAt: null,
  currentStrengthRevisionId: '22222222-2222-4222-8222-222222222222',
  strengthRevisions: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      label: 'Magnesium',
      unit: 'tablet',
      strength: '400 mg',
      effectiveAt: '2035-06-01T00:00:00.000Z',
      previousValues: [],
    },
  ],
}
export const capsules: MedicineRecord = {
  ...tablets,
  label: 'Omega-3',
  unit: 'capsule',
  strength: '1000 mg',
  strengthRevisions: [{ ...tablets.strengthRevisions[0], label: 'Omega-3', unit: 'capsule' }],
}
export const snapshot: ScheduleSnapshot = { schedules: [], records: [], date: '2035-06-15', now }

export type StockRequest = {
  operation: 'stockOn' | 'stockOff' | 'stockCorrection' | 'stockRefill' | 'stockThreshold'
  stock: {
    actionId: string
    expectedRevision: number
    startingCount?: number
    count?: number
    amount?: number
    threshold?: number | null
  }
}
/** The Worker's receipt: revision + 1, this action, the requested stock. */
export function receipt(medicine: MedicineRecord, body: StockRequest): MedicineRecord {
  return {
    ...medicine,
    revision: body.stock.expectedRevision + 1,
    lastActionId: body.stock.actionId,
    stock:
      body.operation === 'stockOff'
        ? { tracked: false }
        : { tracked: true, count: (body.stock.count ?? body.stock.startingCount)! },
  }
}

export function open(medicine: MedicineRecord, detail = true) {
  server.use(
    http.get('/api/schedules', () =>
      HttpResponse.json({ schedules: [], records: [], today: { date: snapshot.date, now } }),
    ),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
  )
  const client = createQueryClient()
  client.setQueryData(medicineKeys.list(), [medicine])
  client.setQueryData(scheduleKeys.snapshot(), snapshot)
  window.history.replaceState(
    null,
    '',
    detail ? `/medications?medicine=${medicine.id}` : '/medications',
  )
  const view = render(
    <QueryClientProvider client={client}>
      <MedicationsScreen initialNow={now} serverEntry />
    </QueryClientProvider>,
  )
  return { ...view, client, user: userEvent.setup() }
}

/** Answers stock saves like the Worker, recording each request. */
export function confirmingServer(medicine: MedicineRecord) {
  const requests: StockRequest[] = []
  let current = medicine
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as StockRequest
      requests.push(body)
      current = receipt(current, body)
      return HttpResponse.json({ medicines: [current] })
    }),
  )
  return requests
}

// A modal drawer hides the page from the accessibility tree; the row stays rendered behind it.
export const stockRow = () => screen.getByRole('button', { name: 'Stock', hidden: true })
export const onDrawer = (label = 'Magnesium') =>
  screen.getByRole('dialog', { name: `Track ${label} stock` })
export const optionsDrawer = (label = 'Magnesium') =>
  screen.getByRole('dialog', { name: `${label} stock` })
export const stopConfirm = () =>
  screen.getByRole('dialog', { name: 'Stop tracking Magnesium stock?' })
export const countField = (label?: string) =>
  within(onDrawer(label)).getByRole('textbox', { name: 'Starting count' })
export const noDrawer = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

export const stock = () => screen.getByRole('region', { name: 'Stock', hidden: true })

export async function changeCount(user: ReturnType<typeof userEvent.setup>, medicine = tablets) {
  await user.click(stockRow())
  const options = within(optionsDrawer(medicine.label))
  const change = options.getByRole('button', { name: 'Change the count' })
  expect(options.getAllByRole('button').slice(-3)).toEqual([
    change,
    options.getByRole('button', { name: 'Low-stock alert' }),
    options.getByRole('button', { name: 'Stop tracking' }),
  ])
  await user.click(change)
  const drawer = within(screen.getByRole('dialog', { name: `Change ${medicine.label} count` }))
  const field = drawer.getByRole('textbox', { name: 'Current count' })
  expect(field).toHaveValue('')
  return { drawer, field }
}

export async function addRefill(user: ReturnType<typeof userEvent.setup>, label = 'Magnesium') {
  await user.click(stockRow())
  await user.click(within(optionsDrawer(label)).getByRole('button', { name: 'Add a refill' }))
  const drawer = within(screen.getByRole('dialog', { name: `Add ${label} refill` }))
  const field = drawer.getByRole('textbox', { name: 'Refill amount' })
  expect(field).toHaveValue('')
  return { drawer, field }
}
