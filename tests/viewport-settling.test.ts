import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { markViewportSettling } from '@/lib/viewport-settling'

// iPhone 17: the screen is 874pt tall; the settled installed app's viewport is 812pt.
function fakeWindow(standalone?: boolean) {
  const dataset: Record<string, string> = {}
  const layout = { innerHeight: 874, edgeBottom: 874, edge: true, frame: 0 }
  const win = {
    document: {
      documentElement: { dataset },
      querySelector: () =>
        layout.edge ? { getBoundingClientRect: () => ({ bottom: layout.edgeBottom }) } : null,
    },
    navigator: { standalone },
    screen: { height: 874 },
    get innerHeight() {
      return layout.innerHeight
    },
    requestAnimationFrame: (callback: (frame: number) => void) =>
      setTimeout(() => callback((layout.frame += 16)), 16),
  }
  return { win: win as unknown as Window, dataset, layout }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// Regression: on a cold Home Screen launch the tab bar painted below the screen edge in iOS's
// first, full-screen-height layout, then jumped up once the viewport settled.
test('the installed app stays marked until the viewport and fixed layout both settle', () => {
  const { win, dataset, layout } = fakeWindow(true)
  layout.edge = false

  markViewportSettling(win)
  expect(dataset).toHaveProperty('viewportSettling')

  // The page body, with its edge, has not been parsed yet.
  vi.advanceTimersByTime(16)
  layout.edge = true
  vi.advanceTimersByTime(16)
  expect(dataset).toHaveProperty('viewportSettling')

  // iOS shrinks the viewport, but fixed elements still use the full-height layout.
  layout.innerHeight = 812
  vi.advanceTimersByTime(16)
  expect(dataset).toHaveProperty('viewportSettling')

  layout.edgeBottom = 812
  vi.advanceTimersByTime(16)
  expect(dataset).not.toHaveProperty('viewportSettling')
  expect(vi.getTimerCount()).toBe(0)
})

test('a Safari tab is never marked', () => {
  for (const standalone of [false, undefined]) {
    const { win, dataset } = fakeWindow(standalone)
    markViewportSettling(win)
    expect(dataset).not.toHaveProperty('viewportSettling')
    expect(vi.getTimerCount()).toBe(0)
  }
})

test('an installed app that loads settled is unmarked before its first frame', () => {
  const { win, dataset, layout } = fakeWindow(true)
  Object.assign(layout, { innerHeight: 812, edgeBottom: 812 })

  markViewportSettling(win)
  expect(dataset).not.toHaveProperty('viewportSettling')
})

test('the mark clears after the fallback even if the viewport never settles', () => {
  const { win, dataset } = fakeWindow(true)

  markViewportSettling(win, 3000)
  vi.advanceTimersByTime(2980)
  expect(dataset).toHaveProperty('viewportSettling')

  vi.advanceTimersByTime(60)
  expect(dataset).not.toHaveProperty('viewportSettling')
  expect(vi.getTimerCount()).toBe(0)
})
