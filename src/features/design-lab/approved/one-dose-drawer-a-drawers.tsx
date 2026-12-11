'use client'

import { useId, useState } from 'react'
import { AlarmClock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { Medicine } from '@/features/medicines/contract'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { DoseDrawer } from '@/features/schedules/dose-drawer'
import { DoseSaveProblem } from '@/features/schedules/dose-save-problem'
import type { UnscheduledDose } from '@/features/unscheduled-doses/contract'
import { NotOnScheduleChip } from '@/features/unscheduled-doses/not-on-schedule-chip'
import { formatShortDay } from '@/lib/calendar-date'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { isTimeOfDay } from '@/lib/time-of-day'
import { agoLabel, offsetLabel } from '@/features/schedules/taken-time'
import { TODAY } from '../lab-fixtures'
import {
  keyOf,
  NOW_LOCAL,
  quickTimes,
  type DrawerStart,
  type Outcome,
  type Saved,
  type TimeKey,
} from './one-dose-drawer-model'
import {
  AmountRow,
  DayAndTime,
  OutcomeChoice,
  StatusRow,
  TakenAtRow,
  TimeChoices,
} from './one-dose-drawer-a-parts'

const dayWord = (date: string) => (date === TODAY ? 'today' : `on ${formatShortDay(date, TODAY)}`)

/**
 * One dose drawer for logging and for reviewing a saved dose: the same "What happened?" choice,
 * Taken at row and Amount stepper. Review shows what is saved and offers Save only once something
 * differs; closing with unsaved changes asks first.
 */
export function OneDoseDrawer({
  medicine,
  dose,
  unscheduled,
  saved,
  start = {},
}: {
  medicine: Medicine
  /** A scheduled dose; omitted for an Unscheduled dose. */
  dose?: DoseOccurrence
  unscheduled?: UnscheduledDose
  saved?: Saved
  start?: DrawerStart
}) {
  const id = useId()
  const dueAt = dose?.dueAt
  const { times, nowAllowed } = quickTimes(dueAt)
  const savedTaken = saved?.outcome === 'Taken' ? saved : undefined
  const initial = {
    outcome: start.outcome !== undefined ? start.outcome : (saved?.outcome ?? null),
    key: start.key ?? (savedTaken ? keyOf(savedTaken.local, dueAt) : nowAllowed ? 'now' : null),
    local: start.local ?? savedTaken?.local ?? (nowAllowed ? NOW_LOCAL : 'T'),
    amount: start.amount ?? savedTaken?.amount ?? String(dose?.quantity ?? 1),
  }
  const [outcome, setOutcome] = useState<Outcome | null>(initial.outcome)
  const [key, setKey] = useState<TimeKey | null>(initial.key)
  const [local, setLocal] = useState(initial.local)
  const [amount, setAmount] = useState(initial.amount)
  const [open, setOpen] = useState(start.open ?? false)
  const [step, setStep] = useState(start.step ?? null)
  const unconfirmed = start.unconfirmed ?? false

  const [date = '', time = ''] = local.split('T')
  const complete = date !== '' && isTimeOfDay(time) && local <= NOW_LOCAL
  const outcomeChanged = !!saved && !!outcome && outcome !== saved.outcome
  const timeChanged = !!savedTaken && outcome === 'Taken' && local !== savedTaken.local
  const amountChanged = !!savedTaken && outcome === 'Taken' && amount !== savedTaken.amount
  const dirty = outcomeChanged || timeChanged || amountChanged || (!saved && !!outcome)
  const amountText = (text: string) => quantityLabel(parseQuantity(text) ?? 1, medicine.unit)

  function reset() {
    setOutcome(saved?.outcome ?? null)
    setKey(initial.key)
    setLocal(initial.local)
    setAmount(initial.amount)
    setOpen(false)
    setStep(null)
  }

  function chooseOutcome(next: Outcome) {
    setOutcome(next)
    // A switch from Skipped opens the Taken rows with Now, or the time to choose.
    if (next === 'Taken' && saved?.outcome === 'Skipped') setOpen(!nowAllowed)
    if (next === 'Taken' && !complete) setOpen(true)
  }

  function chooseTime(next: TimeKey) {
    setKey(next)
    const quick = times.find((item) => item.key === next)
    if (quick?.local) setLocal(quick.local)
    if (next !== 'earlier') setOpen(false)
  }

  const value = !complete
    ? 'Choose a time'
    : key === 'now'
      ? `Now · ${time}`
      : `${time} ${dayWord(date)}`
  const detail = timeChanged
    ? `Saved ${savedTaken.local.slice(11)}${savedTaken.local.slice(0, 10) === TODAY ? '' : ` ${formatShortDay(savedTaken.local.slice(0, 10), TODAY)}`}`
    : complete && key !== 'now'
      ? dueAt
        ? offsetLabel(local, dueAt)
        : agoLabel(local, NOW_LOCAL)
      : undefined

  const footer = step ? (
    <ConfirmStep
      title={step === 'discard' ? 'Discard changes?' : 'Clear this dose?'}
      body={
        step === 'clear'
          ? `${savedTaken ? `Its time (${savedTaken.local.slice(11)}) and amount go` : 'Its skip goes'}, and you can log it again afterwards.`
          : saved
            ? 'What’s saved stays as it is.'
            : 'Nothing has been saved for this dose.'
      }
      action={step === 'discard' ? 'Discard' : 'Clear dose'}
      cancel={step === 'discard' ? 'Keep editing' : 'Cancel'}
      onAction={reset}
      onCancel={() => setStep(null)}
    />
  ) : unconfirmed ? (
    <>
      <DoseSaveProblem
        id={`${id}-problem`}
        outcome={outcome ?? 'Taken'}
        problem={{ kind: 'uncertain', checked: true }}
        offline={false}
      />
      <Button type="button" size="drawer" className="w-full">
        Try saving again
      </Button>
      <Button type="button" variant="ghost" className="w-full" onClick={reset}>
        Cancel
      </Button>
    </>
  ) : !outcome ? (
    dose?.status === 'Due now' && (
      <Button type="button" variant="outline" className="w-full">
        <AlarmClock aria-hidden="true" data-icon="inline-start" />
        Snooze 40 min
      </Button>
    )
  ) : saved && !dirty ? undefined : (
    <>
      <Button
        type="button"
        size="drawer"
        className="w-full whitespace-normal"
        disabled={outcome === 'Taken' && (!complete || !parseQuantity(amount))}
      >
        {outcome === 'Taken' && !complete
          ? 'Choose when you took it'
          : saved && !outcomeChanged
            ? 'Save changes'
            : `Save as ${outcome.toLowerCase()}`}
      </Button>
      {saved && (
        <Button type="button" variant="ghost" className="w-full" onClick={reset}>
          Cancel
        </Button>
      )}
    </>
  )

  return (
    <DoseDrawer
      open
      saving={false}
      triggerId="one-dose-drawer"
      type={medicine.unit}
      title={medicine.label}
      description={[medicine.strength, medicine.unit].filter(Boolean).join(' · ')}
      footer={footer}
      onClose={() => {
        if (saved ? outcomeChanged || timeChanged || amountChanged : dirty) setStep('discard')
      }}
    >
      {dose ? (
        <StatusRow dose={dose} unconfirmed={unconfirmed} />
      ) : (
        <NotOnScheduleChip saving={false} unconfirmed={false} dose={unscheduled} today={TODAY} />
      )}
      {dose && <OutcomeChoice id={id} value={outcome} onChoose={chooseOutcome} />}
      {outcome === 'Taken' || !dose ? (
        <>
          <Card className="gap-0 py-0">
            <TakenAtRow
              id={id}
              open={open}
              onOpenChange={setOpen}
              value={value}
              detail={detail || undefined}
            >
              <TimeChoices times={times} value={key} onChoose={chooseTime} />
              {(key === 'earlier' || !nowAllowed) && (
                <DayAndTime
                  id={id}
                  dueAt={dueAt}
                  saved={savedTaken?.local.slice(0, 10)}
                  date={date}
                  time={time}
                  onChange={(next) => {
                    if (nowAllowed) setKey('earlier')
                    else setKey(null)
                    setLocal(`${next.date ?? date}T${next.time ?? time}`)
                  }}
                />
              )}
            </TakenAtRow>
            <AmountRow
              id={id}
              unit={medicine.unit}
              value={amount}
              saved={amountChanged && savedTaken ? amountText(savedTaken.amount) : undefined}
              onChange={setAmount}
            />
          </Card>
        </>
      ) : null}
      {saved && !dirty && !step && !unconfirmed && (
        <div className="mt-2 border-t pt-4">
          {dose ? (
            <Button
              type="button"
              variant="ghost"
              className="w-full text-destructive"
              onClick={() => setStep('clear')}
            >
              Clear dose
            </Button>
          ) : (
            <Button type="button" variant="destructive" size="lg" className="w-full">
              Remove dose
            </Button>
          )}
        </div>
      )}
    </DoseDrawer>
  )
}

/** A confirm step in place of the footer: it names what happens before any action. */
function ConfirmStep({
  title,
  body,
  action,
  cancel,
  onAction,
  onCancel,
}: {
  title: string
  body: string
  action: string
  cancel: string
  onAction: () => void
  onCancel: () => void
}) {
  return (
    <div className="flex flex-col gap-4.5">
      <div className="flex flex-col gap-1.5">
        <p className="text-heading font-extrabold">{title}</p>
        <p className="text-body-sm text-muted-foreground">{body}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="drawer"
          variant="destructive"
          className="w-full"
          onClick={onAction}
        >
          {action}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={onCancel}>
          {cancel}
        </Button>
      </div>
    </div>
  )
}
