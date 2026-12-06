// Scheduled dose revisions: corrections, Clear dose and re-logs after a clear. Each one is a
// compare-and-append that atomically checks the latest outcome and revision and keeps an immutable
// receipt under its action ID. Clear has no intake details; stock triggers apply the difference.
// - A re-log is an ordinary Taken/Skipped save once the latest revision is cleared. It appends
//   under the save attempt's own action ID, so its retry replays and a late retry of an attempt
//   from before the clear cannot record the dose again (mutations.ts replays originals).
// - The Strength change floor still counts cleared and superseded Taken times: their revisions
//   keep the strength snapshot they were saved with (docs/product/medication-domain.md).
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
  RevisionOutcome,
} from '../../src/features/schedules/clear-dose-contract'
import { doseCorrections, doseRecords } from '../schema'
import { latestOutcome } from './latest-outcome'
import { getOccurrence, validOccurrence } from './occurrence'

type RevisionInput = DoseOccurrenceKey & {
  actionId: string
  expectedRevision: number
  expectedOutcome: RevisionOutcome
} & (
    | { outcome: 'Taken'; takenAt: string; quantity: number }
    | { outcome: 'Skipped' }
    | { outcome: 'Cleared' }
  )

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

// A re-log after Clear dose. Only the save attempt's action ID tells its retry from a new re-log,
// so a save without one is rejected; a reused ID replays its own revision or conflicts.
export async function logClearedDose(
  db: DrizzleD1Database,
  ownerId: string,
  record: TakenDoseInput | SkippedDoseInput,
  latest: NonNullable<Awaited<ReturnType<typeof latestCorrection>>>,
  now: Date,
): Promise<DoseOutcomeRecord> {
  if (!record.actionId) throw new ApplicationError('conflict', 409)
  const details =
    'takenAt' in record
      ? { outcome: 'Taken' as const, takenAt: record.takenAt, quantity: record.quantity }
      : { outcome: 'Skipped' as const }
  const relog = (expectedRevision: number): RevisionInput => ({
    scheduleId: record.scheduleId,
    dueAt: record.dueAt,
    actionId: record.actionId!,
    expectedRevision,
    expectedOutcome: 'Cleared',
    ...details,
  })
  // A retry replays its revision even after later ones; appendRevision only replays its own.
  const prior = await readRevision(db, ownerId, record.actionId)
  if (prior) {
    if (sameRevision(prior, relog(prior.revision - 1))) return correctionRecord(prior)
    throw new ApplicationError('conflict', 409)
  }
  if (latest.outcome !== 'Cleared') throw new ApplicationError('conflict', 409)
  return correctionRecord(await appendRevision(db, ownerId, relog(latest.revision), now))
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
  revision: RevisionInput,
  now: Date,
) {
  // Replay precedes current-time validation and retains the original revision.
  const prior = await readRevision(db, ownerId, revision.actionId)
  if (prior) {
    if (!sameRevision(prior, revision)) throw new ApplicationError('conflict', 409)
    return prior
  }
  const schedule = await getOccurrence(db, ownerId, revision.scheduleId, revision.dueAt)
  if (
    !schedule ||
    !validOccurrence(schedule, revision, now) ||
    (revision.expectedOutcome === 'Cleared' &&
      schedule.replacedAt !== null &&
      revision.dueAt > schedule.replacedAt) ||
    (revision.outcome === 'Taken' &&
      (!isWritableQuantity(revision.quantity, schedule.unit) ||
        (!isTakenTimeAllowed(revision.takenAt, revision.dueAt, now) &&
          revision.takenAt !== (await expectedTakenAt(db, ownerId, revision)))))
  )
    throw new ApplicationError('validation', 400)
  const takenAt = revision.outcome === 'Taken' ? revision.takenAt : null
  const quantity = revision.outcome === 'Taken' ? revision.quantity : null
  // Atomic compare-and-append: the same statement checks the current outcome,
  // expected revision and immutable original. Unique revision/action keys arbitrate
  // competing corrections. Never replace these checks with application reads.
  const result = await db.run(sql`
    INSERT INTO dose_corrections (
      owner_id, schedule_id, due_at, revision, action_id,
      expected_outcome, outcome, taken_at, quantity, recorded_at
    )
    SELECT ${ownerId}, ${revision.scheduleId}, ${revision.dueAt},
      ${revision.expectedRevision + 1}, ${revision.actionId},
      ${revision.expectedOutcome}, ${revision.outcome},
      ${takenAt}, ${quantity}, ${now.toISOString()}
    WHERE EXISTS (SELECT 1 FROM user_medications WHERE owner_id=${ownerId}
      AND id=${schedule.medicineId} AND unit=${schedule.unit})
    AND (${revision.expectedOutcome} <> 'Cleared' OR NOT EXISTS (
      SELECT 1 FROM daily_schedules WHERE owner_id=${ownerId} AND based_on_id=${revision.scheduleId}
        AND confirmed_at < ${revision.dueAt}))
    AND ${latestOutcome(sql`${ownerId}`, sql`${revision.scheduleId}`, sql`${revision.dueAt}`)}
      = ${revision.expectedOutcome}
    AND COALESCE(
      (SELECT MAX(revision) FROM dose_corrections
       WHERE owner_id = ${ownerId} AND schedule_id = ${revision.scheduleId}
         AND due_at = ${revision.dueAt}),
      0
    ) = ${revision.expectedRevision}
    AND EXISTS (
      SELECT 1 FROM dose_records
      WHERE owner_id = ${ownerId} AND schedule_id = ${revision.scheduleId}
        AND due_at = ${revision.dueAt}
      UNION ALL
      SELECT 1 FROM skipped_dose_records
      WHERE owner_id = ${ownerId} AND schedule_id = ${revision.scheduleId}
        AND due_at = ${revision.dueAt}
    )
    ON CONFLICT DO NOTHING
  `)
  if (!result.meta.changes) {
    // A zero-change insert may be an identical concurrent action; reconcile it here.
    const replay = await readRevision(db, ownerId, revision.actionId)
    if (replay && sameRevision(replay, revision)) return replay
    throw new ApplicationError('conflict', 409)
  }
  const saved = await readRevision(db, ownerId, revision.actionId)
  return saved!
}

