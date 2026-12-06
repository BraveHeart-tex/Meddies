'use client'

import type { Ref } from 'react'
import { Button } from '@/components/ui/button'
import { pressHandlers } from '@/components/ui/press-feedback'

export function DoseTrigger({
  appearance,
  triggerRef,
  id,
  describedBy,
  label,
  verb,
  open,
  onOpen,
}: {
  appearance: 'row' | 'button'
  triggerRef: Ref<HTMLButtonElement>
  id: string
  describedBy?: string
  label: string
  verb: string
  open: boolean
  onOpen: () => void
}) {
  const props = {
    ref: triggerRef,
    id,
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': open,
    'aria-label': label,
    onClick: onOpen,
  }
  return appearance === 'row' ? (
    <button
      {...props}
      {...pressHandlers}
      type="button"
      aria-describedby={describedBy}
      className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className="sr-only">{verb} dose</span>
    </button>
  ) : (
    <Button {...props} type="button" variant="outline">
      {verb} dose
    </Button>
  )
}
