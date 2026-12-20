import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import type { QueryClient } from '@tanstack/react-query'
import { captureException } from '@sentry/nextjs'
import { pendingDoseSaveChecks } from '@/features/schedules/dose-save-checks'
import type { doseSaves } from '@/features/schedules/dose-saves'
import { server } from './msw-server'

// Components report failures through Sentry's captureException; tests assert the calls.
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))

const doseStores = new Map<QueryClient, ReturnType<typeof doseSaves>>()
vi.mock(import('@/features/schedules/dose-saves'), async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    doseSaves(client: QueryClient) {
      const store = actual.doseSaves(client)
      doseStores.set(client, store)
      return store
    },
  }
})

// jsdom has no layout, so nothing ever scrolls beneath pinned actions.
class NoLayoutIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
globalThis.IntersectionObserver ??=
  NoLayoutIntersectionObserver as unknown as typeof IntersectionObserver

// A request no handler answers rejects in the app, and screens catch fetch failures, so
// also fail the test that made it.
let unhandled: string[] = []
beforeAll(() => {
  server.events.on('request:unhandled', ({ request }) => {
    unhandled.push(`${request.method} ${request.url}`)
  })
  server.listen({ onUnhandledFrame: 'error' })
})
export function teardownComponent() {
  const errors: string[] = []
  cleanup()
  for (const [client, store] of doseStores) {
    for (const key of store.keys()) {
      const save = store.get(key)
      if (save?.pending) errors.push(`Pending scheduled dose save: ${save.doseId}`)
    }
    for (const id of pendingDoseSaveChecks(client)) {
      errors.push(`Pending scheduled dose save check: ${id}`)
    }
    store.end()
    void client.cancelQueries()
  }
  doseStores.clear()
  server.resetHandlers()
  vi.mocked(captureException).mockClear()
  vi.useRealTimers()
  const requests = unhandled
  unhandled = []
  if (requests.length) errors.push(`Unhandled requests: ${requests.join(', ')}`)
  if (errors.length) throw new Error(errors.join('\n'))
}
afterEach(teardownComponent)
afterAll(() => server.close())
