'use client'

import { useRef } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { formatTime } from '@/lib/calendar-date'
import { saveMessages } from '@/lib/save-messages'
import type { Medicine } from '@/features/medicines/contract'
import type { DoseOccurrence } from './contract'
import type { PinnedCorrection, SaveProblem } from './dose-saves'
import type { TakenAmount } from './use-taken-amount'
import { TakenFacts } from './taken-facts'
import { TakenForm } from './taken-form'
import type { TakenFormOutput } from './taken-form-schema'

/**
 * A Taken review's facts, or the existing editor its Taken at row opens on the saved values
 * until the time panel (#518) ships. Opening moves focus to the saved
 * Taken at choice. The parent owns the correction pin, saving and closing.
 */
function TakenReview({
  dose,
  editing,
  medicine,
  today,
  saving,
  reviewRequired,
  problem,
  onEditing,
  onSubmit,
  amount,
}: {
  dose: DoseOccurrence
  /** The dose as it was when Taken at opened the editor, or null. */
  editing: DoseOccurrence | null
  medicine: Medicine
  today: string
  saving: boolean
  reviewRequired: boolean
  problem: SaveProblem | null
  onEditing: (open: boolean) => void
  amount: TakenAmount
  onSubmit: (details: TakenFormOutput) => Promise<void>
}) {
  const root = useRef<HTMLDivElement>(null)
  if (dose.status !== 'Taken' && editing?.status !== 'Taken') return null
  return (
    <div ref={root} className="contents">
      {editing?.status === 'Taken' ? (
        <TakenForm
          dose={editing}
          medicine={medicine}
          open
          saving={saving}
          reviewRequired={reviewRequired}
          problem={problem}
          mode="edit"
          onOpen={onEditing}
          onSubmit={onSubmit}
        />
      ) : (
        dose.status === 'Taken' &&
        !editing && (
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
              dose={dose}
              unit={medicine.unit}
              today={today}
              disabled={saving}
              onChangeTime={() => {
                onEditing(true)
                // The editor replaces the facts; its saved Taken at choice takes focus.
                requestAnimationFrame(() =>
                  root.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus(),
                )
              }}
            />
          </form>
        )
      )}
    </div>
  )
}

export function RecordedDoseReview({
  onSwitch,
  ...props
}: Parameters<typeof TakenReview>[0] & {
  onSwitch: (pin: PinnedCorrection) => void
}) {
  const { dose, medicine, reviewRequired, editing, amount } = props
  if (dose.status !== 'Taken' && dose.status !== 'Skipped') return null
  const switchLabel = dose.status === 'Skipped' ? 'I took it instead' : 'I skipped it instead'
  return (
    <fieldset
      disabled={reviewRequired}
      data-base-ui-swipe-ignore="y"
      className="flex min-w-0 flex-wrap gap-x-2.5 gap-y-3"
    >
      <TakenReview {...props} />
      {editing === null && (dose.status === 'Skipped' || !amount.changed) && (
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
