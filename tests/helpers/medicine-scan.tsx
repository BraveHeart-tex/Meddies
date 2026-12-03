import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, vi } from 'vitest'
import { MedicineAddDrawer } from '../../src/features/medicines/medicine-add-drawer'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'
import { camera } from './fake-scanner'

export const ean13 = [{ format: 'ean_13', rawValue: '8699536090115' }]

export let client: QueryClient
export let posts: unknown[]

export function lookupAnswers(answer: () => Response | Promise<Response>) {
  const barcodes: (string | null)[] = []
  server.use(
    http.get('/api/catalog-products', ({ request }) => {
      barcodes.push(new URL(request.url).searchParams.get('barcode'))
      return answer()
    }),
  )
  return barcodes
}

export const match = {
  outcome: 'match',
  name: 'MAJEZIK',
  strength: '100 mg',
  type: 'tablet',
  supportedForm: true,
}

export function openDrawer() {
  render(
    <QueryClientProvider client={client}>
      <MedicineAddDrawer open returnFocus={false} onSaved={vi.fn()} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

export const name = () => screen.getByRole('textbox', { name: 'Name' })
export const strength = () => screen.getByRole('textbox', { name: 'Strength' })
export const type = () => screen.getByRole('combobox', { name: 'Type' })
export const scanRow = () => screen.getByRole('button', { name: 'Scan the pack' })
export const scanner = () => screen.queryByRole('dialog', { name: 'Scan the pack' })

export async function scanBarcode(user: ReturnType<typeof userEvent.setup>) {
  await user.click(scanRow())
  await user.click(await screen.findByRole('button', { name: 'Read barcode' }))
}

export const unsupported = {
  ...match,
  name: 'HIRUDOID FORTE',
  strength: '0.445%',
  type: null,
  supportedForm: false,
}

/** Starts every test from a clean state. */
export function setUpScan() {
  beforeEach(() => {
    client = createQueryClient()
    posts = []
    camera.codes = ean13
    window.history.replaceState(null, '', '/medications?add')
    server.use(
      http.post('/api/medicines', async ({ request }) => {
        posts.push(await request.json())
        return HttpResponse.json({ error: 'validation' }, { status: 400 })
      }),
    )
  })
  afterEach(() => {
    client.clear()
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
  })
}
