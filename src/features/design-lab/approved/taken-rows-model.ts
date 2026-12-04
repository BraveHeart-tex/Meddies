import type { Medicine } from '@/features/medicines/contract'
import type { PendingDose } from '@/features/schedules/dose-save-state'
import type {
  DailySchedule,
  DoseOccurrence,
  DoseOutcomeRecord,
} from '@/features/schedules/contract'
import {
  scheduledInstant,
  scheduleHistoryDay,
  scheduleToday,
} from '@/features/schedules/occurrences'
import type { UnscheduledDose } from '@/features/unscheduled-doses/contract'
import type { QueryFixtures } from '../fixture-query'
import { magnesiumSchedule } from '../lab-fixtures'

/** Friday 15 June at 14:05 in Istanbul. */
export const FRIDAY = '2029-06-15'
export const THURSDAY = '2029-06-14'
export const FRIDAY_NOW = scheduledInstant(FRIDAY, '14:05')

const medicine = (
  index: number,
  label: string,
  strength: string,
  unit: Medicine['unit'] = 'tablet',
): Medicine => ({
  id: `c${index}111111-1111-4111-8111-111111111111`,
  label,
  strength,
  unit,
  revision: 1,
})

const vitaminD3 = medicine(1, 'Vitamin D3', '1000 IU', 'capsule')
const metformin = medicine(2, 'Metformin', '500 mg')
const amoxicillin = medicine(3, 'Amoxicillin and clavulanate', '875 mg/125 mg')
const magnesium = medicine(4, 'Magnesium', '200 mg')
const ibuprofen = medicine(5, 'Ibuprofen', '400 mg')
const iron = medicine(6, 'Iron bisglycinate', '14 mg')
const omeprazole = medicine(7, 'Omeprazole', '20 mg', 'capsule')
const cetirizine = medicine(8, 'Cetirizine', '10 mg')
const atorvastatin = medicine(9, 'Atorvastatin', '20 mg')
const prednisolone = medicine(0, 'Prednisolone', '5 mg')

/** Every day since Thursday. */
const daily = ({ id }: Medicine, time: string, quantity = 1): DailySchedule => ({
  ...magnesiumSchedule,
  id: `${id.slice(0, 24)}0000000000b1`,
  medicineId: id,
  startDate: THURSDAY,
  endDate: null,
  confirmedAt: scheduledInstant('2029-06-13', '20:00'),
  times: [{ time, quantity }],
})

const schedules = [
  daily(vitaminD3, '08:00'),
  daily(metformin, '08:00'),
  daily(amoxicillin, '09:00'),
  daily(magnesium, '10:00', 2),
  daily(iron, '12:00'),
  daily(omeprazole, '13:30'),
  daily(cetirizine, '14:00'),
  daily(atorvastatin, '22:30'),
  daily(prednisolone, '23:30'),
]

function record(
  date: string,
  { id }: Medicine,
  at: string,
  { quantity, day = date, skipped }: { quantity?: number; day?: string; skipped?: true } = {},
): DoseOutcomeRecord {
  const schedule = schedules.find(({ medicineId }) => medicineId === id)!
  const [planned] = schedule.times
  const key = { scheduleId: schedule.id, dueAt: scheduledInstant(date, planned.time), revision: 1 }
  const instant = scheduledInstant(day, at)
  return skipped
    ? { ...key, outcome: 'Skipped', recordedAt: instant }
    : { ...key, outcome: 'Taken', takenAt: instant, quantity: quantity ?? planned.quantity }
}

const fridayRecords = [
  record(FRIDAY, vitaminD3, '08:00'),
  record(FRIDAY, metformin, '08:52'),
  record(FRIDAY, amoxicillin, '11:45', { quantity: 2 }),
  record(FRIDAY, magnesium, '10:20', { skipped: true }),
  record(FRIDAY, omeprazole, '13:10'),
]
/** Iron and Atorvastatin stay Not logged; Prednisolone was taken after midnight. */
const thursdayRecords = [
  record(THURSDAY, vitaminD3, '09:40'),
  record(THURSDAY, metformin, '08:05'),
  record(THURSDAY, amoxicillin, '09:00'),
  record(THURSDAY, magnesium, '10:15', { skipped: true }),
  record(THURSDAY, omeprazole, '13:30'),
  record(THURSDAY, cetirizine, '14:10'),
  record(THURSDAY, prednisolone, '00:40', { day: FRIDAY }),
]

const unscheduled = (index: number, date: string, time: string): UnscheduledDose => ({
  id: `d${index}111111-1111-4111-8111-111111111111`,
  actionId: `d${index}111111-1111-4111-8111-1111111111a1`,
  medicineId: ibuprofen.id,
  takenAt: scheduledInstant(date, time),
  quantity: 1,
  outcome: 'Taken',
  revision: 1,
  removed: false,
})

const medicines = [
  vitaminD3,
  metformin,
  amoxicillin,
  magnesium,
  ibuprofen,
  iron,
  omeprazole,
  cetirizine,
  atorvastatin,
  prednisolone,
]
const records = [...thursdayRecords, ...fridayRecords]

export const takenRowsFixtures = {
  now: FRIDAY_NOW,
  medicines,
  snapshot: { schedules, records, now: FRIDAY_NOW, date: FRIDAY },
} satisfies QueryFixtures

export const medicineOf = ({ medicineId }: { medicineId: string }) =>
  medicines.find(({ id }) => id === medicineId)!

/** One row's dose, scheduled or not. */
export type RowDose =
  { scheduled: true; dose: DoseOccurrence } | { scheduled: false; dose: UnscheduledDose }

const at = (row: RowDose) => (row.scheduled ? row.dose.dueAt : row.dose.takenAt)
const inOrder = (doses: DoseOccurrence[], others: UnscheduledDose[] = []): RowDose[] =>
  [
    ...doses.map((dose) => ({ scheduled: true as const, dose })),
    ...others.map((dose) => ({ scheduled: false as const, dose })),
  ].sort((a, b) => at(a).localeCompare(at(b)))

const friday = scheduleToday(schedules, new Date(FRIDAY_NOW), records)
const withStatus = (...statuses: DoseOccurrence['status'][]) =>
  friday.doses.filter(({ status }) => statuses.includes(status))

/** Today at 14:05. */
export const fridayRows = {
  upNext: friday.upNext!,
  toLog: inOrder(withStatus('Due now', 'Not logged')),
  later: inOrder(withStatus('Upcoming')),
  logged: inOrder(withStatus('Taken', 'Skipped'), [unscheduled(1, FRIDAY, '11:15')]),
}

const thursdayDoses = scheduleHistoryDay(schedules, THURSDAY, new Date(FRIDAY_NOW), thursdayRecords)
/** History for Thursday 14 June. */
export const thursdayRows = {
  rows: inOrder(thursdayDoses, [unscheduled(2, THURSDAY, '16:20')]),
  scheduled: thursdayDoses.length,
  logged: thursdayRecords.length,
}

/** Saves under way: Cetirizine saving, Iron might not have saved, Metformin's change saving. */
export const saves: Record<string, PendingDose> = {
  [cetirizine.id]: { id: cetirizine.id, outcome: 'Taken' },
  [iron.id]: {
    id: iron.id,
    outcome: 'Taken',
    unconfirmed: true,
  },
  [metformin.id]: { id: metformin.id, outcome: 'Taken' },
}
