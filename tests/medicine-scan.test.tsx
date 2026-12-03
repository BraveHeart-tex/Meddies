import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, onTestFinished, test, vi } from 'vitest'
import { server } from './helpers/msw-server'
import {
  ean13,
  client,
  posts,
  lookupAnswers,
  match,
  openDrawer,
  name,
  strength,
  type,
  scanRow,
  scanner,
  scanBarcode,
  unsupported,
  setUpScan,
} from './helpers/medicine-scan'
import { camera } from './helpers/fake-scanner'

// The Scan the pack flow in Add medicine (#198). `helpers/fake-scanner.tsx` replaces the camera
// library and reports one EAN-13 unless a test changes it. tests/barcode-scanner.test.tsx covers
// the real camera, torch and stall clock.

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/medications',
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

// App Router builds alias next/dynamic to this module; only it passes the ref to the Scanner.
vi.mock('next/dynamic', async () => ({
  default: (await vi.importActual<{ default: unknown }>('next/dist/shared/lib/app-dynamic.js'))
    .default,
}))

vi.mock('@yudiel/react-qr-scanner', () => import('./helpers/fake-scanner'))

setUpScan()

test('the Scan row comes first with the camera help line, and opens the Scanner', async () => {
  const user = openDrawer()
  const form = name().closest('form')!
  expect(form.firstElementChild).toContainElement(scanRow())
  expect(scanRow()).toHaveAccessibleDescription(
    'Fills in the name and strength Meddies uses the camera only to read the barcode. Nothing saves until you do.',
  )
  await user.click(scanRow())
  expect(await screen.findByRole('heading', { name: 'Scan the pack' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Close scanner' }))
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(screen.getByRole('dialog', { name: 'Add medication' })).toBeInTheDocument()
})

test('while known offline the Scan row is disabled and the form still works', async () => {
  const user = openDrawer()
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  onTestFinished(() => {
    online.mockReturnValue(true)
    fireEvent(window, new Event('online'))
  })
  expect(scanRow()).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent("You're offline.")
  await user.type(name(), 'Vitamin D3')
  expect(name()).toHaveValue('Vitamin D3')
  await user.click(type())
  await user.click(await screen.findByRole('option', { name: 'Capsule' }))
  expect(type()).toHaveTextContent('Capsule')
  expect(screen.getByRole('button', { name: 'Connect to save' })).toBeDisabled()
})

test('a full match returns to Barcode read with editable details and writes nothing until Save', async () => {
  const barcodes = lookupAnswers(() => HttpResponse.json(match))
  const user = openDrawer()
  await scanBarcode(user)
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(barcodes).toEqual(['8699536090115'])
  expect(screen.getByRole('status')).toHaveTextContent('Barcode readCheck these match your pack')
  expect(screen.getByRole('button', { name: 'Scan again' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Scan the pack' })).not.toBeInTheDocument()
  expect(name()).toHaveValue('MAJEZIK')
  expect(strength()).toHaveValue('100 mg')
  expect(type()).toHaveTextContent('Tablet')
  expect(posts).toEqual([])

  await user.clear(strength())
  await user.type(strength(), '200 mg')
  expect(posts).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Save medication' }))
  await waitFor(() => expect(posts).toHaveLength(1))
  expect(posts[0]).toMatchObject({ label: 'MAJEZIK', strength: '200 mg', unit: 'tablet' })
})

test('an unknown barcode shows No match, and Type it in returns to an empty form', async () => {
  lookupAnswers(() => HttpResponse.json({ outcome: 'noMatch' }))
  const user = openDrawer()
  await scanBarcode(user)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent("Meddies doesn't know this barcode yet")
  expect(alert).toHaveTextContent('You can type the details from the pack. Barcode 8699536090115.')
  expect(screen.getByText('Frozen frame')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Scan again' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Type it in' }))
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(name()).toHaveValue('')
  expect(strength()).toHaveValue('')
  expect(type()).toHaveTextContent('Choose')
  expect(scanRow()).toBeEnabled()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  expect(posts).toEqual([])
})

test.each([
  ['a server error', () => HttpResponse.json({ error: 'unavailable' }, { status: 503 })],
  ['a lost connection', () => HttpResponse.error()],
])(
  'a lookup that ends in %s keeps the Scanner usable without calling the barcode unknown',
  async (_, answer) => {
    const barcodes = lookupAnswers(answer)
    const user = openDrawer()
    await scanBarcode(user)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't look up this barcode")
    expect(alert).toHaveTextContent('Scan again, or type the details from the pack.')
    expect(screen.queryByText(/doesn't know this barcode/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Scan again' }))
    await user.click(await screen.findByRole('button', { name: 'Read barcode' }))
    await screen.findByRole('alert')
    expect(barcodes).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Type it in' }))
    await waitFor(() => expect(scanner()).not.toBeInTheDocument())
    expect(name()).toHaveValue('')
  },
)

// Synthetic serial, expiry and batch markers that must not leave the Scanner (#478).
const packFields = ['SERIALX9', '991231', 'BATCHQ7']
const packCode = `0108699536090115` + `21${packFields[0]}\u001d17${packFields[1]}10${packFields[2]}`

test.each([
  ['a bare pack DataMatrix', packCode],
  ['a pack DataMatrix after ]d2', `]d2${packCode}`],
])('%s looks up only its GTIN and logs none of its other fields', async (_, rawValue) => {
  const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  )
  const urls: string[] = []
  server.use(
    http.get('/api/catalog-products', ({ request }) => {
      urls.push(request.url)
      return HttpResponse.json({ outcome: 'noMatch' })
    }),
  )
  camera.codes = [{ format: 'data_matrix', rawValue }]
  const user = openDrawer()
  await scanBarcode(user)
  expect(await screen.findByRole('alert')).toHaveTextContent('Barcode 08699536090115.')
  expect(urls.map((url) => new URL(url).search)).toEqual(['?barcode=08699536090115'])
  const seen = JSON.stringify([
    logs.flatMap((log) => log.mock.calls),
    client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey),
    document.body.textContent,
  ])
  for (const field of packFields) expect(seen).not.toContain(field)
})

test.each([
  ['ordinary DataMatrix text', [{ format: 'data_matrix', rawValue: 'Hello, pharmacy' }]],
  ['parenthesized AIs', [{ format: 'data_matrix', rawValue: '(01)08699536090115(17)991231' }]],
  ['explicit ordinary DataMatrix', [{ format: 'data_matrix', rawValue: ']d10108699536090115' }]],
  ['a failed check digit', [{ format: 'ean_13', rawValue: '8699536090116' }]],
  ['a compressed UPC-E', [{ format: 'upc_e', rawValue: '01234565' }]],
])('%s keeps the camera scanning without a lookup', async (_, codes) => {
  const barcodes = lookupAnswers(() => HttpResponse.json(match))
  camera.codes = codes
  const user = openDrawer()
  await scanBarcode(user)
  expect(screen.getByRole('button', { name: 'Read barcode' })).toBeInTheDocument()
  expect(screen.queryByText('Frozen frame')).not.toBeInTheDocument()
  expect(screen.getByText('Hold the barcode inside the frame')).toBeInTheDocument()

  camera.codes = ean13
  await user.click(screen.getByRole('button', { name: 'Read barcode' }))
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(barcodes).toEqual(['8699536090115'])
})

// Frames holding more than one code (#479).
const readBarcode = () => screen.getByRole('button', { name: 'Read barcode' })

test('an invalid first code does not hide a valid code later in the frame', async () => {
  const barcodes = lookupAnswers(() => HttpResponse.json(match))
  camera.codes = [{ format: 'ean_13', rawValue: '8699536090116' }, ...ean13]
  const user = openDrawer()
  await scanBarcode(user)
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(barcodes).toEqual(['8699536090115'])
})

test('an EAN-13 and a DataMatrix for the same pack look it up once', async () => {
  const barcodes = lookupAnswers(() => HttpResponse.json(match))
  camera.codes = [...ean13, { format: 'data_matrix', rawValue: '010869953609011521AB12' }]
  const user = openDrawer()
  await scanBarcode(user)
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(barcodes).toEqual(['8699536090115'])
})

test('two products keep the camera on and ask for one barcode until only one remains', async () => {
  const barcodes = lookupAnswers(() => HttpResponse.json(match))
  camera.codes = [...ean13, { format: 'ean_13', rawValue: '8699536090207' }]
  const user = openDrawer()
  await scanBarcode(user)
  expect(screen.getByText('Show one barcode at a time')).toHaveAttribute('aria-live', 'polite')
  expect(screen.queryByText('Frozen frame')).not.toBeInTheDocument()

  expect(barcodes).toEqual([])

  // The remaining code is not new to the detector, so only a repeated frame reports it.
  camera.codes = ean13
  await user.click(readBarcode())
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(barcodes).toEqual(['8699536090115'])
})

test('closing the Scanner during a lookup fills nothing when the answer arrives', async () => {
  let answer!: (response: Response) => void
  lookupAnswers(() => new Promise<Response>((resolve) => (answer = resolve)))
  const user = openDrawer()
  await scanBarcode(user)
  await waitFor(() => expect(answer).toBeDefined())
  await user.click(screen.getByRole('button', { name: 'Close scanner' }))
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  await act(async () => answer(HttpResponse.json(match)))
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
  expect(name()).toHaveValue('')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

// #474 Partial and unsupported-form matches (473·B1-B4).
const note = "Meddies doesn't track this form yet. You can still save it with the closest type."
const partial = { ...match, name: 'DELIX FORTE', strength: '5 mg/5 mg', type: null }
const nameOnly = { ...match, name: 'SYSTANE ULTRA', strength: null, type: null }
const stock = () => screen.getByRole('textbox', { name: 'Stock' })

test.each([
  ['a partial match (473·B1)', partial, '5 mg/5 mg'],
  ['a Name-only match (473·B2)', nameOnly, ''],
])(
  '%s fills only what it returned, leaves Type unset and saves nothing until Save',
  async (_, answer, filledStrength) => {
    lookupAnswers(() => HttpResponse.json(answer))
    const user = openDrawer()
    await scanBarcode(user)
    await waitFor(() => expect(scanner()).not.toBeInTheDocument())
    expect(screen.getByRole('status')).toHaveTextContent('Barcode readCheck these match your pack')
    expect(name()).toHaveValue(answer.name)
    expect(strength()).toHaveValue(filledStrength)
    expect(type()).toHaveTextContent('Choose')
    expect(stock()).toHaveValue('')
    expect(screen.queryByText(note)).not.toBeInTheDocument()
    expect(type()).not.toHaveAccessibleDescription(note)

    await user.type(name(), ' 2')
    await user.type(strength(), '0')
    await user.click(type())
    await user.click(await screen.findByRole('option', { name: 'Drops' }))
    expect(posts).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Save medication' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({
      label: `${answer.name} 2`,
      strength: `${filledStrength}0`,
      unit: 'drops',
    })
  },
)

test('an unsupported form fills Name and Strength and notes it under Type, also with the menu open (473·B3, B4)', async () => {
  lookupAnswers(() => HttpResponse.json(unsupported))
  const user = openDrawer()
  await scanBarcode(user)
  await waitFor(() => expect(scanner()).not.toBeInTheDocument())
  expect(screen.getByRole('status')).toHaveTextContent('Barcode readCheck these match your pack')
  expect(name()).toHaveValue('HIRUDOID FORTE')
  expect(strength()).toHaveValue('0.445%')
  expect(type()).toHaveTextContent('Choose')
  expect(type()).toHaveAccessibleDescription(note)
  expect(screen.getByText(note)).toBeVisible()
  expect(posts).toEqual([])

  await user.click(type())
  expect(await screen.findByRole('listbox')).toBeVisible()
  expect(screen.getByText(note)).toBeVisible()
  await user.click(screen.getByRole('option', { name: 'Liquid' }))
  expect(type()).toHaveTextContent('Liquid')
  expect(type()).toHaveAccessibleDescription(note)
  expect(posts).toEqual([])
})

test('the unsupported-form note goes with Scan again for a supported form', async () => {
  let answer: object = unsupported
  lookupAnswers(() => HttpResponse.json(answer))
  const user = openDrawer()
  await scanBarcode(user)
  expect(await screen.findByText(note)).toBeVisible()

  // The stand-in reads the same barcode again, so drop its cached lookup.
  answer = partial
  client.clear()
  await user.click(screen.getByRole('button', { name: 'Scan again' }))
  await user.click(await screen.findByRole('button', { name: 'Read barcode' }))
  await waitFor(() => expect(name()).toHaveValue('DELIX FORTE'))
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  expect(type()).not.toHaveAccessibleDescription(note)
  expect(screen.getByRole('status')).toHaveTextContent('Barcode read')
})

test('the unsupported-form note goes with Clear form and with a save', async () => {
  lookupAnswers(() => HttpResponse.json(unsupported))
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      const payload = await request.json()
      posts.push(payload)
      return HttpResponse.json({ medicines: [payload] })
    }),
  )
  // Clear form shows only for a restored session draft.
  let user = openDrawer()
  await user.type(name(), 'Draft')
  cleanup()
  user = openDrawer()
  expect(screen.getByText('Unsaved details restored.')).toBeVisible()
  await scanBarcode(user)
  expect(await screen.findByText(note)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear form' }))
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  expect(name()).toHaveValue('')
  expect(scanRow()).toBeEnabled()

  await scanBarcode(user)
  expect(await screen.findByText(note)).toBeVisible()
  await user.click(type())
  await user.click(await screen.findByRole('option', { name: 'Liquid' }))
  await user.click(screen.getByRole('button', { name: 'Save medication' }))
  await waitFor(() => expect(posts).toHaveLength(1))
  await waitFor(() => expect(name()).toHaveValue(''))
  expect(screen.queryByText(note)).not.toBeInTheDocument()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
