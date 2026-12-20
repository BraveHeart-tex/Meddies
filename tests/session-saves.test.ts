import { captureException } from '@sentry/nextjs'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { requestSave } from '../src/lib/session-saves'

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
const url = 'https://meddies.test/api/medicines'
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.restoreAllMocks()
  vi.mocked(captureException).mockClear()
})
afterAll(() => server.close())

test('refused saves are rejected rather than left unconfirmed for retry', async () => {
  for (const status of [403, 413, 415]) {
    server.use(http.post(url, () => new HttpResponse(null, { status })))
    expect(await requestSave(url, { id: 'attempt' }, (data) => data), `HTTP ${status}`).toEqual({
      problem: 'rejected',
    })
  }
})

test('unreadable save responses are reported; offline and timed-out saves are not', async () => {
  server.use(http.post(url, () => new HttpResponse('{"medicines": [', { status: 200 })))
  expect(await requestSave(url, {}, (data) => data)).toEqual({ problem: 'unconfirmed' })
  expect(captureException).toHaveBeenLastCalledWith(expect.any(SyntaxError), {
    tags: { failure: 'save_response_unreadable' },
  })

  server.use(http.post(url, () => HttpResponse.json({ medicines: 'not a list' })))
  const contract = new Error('contract')
  const decode = () => {
    throw contract
  }
  expect(await requestSave(url, {}, decode)).toEqual({ problem: 'unconfirmed' })
  expect(captureException).toHaveBeenLastCalledWith(contract, {
    tags: { failure: 'save_response_unreadable' },
  })
  expect(captureException).toHaveBeenCalledTimes(2)

  server.use(http.post(url, () => HttpResponse.error()))
  expect(await requestSave(url, {}, (data) => data)).toEqual({ problem: 'unconfirmed' })
  vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('', 'TimeoutError'))
  expect(await requestSave(url, {}, (data) => data)).toEqual({ problem: 'unconfirmed' })
  // The deadline can also expire while the body is still arriving.
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Object.assign(new Response('{}'), {
      json: () => Promise.reject(new DOMException('', 'TimeoutError')),
    }),
  )
  expect(await requestSave(url, {}, (data) => data)).toEqual({ problem: 'unconfirmed' })
  expect(captureException).toHaveBeenCalledTimes(2)
})
