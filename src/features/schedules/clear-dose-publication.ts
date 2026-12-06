import type { QueryClient } from '@tanstack/react-query'
import { doseHistoryKeys } from '../dose-history/queries'
import { medicineKeys } from '../medicines/queries'
import type { DoseOccurrence } from './contract'
import type { ClearedDoseRecord } from './clear-dose-contract'
import { rememberClearedDose, unresolvedDose, withoutClearedRecords } from './cleared-dose-cache'
import { historyDate, sameDose, scheduleKeys, type ScheduleSnapshot } from './queries'

/** Receipt-only publication; a newer re-log always wins over an earlier clear receipt. */
export function applyClearedDose(client: QueryClient, record: ClearedDoseRecord) {
  rememberClearedDose(client, record)
  const snapshot = client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())
  // These authoritative removals bypass the read merge, which intentionally retains outcomes.
  if (snapshot)
    client
      .getQueryCache()
      .find({ queryKey: scheduleKeys.snapshot(), exact: true })
      ?.setState({ data: withoutClearedRecords(client, snapshot) })
  const historyKey = scheduleKeys.history(historyDate(record.dueAt))
  const current = client.getQueryData<DoseOccurrence[]>(historyKey)
  if (current)
    client
      .getQueryCache()
      .find({ queryKey: historyKey, exact: true })
      ?.setState({
        data: current.flatMap((dose) => {
          if (
            !sameDose(dose, record) ||
            ('record' in dose && (dose.record.revision ?? 0) > record.revision)
          )
            return [dose]
          const unresolved = unresolvedDose(dose, record.clearedAt, snapshot)
          return unresolved ? [unresolved] : []
        }),
      })
  // Invalidation cancels older in-flight reads. Stock and Dose history reread server totals.
  return Promise.all(
    [scheduleKeys.snapshot(), historyKey, medicineKeys.all, doseHistoryKeys.all].map((queryKey) =>
      client.invalidateQueries({ queryKey }),
    ),
  ).then(() => undefined)
}
