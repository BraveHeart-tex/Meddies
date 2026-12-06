import type { QueryClient } from '@tanstack/react-query'
import { isUnconfirmed, type DoseSave } from './dose-save-state'
import { historyDate, historyDayQuery, scheduleSnapshotQuery } from './queries'

const activeChecks = new WeakMap<QueryClient, Map<Promise<unknown>, string[]>>()

/** Dose IDs whose focus or reconnect checks are still in flight. */
export function pendingDoseSaveChecks(client: QueryClient) {
  return new Set([...(activeChecks.get(client)?.values() ?? [])].flat())
}

/** Focus and reconnect read Today or the dose's History date, wherever the dose lives. */
export function recheckDoseSaves(client: QueryClient, saves: Iterable<DoseSave>) {
  const reads = new Map<string, { dueToday: boolean; doseIds: string[] }>()
  for (const save of saves) {
    if (!isUnconfirmed(save) || !save.attempt || save.attempt.payload.outcome === 'Cleared')
      continue
    const date = historyDate(save.attempt.payload.dueAt)
    const dueToday = date === save.today()
    const doseIds = reads.get(date)?.doseIds ?? []
    doseIds.push(save.doseId)
    reads.set(date, { dueToday, doseIds })
  }
  if (!reads.size) return
  let checks = activeChecks.get(client)
  if (!checks) {
    checks = new Map()
    activeChecks.set(client, checks)
  }
  const pending = checks
  // Each joins a read already in flight, such as the screen's own focus refresh.
  for (const [date, { dueToday, doseIds }] of reads) {
    const read = dueToday
      ? client.fetchQuery({ ...scheduleSnapshotQuery(), staleTime: 0 })
      : client.fetchQuery({ ...historyDayQuery(date), staleTime: 0 })
    pending.set(read, doseIds)
    const settle = () => pending.delete(read)
    void read.then(settle, settle)
  }
}