// The Taken time a revision expects to replace. Keeping it skips the Taken time window, which an
// earlier save may predate; a stale expectation still fails the compare-and-append below.
async function expectedTakenAt(
  db: DrizzleD1Database,
  ownerId: string,
  revision: RevisionInput,
): Promise<string | null> {
  if (revision.expectedOutcome !== 'Taken') return null
  const row = revision.expectedRevision
    ? await db
        .select({ takenAt: doseCorrections.takenAt })
        .from(doseCorrections)
        .where(
          and(
            eq(doseCorrections.ownerId, ownerId),
            eq(doseCorrections.scheduleId, revision.scheduleId),
            eq(doseCorrections.dueAt, revision.dueAt),
            eq(doseCorrections.revision, revision.expectedRevision),
          ),
        )
        .get()
    : await db
        .select({ takenAt: doseRecords.takenAt })
        .from(doseRecords)
        .where(
          and(
            eq(doseRecords.ownerId, ownerId),
            eq(doseRecords.scheduleId, revision.scheduleId),
            eq(doseRecords.dueAt, revision.dueAt),
          ),
        )
        .get()
  return row?.takenAt ?? null
}

async function readRevision(db: DrizzleD1Database, ownerId: string, actionId: string) {
  return db
    .select()
    .from(doseCorrections)
    .where(and(eq(doseCorrections.ownerId, ownerId), eq(doseCorrections.actionId, actionId)))
    .get()
}

function sameRevision(
  row: NonNullable<Awaited<ReturnType<typeof readRevision>>>,
  revision: RevisionInput,
) {
  return (
    row.revision === revision.expectedRevision + 1 &&
    row.scheduleId === revision.scheduleId &&
    row.dueAt === revision.dueAt &&
    row.expectedOutcome === revision.expectedOutcome &&
    row.outcome === revision.outcome &&
    row.takenAt === (revision.outcome === 'Taken' ? revision.takenAt : null) &&
    row.quantity === (revision.outcome === 'Taken' ? revision.quantity : null)
  )
}

function correctionRecord(
  row: NonNullable<Awaited<ReturnType<typeof readRevision>>>,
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
