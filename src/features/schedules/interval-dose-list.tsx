import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { istanbulDate } from './contract'
import { intervalLabel } from './interval-preview'

const isToday = (dose: string, today: string) => istanbulDate(new Date(dose)) === today

/** 'Next at 11:00', or 'Next Fri 4 Dec at 09:00' when the dose isn't today. */
export function nextDoseLabel(next: string, today: string, prefix = 'Next') {
  const day = isToday(next, today) ? '' : `${formatShortDay(next, today)} `
  return `${prefix} ${day}at ${formatTime(next)}`
}

/** 'Every 7 hours, next at 11:00', naming the day only when it isn't today. */
export function intervalRowSummary(hours: number, next: string, today: string) {
  return `${intervalLabel(hours)}, ${nextDoseLabel(next, today, 'next')}`
}

/** Upcoming doses of an Interval schedule: the time, then the day it falls on. */
export function IntervalDoseList({ doses, today }: { doses: string[]; today: string }) {
  return (
    <ul className="divide-y">
      {doses.map((dose) => (
        <li key={dose} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
          <span className="text-heading font-extrabold">{formatTime(dose)}</span>
          <span className="text-body-sm">
            {isToday(dose, today) ? 'Today' : formatShortDay(dose, today)}
          </span>
        </li>
      ))}
    </ul>
  )
}
