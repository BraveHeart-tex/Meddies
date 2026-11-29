'use client'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/calendar-date'
import { saveMessages } from '@/lib/save-messages'
import type { Medicine } from '@/features/medicines/contract'
import type { DoseOccurrence } from './contract'
import type { PinnedCorrection } from './dose-saves'
import type { TakenAmount } from './use-taken-amount'
import { TakenFacts } from './taken-facts'

/** The review keeps both fact rows available while their shared correction is pending. */
export function RecordedDoseReview({
  dose,
  medicine,
  today,
  saving,
  reviewRequired,
  amount,
  onSwitch,
}: {
  dose: DoseOccurrence
  medicine: Medicine
  today: string
  saving: boolean
  reviewRequired: boolean
  amount: TakenAmount
  onSwitch: (pin: PinnedCorrection) => void
}) {
  if (dose.status !== 'Taken' && dose.status !== 'Skipped') return null
  const switchLabel = dose.status === 'Skipped' ? 'I took it instead' : 'I skipped it instead'
  return (
    <fieldset
      disabled={reviewRequired}
      data-base-ui-swipe-ignore="y"
      className="flex min-w-0 flex-wrap gap-x-2.5 gap-y-3"
    >
      {dose.status === 'Taken' && (
        <form
          id={`${amount.id}-form`}
          className="contents"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            amount.submit()
          }}
        >
          <TakenFacts
            amount={amount}
            dose={reviewRequired ? dose : (amount.reviewedDose ?? dose)}
            medicine={medicine}
            today={today}
            disabled={saving || reviewRequired}
          />
        </form>
      )}
      {(dose.status === 'Skipped' || (!amount.changed && !amount.timeOpen)) && (
        <Button
          type="button"
          variant={dose.status === 'Taken' ? 'ghost' : 'outline'}
          className="w-full"
          aria-label={`${switchLabel}, ${medicine.label} at ${formatTime(dose.dueAt)}`}
          onClick={() => onSwitch({ outcome: dose.status, revision: dose.record.revision ?? 0 })}
        >
          {switchLabel}
        </Button>
      )}
    </fieldset>
  )
}

export function DoseReviewAlert({
  error,
  onReview,
  className,
}: {
  error: string
  onReview?: () => void
  className?: string
}) {
  return (
    <Alert className={className}>
      <AlertDescription className="flex flex-col items-start gap-2 text-foreground">
        <p>{error}</p>
        {onReview && (
          <Button type="button" variant="outline" onClick={onReview}>
            {saveMessages.checkWhatsSaved}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
