import { ApplicationError } from '../../lib/application-error'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A Taken/Skipped save's per-attempt ID; a re-log after Clear dose requires it. */
export type SaveAttempt = { actionId?: string }

export function parseSaveAttempt(value: unknown): SaveAttempt {
  const { actionId } = value as Record<string, unknown>
  if (actionId == null) return {}
  if (typeof actionId !== 'string' || !uuid.test(actionId))
    throw new ApplicationError('validation', 400)
  return { actionId: actionId.toLowerCase() }
}
