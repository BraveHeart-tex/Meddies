import type { Journey } from './fixtures'
import { addDays, insertScheduledMedicine } from './seed'

// What every screen-capture*.spec.ts shares: the opt-in output folder and the seeded journey.
export const out = process.env.MEDDIES_VISUAL_OUT
export const initialScheduleTime = '2035-06-15T09:00:00+03:00'
export const today = initialScheduleTime.slice(0, 10)
/** Seeded IDs, for paths such as `/medications?medicine=<medicineId>`. */
export const medicineId = '00000000-0000-4000-8000-0000000d0001'
const scheduleId = '00000000-0000-4000-8000-0000000d0002'

/** Signed in, with one medicine on a daily 08:00 schedule since yesterday. */
export const screenJourney: Journey = {
  auth: true,
  givenName: 'AlexandriaЖанайым',
  storage: true,
  initialScheduleTime,
  seed: ({ db, ownerId }) =>
    insertScheduledMedicine(db, ownerId, {
      label: 'Capture Fixture Medicine',
      startDate: addDays(today, -1),
      times: [{ time: '08:00', quantity: 1 }],
      medicineId,
      scheduleId,
    }),
}
