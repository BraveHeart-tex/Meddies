// Schedule persistence: immutable, owner-scoped Schedule versions.
// - One initial version per medicine and one successor per version (migration 0008), so
//   compare-and-append on `basedOnId` is atomic and a replaced version rejects further edits.
// - Requests replay by version `id`: the same request returns its written amounts,
//   even after a Type Detail correction. A different request conflicts.
// - Edits take no start date. Clock to Interval requires `anchorDate`; an Interval edit
//   without one keeps the Anchor date and must keep the Anchor time. `endDate` (the Last
//   day) is always sent, null for none, and must be today or later in Istanbul and on or
//   after the new start or Anchor date.
// - A stop sends only `id` and `basedOnId`. It keeps the recurrence, sets no Last day and
//   stamps `stoppedAt` (null while running; its Istanbul date is the stop day). Stopped
//   versions generate no occurrences, and stopping a stopped or Ended schedule is rejected.
//   A restart is a normal edit and never restores doses from the stopped period.
// - Pause appends the same routine, start and Last day with `pausedAt` at the Edit time.
//   Paused versions expect no doses; they reject changes and pauses but allow Stop.
// - Reads mark an archive's stop version (0014, edit_request operation `archive`) with
//   `archiveStop: true`, so a restored Medicine reads "No schedule" (#328).
// - Resume requires a paused, non-Ended version and keeps its routine and Last day.
//   Resume keeps its start date; Interval requires a new Anchor date/time, today or later.
import { record as unscheduledDose, unscheduledDosesQuery } from './doses/unscheduled'
import { isWritableQuantity } from '../src/lib/quantity-policy'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import {
  istanbulDate,
  type DailySchedule,
  type ScheduleResponses,
  type parseSchedule,
  type ScheduleEditInput,
  type ScheduleStopInput,
  type ScheduleResumeInput,
} from '../src/features/schedules/contract'
import { ApplicationError } from '../src/lib/application-error'
import { dailySchedules, userMedications } from './schema'
import { doseOutcome, doseOutcomesQuery, doseSnoozesQuery } from './doses/queries'

const scheduleColumns = {
  id: dailySchedules.id,
  medicineId: dailySchedules.medicineId,
  startDate: dailySchedules.startDate,
  times: dailySchedules.times,
  confirmedAt: dailySchedules.confirmedAt,
  weekdays: dailySchedules.weekdays,
  endDate: dailySchedules.endDate,
  intervalHours: dailySchedules.intervalHours,
  basedOnId: dailySchedules.basedOnId,
  stoppedAt: dailySchedules.stoppedAt,
  pausedAt: dailySchedules.pausedAt,
  anchorDate: dailySchedules.anchorDate,
  replacedAt: sql<string | null>`(SELECT confirmed_at FROM daily_schedules successor
    WHERE successor.owner_id = daily_schedules.owner_id AND successor.based_on_id = daily_schedules.id)`.as(
    'replacedAt',
  ),
}

const scheduleReceiptColumns = {
  ...scheduleColumns,
  times: sql<
    DailySchedule['times']
  >`COALESCE(${dailySchedules.originalTimes}, ${dailySchedules.times})`.mapWith(
    dailySchedules.times,
  ),
}

function schedulesQuery(db: DrizzleD1Database, ownerId: string) {
  return db
    .select({
      ...scheduleColumns,
      archiveStop: sql<
        number | null
      >`json_extract(${dailySchedules.editRequest}, '$.operation') = 'archive'`,
    })
    .from(dailySchedules)
    .where(eq(dailySchedules.ownerId, ownerId))
    .orderBy(asc(dailySchedules.id))
}

// One D1 batch, so Today's read is one round trip (#647).
export async function listOutcomeSnapshot(db: DrizzleD1Database, ownerId: string, date: string) {
  const [records, schedules, unscheduledDoses, snoozes] = await db.batch([
    doseOutcomesQuery(db, ownerId, date),
    schedulesQuery(db, ownerId),
    unscheduledDosesQuery(db, ownerId, date),
    doseSnoozesQuery(db, ownerId, date),
  ])
  return {
    records: records.map(doseOutcome),
    schedules: schedules.map(({ archiveStop, ...row }): DailySchedule =>
      archiveStop ? { ...row, archiveStop: true } : row,
    ),
    unscheduledDoses: unscheduledDoses.map(unscheduledDose),
    snoozes,
  }
}

