import { formatTime, shiftDate } from '@/lib/calendar-date'
import { isTimeOfDay } from '@/lib/time-of-day'
import { formatQuantity, quantityRule, type MedicineType } from '@/lib/quantity-policy'
import { isScheduleDate, isTakenDateAllowed, istanbulDate } from './contract'
import type { TakenFormValues } from './taken-form-schema'

// Taken times and defaults without the form's validation library, so screens that show doses load
// none of it until a dose drawer's form does (#660). Times are Istanbul local minutes,
// 'YYYY-MM-DDTHH:MM'.

export type TakenAtChoice = 'now' | 'scheduled' | 'other'

/** The Istanbul local minute of an instant. */
export const localMinute = (instant: string) =>
  `${istanbulDate(new Date(instant))}T${formatTime(instant)}`

/** The instant of an Istanbul local minute (Istanbul keeps UTC+3 all year). */
export const instantOf = (local: string) => new Date(`${local}+03:00`)

/** The calendar day before 'YYYY-MM-DD'. */
export const previousDate = (date: string) =>
  new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toJSON().slice(0, 10)

/** The local minute a choice stands for, or null while Other is blank or half chosen. */
export function takenAtLocal(
  values: { when?: TakenAtChoice; date?: string; time?: string },
  now: string,
  scheduled: string,
) {
  if (values.when === 'now') return now
  if (values.when === 'scheduled') return scheduled
  return isScheduleDate(values.date) && isTimeOfDay(values.time ?? '')
    ? `${values.date}T${values.time}`
    : null
}

/**
 * The one-tap Taken times at the `now` minute, only those on a scheduled dose's allowed days, and
 * none once Now is outside them. Minutes, so "10 min ago" keeps the time it stood for when tapped.
 */
export function quickTakenTimes(now: string, dueAt?: string) {
  const allowed = (local: string) => !dueAt || isTakenDateAllowed(local.slice(0, 10), dueAt)
  if (!allowed(now)) return []
  const ago = (minutes: number) =>
    localMinute(new Date(instantOf(now).getTime() - minutes * 60_000).toISOString())
  return [
    { key: 'now', label: `Now · ${now.slice(11)}`, local: now },
    { key: 'ago10', label: '10 min ago', local: ago(10) },
    { key: 'ago30', label: '30 min ago', local: ago(30) },
    { key: 'ago60', label: '1 hour ago', local: ago(60) },
  ].filter(({ local }) => allowed(local))
}

/**
 * The Taken date choices, oldest first, never after `today`: a scheduled dose's due date and the
 * days either side, or today and yesterday for an Unscheduled dose. A saved date outside them
 * stays offered, so a correction can keep its saved time.
 */
export function takenDayOptions({
  today,
  dueAt,
  saved,
}: {
  today: string
  dueAt?: string
  saved?: string
}): string[] {
  const days = dueAt
    ? [-1, 0, 1].map((offset) => shiftDate(istanbulDate(new Date(dueAt)), offset))
    : [previousDate(today), today]
  if (saved && isScheduleDate(saved) && !days.includes(saved)) days.push(saved)
  return days.filter((day) => day <= today).sort()
}

/**
 * First recording: Now with the scheduled quantity. Editing an intake: Other at its recorded
 * minute and quantity, so the shown day is the actual day.
 */
export function takenFormDefaults(
  unit: MedicineType,
  recorded?: number,
  original?: { local: string },
): TakenFormValues {
  const quantity =
    recorded === undefined ? quantityRule(unit).initial : formatQuantity(recorded, unit)
  return original
    ? {
        when: 'other',
        date: original.local.slice(0, 10),
        time: original.local.slice(11),
        quantity,
      }
    : { when: 'now', date: '', time: '', quantity }
}

const span = (minutes: number) =>
  minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`

/**
 * How far a Taken minute is from the dose's due instant: '20 min after scheduled'. Only within 2
 * hours of it; further away the time and day say enough.
 */
export function offsetLabel(local: string, dueAt: string) {
  const minutes = Math.round((instantOf(local).getTime() - new Date(dueAt).getTime()) / 60000)
  if (!Number.isFinite(minutes) || Math.abs(minutes) > 120) return ''
  if (minutes === 0) return 'Same as scheduled'
  return `${span(Math.abs(minutes))} ${minutes > 0 ? 'after' : 'before'} scheduled`
}

/** How long before the `now` minute an Unscheduled dose's Taken minute was: '45 min ago'. */
export function agoLabel(local: string, now: string) {
  const minutes = Math.round((instantOf(now).getTime() - instantOf(local).getTime()) / 60000)
  return Number.isFinite(minutes) && minutes > 0 ? `${span(minutes)} ago` : ''
}
