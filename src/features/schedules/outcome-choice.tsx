'use client'

import { Ban, Check } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { DoseOutcomeRecord } from './contract'

type Outcome = DoseOutcomeRecord['outcome']

export function OutcomeChoice({
  doseId,
  value,
  disabled,
  onChoose,
}: {
  doseId: string
  value: Outcome | null
  disabled: (outcome: Outcome) => boolean
  onChoose: (outcome: Outcome) => void
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <span id={`outcome-${doseId}`} className="font-extrabold">
        What happened?
      </span>
      <ToggleGroup
        data-base-ui-swipe-ignore="y"
        aria-labelledby={`outcome-${doseId}`}
        variant="choice"
        spacing={2.5}
        className="grid w-full grid-cols-2"
        value={value ? [value] : []}
        onValueChange={(next) => {
          const outcome = next[0] as Outcome | undefined
          if (outcome) onChoose(outcome)
        }}
      >
        {(['Taken', 'Skipped'] as const).map((outcome) => {
          const OutcomeIcon = outcome === 'Taken' ? Check : Ban
          return (
            <ToggleGroupItem
              key={outcome}
              value={outcome}
              disabled={disabled(outcome)}
              className="min-h-15 w-full justify-start gap-2.5 rounded-xl px-3.5 text-body-lg [&>svg]:size-5 [&>svg]:text-muted-foreground aria-pressed:[&>svg]:text-primary"
            >
              <OutcomeIcon aria-hidden="true" />
              {outcome === 'Taken' ? 'I took it' : 'I skipped it'}
            </ToggleGroupItem>
          )
        })}
      </ToggleGroup>
    </div>
  )
}