export async function saveSchedule(
  db: DrizzleD1Database,
  ownerId: string,
  schedule: ReturnType<typeof parseSchedule>,
  clock: () => Date,
): Promise<ScheduleResponses['save']> {
  const owner = eq(dailySchedules.ownerId, ownerId)
  const existing = await db
    .select(scheduleReceiptColumns)
    .from(dailySchedules)
    .where(and(owner, eq(dailySchedules.id, schedule.id)))
    .get()
  const matches = (saved: typeof existing) =>
    saved &&
    saved.medicineId === schedule.medicineId &&
    saved.startDate === schedule.startDate &&
    JSON.stringify(saved.weekdays) === JSON.stringify(schedule.weekdays) &&
    saved.endDate === schedule.endDate &&
    saved.intervalHours === schedule.intervalHours &&
    JSON.stringify(saved.times) === JSON.stringify(schedule.times)
  // An identical retry remains valid after the initial start date has passed.
  if (existing) {
    if (!matches(existing)) throw new ApplicationError('conflict', 409)
    return { schedules: [existing] }
  }
  const medicine = await db
    .select({ unit: userMedications.unit })
    .from(userMedications)
    .where(and(eq(userMedications.ownerId, ownerId), eq(userMedications.id, schedule.medicineId)))
    .get()
  if (!medicine || schedule.times.some((slot) => !isWritableQuantity(slot.quantity, medicine.unit)))
    throw new ApplicationError('validation', 400)
  const now = clock()
  if (
    schedule.startDate < istanbulDate(now) ||
    (schedule.endDate !== null && schedule.endDate < istanbulDate(now))
  )
    throw new ApplicationError('validation', 400)
  // A first use races Detail correction: persist only under the unit whose shared
  // quantity policy we validated. The insert and permanent usage trigger are atomic.
  await refuseArchived(
    db.run(sql`INSERT INTO daily_schedules
    (owner_id,id,medicine_id,start_date,times,confirmed_at,weekdays,end_date,interval_hours)
    SELECT ${ownerId},${schedule.id},${schedule.medicineId},${schedule.startDate},
      ${JSON.stringify(schedule.times)},${now.toISOString()},${JSON.stringify(schedule.weekdays)},${schedule.endDate},${schedule.intervalHours}
    WHERE EXISTS(SELECT 1 FROM user_medications WHERE owner_id=${ownerId} AND id=${schedule.medicineId} AND unit=${medicine.unit})
    ON CONFLICT DO NOTHING`),
  )
  const saved = await db
    .select(scheduleReceiptColumns)
    .from(dailySchedules)
    .where(and(owner, eq(dailySchedules.id, schedule.id)))
    .get()
  if (!saved || !matches(saved)) throw new ApplicationError('conflict', 409)
  return { schedules: [saved] }
}

