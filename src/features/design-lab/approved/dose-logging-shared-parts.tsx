'use client'

import { useState, type ReactNode } from 'react'
import { AlarmClock, InfoIcon } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel, FieldTitle } from '@/components/ui/field'
import { TimePicker } from '@/components/ui/time-picker'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Medicine } from '@/features/medicines/contract'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { DoseDrawer } from '@/features/schedules/dose-drawer'
import { DoseSaveProblem } from '@/features/schedules/dose-save-problem'
import { DoseStatusLine } from '@/features/schedules/dose-status-line'
import { OutcomeChoice } from '@/features/schedules/outcome-choice'
import { takenDayOptions } from '@/features/schedules/taken-form-schema'
import { NotOnScheduleChip } from '@/features/unscheduled-doses/not-on-schedule-chip'
import { formatLongDay, formatShortDay } from '@/lib/calendar-date'
import { parseQuantity } from '@/lib/quantity-policy'
import { isTimeOfDay } from '@/lib/time-of-day'
import { NOW, TODAY } from '../lab-fixtures'
import { NOW_LOCAL, quickTimes, type DoseLogStart, type TimeKey } from './dose-logging-model'

export const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }

/** Taken time and Amount. An older dose, where Now is not allowed, starts with no time chosen. */
export function useDoseLog(dose: DoseOccurrence | undefined, start: DoseLogStart = {}) {
  const times = quickTimes(dose?.dueAt)
  const first = times.find(({ key }) => key === (start.key ?? 'now'))
  const [key, setKey] = useState<TimeKey | null>(start.key ?? first?.key ?? null)
  const [local, setLocal] = useState(start.local ?? first?.local ?? 'T')
  const [amount, setAmount] = useState(start.amount ?? String(dose?.quantity ?? 1))
  const [date = '', time = ''] = local.split('T')
  const complete = date !== '' && isTimeOfDay(time) && local <= NOW_LOCAL

  return {
    times,
    days: takenDayOptions({ today: TODAY, dueAt: dose?.dueAt }),
    key,
    local,
    date,
    time,
    complete,
    amount,
    setAmount,
    ready: complete && !!parseQuantity(amount),
    choose(next: TimeKey) {
      setKey(next)
      const quick = times.find((item) => item.key === next)
      if (quick) setLocal(quick.local)
    },
    change(next: { date?: string; time?: string }) {
      setKey('earlier')
      setLocal(`${next.date ?? date}T${next.time ?? time}`)
    },
  }
}
export type DoseLog = ReturnType<typeof useDoseLog>

/** Day and Time for any other allowed moment, as the Dose review's Taken at panel shows them. */
export function DayAndTime({ id, log }: { id: string; log: DoseLog }) {
  const sublabel = 'text-body-sm font-bold text-muted-foreground'
  return (
    <>
      <Field className="gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <FieldTitle id={`${id}-date`} className={sublabel}>
            Day
          </FieldTitle>
          {/* Names today even when an older dose doesn't offer it. */}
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
          value={log.date ? [log.date] : []}
          onValueChange={([next]) => {
            if (typeof next === 'string') log.change({ date: next })
          }}
        >
          {log.days.map((day) => (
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
        <FieldLabel htmlFor={`${id}-time`} className={sublabel}>
          Time
        </FieldLabel>
        <TimePicker
          id={`${id}-time`}
          label="Taken time in Istanbul"
          now={() => new Date(NOW)}
          value={log.time}
          onValueChange={(time) => log.change({ time })}
        />
      </Field>
    </>
  )
}

/**
 * The drawer every direction shares: one header row, the dose's status, and Save pinned under the
 * scrolling body. Up next's button already answered "What happened?", so the other answer is the
 * quiet button under Save.
 */
export function DoseLogDrawer({
  medicine,
  dose,
  ready = true,
  skipped: startSkipped = false,
  unconfirmed = false,
  children,
}: {
  medicine: Medicine
  /** Omitted for an Unscheduled dose. */
  dose?: DoseOccurrence
  ready?: boolean
  skipped?: boolean
  unconfirmed?: boolean
  children?: ReactNode
}) {
  const [skipped, setSkipped] = useState(startSkipped)
  const outcome = skipped ? 'Skipped' : 'Taken'
  const save = `as ${outcome.toLowerCase()}`
  return (
    <LabDoseDrawer
      medicine={medicine}
      footer={
        <>
          {unconfirmed && (
            <DoseSaveProblem
              id="dose-log-problem"
              outcome={outcome}
              problem={{ kind: 'uncertain', checked: true }}
              offline={false}
            />
          )}
          <Button
            type="button"
            size="drawer"
            className="w-full whitespace-normal"
            disabled={!skipped && !ready}
          >
            {!skipped && !ready
              ? 'Choose when you took it'
              : unconfirmed
                ? `Try saving ${save} again`
                : `Save ${save}`}
          </Button>
          {dose && (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              // The shared skip frames hold no Taken body to switch to.
              onClick={() => children && setSkipped(!skipped)}
            >
              {skipped ? 'I took it instead' : 'I skipped it instead'}
            </Button>
          )}
        </>
      }
    >
      {dose ? (
        <DoseStatusLine dose={dose} today={TODAY} savingOutcome={null} unconfirmed={unconfirmed} />
      ) : (
        <NotOnScheduleChip saving={false} unconfirmed={false} today={TODAY} />
      )}
      {skipped ? (
        <Alert>
          <InfoIcon aria-hidden="true" />
          <AlertDescription>Skip this dose?</AlertDescription>
        </Alert>
      ) : (
        children
      )}
    </LabDoseDrawer>
  )
}

/** Opened from To log or History: nothing is answered yet, so the drawer asks first. */
export function AskFirstDrawer({ medicine, dose }: { medicine: Medicine; dose: DoseOccurrence }) {
  return (
    <LabDoseDrawer
      medicine={medicine}
      footer={
        <>
          <Button type="button" size="drawer" className="w-full" disabled>
            Choose what happened
          </Button>
          <Button type="button" variant="outline" className="w-full">
            <AlarmClock aria-hidden="true" data-icon="inline-start" />
            Snooze 40 min
          </Button>
        </>
      }
    >
      <DoseStatusLine dose={dose} today={TODAY} savingOutcome={null} unconfirmed={false} />
      <OutcomeChoice doseId={dose.id} value={null} disabled={() => false} onChoose={() => {}} />
    </LabDoseDrawer>
  )
}

/** The production dose drawer held open, so a frame always shows its state. */
function LabDoseDrawer({
  medicine,
  footer,
  children,
}: {
  medicine: Medicine
  footer: ReactNode
  children: ReactNode
}) {
  return (
    <DoseDrawer
      open
      saving={false}
      triggerId="dose-log"
      type={medicine.unit}
      title={medicine.label}
      description={[medicine.strength, medicine.unit].filter(Boolean).join(' · ')}
      layout="review"
      footer={footer}
      onClose={() => {}}
    >
      {children}
    </DoseDrawer>
  )
}
