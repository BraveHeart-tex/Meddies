// Scheduled dose revisions: compare-and-append atomically checks outcome/revision and keeps
// immutable action receipts. Clear has no intake details; stock triggers apply the difference.
import { and, desc, eq, sql } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'
import { isWritableQuantity } from '../../src/lib/quantity-policy'
import { ApplicationError } from '../../src/lib/application-error'
import {
  isTakenTimeAllowed,
  type DoseCorrectionInput,
  type DoseOutcomeRecord,
  type DoseOccurrenceKey,
  type TakenDoseInput,
  type SkippedDoseInput,
} from '../../src/features/schedules/contract'
import type {
  ClearDoseInput,
  ClearedDoseRecord,
} from '../../src/features/schedules/clear-dose-contract'
import { doseCorrections, doseRecords } from '../schema'
import { getOccurrence, validOccurrence } from './occurrence'

type RevisionInput =
  | DoseCorrectionInput
  | (ClearDoseInput & { outcome: 'Cleared' })
  | (DoseOccurrenceKey & {
      actionId: string
      expectedRevision: number
      expectedOutcome: 'Cleared'
    } & ({ outcome: 'Taken'; takenAt: string; quantity: number } | { outcome: 'Skipped' }))

export async function latestCorrection(
  db: DrizzleD1Database,
  ownerId: string,
  key: DoseOccurrenceKey,
) {
  return db
    .select()
    .from(doseCorrections)
    .where(
      and(
        eq(doseCorrections.ownerId, ownerId),
        eq(doseCorrections.scheduleId, key.scheduleId),
        eq(doseCorrections.dueAt, key.dueAt),
      ),
    )
    .orderBy(desc(doseCorrections.revision))
    .get()
}

// Ordinary saves following a clear append once. Their existing payload identity reconciles
// concurrent submissions and retries; later explicit corrections still require expectations.
export async function logClearedDose(
  db: DrizzleD1Database,
  ownerId: string,
  record: TakenDoseInput | SkippedDoseInput,
  latest: NonNullable<Awaited<ReturnType<typeof latestCorrection>>>,
  now: Date,
) {
  const matches = (row: typeof latest) =>
    row.expectedOutcome === 'Cleared' &&
    ('takenAt' in record
      ? row.outcome === 'Taken' &&
        row.takenAt === record.takenAt &&
        row.quantity === record.quantity
      : row.outcome === 'Skipped')
  if (latest.outcome !== 'Cleared') {
    if (matches(latest)) return correctionRecord(latest)
    throw new ApplicationError('conflict', 409)
  }
  const details =
    'takenAt' in record
      ? { ...record, outcome: 'Taken' as const }
      : { ...record, outcome: 'Skipped' as const }
  const input: RevisionInput = {
    ...details,
    actionId: crypto.randomUUID(),
    expectedRevision: latest.revision,
    expectedOutcome: 'Cleared',
  }
  try {
    return correctionRecord(await appendRevision(db, ownerId, input, now))
  } catch (error) {
    if (!(error instanceof ApplicationError) || error.code !== 'conflict') throw error
    const winner = await latestCorrection(db, ownerId, record)
    if (winner && winner.revision === latest.revision + 1 && matches(winner))
      return correctionRecord(winner)
    throw error
  }
}

export async function correctDoseOutcome(
  db: DrizzleD1Database,
  ownerId: string,
  correction: DoseCorrectionInput,
  now: Date,
): Promise<DoseOutcomeRecord> {
  return correctionRecord(await appendRevision(db, ownerId, correction, now))
}

export async function clearDose(
  db: DrizzleD1Database,
  ownerId: string,
  clear: ClearDoseInput,
  now: Date,
): Promise<ClearedDoseRecord> {
  const row = await appendRevision(db, ownerId, { ...clear, outcome: 'Cleared' }, now)
  return {
    scheduleId: row.scheduleId,
    dueAt: row.dueAt,
    actionId: row.actionId,
    revision: row.revision,
    clearedAt: row.recordedAt,
  }
}

