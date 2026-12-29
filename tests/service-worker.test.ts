import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const origin = 'https://meddies.test'
const link = '/?occurrence=00000000-0000-4000-8000-0000000000a1%3A2026-11-14T06%3A00%3A00.000Z'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

/** Runs the worker with one open window and taps a notification carrying `link`. */
function tapWith(receive: (message: { link: string }, port: MessagePort) => void) {
  const listeners = new Map<string, (event: unknown) => void>()
  const client = {
    url: `${origin}/medications`,
    focus: vi.fn(async () => client),
    navigate: vi.fn(async () => client),
    postMessage: vi.fn((message: { link: string }, [port]: MessagePort[]) =>
      receive(message, port),
    ),
  }
  const openWindow = vi.fn(async () => null)
  new Function('self', source)({
    location: { origin },
    clients: { matchAll: async () => [client], openWindow },
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
  })
  let handled: Promise<void> = Promise.resolve()
  listeners.get('notificationclick')?.({
    notification: { close: vi.fn(), data: { link } },
    waitUntil: (work: Promise<void>) => (handled = work),
  })
  return { client, openWindow, handled }
}

test('a tapped link the running app acknowledges focuses its window without loading a document', async () => {
  const { client, openWindow, handled } = tapWith((_, port) => port.postMessage('followed'))
  await handled
  await vi.advanceTimersByTimeAsync(10_000)
  expect(client.focus).toHaveBeenCalledOnce()
  expect(client.postMessage.mock.calls[0][0]).toMatchObject({ type: 'open-link', link })
  expect(client.navigate).not.toHaveBeenCalled()
  expect(openWindow).not.toHaveBeenCalled()
})

test('a tapped link nobody acknowledges loads once, after the limit', async () => {
  const { client, openWindow, handled } = tapWith(() => {})
  await vi.advanceTimersByTimeAsync(900)
  expect(client.navigate).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(200)
  await handled
  expect(client.navigate).toHaveBeenCalledExactlyOnceWith(`${origin}${link}`)
  expect(openWindow).not.toHaveBeenCalled()
})
