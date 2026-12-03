import { act, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'

// Catches losing patches/@base-ui__react: without it the drawer re-renders on every frame of a
// row opening in it, and the animation drops frames.
test('a drawer measures its height once after it settles, not while it grows', async () => {
  const resized = new Map<Element, () => void>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {}
      observe(element: Element) {
        resized.set(element, this.callback)
      }
      unobserve() {}
      disconnect() {}
    },
  )
  let height = 400
  const offsetHeight = vi
    .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
    .mockImplementation(() => height)
  try {
    render(
      <Drawer open>
        <DrawerContent>
          <DrawerTitle>Dose</DrawerTitle>
        </DrawerContent>
      </Drawer>,
    )
    const popup = await screen.findByRole('dialog')
    const measured = () => popup.style.getPropertyValue('--drawer-frontmost-height')
    expect(measured()).toBe('400px')

    vi.useFakeTimers()
    for (height of [430, 470, 500]) {
      act(() => {
        resized.get(popup)!()
        vi.advanceTimersByTime(16)
      })
      expect(measured()).toBe('400px')
    }
    act(() => void vi.advanceTimersByTime(200))
    expect(measured()).toBe('500px')
  } finally {
    offsetHeight.mockRestore()
    vi.unstubAllGlobals()
  }
})
