'use client'

import { useId } from 'react'
import { InfoIcon } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useKnownOffline } from '@/lib/use-known-offline'
import type { Medicine } from '@/features/medicines/contract'
import { saveMessages } from '@/lib/save-messages'
import { DoseSaveProblem } from './dose-save-problem'
import { PinnedActions, type ActionsSlot } from './pinned-actions'
import type { SaveProblem } from './dose-saves'

// Explicit skip confirmation. A skip records no intake time or quantity.
export function SkippedForm({
  medicine,
  open,
  saving,
  reviewRequired = false,
  problem,
  onSubmit,
  refresh,
  actionsSlot,
}: {
  medicine: Medicine
  open: boolean
  saving: boolean
  reviewRequired?: boolean
  problem: SaveProblem | null
  onSubmit: () => void
  refresh: () => Promise<boolean>
  actionsSlot?: ActionsSlot
}) {
  const id = useId()
  const offline = useKnownOffline()
  if (!open) return null

  return (
    <div role="group" aria-label={`Skip ${medicine.label}`}>
      <Alert className="[overflow-wrap:anywhere]">
        <InfoIcon aria-hidden="true" />
        <AlertDescription>Skip this dose?</AlertDescription>
      </Alert>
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
      </PinnedActions>
    </div>
  )
}