async function appendRevision(
  db: DrizzleD1Database,
  ownerId: string,
  correction: RevisionInput,
  now: Date,
) {
  // Replay precedes current-time validation and retains the original revision.
  const prior = await readCorrection(db, ownerId, correction.actionId)
  if (prior) {
    if (!sameCorrection(prior, correction)) throw new ApplicationError('conflict', 409)
    return prior
  }
  const schedule = await getOccurrence(db, ownerId, correction.scheduleId, correction.dueAt)
  if (
    !schedule ||
    !validOccurrence(schedule, correction, now) ||
    (correction.expectedOutcome === 'Cleared' &&
      schedule.replacedAt !== null &&
      correction.dueAt > schedule.replacedAt) ||
    (correction.outcome === 'Taken' &&
      (!isWritableQuantity(correction.quantity, schedule.unit) ||
        (!isTakenTimeAllowed(correction.takenAt, correction.dueAt, now) &&
          correction.takenAt !== (await expectedTakenAt(db, ownerId, correction)))))
  )
    throw new ApplicationError('validation', 400)
  const takenAt = correction.outcome === 'Taken' ? correction.takenAt : null
  const quantity = correction.outcome === 'Taken' ? correction.quantity : null
  // Atomic compare-and-append: the same statement checks the current outcome,
  // expected revision and immutable original. Unique revision/action keys arbitrate
  // competing corrections. Never replace these checks with application reads.
  const result = await db.run(sql`
    INSERT INTO dose_corrections (
      owner_id, schedule_id, due_at, revision, action_id,
      expected_outcome, outcome, taken_at, quantity, recorded_at
    )
    SELECT ${ownerId}, ${correction.scheduleId}, ${correction.dueAt},
      ${correction.expectedRevision + 1}, ${correction.actionId},
      ${correction.expectedOutcome}, ${correction.outcome},
      ${takenAt}, ${quantity}, ${now.toISOString()}
    WHERE EXISTS (SELECT 1 FROM user_medications WHERE owner_id=${ownerId}
      AND id=${schedule.medicineId} AND unit=${schedule.unit})
    AND (${correction.expectedOutcome} <> 'Cleared' OR NOT EXISTS (
      SELECT 1 FROM daily_schedules WHERE owner_id=${ownerId} AND based_on_id=${correction.scheduleId}
        AND confirmed_at < ${correction.dueAt}))
    AND COALESCE(
      (SELECT outcome FROM dose_corrections
       WHERE owner_id = ${ownerId} AND schedule_id = ${correction.scheduleId}
         AND due_at = ${correction.dueAt}
       ORDER BY revision DESC LIMIT 1),
      (SELECT outcome FROM (
         SELECT outcome FROM dose_records
         WHERE owner_id = ${ownerId} AND schedule_id = ${correction.scheduleId}
           AND due_at = ${correction.dueAt}
         UNION ALL
         SELECT outcome FROM skipped_dose_records
         WHERE owner_id = ${ownerId} AND schedule_id = ${correction.scheduleId}
           AND due_at = ${correction.dueAt}
       ) LIMIT 1),
      ''
    ) = ${correction.expectedOutcome}
    AND COALESCE(
      (SELECT MAX(revision) FROM dose_corrections
       WHERE owner_id = ${ownerId} AND schedule_id = ${correction.scheduleId}
         AND due_at = ${correction.dueAt}),
      0
    ) = ${correction.expectedRevision}
    AND EXISTS (
      SELECT 1 FROM dose_records
      WHERE owner_id = ${ownerId} AND schedule_id = ${correction.scheduleId}
        AND due_at = ${correction.dueAt}
      UNION ALL
      SELECT 1 FROM skipped_dose_records
      WHERE owner_id = ${ownerId} AND schedule_id = ${correction.scheduleId}
        AND due_at = ${correction.dueAt}
    )
    ON CONFLICT DO NOTHING
  `)
  if (!result.meta.changes) {
    // A zero-change insert may be an identical concurrent action; reconcile it here.
    const replay = await readCorrection(db, ownerId, correction.actionId)
    if (replay && sameCorrection(replay, correction)) return replay
    throw new ApplicationError('conflict', 409)
  }
  const saved = await readCorrection(db, ownerId, correction.actionId)
  return saved!
}

// The Taken time a correction expects to replace. Keeping it skips the Taken time window, which an
// earlier save may predate; a stale expectation still fails the compare-and-append below.
async function expectedTakenAt(
  db: DrizzleD1Database,
  ownerId: string,
  correction: RevisionInput,
): Promise<string | null> {
  if (correction.expectedOutcome !== 'Taken') return null
  const row = correction.expectedRevision
    ? await db
        .select({ takenAt: doseCorrections.takenAt })
        .from(doseCorrections)
        .where(
          and(
            eq(doseCorrections.ownerId, ownerId),
            eq(doseCorrections.scheduleId, correction.scheduleId),
            eq(doseCorrections.dueAt, correction.dueAt),
            eq(doseCorrections.revision, correction.expectedRevision),
          ),
        )
        .get()
    : await db
        .select({ takenAt: doseRecords.takenAt })
        .from(doseRecords)
        .where(
          and(
            eq(doseRecords.ownerId, ownerId),
            eq(doseRecords.scheduleId, correction.scheduleId),
            eq(doseRecords.dueAt, correction.dueAt),
          ),
        )
        .get()
  return row?.takenAt ?? null
}

async function readCorrection(db: DrizzleD1Database, ownerId: string, actionId: string) {
  return db
    .select()
    .from(doseCorrections)
    .where(and(eq(doseCorrections.ownerId, ownerId), eq(doseCorrections.actionId, actionId)))
    .get()
}

function sameCorrection(
  row: NonNullable<Awaited<ReturnType<typeof readCorrection>>>,
  correction: RevisionInput,
) {
  return (
    row.revision === correction.expectedRevision + 1 &&
    row.scheduleId === correction.scheduleId &&
    row.dueAt === correction.dueAt &&
    row.expectedOutcome === correction.expectedOutcome &&
    row.outcome === correction.outcome &&
    row.takenAt === (correction.outcome === 'Taken' ? correction.takenAt : null) &&
    row.quantity === (correction.outcome === 'Taken' ? correction.quantity : null)
  )
}

function correctionRecord(
  row: NonNullable<Awaited<ReturnType<typeof readCorrection>>>,
): DoseOutcomeRecord {
  if (row.outcome === 'Cleared') throw new ApplicationError('conflict', 409)
  const key = {
    strengthRevisionId: row.strengthRevisionId!,
    strength: row.strength,
    medicineLabel: row.medicineLabel!,
    unit: row.unit!,
    scheduleId: row.scheduleId,
    dueAt: row.dueAt,
    revision: row.revision,
    actionId: row.actionId,
  }
  // Migration 0005's details CHECK guarantees Taken details are non-null.
  return row.outcome === 'Taken'
    ? { ...key, outcome: 'Taken', takenAt: row.takenAt!, quantity: row.quantity! }
    : { ...key, outcome: 'Skipped', recordedAt: row.recordedAt }
}
