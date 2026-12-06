import { ApplicationError } from '../../lib/application-error'
import {
  isInstant,
  parseOccurrenceKey,
  type DoseOccurrenceKey,
  type DoseOutcomeRecord,
} from './contract'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A revision's outcome: Taken, Skipped or the internal cleared marker reads omit. */
export type RevisionOutcome = DoseOutcomeRecord['outcome'] | 'Cleared'

export type ClearDoseInput = DoseOccurrenceKey & {
  actionId: string
  expectedRevision: number
  expectedOutcome: DoseOutcomeRecord['outcome']
}
export type ClearedDoseRecord = DoseOccurrenceKey & {
  actionId: string
  revision: number
  clearedAt: string
}

export function parseClearDose(value: unknown): ClearDoseInput {
  const key = parseOccurrenceKey(value)
  const input = value as Record<string, unknown>
  if (
    Object.keys(input).some(
      (key) =>
        !['scheduleId', 'dueAt', 'actionId', 'expectedRevision', 'expectedOutcome'].includes(key),
    ) ||
    typeof input.actionId !== 'string' ||
    !uuid.test(input.actionId) ||
    !Number.isSafeInteger(input.expectedRevision) ||
    (input.expectedRevision as number) < 0 ||
    (input.expectedOutcome !== 'Taken' && input.expectedOutcome !== 'Skipped')
  )
    throw new ApplicationError('validation', 400)
  return {
    ...key,
    actionId: input.actionId.toLowerCase(),
    expectedRevision: input.expectedRevision as number,
    expectedOutcome: input.expectedOutcome,
  }
}

export function parseClearedDoseRecord(value: unknown): ClearedDoseRecord {
  const key = parseOccurrenceKey(value)
  const input = value as Record<string, unknown>
  if (
    typeof input.actionId !== 'string' ||
    !uuid.test(input.actionId) ||
    !Number.isSafeInteger(input.revision) ||
    (input.revision as number) < 1 ||
    !isInstant(input.clearedAt)
  )
    throw new ApplicationError('validation', 400)
  return {
    ...key,
    actionId: input.actionId,
    revision: input.revision as number,
    clearedAt: input.clearedAt,
  }
}
