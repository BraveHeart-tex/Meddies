import type { Medicine } from '@/features/medicines/contract'
import {
  type DailySchedule,
  type DoseOccurrence,
  type DoseOutcomeRecord,
} from '@/features/schedules/contract'
import { scheduleHistoryDay } from '@/features/schedules/occurrences'
import { instantOf, localMinute, quickTakenTimes } from '@/features/schedules/taken-time'
import type { UnscheduledDose } from '@/features/unscheduled-doses/contract'
import { iron, ironSchedule, NOW, TODAY, vitaminD } from '../lab-fixtures'

/** 10:00 on Monday 9 November, as an Istanbul local minute. */
export const NOW_LOCAL = localMinute(NOW)

export type Outcome = DoseOutcomeRecord['outcome']
/** What the dose has saved; a review drawer opens on it. */
export type Saved = { outcome: 'Taken'; local: string; amount: string } | { outcome: 'Skipped' }

/** An Iron dose at `time` on `date`, with what it has saved. */
function ironDose(time: string, date: string, saved?: Saved): DoseOccurrence {
  const schedule: DailySchedule = { ...ironSchedule, times: [{ time, quantity: 1 }] }
  const dueAt = instantOf(`${date}T${time}`).toISOString()
  const records: DoseOutcomeRecord[] = !saved
    ? []
    : saved.outcome === 'Taken'
      ? [
          {
            outcome: 'Taken',
            scheduleId: schedule.id,
            dueAt,
            takenAt: instantOf(saved.local).toISOString(),
            quantity: Number(saved.amount),
            revision: 1,
          },
        ]
      : [{ outcome: 'Skipped', scheduleId: schedule.id, dueAt, recordedAt: NOW, revision: 1 }]
  return scheduleHistoryDay([schedule], date, new Date(NOW), records)[0]!
}

export const scheduledMedicine: Medicine = iron
export const unscheduledMedicine: Medicine = vitaminD

/** 08:00 today, taken at 08:05 as 1 tablet. */
export const savedTaken: Saved = { outcome: 'Taken', local: '2026-11-09T08:05', amount: '1' }
export const takenDose = ironDose('08:00', TODAY, savedTaken)

/** 08:00 today, skipped. */
export const savedSkipped: Saved = { outcome: 'Skipped' }
export const skippedDose = ironDose('08:00', TODAY, savedSkipped)

/** Vitamin D taken off schedule at 09:15 today. */
export const savedUnscheduled: Saved = {
  outcome: 'Taken',
  local: '2026-11-09T09:15',
  amount: '1',
}
export const unscheduledDose: UnscheduledDose = {
  id: '44444444-4444-4444-8444-4444444444d1',
  actionId: '44444444-4444-4444-8444-4444444444a1',
  medicineId: vitaminD.id,
  takenAt: instantOf(savedUnscheduled.local).toISOString(),
  quantity: 1,
  outcome: 'Taken',
  revision: 1,
  removed: false,
}

export type TimeKey = 'now' | 'ago10' | 'ago30' | 'ago60' | 'scheduled' | 'earlier'
export type QuickTime = { key: TimeKey; label: string; local: string }

/**
 * The one shared Taken at row's quick picks: Now and the "ago" picks on allowed days, "At 09:40"
 * once the scheduled time has passed, and Earlier only while Now is allowed.
 */
export function quickTimes(dueAt?: string): { times: QuickTime[]; nowAllowed: boolean } {
  const times = quickTakenTimes(NOW_LOCAL, dueAt) as QuickTime[]
  const nowAllowed = times.length > 0
  const scheduled = dueAt && localMinute(dueAt)
  if (scheduled && scheduled <= NOW_LOCAL)
    times.push({ key: 'scheduled', label: `At ${scheduled.slice(11)}`, local: scheduled })
  if (nowAllowed) times.push({ key: 'earlier', label: 'Earlier', local: '' })
  return { times, nowAllowed }
}

/** The quick pick a saved minute matches, else Earlier, or the scheduled time's day and time. */
export function keyOf(local: string, dueAt?: string): TimeKey {
  const match = quickTimes(dueAt).times.find((time) => time.local === local)
  return match?.key ?? 'earlier'
}

/** What a frame starts with; the frame stays tappable from there. */
export type DrawerStart = {
  outcome?: Outcome | null
  key?: TimeKey
  local?: string
  amount?: string
  open?: boolean
  step?: 'discard' | 'clear'
  unconfirmed?: boolean
}
