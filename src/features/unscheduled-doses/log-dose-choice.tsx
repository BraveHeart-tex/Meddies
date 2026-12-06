'use client'

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { DoseOccurrence } from '../schedules/contract'
import { formatTime } from '@/lib/calendar-date'

/** Log a dose's answer to Which dose did you take?: one of today's Scheduled doses, or none. */
export type LogDoseChoiceValue = { kind: 'scheduled'; doseId: string } | { kind: 'unscheduled' }

/** The dose drawer's outcome-choice pattern, restricted to a Taken dose (#593). */
export function LogDoseChoice({
  medicineId,
  doses,
  onChoose,
}: {
  medicineId: string
  doses: DoseOccurrence[]
  onChoose: (choice: LogDoseChoiceValue) => void
}) {
  const labelId = `log-dose-choice-${medicineId}`
  return (
    <div className="flex flex-col gap-2.5">
      <span id={labelId} className="font-extrabold">
        Which dose did you take?
      </span>
      <ToggleGroup
        data-base-ui-swipe-ignore="y"
        aria-labelledby={labelId}
        orientation="vertical"
        variant="choice"
        size="lg"
        spacing={2.5}
        className="grid w-full grid-cols-1"
        value={[]}
        onValueChange={([value]) => {
          if (value === 'unscheduled') onChoose({ kind: 'unscheduled' })
          else if (doses.some((dose) => dose.id === value))
            onChoose({ kind: 'scheduled', doseId: value })
        }}
      >
        {doses.map((dose) => (
          <ToggleGroupItem key={dose.id} value={dose.id} className="w-full">
            The {formatTime(dose.dueAt)} dose
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value="unscheduled" className="w-full">
          Not on a schedule
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}