// The unique predecessor key makes compare-and-append atomic. No existing version
// or dose is mutated; the successor's confirmation time bounds the earlier version.
export async function editSchedule(
  db: DrizzleD1Database,
  ownerId: string,
  edit: ScheduleEditInput | ScheduleStopInput | ScheduleResumeInput,
  clock: () => Date,
  action?: 'pause' | 'resume',
): Promise<ScheduleResponses['edit']> {
  const resuming = action === 'resume'
  const pausing = action === 'pause'
  const stopping = !('times' in edit) && !pausing && !resuming
  const request = JSON.stringify(action ? { ...edit, operation: action } : edit)
  const readSaved = () =>
    db
      .select({ ...scheduleReceiptColumns, editRequest: dailySchedules.editRequest })
      .from(dailySchedules)
      .where(and(eq(dailySchedules.ownerId, ownerId), eq(dailySchedules.id, edit.id)))
      .get()
  const replay = await readSaved()
  if (replay) {
    if (replay.editRequest !== request) throw new ApplicationError('conflict', 409)
    const { editRequest: _, ...saved } = replay
    return { schedules: [saved] }
  }
  const parent = await db
    .select({
      ...scheduleColumns,
      unit: userMedications.unit,
      timesAtRead: sql<string>`CAST(${dailySchedules.times} AS TEXT)`,
    })
    .from(dailySchedules)
    .innerJoin(
      userMedications,
      and(
        eq(userMedications.ownerId, dailySchedules.ownerId),
        eq(userMedications.id, dailySchedules.medicineId),
      ),
    )
    .where(and(eq(dailySchedules.ownerId, ownerId), eq(dailySchedules.id, edit.basedOnId)))
    .get()
  if (!parent) throw new ApplicationError('validation', 400)
  if (parent.replacedAt) throw new ApplicationError('conflict', 409)
  const now = clock()
  const today = istanbulDate(now)
  if (
    (stopping || pausing || resuming) &&
    (parent.stoppedAt || (parent.endDate && parent.endDate < today))
  )
    throw new ApplicationError('validation', 400)
  if (resuming && !parent.pausedAt) throw new ApplicationError('validation', 400)
  if (parent.pausedAt && !stopping && !resuming) throw new ApplicationError('validation', 400)
  const resume = edit as ScheduleResumeInput
  if (
    resuming &&
    (parent.intervalHours != null
      ? !resume.anchorDate || !resume.anchorTime
      : resume.anchorDate !== undefined)
  )
    throw new ApplicationError('validation', 400)
  const change: ScheduleEditInput =
    'times' in edit
      ? edit
      : {
          ...edit,
          times:
            resuming && resume.anchorTime
              ? [{ ...parent.times[0], time: resume.anchorTime }]
              : parent.times,
          ...(resuming && resume.anchorDate ? { anchorDate: resume.anchorDate } : {}),
          weekdays: parent.weekdays,
          intervalHours: parent.intervalHours,
          endDate: pausing || resuming ? (parent.endDate ?? null) : null,
        }
  const interval = change.intervalHours != null
  if (
    change.times.some((slot) => !isWritableQuantity(slot.quantity, parent.unit)) ||
    (change.anchorDate !== undefined && change.anchorDate < today) ||
    (interval && parent.intervalHours == null && !change.anchorDate) ||
    (interval &&
      parent.intervalHours != null &&
      !change.anchorDate &&
      change.times[0].time !== parent.times[0].time)
  )
    throw new ApplicationError('validation', 400)
  const startDate =
    stopping || pausing || resuming
      ? parent.startDate
      : interval
        ? (change.anchorDate ?? parent.anchorDate ?? parent.startDate)
        : today
  const anchorDate = interval ? (change.anchorDate ?? parent.anchorDate ?? parent.startDate) : null
  if (
    change.endDate !== null &&
    (change.endDate < today ||
      change.endDate < startDate ||
      (anchorDate !== null && change.endDate < anchorDate))
  )
    throw new ApplicationError('validation', 400)
  await refuseArchived(
    db.run(sql`
    INSERT INTO daily_schedules (owner_id, id, medicine_id, start_date, times, confirmed_at,
      weekdays, end_date, interval_hours, based_on_id, edit_request, stopped_at, paused_at, anchor_date)
    SELECT ${ownerId}, ${edit.id}, ${parent.medicineId}, ${startDate}, ${JSON.stringify(change.times)},
      ${now.toISOString()}, ${JSON.stringify(change.weekdays)}, ${change.endDate}, ${change.intervalHours ?? null}, ${edit.basedOnId}, ${request}, ${stopping ? now.toISOString() : null}, ${pausing ? now.toISOString() : null}, ${anchorDate}
    WHERE EXISTS(SELECT 1 FROM user_medications WHERE owner_id=${ownerId}
      AND id=${parent.medicineId} AND unit=${parent.unit})
      AND EXISTS (SELECT 1 FROM daily_schedules WHERE owner_id=${ownerId} AND id=${edit.basedOnId}
        AND times=${parent.timesAtRead})
      AND NOT EXISTS (SELECT 1 FROM daily_schedules WHERE owner_id = ${ownerId} AND based_on_id = ${edit.basedOnId})
    ON CONFLICT DO NOTHING
  `),
  )
  const saved = await readSaved()
  if (!saved || saved.editRequest !== request) throw new ApplicationError('conflict', 409)
  const { editRequest: _, ...version } = saved
  return { schedules: [version] }
}

// An archived Medicine expects no future doses (0014 guard); a write racing an archive
// is a stale-state conflict, never a partially archived Medicine.
async function refuseArchived(write: Promise<unknown>) {
  try {
    await write
  } catch (error) {
    if (/medicine_archived/.test(String(error instanceof Error ? (error.cause ?? error) : error)))
      throw new ApplicationError('conflict', 409)
    throw error
  }
}
