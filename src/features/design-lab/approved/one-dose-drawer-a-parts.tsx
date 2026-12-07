'use client'

import type { ReactNode } from 'react'
import { Ban, Check, ChevronDown, ChevronUp, TriangleAlert } from 'lucide-react'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Badge } from '@/components/ui/badge'
import { Field, FieldLabel, FieldTitle } from '@/components/ui/field'
import { Item } from '@/components/ui/item'
import { TimePicker } from '@/components/ui/time-picker'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { istanbulDate, type DoseOccurrence } from '@/features/schedules/contract'
import { DoseStatusBadge } from '@/features/schedules/dose-status-badge'
import { takenDayOptions } from '@/features/schedules/taken-time'
import { formatLongDay, formatShortDay, formatTime } from '@/lib/calendar-date'
import type { MedicineType } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import { NOW, TODAY } from '../lab-fixtures'
import type { Outcome, QuickTime, TimeKey } from './one-dose-drawer-model'

export const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }
const pill = 'min-w-0 rounded-full px-1.5 text-body-sm font-bold tabular-nums'
const sublabel = 'text-body-sm font-bold text-muted-foreground'

/**
 * The status line: the saved badge, then "Scheduled 08:00 today". A correction that might not have
 * saved keeps the saved badge and adds its own tag beside it; a dose not due yet has no badge.
 */
export function StatusRow({ dose, unconfirmed }: { dose: DoseOccurrence; unconfirmed: boolean }) {
  const date = istanbulDate(new Date(dose.dueAt))
  return (
    <div className="-mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-body-sm font-bold text-muted-foreground">
      {dose.status !== 'Upcoming' && <DoseStatusBadge status={dose.status} />}
      {unconfirmed && (
        <Badge variant="unconfirmed">
          <TriangleAlert aria-hidden="true" />
          Change might not have saved
        </Badge>
      )}
      <span>
        Scheduled{' '}
        <time dateTime={dose.dueAt} className="font-extrabold text-foreground">
          {formatTime(dose.dueAt)} {date === TODAY ? 'today' : `on ${formatShortDay(date, TODAY)}`}
        </time>
      </span>
    </div>
  )
}

/** "What happened?" stays on screen after answering; review tags the saved answer "Saved". */
export function OutcomeChoice({
  id,
  value,
  onChoose,
}: {
  id: string
  value: Outcome | null
  onChoose: (outcome: Outcome) => void
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <span id={`${id}-outcome`} className="font-extrabold">
        What happened?
      </span>
      <ToggleGroup
        {...swipeIgnore}
        aria-labelledby={`${id}-outcome`}
        variant="choice"
        spacing={2.5}
        className="grid w-full grid-cols-2"
        value={value ? [value] : []}
        onValueChange={([next]) => {
          if (next) onChoose(next as Outcome)
        }}
      >
        {(['Taken', 'Skipped'] as const).map((outcome) => {
          const OutcomeIcon = outcome === 'Taken' ? Check : Ban
          return (
            <ToggleGroupItem
              key={outcome}
              value={outcome}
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

/** The one Taken at row: logging, review and the Unscheduled dose all show it. */
export function TakenAtRow({
  id,
  open,
  onOpenChange,
  value,
  detail,
  children,
}: {
  id: string
  open: boolean
  onOpenChange: (open: boolean) => void
  value: string
  detail?: string
  children: ReactNode
}) {
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <div className={cn('border-b', open && 'bg-background/60')}>
      <Item
        className="min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4 text-left focus-visible:-outline-offset-2"
        render={
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? `${id}-time` : undefined}
            onClick={() => onOpenChange(!open)}
          />
        }
      >
        <span className="flex-1 font-extrabold">Taken at</span>
        <span className="flex flex-col items-end gap-0.5 text-right">
          <span className="font-extrabold tabular-nums">{value}</span>
          {detail && (
            <span className="text-label font-semibold text-muted-foreground">{detail}</span>
          )}
        </span>
        <Chevron aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      </Item>
      {open && (
        <div id={`${id}-time`} className="flex flex-col gap-3.5 px-4 pt-1 pb-4">
          {children}
        </div>
      )}
    </div>
  )
}

/** One tap picks a quick time; Earlier, or a dose where Now is not allowed, shows Day and Time. */
export function TimeChoices({
  times,
  value,
  onChoose,
}: {
  times: QuickTime[]
  value: TimeKey | null
  onChoose: (key: TimeKey) => void
}) {
  return (
    <ToggleGroup
      {...swipeIgnore}
      aria-label="Taken at"
      variant="choice"
      size="sm"
      className="grid w-full grid-cols-3"
      value={value ? [value] : []}
      onValueChange={([next]) => onChoose((next ?? value) as TimeKey)}
    >
      {times.map(({ key, label }) => (
        <ToggleGroupItem key={key} value={key} className={pill}>
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** Day and Time for any other allowed moment. */
export function DayAndTime({
  id,
  dueAt,
  saved,
  date,
  time,
  onChange,
}: {
  id: string
  dueAt?: string
  saved?: string
  date: string
  time: string
  onChange: (next: { date?: string; time?: string }) => void
}) {
  const days = takenDayOptions({ today: TODAY, dueAt, saved })
  return (
    <>
      <Field className="gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <FieldTitle id={`${id}-date`} className={sublabel}>
            Day
          </FieldTitle>
          <span id={`${id}-today`} className="text-label font-semibold text-muted-foreground">
            Today is {formatShortDay(TODAY, TODAY)}
          </span>
        </div>
        <ToggleGroup
          {...swipeIgnore}
          aria-labelledby={`${id}-date`}
          aria-describedby={`${id}-today`}
          variant="outline"
          className="w-full flex-wrap"
          value={date ? [date] : []}
          onValueChange={([next]) => {
            if (typeof next === 'string') onChange({ date: next })
          }}
        >
          {days.map((day) => (
            <ToggleGroupItem
              key={day}
              value={day}
              className="flex-1"
              aria-label={formatLongDay(day, TODAY)}
            >
              {formatShortDay(day, TODAY)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field {...swipeIgnore} className="gap-2">
        <FieldLabel htmlFor={`${id}-clock`} className={sublabel}>
          Time
        </FieldLabel>
        <TimePicker
          id={`${id}-clock`}
          label="Taken time in Istanbul"
          now={() => new Date(NOW)}
          value={time}
          onValueChange={(next) => onChange({ time: next })}
        />
      </Field>
    </>
  )
}

/** Amount keeps its stepper open, in review too; a change keeps the saved amount under it. */
export function AmountRow({
  id,
  unit,
  value,
  saved,
  onChange,
}: {
  id: string
  unit: MedicineType
  value: string
  /** "1 tablet" once the amount differs from what is saved. */
  saved?: string
  onChange: (value: string) => void
}) {
  return (
    <div className="flex min-h-15 flex-col justify-center gap-1 py-1.5 pr-3 pl-4">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`${id}-quantity`} className="font-extrabold">
          Amount
        </label>
        <div {...swipeIgnore}>
          <QuantityStepper
            id={`${id}-quantity`}
            label="Amount"
            unit={unit}
            value={value}
            onValueChange={onChange}
          />
        </div>
      </div>
      {saved && (
        <span className="self-end pb-1 text-label font-semibold text-muted-foreground">
          Saved {saved}
        </span>
      )}
    </div>
  )
}
