import { render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TappedLinks } from '../src/features/device-registrations/tapped-links'
import { reminderLinkFor } from '../src/features/schedules/reminder-link'
import { ReminderLinkProvider } from '../src/features/schedules/reminder-link-provider'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

let worker: EventTarget
beforeEach(() => {
  worker = new EventTarget()
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
})
afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.clearAllMocks()
})

/** Delivers a worker message as the browser does; returns the acknowledgement spy. */
function tap(link: string, expiresAt = Date.now() + 1000) {
  const acknowledge = vi.fn()
  const event = new Event('message')
  Object.assign(event, {
    data: { type: 'open-link', link, expiresAt },
    ports: [{ postMessage: acknowledge }],
  })
  worker.dispatchEvent(event)
  return acknowledge
}

test('the running app follows and acknowledges a same-origin link', () => {
  render(<TappedLinks />)
  expect(tap('/?due=2026-11-14T06%3A00%3A00.000Z')).toHaveBeenCalledOnce()
  expect(router.push).toHaveBeenCalledExactlyOnceWith('/?due=2026-11-14T06%3A00%3A00.000Z')
})

test.each(['https://evil.test/', '//evil.test/', '/\\evil.test/', '/\t/evil.test/'])(
  'the running app ignores the foreign link %j without acknowledging it',
  (link) => {
    render(<TappedLinks />)
    expect(tap(link)).not.toHaveBeenCalled()
    expect(router.push).not.toHaveBeenCalled()
  },
)

test('a page that wakes after the limit leaves the link to the worker', () => {
  render(<TappedLinks />)
  expect(tap('/', Date.now() - 1)).not.toHaveBeenCalled()
  expect(router.push).not.toHaveBeenCalled()
})

// The router keeps a consumed link's page, so without the refresh a second tap shows nothing.
test('a link the open screen already rendered asks the server again', () => {
  const occurrence = '00000000-0000-4000-8000-0000000000a1:2026-11-14T06:00:00.000Z'
  render(
    <ReminderLinkProvider link={{ occurrence }}>
      <TappedLinks />
    </ReminderLinkProvider>,
  )
  tap(reminderLinkFor(occurrence.replace('06:00', '07:00')))
  expect(router.refresh).not.toHaveBeenCalled()
  tap(reminderLinkFor(occurrence))
  expect(router.refresh).toHaveBeenCalledOnce()
})
