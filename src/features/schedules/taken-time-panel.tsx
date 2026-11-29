'use client'

import { useEffect, useRef } from 'react'
import { Field, FieldError, FieldLabel, FieldTitle } from '@/components/ui/field'
import { TimePicker } from '@/components/ui/time-picker'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatLongDay, formatShortDay } from '@/lib/calendar-date'
import { strengthAt } from '@/features/medicines/dose-strength'
import type { Medicine } from '@/features/medicines/contract'
import { isTakenDateAllowed, type DoseOccurrence } from './contract'
import { useSchedulingClock } from './scheduling-clock'
import { instantOf, localMinute, takenDayOptions } from './taken-form-schema'
import { useCurrentMinute } from './use-current-minute'
import type { TakenAmount } from './use-taken-amount'

const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }
const pill = 'rounded-full px-3.5 text-body-sm font-bold tabular-nums'
const sublabel = 'text-body-sm font-bold text-muted-foreground'

/** The inline Taken at controls from the approved Dose review. */
export function TakenTimePanel({
  id,
  dose,
  medicine,
  correction,
  disabled,
}: {
  id: string
  dose: Extract<DoseOccurrence, { status: 'Taken' }>
  medicine: Medicine
  correction: TakenAmount
  disabled: boolean
}) {
  const clock = useSchedulingClock()
  const now = useCurrentMinute(!disabled)
  const today = now.slice(0, 10)
  const saved = localMinute(dose.record.takenAt)
  const scheduled = localMinute(dose.dueAt)
  const local = correction.time?.local ?? saved
  const date = local.slice(0, 10)
  const time = local.slice(11)
  const canChooseNow = isTakenDateAllowed(today, dose.dueAt)
  const canChooseScheduled = scheduled <= now
  const savedPeriod =
    dose.record.strengthRevisionId ?? strengthAt(medicine, dose.record.takenAt)?.id
  const period = local !== saved ? strengthAt(medicine, instantOf(local).toISOString()) : undefined
  const dayGroup = useRef<HTMLDivElement>(null)
  useEffect(() => {
    dayGroup.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
  }, [])

  return (
    <div
      id={id}
      className="flex flex-col gap-3.5 px-4 pt-1 pb-4"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        correction.closeTime()
      }}
    >
      {(canChooseNow || canChooseScheduled) && (
        <ToggleGroup
          {...swipeIgnore}
          aria-label="Taken at shortcuts"
          variant="choice"
          size="sm"
          className="flex-wrap"
          disabled={disabled}
          value={correction.time?.shortcut ? [correction.time.shortcut] : []}
          onValueChange={(value) => {
            const [shortcut] = value
            if (shortcut === 'scheduled' || shortcut === 'now') {
              correction.changeTime({ shortcut, local: shortcut === 'now' ? now : scheduled })
            }
          }}
        >
          {canChooseScheduled && (
            <ToggleGroupItem value="scheduled" className={pill}>
              At {scheduled.slice(11)}
            </ToggleGroupItem>
          )}
          {canChooseNow && (
            <ToggleGroupItem value="now" className={pill}>
              Now · {now.slice(11)}
            </ToggleGroupItem>
          )}
        </ToggleGroup>
      )}
      <Field className="gap-2">
        <FieldTitle id={`${id}-date`} className={sublabel}>
          Day
        </FieldTitle>
        <ToggleGroup
          {...swipeIgnore}
          ref={dayGroup}
          aria-labelledby={`${id}-date`}
          variant="outline"
          className="w-full flex-wrap"
          disabled={disabled}
          value={[date]}
          onValueChange={(value) => {
            const [next] = value
            if (typeof next === 'string') correction.changeTime({ local: `${next}T${time}` })
          }}
        >
          {takenDayOptions({ today, dueAt: dose.dueAt, saved: saved.slice(0, 10) }).map((day) => (
            <ToggleGroupItem
              key={day}
              value={day}
              className="flex-1"
              aria-label={formatLongDay(day, today)}
            >
              {formatShortDay(day, today)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field {...swipeIgnore} className="gap-2">
        <FieldLabel htmlFor={`${id}-time`} className={sublabel}>
          Time
        </FieldLabel>
        <TimePicker
          now={clock.now}
          id={`${id}-time`}
          label="Taken time in Istanbul"
          value={time}
          disabled={disabled}
          onValueChange={(next) => {
            if (next) correction.changeTime({ local: `${date}T${next}` })
          }}
        />
        <FieldError>{correction.timeIssue}</FieldError>
      </Field>
      {period && period.id !== savedPeriod && (
        <p role="status" className="text-body-sm text-muted-foreground">
          This dose will use{' '}
          <strong className="text-foreground">{period.strength ?? 'No strength entered'}</strong>,
          based on the time taken.
        </p>
      )}
    </div>
  )
}
