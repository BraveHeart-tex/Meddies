import { InfoIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { saveMessages } from '@/lib/save-messages'
import type { DoseOutcomeRecord } from './contract'
import type { SaveProblem } from './dose-saves'

/**
 * Why a dose save was not confirmed, or the known-offline line.
 * Values stay in the form either way. `changed` is true once details differ from the
 * unconfirmed save, which then starts a new save.
 */
export function DoseSaveProblem({
  id,
  outcome,
  problem,
  offline,
  changed = false,
}: {
  id: string
  outcome: DoseOutcomeRecord['outcome']
  problem: SaveProblem | null
  offline: boolean
  changed?: boolean
}) {
  if (problem?.kind === 'uncertain')
    return (
      <Alert id={id} variant="destructive">
        <AlertTitle>{saveMessages.mightNotHaveSaved}</AlertTitle>
        <AlertDescription>
          {changed ? 'Changing details starts a new save.' : saveMessages.retrySameSave}
        </AlertDescription>
      </Alert>
    )
  if (offline)
    return (
      <Alert id={id}>
        <InfoIcon aria-hidden="true" />
        <AlertDescription>
          {saveMessages.offline}{' '}
          {outcome === 'Taken' ? saveMessages.offlineFormDetails : 'Reconnect to save.'}
        </AlertDescription>
      </Alert>
    )
  if (!problem) return null
  return (
    <Alert id={id} variant="destructive">
      <AlertTitle>{saveMessages.notSaved}</AlertTitle>
      <AlertDescription>
        {outcome === 'Skipped'
          ? saveMessages.cannotSkip
          : problem.takenTime
            ? saveMessages.takenTimeInPast
            : saveMessages.checkDetails}
      </AlertDescription>
    </Alert>
  )
}
