import type { Medicine } from '@/features/medicines/contract'
import type { DailySchedule, DoseOccurrence, DoseRecord } from '@/features/schedules/contract'
import { scheduleToday } from '@/features/schedules/occurrences'
import type { QueryFixtures } from '../fixture-query'
import { ironSchedule, magnesium, NOW, routine } from '../lab-fixtures'

const zinc: Medicine = {
  ...magnesium,
  id: 'a1111111-1111-4111-8111-111111111111',
  label: 'Zinc',
  strength: null,
}
const cetirizine: Medicine = {
  ...zinc,
  id: 'a2222222-2222-4222-8222-222222222222',
  label: 'Cetirizine',
  strength: '10 mg',
}
const omega3: Medicine = {
  ...zinc,
  id: 'a3333333-3333-4333-8333-333333333333',
  label: 'Omega 3',
  unit: 'capsule',
}

/** Each taken once a day at 09:55, so all three are due together. */
const dueTogether: DailySchedule[] = [zinc, cetirizine, omega3].map((medicine) => ({
  ...ironSchedule,
  id: `${medicine.id.slice(0, 24)}0000000000b1`,
  medicineId: medicine.id,
  startDate: '2026-11-09',
  times: [{ time: '09:55', quantity: 1 }],
}))

const schedules = [...routine.snapshot.schedules, ...dueTogether]
const medicines = [...routine.medicines, zinc, cetirizine, omega3]

/** Saved as taken at 10:00. */
const taken = ({ id }: DailySchedule): DoseRecord => ({
  outcome: 'Taken',
  scheduleId: id,
  dueAt: '2026-11-09T06:55:00.000Z',
  takenAt: NOW,
  quantity: 1,
  revision: 1,
})

function day(saved: DoseRecord[]) {
  const records = [...routine.snapshot.records, ...saved]
  const doses = scheduleToday(schedules, new Date(NOW), records).doses
  return {
    fixtures: {
      ...routine,
      medicines,
      snapshot: { ...routine.snapshot, schedules, records },
    } satisfies QueryFixtures,
    doses,
    /** The 09:55 doses, saved ones included. */
    group: doses.filter((dose) => dueTogether.some(({ id }) => id === dose.scheduleId)),
  }
}

export type UpNextDay = ReturnType<typeof day>

/** Zinc, Cetirizine and Omega 3 due at 09:55, none logged. */
export const threeDue = day([])
/** Zinc and Omega 3 saved; Cetirizine didn't. */
export const oneLeft = day([taken(dueTogether[0]!), taken(dueTogether[2]!)])

export const isDue = (dose: DoseOccurrence) =>
  dose.status === 'Due now' || dose.status === 'Not logged'

export const medicineOf = (dose: DoseOccurrence) =>
  medicines.find(({ id }) => id === dose.medicineId)!
