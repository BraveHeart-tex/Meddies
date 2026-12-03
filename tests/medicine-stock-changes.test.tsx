import { QueryClientProvider } from '@tanstack/react-query'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import type { MedicineRecord } from '@/features/medicines/contract'
import { MedicationsScreen } from '@/features/medicines/medications-screen'
import { server } from './helpers/msw-server'
import {
  now,
  tablets,
  capsules,
  type StockRequest,
  receipt,
  open,
  confirmingServer,
  stockRow,
  noDrawer,
  changeCount,
  addRefill,
} from './helpers/medicine-stock'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

const pastCount: MedicineRecord = {
  ...tablets,
  stock: { tracked: true, count: 0, intakePastCount: true },
}

test('correcting a count to zero clears the past-count line after a fresh read and restores focus', async () => {
  const { client, user, unmount } = open(pastCount)
  let current = pastCount
  const requests = vi.fn()
  const reads = vi.fn()
  server.use(
    http.get('/api/medicines', () => {
      reads(current.revision)
      return HttpResponse.json({ medicines: [current] })
    }),
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as StockRequest
      requests(body)
      current = receipt(current, body)
      return HttpResponse.json({ medicines: [current] })
    }),
  )
  expect(stockRow()).toHaveAccessibleDescription(
    'More was taken than counted. Change the count to fix it. 0 tablets left',
  )
  const { drawer, field } = await changeCount(user)
  await user.type(field, '0')
  await user.click(drawer.getByRole('button', { name: 'Save count' }))
  await noDrawer()
  await waitFor(() => expect(reads).toHaveBeenCalledWith(2))
  expect(stockRow()).toHaveAccessibleDescription('0 tablets left')
  await waitFor(() => expect(stockRow()).toHaveFocus())
  expect(requests).toHaveBeenCalledWith({
    operation: 'stockCorrection',
    stock: {
      actionId: expect.any(String),
      medicineId: tablets.id,
      expectedRevision: 1,
      unit: 'tablet',
      count: 0,
    },
  })
  unmount()
  client.clear()
})

test('invalid correction counts stay in the drawer and never send a request', async () => {
  const tracked: MedicineRecord = { ...capsules, stock: { tracked: true, count: 24 } }
  const requests = confirmingServer(tracked)
  const { user, client, unmount } = open(tracked)
  const { drawer, field } = await changeCount(user, tracked)
  const submit = drawer.getByRole('button', { name: 'Save count' })
  for (const [value, error] of [
    ['', 'Enter a count.'],
    ['-1', 'Enter a number, like 30.'],
    ['7.5', 'Use whole capsules.'],
  ]) {
    await user.clear(field)
    if (value) await user.type(field, value)
    await user.click(submit)
    expect(await drawer.findByText(error)).toBeVisible()
    expect(field).toBeInvalid()
  }
  expect(requests).toEqual([])
  unmount()
  client.clear()
})

test.each([
  [400, 'Count wasn’t saved.'],
  [500, 'That might not have saved.'],
])(
  'a failed correction (%s) preserves the confirmed count and retries the same attempt',
  async (status, message) => {
    const requests: StockRequest[] = []
    server.use(
      http.patch('/api/medicines', async ({ request }) => {
        const body = (await request.json()) as StockRequest
        requests.push(body)
        if (requests.length === 1) return HttpResponse.json({}, { status })
        return HttpResponse.json({ medicines: [receipt(pastCount, body)] })
      }),
    )
    const { user, client, unmount } = open(pastCount)
    const { drawer, field } = await changeCount(user)
    await user.type(field, '10')
    await user.click(drawer.getByRole('button', { name: 'Save count' }))
    expect(await drawer.findByText(message)).toBeVisible()
    expect(field).toHaveValue('10')
    expect(stockRow()).toHaveTextContent('0 tablets left')
    await user.click(drawer.getByRole('button', { name: 'Try saving count again' }))
    await waitFor(() => expect(stockRow()).toHaveAccessibleDescription('10 tablets left'))
    expect(requests).toEqual([requests[0], requests[0]])
    unmount()
    client.clear()
  },
)

