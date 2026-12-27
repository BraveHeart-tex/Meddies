'use client'

import { useRef, type RefObject } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

/** What a dose drawer's dismissal would drop: a saved dose's changes, or a dose being logged. */
export type UnsavedDose = 'changes' | 'log'

export function DiscardDoseChanges({
  unsaved,
  titleRef,
  onDiscard,
  onKeepEditing,
}: {
  unsaved: UnsavedDose
  titleRef: RefObject<HTMLHeadingElement | null>
  onDiscard: () => void
  onKeepEditing: () => void
}) {
  const keep = useRef<HTMLButtonElement>(null)
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onKeepEditing()
      }}
    >
      <AlertDialogContent initialFocus={keep} finalFocus={titleRef}>
        <AlertDialogHeader>
          <AlertDialogTitle>Discard changes?</AlertDialogTitle>
          <AlertDialogDescription>
            {unsaved === 'changes'
              ? 'What’s saved stays as it is.'
              : 'Nothing has been saved for this dose.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction type="button" size="drawer" variant="destructive" onClick={onDiscard}>
            Discard
          </AlertDialogAction>
          <AlertDialogCancel ref={keep} variant="ghost">
            Keep editing
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
