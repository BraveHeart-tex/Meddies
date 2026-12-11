'use client'

import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { useKnownOffline } from '@/lib/use-known-offline'
import { saveMessages } from '@/lib/save-messages'
import { DoseSaveProblem } from './dose-save-problem'
import { PinnedActions, type ActionsSlot } from './pinned-actions'
import type { SaveProblem } from './dose-saves'

// Save as skipped: the chosen answer and its Save confirm the skip, which records no intake time
// or quantity.
export function SkippedForm({
  open,
  saving,
  reviewRequired = false,
  problem,
  onSubmit,
  refresh,
  actionsSlot,
  onCancel,
}: {
  open: boolean
  saving: boolean
  reviewRequired?: boolean
  problem: SaveProblem | null
  onSubmit: () => void
  refresh: () => Promise<boolean>
  actionsSlot?: ActionsSlot
  /** A switched saved answer offers Cancel, which returns to what is saved. */
  onCancel?: () => void
}) {
  const id = useId()
  const offline = useKnownOffline()
  if (!open) return null

  return (
    <PinnedActions slot={actionsSlot}>
      {!saving && (
        <DoseSaveProblem
          id={`${id}-problem`}
          outcome="Skipped"
          problem={problem}
          offline={offline}
        />
      )}
      <Button
        type="button"
        size="drawer"
        className="w-full whitespace-normal"
        disabled={saving || offline || reviewRequired}
        aria-describedby={!saving && (problem || offline) ? `${id}-problem` : undefined}
        onClick={onSubmit}
      >
        {saving
          ? 'Saving...'
          : offline
            ? saveMessages.connectToSave
            : problem?.kind === 'uncertain'
              ? 'Try saving as skipped again'
              : 'Save as skipped'}
      </Button>
      {problem?.kind === 'rejected' && (
        <Button type="button" variant="outline" disabled={saving} onClick={() => void refresh()}>
          Refresh Today
        </Button>
      )}
      {onCancel && (
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </Button>
      )}
    </PinnedActions>
  )
}
