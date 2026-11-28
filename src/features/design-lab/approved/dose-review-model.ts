import type { Medicine } from '@/features/medicines/contract'
import type { DoseOutcomeRecord, SkippedDoseRecord } from '@/features/schedules/contract'
import { scheduleHistoryDay } from '@/features/schedules/occurrences'
import type { QueryFixtures } from '../fixture-query'
import { magnesium, magnesiumSchedule, morningTaken, NOW, routine, TODAY } from '../lab-fixtures'

/**
 * #515 Review and change a recorded dose: Magnesium's 08:00 dose today, taken at 08:05, opened
 * at 10:00. Magnesium's strength changed from 250 mg to 400 mg at midnight, so moving the intake
 * to Sun 8 Nov resolves to the earlier period (515·A4).
 */
export const reviewMedicine: Medicine = {
  ...magnesium,
  currentStrengthRevisionId: 'magnesium-400',
  strengthRevisions: [
    {
      id: 'magnesium-250',
      strength: '250 mg',
      effectiveAt: '2026-11-01T18:00:00.000Z',
      label: magnesium.label,
      unit: magnesium.unit,
      previousValues: [],
    },
    {
      id: 'magnesium-400',
      strength: '400 mg',
      effectiveAt: '2026-11-08T21:00:00.000Z',
      label: magnesium.label,
      unit: magnesium.unit,
      previousValues: [],
    },
  ],
}

/** The saved intake: 08:05 today, 1 tablet. Local minutes are Istanbul 'YYYY-MM-DDTHH:MM'. */
export const saved = {
  dueAt: morningTaken.dueAt,
  takenAt: '2026-11-09T08:05',
  quantity: '1',
} as const

/** The Now shortcut's minute, the lab clock. */
export const nowMinute = '2026-11-09T10:00'
export const today = TODAY

/** Allowed Taken days for the 08:00 dose at 10:00: the day before and the due day. */
export const takenDays = ['2026-11-08', '2026-11-09']

/** A Taken-at panel value: a shortcut, or Other's day and time. */
export type TakenAt =
  { when: 'scheduled' } | { when: 'now' } | { when: 'other'; date: string; time: string }

/** One frame's drawer state. Omitted values keep the saved ones. */
export type ReviewState = {
  status: 'Taken' | 'Skipped'
  timeOpen?: boolean
  amountOpen?: boolean
  takenAt?: TakenAt
  quantity?: string
  save?: 'saving' | 'unconfirmed' | 'rejected' | 'offline' | 'conflict'
}

const skippedMorning: SkippedDoseRecord = {
  outcome: 'Skipped',
  scheduleId: magnesiumSchedule.id,
  dueAt: morningTaken.dueAt,
  recordedAt: '2026-11-09T05:30:00.000Z',
  revision: 1,
}

/** Today behind the drawer, with the 08:00 Magnesium skipped instead of taken. */
export function routineFor(status: ReviewState['status']): QueryFixtures {
  if (status === 'Taken') return { ...routine, medicines: withReviewMedicine() }
  const records: DoseOutcomeRecord[] = routine.snapshot.records.map((record) =>
    record === morningTaken ? skippedMorning : record,
  )
  // Istanbul midnight starting today.
  const todayRecords = records.filter((record) => record.dueAt >= '2026-11-08T21:00:00.000Z')
  return {
    ...routine,
    medicines: withReviewMedicine(),
    snapshot: { ...routine.snapshot, records },
    history: {
      [TODAY]: scheduleHistoryDay(routine.snapshot.schedules, TODAY, new Date(NOW), todayRecords),
    },
  }
}

function withReviewMedicine() {
  return routine.medicines.map((medicine) =>
    medicine.id === reviewMedicine.id ? reviewMedicine : medicine,
  )
}
