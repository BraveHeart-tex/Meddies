import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** The drawer footer a form's Save renders into: null until it mounts, undefined without a drawer. */
export type ActionsSlot = HTMLElement | null | undefined

/** Keeps a form's Save beside the form's state while it shows in the drawer's pinned footer. */
export function PinnedActions({ slot, children }: { slot: ActionsSlot; children: ReactNode }) {
  if (slot === undefined) return children
  return slot && createPortal(children, slot)
}
