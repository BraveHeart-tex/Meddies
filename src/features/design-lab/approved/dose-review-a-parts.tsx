'use client'

import { ChevronDown, ChevronUp, InfoIcon, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DrawerClose, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Field, FieldLabel, FieldTitle } from '@/components/ui/field'
import { Item } from '@/components/ui/item'
import { TimePicker } from '@/components/ui/time-picker'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { strengthAt } from '@/features/medicines/dose-strength'
import { TypeTile } from '@/features/medicines/type-tile'
import { DoseStatusBadge } from '@/features/schedules/dose-status-badge'
import { instantOf } from '@/features/schedules/taken-form-schema'
import { formatLongDay, formatShortDay, formatTime } from '@/lib/calendar-date'
import { saveMessages } from '@/lib/save-messages'
import { cn } from '@/lib/utils'
import { NOW } from '../lab-fixtures'
import {
  nowMinute,
  reviewMedicine,
  saved,
  takenDays,
  today,
  type ReviewState,
  type TakenAt,
} from './dose-review-model'

// A swipe that starts on a control never closes the drawer.
export const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }

const scheduledMinute = `${today}T${formatTime(saved.dueAt)}`

export function localOf(takenAt: TakenAt) {
  if (takenAt.when === 'scheduled') return scheduledMinute
  if (takenAt.when === 'now') return nowMinute
  return `${takenAt.date}T${takenAt.time}`
}

/** '08:05 today', or '23:30 on Sun 8 Nov' for another day, as the scheduled line names days. */
export function dayTime(local: string) {
  const date = local.slice(0, 10)
  return `${local.slice(11)} ${date === today ? 'today' : `on ${formatShortDay(date, today)}`}`
}

const periodOf = (local: string) => strengthAt(reviewMedicine, instantOf(local).toISOString())?.id

export const savedAt: TakenAt = {
  when: 'other',
  date: saved.takenAt.slice(0, 10),
  time: saved.takenAt.slice(11),
}

/* 515·A1-A10 header: the Type tile, the label over "strength · Type", and Close on one row. */
export function ReviewHeader({ saving }: { saving: boolean }) {
  return (
    <DrawerHeader className="flex-row items-center gap-3">
      <TypeTile type={reviewMedicine.unit} size="md" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-break-word">
        <DrawerTitle
          tabIndex={-1}
          className="[overflow-wrap:anywhere] text-[1.4375rem] leading-[1.1] outline-none"
        >
          {reviewMedicine.label}
        </DrawerTitle>
        <DrawerDescription>
          {[reviewMedicine.strength, reviewMedicine.unit].filter(Boolean).join(' · ')}
        </DrawerDescription>
      </div>
      <DrawerClose
        disabled={saving}
        render={<Button variant="outline" size="icon" className="rounded-full border-border" />}
        aria-label="Close dose details"
      >
        <X aria-hidden="true" data-icon="inline-start" />
      </DrawerClose>
    </DrawerHeader>
  )
}

/* The status line replaces the Scheduled chip: the status badge, then the scheduled time. A save
   in flight or unconfirmed takes the badge's slot. */
export function StatusLine({ status, save }: Pick<ReviewState, 'status' | 'save'>) {
  const pending =
    save === 'saving' || save === 'unconfirmed'
      ? { id: 'review', outcome: status, unconfirmed: save === 'unconfirmed' }
      : undefined
  return (
    <div className="-mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-body-sm font-bold text-muted-foreground">
      <DoseStatusBadge status={status} pending={pending} />
      <span>
        Scheduled{' '}
        <time dateTime={saved.dueAt} className="font-extrabold text-foreground">
          {formatTime(saved.dueAt)} today
        </time>
      </span>
    </div>
  )
}

// Medication detail's inset rows (medication-inset-list.tsx), without icon tiles: the divider
// runs the row's full width.
export const rowClass =
  'relative not-first:before:absolute not-first:before:top-0 not-first:before:inset-x-0 not-first:before:h-px not-first:before:bg-border'
const rowButton =
  'min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4 text-left focus-visible:-outline-offset-2 disabled:opacity-50'

