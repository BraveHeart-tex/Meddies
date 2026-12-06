// Confirmed Clear dose receipts outlive query garbage collection for this session. Only a
// higher dose revision can pass them; missing outcomes in reads never establish a receipt.
import type { QueryClient } from '@tanstack/react-query'
import { sessionSaves } from '@/lib/session-saves'
import type { ClearedDoseRecord } from './clear-dose-contract'
import type { DoseSave } from './dose-save-state'
import { istanbulDate, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { unresolvedStatus } from './occurrences'
import type { ScheduleSnapshot } from './queries'

const attempts = new WeakMap<QueryClient, () => Iterable<DoseSave>>()

/** The save store supplies recoverable rows without duplicating its attempt state. */
export function registerClearAttempts(client: QueryClient, source: () => Iterable<DoseSave>) {
  attempts.set(client, source)
  sessionSaves(client).onEnd(() => attempts.delete(client))
}

const receipts = new WeakMap<QueryClient, Map<string, ClearedDoseRecord>>()
const key = (dose: { scheduleId: string; dueAt: string }) => `${dose.scheduleId}|${dose.dueAt}`

export function rememberClearedDose(client: QueryClient, record: ClearedDoseRecord) {
  let records = receipts.get(client)
  if (!records) {
    records = new Map()
    receipts.set(client, records)
    sessionSaves(client).onEnd(() => receipts.delete(client))
  }
  const previous = records.get(key(record))
  if (!previous || record.revision > previous.revision) records.set(key(record), record)
}

export function wasCleared(client: QueryClient, record: DoseOutcomeRecord) {
  const cleared = receipts.get(client)?.get(key(record))
  return !!cleared && cleared.revision >= (record.revision ?? 0)
}

export function withoutClearedRecords(client: QueryClient, snapshot: ScheduleSnapshot) {
  return { ...snapshot, records: snapshot.records.filter((record) => !wasCleared(client, record)) }
}

/** Reuse the projection's due-time rule for a cleared row, including replaced-only doses. */
export function unresolvedDose(
  dose: DoseOccurrence,
  now: string,
  snapshot?: ScheduleSnapshot,
): DoseOccurrence | null {
  const schedule = snapshot?.schedules.find((item) => item.id === dose.scheduleId)
  if (schedule?.replacedAt && dose.dueAt > schedule.replacedAt) return null
  const { record: _record, ...base } = dose as DoseOccurrence & { record?: DoseOutcomeRecord }
  return { ...base, status: unresolvedStatus(dose.dueAt, Date.parse(now)) }
}

/** A stale recorded row cannot resurrect a cleared row or a replaced dose already removed. */
export function withoutClearedHistory(
  client: QueryClient,
  date: string,
  incoming: DoseOccurrence[],
  current: DoseOccurrence[] | undefined,
) {
  const doses = [...incoming]
  for (const save of attempts.get(client)?.() ?? []) {
    const dose = save.clearingDose
    if (
      dose &&
      istanbulDate(new Date(dose.dueAt)) === date &&
      save.attempt &&
      (save.pending || save.problem?.kind === 'uncertain') &&
      !doses.some((item) => key(item) === key(dose))
    )
      doses.push(dose)
  }
  doses.sort(
    (left, right) => left.dueAt.localeCompare(right.dueAt) || left.id.localeCompare(right.id),
  )
  return doses.flatMap((dose) => {
    if (!('record' in dose) || !wasCleared(client, dose.record)) return [dose]
    const previous = current?.find((item) => key(item) === key(dose))
    return previous ? [previous] : []
  })
}
