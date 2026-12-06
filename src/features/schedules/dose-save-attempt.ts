import type { ClearedDoseRecord } from './clear-dose-contract'
import type { DoseAttempt } from './dose-receipt'
import type { DoseSaveRequest } from './dose-save-state'

/** Pin one exact command, including Clear's expected outcome and revision, across retries. */
export function doseSaveAttempt(
  request: DoseSaveRequest,
  previous?: DoseAttempt | null,
): DoseAttempt {
  const { dose, command, correction } = request
  const { outcome, ...details } = command
  const fingerprint = JSON.stringify({ outcome, details, dose: dose.id, correction })
  if (previous?.fingerprint === fingerprint) return previous
  const id = crypto.randomUUID()
  return {
    id,
    fingerprint,
    method: outcome === 'Cleared' ? 'DELETE' : correction ? 'PATCH' : 'PUT',
    payload: {
      ...details,
      outcome,
      scheduleId: dose.scheduleId,
      dueAt: dose.dueAt,
      actionId: id,
      ...(correction
        ? { expectedRevision: correction.revision, expectedOutcome: correction.outcome }
        : {}),
    },
  }
}

export function doseRequestBody(attempt: DoseAttempt) {
  if (attempt.method !== 'DELETE') return attempt.payload
  const { outcome: _outcome, ...body } = attempt.payload
  return body
}

export function matchesClearDoseReceipt(record: ClearedDoseRecord, attempt: DoseAttempt) {
  return (
    record.actionId === attempt.id &&
    record.scheduleId === attempt.payload.scheduleId &&
    record.dueAt === attempt.payload.dueAt &&
    record.revision === Number(attempt.payload.expectedRevision) + 1
  )
}
