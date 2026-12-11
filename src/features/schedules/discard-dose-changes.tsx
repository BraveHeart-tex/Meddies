'use client'

import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'

/** What a dose drawer's dismissal would drop: a saved dose's changes, or a dose being logged. */
export type UnsavedDose = 'changes' | 'log'

/**
 * The dose drawer's footer while a dismissal waits (715·A9): it names what stays before Discard,
 * and focus starts on its question.
 */
export function DiscardDoseChanges({
  unsaved,
  onDiscard,
  onKeepEditing,
}: {
  unsaved: UnsavedDose
  onDiscard: () => void
  onKeepEditing: () => void
}) {
  const heading = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <div className="flex flex-col gap-4.5">
      <div className="flex flex-col gap-1.5">
        <p ref={heading} tabIndex={-1} className="text-heading font-extrabold outline-none">
          Discard changes?
        </p>
        <p className="text-body-sm text-muted-foreground">
          {unsaved === 'changes'
            ? 'What’s saved stays as it is.'
            : 'Nothing has been saved for this dose.'}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="drawer"
          variant="destructive"
          className="w-full"
          onClick={onDiscard}
        >
          Discard
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={onKeepEditing}>
          Keep editing
        </Button>
      </div>
    </div>
  )
}
