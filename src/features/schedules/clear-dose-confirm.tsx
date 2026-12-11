'use client'

import { useEffect, useRef, type Ref } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/calendar-date'
import { useKnownOffline } from '@/lib/use-known-offline'
import { saveMessages } from '@/lib/save-messages'
import { DoseSaveProblem } from './dose-save-problem'
import type { SaveProblem } from './dose-save-state'

/** A saved dose's Clear dose sits last in its review, below a divider. */
export function ClearDoseButton({
  ref,
  disabled,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>
  disabled: boolean
  onClick: () => void
}) {
  return (
    <div className="mt-2 border-t pt-4">
      <Button
        ref={ref}
        type="button"
        variant="ghost"
        className="w-full text-destructive"
        disabled={disabled}
        onClick={onClick}
      >
        Clear dose
      </Button>
    </div>
  )
}

/**
 * Clear follows Remove dose's confirm layout and names what goes (715·A13); focus names the step
 * before any action.
 */
export function ClearDoseConfirm({
  takenAt,
  saving,
  problem,
  onClear,
  onCancel,
}: {
  /** A Taken dose's saved intake instant; a Skipped dose has none. */
  takenAt?: string
  saving: boolean
  problem: SaveProblem | null
  onClear: () => void
  onCancel: () => void
}) {
  const heading = useRef<HTMLParagraphElement>(null)
  const online = !useKnownOffline()
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const uncertain = problem?.kind === 'uncertain'
  return (
    <div className="flex flex-col gap-4.5" aria-busy={saving}>
      <div className="flex flex-col gap-1.5">
        <p ref={heading} tabIndex={-1} className="text-heading font-extrabold outline-none">
          Clear this dose?
        </p>
        <p className="text-body-sm text-muted-foreground">
          {takenAt ? `Its time (${formatTime(takenAt)}) and amount go` : 'Its skip goes'}, and you
          can log it again afterwards.
        </p>
      </div>
      {!saving && (uncertain || !online) && (
        <DoseSaveProblem
          id="clear-dose-problem"
          outcome="Skipped"
          problem={problem}
          offline={!online}
        />
      )}
      {!saving && online && problem?.kind === 'rejected' && (
        <Alert id="clear-dose-problem" variant="destructive">
          <AlertTitle>{saveMessages.notSaved}</AlertTitle>
          <AlertDescription>Try clearing this dose again.</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="drawer"
          variant="destructive"
          className="w-full whitespace-normal"
          disabled={saving || !online}
          aria-describedby={!saving && (problem || !online) ? 'clear-dose-problem' : undefined}
          onClick={onClear}
        >
          {saving
            ? 'Clearing...'
            : !online
              ? 'Connect to save'
              : uncertain
                ? 'Try clearing again'
                : 'Clear dose'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  )
}
