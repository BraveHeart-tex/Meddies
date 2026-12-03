import { Clock3, PauseIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatShortDay } from '@/lib/calendar-date'
import { quantityLabel, type MedicineType } from '@/lib/quantity-policy'
import { nextClockDose } from './clock-preview'
import { istanbulDate, type DailySchedule } from './contract'
import { nextDoseLabel } from './interval-dose-list'
import { endedOn, pausedOn } from './last-day'
import { weekdaySummary } from './weekdays'

/**
 * A schedule card's muted date lines: its first date line, then its Last day; an Ended schedule
 * shows only the day it ended (227·A13, A14, A17).
 */
export function ScheduleDateLines({
  started,
  lastDay,
  ended,
  today,
}: {
  started: string
  lastDay: string | null | undefined
  ended: string | null
  today: string
}) {
  if (ended)
    return (
      <p className="text-body-sm text-muted-foreground">Ended {formatShortDay(ended, today)}</p>
    )
  return (
    <>
      <p className="text-body-sm text-muted-foreground">{started}</p>
      {lastDay && (
        <p className="text-body-sm text-muted-foreground">
          Last day {formatShortDay(lastDay, today)}
        </p>
      )}
    </>
  )
}

/**
 * A paused schedule's status, text with the Pause icon (PRODUCT.md), neutral because amber and
 * the dose colors belong to dose and stock status.
 */
export function PausedBadge() {
  return (
    <Badge variant="secondary">
      <PauseIcon aria-hidden="true" data-icon="inline-start" />
      Paused
    </Badge>
  )
}

/** A schedule card's title, with the Paused Badge while paused. */
export function ScheduleCardTitle({ paused }: { paused: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CardTitle>Schedule</CardTitle>
      {paused && <PausedBadge />}
    </div>
  )
}

/** A schedule card's accessible name, which says when it is paused. */
export const scheduleCardName = (paused: boolean) => (paused ? 'Schedule, Paused' : 'Schedule')

/** A paused schedule's first date line, in place of Started or Changed (233·A4, A6). */
export const pausedSinceLine = (pausedDay: string, today: string) =>
  `Paused since ${formatShortDay(pausedDay, today)}`

type ClockSchedule = Pick<DailySchedule, 'weekdays' | 'times' | 'startDate'> &
  Partial<Pick<DailySchedule, 'basedOnId' | 'confirmedAt' | 'endDate' | 'stoppedAt' | 'pausedAt'>>

/**
 * A running Clock schedule's next dose, "Next at 20:00 · 2.5 ml", bold with the clock icon
 * (238·A3), naming the day when it isn't today. Nothing before its start day, while paused,
 * once Ended or with no dose left.
 */
export function NextClockDoseLine({
  schedule,
  unit,
  now,
}: {
  schedule: ClockSchedule
  unit: MedicineType
  now: string
}) {
  const dose = nextClockDose({ endDate: null, stoppedAt: null, pausedAt: null, ...schedule }, now)
  if (!dose) return null
  const next = nextDoseLabel(dose.instant, istanbulDate(new Date(now)))
  return (
    <p className="flex items-center gap-1.5 text-body-sm font-extrabold text-foreground [&>svg]:size-4">
      <Clock3 aria-hidden="true" />
      {`${next} · ${quantityLabel(dose.quantity, unit)}`}
    </p>
  )
}

/**
 * A medication's Clock schedule: its next dose on the scheduling clock `now`, its days, each time
 * with its quantity, and its start, or, for a changed Schedule version, the day it changed, or
 * "Paused since" (233·A4), then its Last day or Ended day.
 */
export function ClockScheduleCard({
  schedule,
  unit,
  now,
}: {
  schedule: ClockSchedule
  unit: MedicineType
  now: string
}) {
  const today = istanbulDate(new Date(now))
  const paused = pausedOn({ endDate: null, stoppedAt: null, pausedAt: null, ...schedule }, today)
  return (
    <Card role="group" aria-label={scheduleCardName(Boolean(paused))}>
      <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2">
        <ScheduleCardTitle paused={Boolean(paused)} />
        <CardDescription>{weekdaySummary(schedule.weekdays, 'long')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <NextClockDoseLine schedule={schedule} unit={unit} now={now} />
        <ul className="divide-y">
          {schedule.times.map((slot) => (
            <li key={slot.time} className="flex flex-wrap justify-between gap-2 py-3">
              <span className="text-heading font-extrabold">{slot.time}</span>
              <span className="text-body-sm">{quantityLabel(slot.quantity, unit)}</span>
            </li>
          ))}
        </ul>
        <ScheduleDateLines
          started={
            paused
              ? pausedSinceLine(paused, today)
              : schedule.basedOnId && schedule.confirmedAt
                ? `Changed ${formatShortDay(istanbulDate(new Date(schedule.confirmedAt)), today)}`
                : `${schedule.startDate > today ? 'Starts' : 'Started'} ${formatShortDay(schedule.startDate, today)}`
          }
          lastDay={schedule.endDate}
          ended={endedOn({ endDate: null, stoppedAt: null, ...schedule }, today)}
          today={today}
        />
      </CardContent>
    </Card>
  )
}
