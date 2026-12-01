import type { PointerEvent } from 'react'

/**
 * Press feedback for cards and full-row triggers, styled off `data-pressing` rather than
 * `:active`: iOS Safari holds `:active` on the touched card for a whole scroll drag. The browser
 * sends `pointercancel` when a pan starts, which clears it, and the pressed style waits 80ms so a
 * scroll that starts on a card never flashes it. The attribute is written directly, so a press
 * never re-renders the list. Base UI's `data-pressed` is a toggle's on state, hence the name.
 */
const press = (event: PointerEvent<HTMLElement>) =>
  event.currentTarget.setAttribute('data-pressing', '')
const release = (event: PointerEvent<HTMLElement>) =>
  event.currentTarget.removeAttribute('data-pressing')

/** Spread on the pressed element: the card itself, or the trigger laid over a row. */
export const pressHandlers = {
  onPointerDown: press,
  onPointerUp: release,
  onPointerCancel: release,
  onPointerLeave: release,
}

/** On a card that is its own trigger: the 0.98 press scale (DESIGN.md), after 80ms. */
export const pressScaleClassName =
  'data-pressing:scale-[0.98] data-pressing:delay-80 motion-reduce:data-pressing:scale-100'

/** On a row whose trigger is laid over it: the pressed fill and 0.98 scale, after 80ms. */
export const rowPressClassName =
  'has-[[data-pressing]]:scale-[0.98] has-[[data-pressing]]:bg-muted has-[[data-pressing]]:delay-80 motion-reduce:has-[[data-pressing]]:scale-100'

type PressHandlerName = keyof typeof pressHandlers
type PointerHandler = (event: PointerEvent<HTMLElement>) => void

/** A primitive's props with the press handlers added, after any handler the caller passed. */
export function withPressHandlers<P extends { [K in PressHandlerName]?: (event: never) => void }>(
  props: P,
): P {
  const chained = (name: PressHandlerName) => (event: PointerEvent<HTMLElement>) => {
    ;(props[name] as PointerHandler | undefined)?.(event)
    pressHandlers[name](event)
  }
  return {
    ...props,
    onPointerDown: chained('onPointerDown'),
    onPointerUp: chained('onPointerUp'),
    onPointerCancel: chained('onPointerCancel'),
    onPointerLeave: chained('onPointerLeave'),
  }
}
