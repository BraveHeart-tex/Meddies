import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { pressHandlers } from '../src/components/ui/press-feedback'
import { Toggle } from '../src/components/ui/toggle'

// Catches a card that stays pressed while the page scrolls: iOS Safari held `:active` on the
// touched card for the whole drag, and a pan start reaches the page only as pointercancel.
test.each(['pointerUp', 'pointerCancel', 'pointerLeave'] as const)('a press ends on %s', (end) => {
  render(
    <button type="button" {...pressHandlers}>
      Row
    </button>,
  )
  const trigger = screen.getByRole('button', { name: 'Row' })
  fireEvent.pointerDown(trigger)
  expect(trigger).toHaveAttribute('data-pressing')
  fireEvent[end](trigger)
  expect(trigger).not.toHaveAttribute('data-pressing')
})

// Catches choice cards such as What happened? staying pressed, or losing a caller's handler.
test('a Toggle card shows pressed until a scroll takes the touch, keeping its own handlers', () => {
  const onPointerDown = vi.fn()
  render(<Toggle onPointerDown={onPointerDown}>I took it</Toggle>)
  const card = screen.getByRole('button', { name: 'I took it' })
  fireEvent.pointerDown(card)
  expect(card).toHaveAttribute('data-pressing')
  expect(onPointerDown).toHaveBeenCalledOnce()
  fireEvent.pointerCancel(card)
  expect(card).not.toHaveAttribute('data-pressing')
})