/* A fact row's trigger: the label, the value (berry once changed) and the disclosure chevron. */
export function RowTrigger({
  label,
  value,
  caption,
  changed,
  open,
  controls,
  disabled,
  onToggle,
}: {
  label: string
  value?: ReactNode
  caption?: string
  changed: boolean
  open: boolean
  controls: string
  disabled: boolean
  onToggle: () => void
}) {
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <Item
      className={cn(rowButton, value === undefined && 'w-auto')}
      render={
        <button
          type="button"
          aria-expanded={open}
          aria-controls={controls}
          disabled={disabled}
          onClick={onToggle}
        />
      }
    >
      <span className="flex-1 font-extrabold">{label}</span>
      {value !== undefined && (
        <span className="flex flex-col items-end gap-0.5 text-right">
          <span
            className={cn('font-extrabold tabular-nums', changed && 'text-accent-foreground')}
            data-changed={changed || undefined}
          >
            {value}
          </span>
          {caption && (
            <span className="text-label font-semibold text-muted-foreground">{caption}</span>
          )}
        </span>
      )}
      {value !== undefined && (
        <Chevron aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      )}
    </Item>
  )
}

// The shortcuts are pills that hug their label; the pickers' labels are muted sublabels.
const pill = 'rounded-full px-3.5 text-body-sm font-bold tabular-nums'
const sublabel = 'text-body-sm font-bold text-muted-foreground'

/* "Taken at" opens a panel: the At and Now shortcuts, then the allowed days and the TimePicker
   set to the saved minute. The strength line shows only when the new time moves periods. */
export function TimePanel({
  id,
  takenAt,
  onChange,
}: {
  id: string
  takenAt: TakenAt
  onChange: (next: TakenAt) => void
}) {
  const local = localOf(takenAt)
  const period = periodOf(local)
  const newStrength =
    period !== periodOf(saved.takenAt)
      ? strengthAt(reviewMedicine, instantOf(local).toISOString())?.strength
      : undefined
  return (
    <div id={id} className="flex flex-col gap-3.5 px-4 pt-1 pb-4">
      <ToggleGroup
        {...swipeIgnore}
        aria-label="Taken at shortcuts"
        variant="choice"
        size="sm"
        className="flex-wrap"
        value={takenAt.when === 'other' ? [] : [takenAt.when]}
        onValueChange={(value) => {
          const next = value[0] as 'scheduled' | 'now' | undefined
          if (next) onChange({ when: next })
        }}
      >
        <ToggleGroupItem value="scheduled" className={pill}>
          At {formatTime(saved.dueAt)}
        </ToggleGroupItem>
        <ToggleGroupItem value="now" className={pill}>
          Now · {nowMinute.slice(11)}
        </ToggleGroupItem>
      </ToggleGroup>
      <Field className="gap-2">
        <FieldTitle id={`${id}-date`} className={sublabel}>
          Day
        </FieldTitle>
        <ToggleGroup
          {...swipeIgnore}
          aria-labelledby={`${id}-date`}
          variant="outline"
          className="w-full flex-wrap"
          value={[local.slice(0, 10)]}
          onValueChange={(value) => {
            const date = value[0] as string | undefined
            if (date) onChange({ when: 'other', date, time: local.slice(11) })
          }}
        >
          {takenDays.map((day) => (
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
          now={() => new Date(NOW)}
          id={`${id}-time`}
          label="Taken time in Istanbul"
          value={local.slice(11)}
          onValueChange={(time) => onChange({ when: 'other', date: local.slice(0, 10), time })}
        />
      </Field>
      {newStrength !== undefined && (
        <p role="status" className="text-body-sm text-muted-foreground">
          This dose will use{' '}
          <strong className="text-foreground">{newStrength ?? 'No strength entered'}</strong>, based
          on the time taken.
        </p>
      )}
    </div>
  )
}

/* The save problem above Save: might not have saved, rejected, offline or conflict, each in its
   existing wording (DoseSaveProblem, the drawer's conflict Alert). */
export function SaveProblem({ save }: Pick<ReviewState, 'save'>) {
  if (save === 'unconfirmed')
    return (
      <Alert variant="destructive">
        <AlertTitle>{saveMessages.mightNotHaveSaved}</AlertTitle>
        <AlertDescription>{saveMessages.retrySameSave}</AlertDescription>
      </Alert>
    )
  if (save === 'rejected')
    return (
      <Alert variant="destructive">
        <AlertTitle>{saveMessages.notSaved}</AlertTitle>
        <AlertDescription>{saveMessages.takenTimeInPast}</AlertDescription>
      </Alert>
    )
  if (save === 'offline')
    return (
      <Alert>
        <InfoIcon aria-hidden="true" />
        <AlertDescription>
          {saveMessages.offline} {saveMessages.offlineFormDetails}
        </AlertDescription>
      </Alert>
    )
  if (save === 'conflict')
    return (
      <Alert>
        <AlertDescription className="flex flex-col items-start gap-2 text-foreground">
          <p>{saveMessages.doseChanged}</p>
          <Button type="button" variant="outline">
            {saveMessages.checkWhatsSaved}
          </Button>
        </AlertDescription>
      </Alert>
    )
  return null
}
