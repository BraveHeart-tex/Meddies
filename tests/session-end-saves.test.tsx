import { act, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { confirmSessionEnd } from '../src/lib/session-check'
import { requestSave, sessionSaves } from '../src/lib/session-saves'
import { doseSaves, type DoseSaveRequest } from '../src/features/schedules/dose-saves'
import { server } from './helpers/msw-server'
import {
  setUpSessionEnd,
  replace,
  checks,
  sessionAnswers,
  signedOut,
  active,
  mount,
  clientOf,
} from './helpers/session-end'

vi.mock('next-auth/react', () => ({ signIn: vi.fn(), signOut: vi.fn() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpSessionEnd()

test('a save 401 holds the save pending, then ends with only a generic notice', async () => {
  let answer!: () => void
  const held = new Promise<void>((resolve) => (answer = resolve))
  sessionAnswers(async () => {
    await held
    return signedOut()
  })
  server.use(http.post('/api/medicines', () => new HttpResponse(null, { status: 401 })))
  mount()
  const store = sessionSaves(clientOf())
  const saved = store.submit(
    'medicine:add',
    {
      payload: { label: 'Omega-3' },
      label: 'Omega-3',
      kind: 'medicine',
      href: '/medications?add',
    },
    (payload) => requestSave('/api/medicines', payload, (data) => data),
  )
  await waitFor(() => expect(checks).toBe(1))
  expect(store.entries.get('medicine:add')?.status).toBe('pending')
  act(() => answer())
  await act(() => saved)
  await screen.findByRole('heading', { name: 'Sign in to Meddies' })
  const href = replace.mock.calls[0][0] as string
  expect(href).toBe(
    `/?reason=expired&returnTo=${encodeURIComponent('/history?date=2026-11-04')}&notice=save-in-progress`,
  )
  expect(href).not.toMatch(/Omega/)
  expect(store.entries.size).toBe(0)
  expect(screen.getByRole('status')).toBeInTheDocument()
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'A save may still finish. Sign in again to check what was saved.',
    ),
  )
})

test('a save 401 with an active session stays a retryable unconfirmed save', async () => {
  sessionAnswers(active)
  server.use(http.post('/api/medicines', () => new HttpResponse(null, { status: 401 })))
  mount()
  const store = sessionSaves(clientOf())
  await act(() =>
    store.submit(
      'medicine:add',
      { payload: { label: 'Omega-3' }, label: 'Omega-3', kind: 'medicine', href: '/' },
      (payload) => requestSave('/api/medicines', payload, (data) => data),
    ),
  )
  expect(store.entries.get('medicine:add')?.result?.problem).toBe('unconfirmed')
  expect(replace).not.toHaveBeenCalled()
})

const doseRequest: DoseSaveRequest = {
  dose: {
    id: 'd',
    scheduleId: 's',
    dueAt: '2026-11-14T11:00:00.000Z',
  } as unknown as DoseSaveRequest['dose'],
  command: { outcome: 'Skipped' },
  correction: null,
  medicine: { label: 'Omega-3', unit: 'capsule' },
  today: () => '2026-11-14',
  now: () => new Date(),
}

test('a confirmed dose save 401 ends the session with the generic notice', async () => {
  sessionAnswers(signedOut)
  server.use(
    http.get('/api/schedules', () => HttpResponse.error()),
    http.put('/api/schedules', () => new HttpResponse(null, { status: 401 })),
  )
  mount()
  const doses = doseSaves(clientOf())
  await act(() => doses.submit('s|due', doseRequest))
  await screen.findByRole('heading', { name: 'Sign in to Meddies' })
  expect(replace.mock.calls[0][0]).toMatch(/&notice=save-in-progress$/)
  expect(doses.outstanding()).toEqual([])
})

test('a dose save 401 with an active session continues as an unconfirmed save', async () => {
  sessionAnswers(active)
  server.use(
    http.get('/api/schedules', () => HttpResponse.error()),
    http.put('/api/schedules', () => new HttpResponse(null, { status: 401 })),
  )
  mount()
  const doses = doseSaves(clientOf())
  await act(() => doses.submit('s|due', doseRequest))
  expect(doses.get('s|due')?.problem).toEqual({ kind: 'uncertain', checked: false })
  expect(replace).not.toHaveBeenCalled()
})

test('a dose response whose body arrives after session end reports nothing', async () => {
  sessionAnswers(signedOut)
  let finishBody!: () => void
  const body = new ReadableStream({
    start(controller) {
      finishBody = () => {
        controller.enqueue(new TextEncoder().encode('{"record":null}'))
        controller.close()
      }
    },
  })
  server.use(
    http.put(
      '/api/schedules',
      () => new HttpResponse(body, { headers: { 'Content-Type': 'application/json' } }),
    ),
  )
  mount()
  const doses = doseSaves(clientOf())
  const onRecorded = vi.fn()
  const saved = doses.submit('s|due', { ...doseRequest, onRecorded })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    await confirmSessionEnd()
  })
  finishBody()
  await act(() => saved)
  expect(onRecorded).not.toHaveBeenCalled()
  expect(doses.outstanding()).toEqual([])
})
