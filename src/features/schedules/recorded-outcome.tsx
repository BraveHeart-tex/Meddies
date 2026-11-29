import { InfoIcon } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { formatTime } from '@/lib/calendar-date'
import type { DoseOccurrence } from './contract'

type Recorded = Extract<DoseOccurrence, { status: 'Taken' | 'Skipped' }>

/** A Skipped review's outcome line. A Taken review shows its facts instead (taken-facts.tsx). */
export function SkippedOutcome() {
  return <p className="font-extrabold">Skipped.</p>
}

/** A refresh found a record made elsewhere while the form was open. */
export function RecordedElsewhere({ dose }: { dose: Recorded }) {
  return (
    <Alert role="status">
      <InfoIcon aria-hidden="true" />
      <AlertDescription className="text-foreground">
        This dose was saved as {dose.status.toLowerCase()}
        {dose.status === 'Taken' && ` at ${formatTime(dose.record.takenAt)}`} while your form was
        open. Your details are still here. Check what&apos;s saved before you save again.
      </AlertDescription>
    </Alert>
  )
}
