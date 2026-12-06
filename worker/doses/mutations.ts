// Dose writes and replay reconciliation stay together in this module.
// - Read an exact retry before current-time and occurrence checks, so a replay keeps its
//   original confirmation instant across midnight.
// - Original Taken/Skipped rows are immutable and keep the saving attempt's action ID. Once a dose
//   has revisions, a save under that ID replays the original receipt; any other save is a re-log
//   after Clear dose (corrections.ts), which needs its own action ID.
// - Races are arbitrated by the database, not preflight reads: migration 0004's
//   cross-outcome triggers, 0005's unique occurrence/revision and owner/action keys, and
//   one conditional compare-and-append per correction. Migration 0008 retains those
//   constraints and rejects new outcomes on replaced doses at insertion time.
// - Taken saves and time-setting corrections follow the Taken time window (isTakenTimeAllowed);
//   a correction that keeps the expected saved time is accepted outside it.
import { and, eq, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { isWritableQuantity } from '../../src/lib/quantity-policy'
import { ApplicationError } from '../../src/lib/application-error'
import { isTakenTimeAllowed } from '../../src/features/schedules/contract'
import type {
  TakenDoseInput,
  SkippedDoseInput,
  DoseRecord,
  SkippedDoseRecord,
} from '../../src/features/schedules/contract'
import { doseRecords, skippedDoseRecords } from '../schema'
import { getOccurrence, validOccurrence } from './occurrence'
import { latestCorrection, logClearedDose } from './corrections'
import { takenColumns } from './queries'

export async function recordTaken(
  db: DrizzleD1Database,
  ownerId: string,
  record: TakenDoseInput,
  now: Date,
): Promise<DoseRecord> {
  const occurrence = and(
    eq(doseRecords.ownerId, ownerId),
    eq(doseRecords.scheduleId, record.scheduleId),
    eq(doseRecords.dueAt, record.dueAt),
  )
  const readTaken = () => db.select(takenColumns).from(doseRecords).where(occurrence).get()
  const latest = await latestCorrection(db, ownerId, record)
  if (latest && !(await isOriginalAttempt(db, ownerId, record))) {
    const saved = await logClearedDose(db, ownerId, record, latest, now)
    if (saved.outcome !== 'Taken') throw new ApplicationError('conflict', 409)
    return saved
  }
  const readSkipped = () =>
    db
      .select()
      .from(skippedDoseRecords)
      .where(
        and(
          eq(skippedDoseRecords.ownerId, ownerId),
          eq(skippedDoseRecords.scheduleId, record.scheduleId),
          eq(skippedDoseRecords.dueAt, record.dueAt),
        ),
      )
      .get()
  let saved = await readTaken()
  if (!saved) {
    if (await readSkipped()) throw new ApplicationError('conflict', 409)
    const schedule = await getOccurrence(db, ownerId, record.scheduleId, record.dueAt)
    if (
      !schedule ||
      !validOccurrence(schedule, record, now) ||
      !isTakenTimeAllowed(record.takenAt, record.dueAt, now) ||
      !isWritableQuantity(record.quantity, schedule.unit)
    )
      throw new ApplicationError('validation', 400)

    // Cross-outcome and Schedule version triggers RAISE(IGNORE) when a competing write wins.
    // Re-read below reconciles that race and identical concurrent Taken retries.
    await db.run(sql`
      INSERT INTO dose_records(owner_id,schedule_id,due_at,taken_at,quantity,outcome,action_id)
      SELECT ${ownerId},${record.scheduleId},${record.dueAt},${record.takenAt},${record.quantity},'Taken',
        ${record.actionId ?? null}
      WHERE EXISTS(SELECT 1 FROM user_medications WHERE owner_id=${ownerId}
        AND id=${schedule.medicineId} AND unit=${schedule.unit})
      ON CONFLICT(owner_id,schedule_id,due_at) DO NOTHING
    `)
    saved = await readTaken()
  }
  if (!saved || saved.takenAt !== record.takenAt || saved.quantity !== record.quantity)
    throw new ApplicationError('conflict', 409)
  return {
    ...saved,
    strengthRevisionId: saved.strengthRevisionId!,
    medicineLabel: saved.medicineLabel!,
    unit: saved.unit!,
  }
}

export async function recordSkipped(
  db: DrizzleD1Database,
  ownerId: string,
  record: SkippedDoseInput,
  now: Date,
): Promise<SkippedDoseRecord> {
  const where = and(
    eq(skippedDoseRecords.ownerId, ownerId),
    eq(skippedDoseRecords.scheduleId, record.scheduleId),
    eq(skippedDoseRecords.dueAt, record.dueAt),
  )
  const readSkipped = () => db.select().from(skippedDoseRecords).where(where).get()
  const latest = await latestCorrection(db, ownerId, record)
  if (latest && !(await isOriginalAttempt(db, ownerId, record))) {
    const saved = await logClearedDose(db, ownerId, record, latest, now)
    if (saved.outcome !== 'Skipped') throw new ApplicationError('conflict', 409)
    return saved
  }
  const readTaken = () =>
    db
      .select()
      .from(doseRecords)
      .where(
        and(
          eq(doseRecords.ownerId, ownerId),
          eq(doseRecords.scheduleId, record.scheduleId),
          eq(doseRecords.dueAt, record.dueAt),
        ),
      )
      .get()
  let saved = await readSkipped()
  if (!saved) {
    if (await readTaken()) throw new ApplicationError('conflict', 409)
    const schedule = await getOccurrence(db, ownerId, record.scheduleId, record.dueAt)
    if (!validOccurrence(schedule, record, now)) throw new ApplicationError('validation', 400)

    // Cross-outcome and Schedule version triggers RAISE(IGNORE) when a competing write wins.
    // Re-read below distinguishes an identical retry from the opposite outcome.
    await db
      .insert(skippedDoseRecords)
      .values({ ...record, ownerId, recordedAt: now.toISOString(), outcome: 'Skipped' })
      .onConflictDoNothing({
        target: [
          skippedDoseRecords.ownerId,
          skippedDoseRecords.scheduleId,
          skippedDoseRecords.dueAt,
        ],
      })
    saved = await readSkipped()
  }
  if (!saved) throw new ApplicationError('conflict', 409)
  return {
    strengthRevisionId: saved.strengthRevisionId!,
    strength: saved.strength,
    medicineLabel: saved.medicineLabel!,
    unit: saved.unit!,
    scheduleId: saved.scheduleId,
    dueAt: saved.dueAt,
    recordedAt: saved.recordedAt,
    outcome: 'Skipped' as const,
  }
}

// Whether this save is a retry of the attempt that recorded the original outcome. The original
// path below then returns that receipt, or a conflict when the details differ.
async function isOriginalAttempt(
  db: DrizzleD1Database,
  ownerId: string,
  record: TakenDoseInput | SkippedDoseInput,
) {
  if (!record.actionId) return false
  const rows = await db.all(sql`
    SELECT 1 FROM dose_records WHERE owner_id=${ownerId} AND schedule_id=${record.scheduleId}
      AND due_at=${record.dueAt} AND action_id=${record.actionId}
    UNION ALL
    SELECT 1 FROM skipped_dose_records WHERE owner_id=${ownerId} AND schedule_id=${record.scheduleId}
      AND due_at=${record.dueAt} AND action_id=${record.actionId}
  `)
  return rows.length > 0
}