test('the Medications list clears the past-count line from the confirmed correction cache', async () => {
  confirmingServer(pastCount)
  const { user, client, unmount, rerender } = open(pastCount, false)
  expect(screen.getByText('More was taken than counted')).toBeVisible()
  const navigate = (href: string) => {
    window.history.replaceState(null, '', href)
    rerender(
      <QueryClientProvider client={client}>
        <MedicationsScreen initialNow={now} serverEntry />
      </QueryClientProvider>,
    )
  }
  navigate(`/medications?medicine=${tablets.id}`)
  const { drawer, field } = await changeCount(user)
  await user.type(field, '10')
  await user.click(drawer.getByRole('button', { name: 'Save count' }))
  await noDrawer()
  navigate('/medications')
  expect(screen.getByText('10 tablets left')).toBeVisible()
  expect(screen.queryByText('More was taken than counted')).toBeNull()
  unmount()
  client.clear()
})

test('a refill shows the server count after a fresh read, restores focus and updates the Medications list', async () => {
  const tracked: MedicineRecord = { ...tablets, stock: { tracked: true, count: 24 } }
  const { user, client, unmount, rerender } = open(tracked)
  let current = tracked
  const reads = vi.fn()
  const requests = vi.fn()
  server.use(
    http.get('/api/medicines', () => {
      reads(current.revision)
      return HttpResponse.json({ medicines: [current] })
    }),
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as StockRequest
      requests(body)
      // Intake changed the count since the form opened; use the server's total.
      current = { ...receipt(current, body), stock: { tracked: true, count: 53.5 } }
      return HttpResponse.json({ medicines: [current] })
    }),
  )
  const { drawer, field } = await addRefill(user)
  await user.type(field, '30')
  await user.click(drawer.getByRole('button', { name: 'Add refill' }))
  await noDrawer()
  await waitFor(() => expect(reads).toHaveBeenCalledWith(2))
  expect(stockRow()).toHaveAccessibleDescription('53½ tablets left')
  await waitFor(() => expect(stockRow()).toHaveFocus())
  expect(requests).toHaveBeenCalledWith({
    operation: 'stockRefill',
    stock: {
      actionId: expect.any(String),
      medicineId: tablets.id,
      expectedRevision: 1,
      unit: 'tablet',
      amount: 30,
    },
  })
  window.history.replaceState(null, '', '/medications')
  rerender(
    <QueryClientProvider client={client}>
      <MedicationsScreen initialNow={now} serverEntry />
    </QueryClientProvider>,
  )
  expect(screen.getByText('53½ tablets left')).toBeVisible()
  unmount()
  client.clear()
})

test('invalid refill amounts send nothing and focus the field', async () => {
  const tracked: MedicineRecord = { ...capsules, stock: { tracked: true, count: 24 } }
  const requests = confirmingServer(tracked)
  const { user, client, unmount } = open(tracked)
  const { drawer, field } = await addRefill(user, tracked.label)
  for (const value of ['', '0', '-1', '7.5']) {
    await user.clear(field)
    if (value) await user.type(field, value)
    await user.click(drawer.getByRole('button', { name: 'Add refill' }))
    expect(field).toBeInvalid()
    expect(field).toHaveFocus()
    expect(field).toHaveAccessibleDescription(/Adds to your current count/)
  }
  expect(requests).toEqual([])
  unmount()
  client.clear()
})

test.each([
  [400, 'Refill wasn’t added.'],
  [500, 'That might not have saved.'],
])(
  'a refill problem (%s) keeps the previous count and retries the same action ID',
  async (status, message) => {
    const tracked: MedicineRecord = { ...tablets, stock: { tracked: true, count: 24 } }
    const requests: StockRequest[] = []
    const { user, client, unmount } = open(tracked)
    let current = tracked
    server.use(
      http.get('/api/medicines', () => HttpResponse.json({ medicines: [current] })),
      http.patch('/api/medicines', async ({ request }) => {
        const body = (await request.json()) as StockRequest
        requests.push(body)
        if (requests.length === 1) return HttpResponse.json({}, { status })
        current = { ...receipt(tracked, body), stock: { tracked: true, count: 54 } }
        return HttpResponse.json({ medicines: [current] })
      }),
    )
    const { drawer, field } = await addRefill(user)
    await user.type(field, '30')
    await user.click(drawer.getByRole('button', { name: 'Add refill' }))
    expect(await drawer.findByText(message)).toBeVisible()
    expect(field).toHaveValue('30')
    expect(stockRow()).toHaveTextContent('24 tablets left')
    await user.click(drawer.getByRole('button', { name: 'Try adding refill again' }))
    await noDrawer()
    expect(stockRow()).toHaveAccessibleDescription('54 tablets left')
    expect(requests).toEqual([requests[0], requests[0]])
    unmount()
    client.clear()
  },
)
