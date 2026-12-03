import { formatTime } from '@/lib/calendar-date'
import type { Medicine } from '@/features/medicines/contract'
import { isTakenDateAllowed, type DailySchedule } from '@/features/schedules/contract'
import { scheduleHistoryDay } from '@/features/schedules/occurrences'
import { instantOf, localMinute, previousDate } from '@/features/schedules/taken-form-schema'
import type { QueryFixtures } from '../fixture-query'
import { iron, ironSchedule, NOW, routine, TODAY, vitaminD } from '../lab-fixtures'

/** 10:00 on Monday 9 November, as an Istanbul local minute. */
export const NOW_LOCAL = localMinute(NOW)

const schedule: DailySchedule = { ...ironSchedule, times: [{ time: '09:40', quantity: 1 }] }

/** Iron due today at 09:40, 20 minutes ago and Not logged. */
export const dueDose = scheduleHistoryDay([schedule], TODAY, new Date(NOW), [])[0]!
/** The same Iron dose from Friday 6 November, opened from History. */
export const olderDose = scheduleHistoryDay([schedule], '2026-11-06', new Date(NOW), [])[0]!
export const scheduledMedicine: Medicine = iron
export const unscheduledMedicine: Medicine = vitaminD

/** Today with the 09:40 Iron dose Up next. */
export const dueRoutine = {
  ...routine,
  snapshot: {
    ...routine.snapshot,
    schedules: routine.snapshot.schedules.map((item) =>
      item.id === schedule.id ? schedule : item,
    ),
    records: routine.snapshot.records.filter((record) => record.scheduleId !== schedule.id),
  },
} satisfies QueryFixtures

export type TimeKey = 'now' | 'ago10' | 'ago30' | 'ago60' | 'scheduled' | 'earlier'
export type QuickTime = { key: TimeKey; label: string; local: string }

const minutesAgo = (minutes: number) =>
  localMinute(new Date(Date.parse(NOW) - minutes * 60_000).toISOString())

/** The one-tap Taken times, only those the dose's allowed days accept. */
export function quickTimes(dueAt?: string): QuickTime[] {
  const times: QuickTime[] = [
    { key: 'now', label: `Now · ${NOW_LOCAL.slice(11)}`, local: NOW_LOCAL },
    { key: 'ago10', label: '10 min ago', local: minutesAgo(10) },
    { key: 'ago30', label: '30 min ago', local: minutesAgo(30) },
    { key: 'ago60', label: '1 hour ago', local: minutesAgo(60) },
  ]
  if (dueAt && localMinute(dueAt) <= NOW_LOCAL)
    times.push({ key: 'scheduled', label: `At ${formatTime(dueAt)}`, local: localMinute(dueAt) })
  return times.filter(({ local }) => {
    const date = local.slice(0, 10)
    return dueAt ? isTakenDateAllowed(date, dueAt) : date >= previousDate(TODAY)
  })
}

/** '10 min ago', or 'Now'. */
export function agoLabel(local: string) {
  const minutes = Math.round((Date.parse(NOW) - instantOf(local).getTime()) / 60_000)
  if (minutes <= 0) return 'Now'
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''} ago`
}

/** What a frame starts with; the frame stays tappable from there. */
export type DoseLogStart = {
  key?: TimeKey
  /** The minute an Earlier start shows. */
  local?: string
  amount?: string
  open?: 'time'
}
