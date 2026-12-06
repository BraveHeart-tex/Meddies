import type { Medicine } from '@/features/medicines/contract'
import type { DailySchedule, DoseOutcomeRecord } from '@/features/schedules/contract'
import { scheduledInstant } from '@/features/schedules/occurrences'
import type { UnscheduledDose } from '@/features/unscheduled-doses/contract'
import type { Journey } from './fixtures'
import { insertSkippedRecord, insertTakenRecord } from './seed'

/** Friday 15 June at 14:05 in Istanbul. */
const FRIDAY = '2029-06-15'
const THURSDAY = '2029-06-14'
const FRIDAY_NOW = scheduledInstant(FRIDAY, '14:05')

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
  weekdays: [0, 1, 2, 3, 4, 5, 6],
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
/** Reference Thursday values retained from the retired approved card model (#704). */
export const historyCardJourney: Journey = {
  auth: true,
  storage: true,
  initialScheduleTime: FRIDAY_NOW,
  seed: async ({ db, ownerId }) => {
    for (const schedule of schedules) {
      const medicine = medicines.find(({ id }) => id === schedule.medicineId)!
      await db
        .prepare('INSERT INTO user_medications(owner_id,id,label,strength,unit) VALUES(?,?,?,?,?)')
        .bind(ownerId, medicine.id, medicine.label, medicine.strength, medicine.unit)
        .run()
      await db
        .prepare(
          'INSERT INTO daily_schedules(owner_id,id,medicine_id,start_date,times,confirmed_at) VALUES(?,?,?,?,?,?)',
        )
        .bind(
          ownerId,
          schedule.id,
          medicine.id,
          THURSDAY,
          JSON.stringify(schedule.times),
          schedule.confirmedAt,
        )
        .run()
    }
    for (const record of thursdayRecords) {
      if (record.outcome === 'Taken') await insertTakenRecord(db, ownerId, record)
      else await insertSkippedRecord(db, ownerId, record)
    }
    await db
      .prepare('INSERT INTO user_medications(owner_id,id,label,strength,unit) VALUES(?,?,?,?,?)')
      .bind(ownerId, ibuprofen.id, ibuprofen.label, ibuprofen.strength, ibuprofen.unit)
      .run()
    const dose = unscheduled(2, THURSDAY, '16:20')
    await db
      .prepare(
        'INSERT INTO unscheduled_doses(owner_id,id,revision,action_id,medicine_id,taken_at,quantity,removed,request) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      .bind(
        ownerId,
        dose.id,
        dose.revision,
        dose.actionId,
        dose.medicineId,
        dose.takenAt,
        dose.quantity,
        0,
        '{}',
      )
      .run()
  },
}
