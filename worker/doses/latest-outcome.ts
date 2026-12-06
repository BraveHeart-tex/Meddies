import { sql, type SQLWrapper } from 'drizzle-orm'

// The cleared marker is internal to the immutable ledger. It must win over originals,
// while only Taken/Skipped count as a recorded outcome for retention and reminders.
export function latestOutcome(ownerId: SQLWrapper, scheduleId: SQLWrapper, dueAt: SQLWrapper) {
  return sql`COALESCE(
    (SELECT outcome FROM dose_corrections c WHERE c.owner_id=${ownerId}
      AND c.schedule_id=${scheduleId} AND c.due_at=${dueAt} ORDER BY revision DESC LIMIT 1),
    (SELECT outcome FROM dose_records r WHERE r.owner_id=${ownerId}
      AND r.schedule_id=${scheduleId} AND r.due_at=${dueAt}),
    (SELECT outcome FROM skipped_dose_records r WHERE r.owner_id=${ownerId}
      AND r.schedule_id=${scheduleId} AND r.due_at=${dueAt}), '')`
}
