import { hashKey, type QueryClient } from '@tanstack/react-query'
import { discardDoseDrawerDraft } from './dose-drawer-draft'
import { toast } from '@/components/ui/toast'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { confirmSessionEnd } from '@/lib/session-check'
import { sessionSaves, type OutstandingSave } from '@/lib/session-saves'
import { saveMessages } from '@/lib/save-messages'
import { parseDoseOutcomeRecord, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { registerClearAttempts } from './cleared-dose-cache'
import { parseClearedDoseRecord } from './clear-dose-contract'
import { applyClearedDose } from './clear-dose-publication'
import { doseSaveAttempt, doseRequestBody, matchesClearDoseReceipt } from './dose-save-attempt'
import { clearedConfirmation } from './dose-confirmation'
import { reconciledConfirmation } from './dose-confirmation'
import { recheckDoseSaves } from './dose-save-checks'
import { matchesDoseReceipt, type DoseAttempt } from './dose-receipt'
import {
  applyRecord,
  currentRecord,
  readFreshSnapshot,
  readFreshHistoryDay,
  cachedRecords,
  historyDate,
  historyRecords,
  isHistoryKey,
  sameDose,
  scheduleKeys,
  type ScheduleSnapshot,
} from './queries'

import {
  isUnconfirmed,
  type DoseSave,
  type DoseSaveRequest,
  type RecordCheck,
  type PendingDose,
} from './dose-save-state'
export { isUnconfirmed } from './dose-save-state'
export type {
  AttemptForm,
  DoseCommand,
  DoseSave,
  DoseSaveRequest,
  PinnedCorrection,
  RecordCheck,
  PendingDose,
  SaveProblem,
} from './dose-save-state'

export const doseSaveKey = (dose: Pick<DoseOccurrence, 'scheduleId' | 'dueAt'>) =>
  `${dose.scheduleId}|${dose.dueAt}`

const snapshotHash = hashKey(scheduleKeys.snapshot())

class DoseSaves {
  private entries = new Map<string, DoseSave>()
  private presentations = new Map<string, NonNullable<DoseSaveRequest['onRecorded']>>()
  private observers = new Map<string, number>()
  /** Bumps when a result ends the drawer's work (confirmed or conflict), so an observer closes. */
  private finished = new Map<string, number>()
  private openDrawers = new Set<string>()
  private listeners = new Set<() => void>()
  private version = 0
  private active = true
  private stop: () => void

  constructor(private client: QueryClient) {
    registerClearAttempts(client, () => this.entries.values())
    // Any Today or History date read, the screen's own, the recheck below or a server-streamed
    // hydration ('added' or 'setState'), can establish receipt. Reconciling writes to the cache and adds
    // Toasts, so it runs after the cache has finished announcing the read.
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      const read =
        event.type === 'added' ||
        (event.type === 'updated' &&
          (event.action.type === 'success' || event.action.type === 'setState'))
      if (!read) return
      const { queryHash, queryKey, state } = event.query
      if (state.data === undefined) return
      const records =
        queryHash === snapshotHash
          ? (state.data as ScheduleSnapshot).records
          : isHistoryKey(queryKey)
            ? historyRecords(state.data as DoseOccurrence[])
            : null
      if (records) queueMicrotask(() => this.reconcile(records))
    })
    const recheck = () => {
      if (document.visibilityState === 'visible') recheckDoseSaves(client, this.entries.values())
    }
    // Today server-renders; only the browser store listens for focus and reconnect.
    if (typeof window === 'undefined') {
      this.stop = unsubscribe
      return
    }
    window.addEventListener('focus', recheck)
    window.addEventListener('visibilitychange', recheck)
    window.addEventListener('online', recheck)
    this.stop = () => {
      unsubscribe()
      window.removeEventListener('focus', recheck)
      window.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('online', recheck)
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  snapshot = () => this.version
  private emit() {
    this.version++
    this.listeners.forEach((listener) => listener())
  }

  /** Sets an entry, dropping it once nothing is left to show or retry. */
  private set(key: string, save: DoseSave | undefined) {
    if (!this.active) return
    if (!save || (!save.attempt && !save.pending && !save.error && !save.needsReview))
      this.entries.delete(key)
    else this.entries.set(key, save)
    this.emit()
  }
  private update(key: string, patch: Partial<DoseSave>) {
    const save = this.entries.get(key)
    if (save) this.set(key, { ...save, ...patch })
  }
  get(key: string): Readonly<DoseSave> | undefined {
    return this.entries.get(key)
  }
  /** Every occurrence key with a save. */
  keys = () => [...this.entries.keys()]
  present(key: string, callback: NonNullable<DoseSaveRequest['onRecorded']>) {
    this.presentations.set(key, callback)
  }
  completion(key: string) {
    return this.finished.get(key) ?? 0
  }
  clearFeedback(key: string) {
    this.update(key, { error: '', problem: null, needsReview: false })
  }
  clearError(key: string) {
    this.update(key, { error: '', problem: null })
  }
  dismissReview(key: string) {
    this.update(key, { needsReview: false })
  }
  reviewCurrent(key: string) {
    this.set(key, undefined)
  }

  /** Checks the dose's own date, even after Today rolls over or its screen unmounts. */
  async checkRecorded(dose: DoseOccurrence, today: () => string): Promise<RecordCheck> {
    try {
      const date = historyDate(dose.dueAt)
      const records =
        date === today()
          ? (await readFreshSnapshot(this.client)).records
          : historyRecords(await readFreshHistoryDay(this.client, date))
      if (!this.active) return 'unknown'
      const record = records.find((item) => sameDose(item, dose))
      return record ? { record } : 'missing'
    } catch {
      return 'unknown'
    }
  }

  private publish(doseId: string, record: DoseOutcomeRecord) {
    discardDoseDrawerDraft(this.client, doseId)
    // applyRecord publishes synchronously; background refresh never delays confirmation.
    void applyRecord(this.client, record).catch(() => {})
  }

  /** Ends the attempt so the next save starts a new one. */
  discard(key: string) {
    this.update(key, { attempt: null, correction: null, form: undefined })
  }
  /** A mounted row or drawer; results with none mounted reach the user as a Toast. */
  observe(key: string) {
    this.observers.set(key, (this.observers.get(key) ?? 0) + 1)
    return () => {
      this.observers.set(key, (this.observers.get(key) ?? 1) - 1)
    }
  }
  /** An open drawer keeps Retry while the current outcome changes (#126). */
  openDrawer(key: string) {
    this.openDrawers.add(key)
    return () => {
      this.openDrawers.delete(key)
      // A record found while the drawer was open is applied once it closes.
      this.reconcile(cachedRecords(this.client))
    }
  }
  private finish(key: string) {
    this.finished.set(key, (this.finished.get(key) ?? 0) + 1)
    this.emit()
  }

  /** F6: what an unconfirmed attempt tried to save, for its drawer's retry. */
  retryDetails(key: string) {
    const save = this.entries.get(key)
    if (!isUnconfirmed(save) || !save?.attempt) return null
    const { outcome, takenAt, quantity } = save.attempt.payload
    return outcome === 'Taken'
      ? { outcome, takenAt: String(takenAt), quantity: Number(quantity) }
      : { outcome }
  }

  /** Saves whose result the user could not see after signing out. */
  outstanding(): OutstandingSave[] {
    return [...this.entries.values()].flatMap((save) =>
      save.attempt && (save.pending || save.problem?.kind === 'uncertain')
        ? [
            {
              kind: 'dose' as const,
              label: `${save.medicine.label} ${formatTime(save.attempt.payload.dueAt)}`,
            },
          ]
        : [],
    )
  }

  /** Pending and unconfirmed badges by occurrence key. */
  pendingDose(key: string): PendingDose | undefined {
    const save = this.entries.get(key)
    if (!save?.attempt) return undefined
    const { id, payload } = save.attempt
    if (save.pending) return { id, outcome: payload.outcome }
    if (isUnconfirmed(save)) return { id, outcome: payload.outcome, unconfirmed: true }
  }

  async submit(key: string, request: DoseSaveRequest) {
    const previous = this.entries.get(key)
    if (!this.active || previous?.pending || previous?.needsReview) return
    const { dose, command, correction } = request
    const { outcome } = command
    const sent = doseSaveAttempt(request, previous?.attempt)
    this.set(key, {
      doseId: dose.id,
      medicineId: dose.medicineId,
      attempt: sent,
      correction,
      form: request.form,
      medicine: request.medicine,
      today: request.today,
      pending: true,
      clearing: outcome === 'Cleared',
      clearingDose: outcome === 'Cleared' ? dose : undefined,
      problem: null,
      error: '',
      needsReview: false,
    })
    const settle = (patch: Partial<DoseSave>) => {
      this.update(key, { pending: false, ...patch })
      this.notifyAway(key, dose)
    }
    const confirm = (record: DoseOutcomeRecord) => {
      this.publish(dose.id, record)
      // A receipt completes only the attempt whose response/check it belongs to.
      if (this.entries.get(key)?.attempt?.id === sent.id) {
        this.set(key, undefined)
        this.finish(key)
      } else this.update(key, { pending: false })
      const present =
        request.receiptOwner === 'request'
          ? request.onRecorded
          : (this.presentations.get(key) ?? request.onRecorded)
      present?.(
        record,
        (currentRecord(this.client, record)?.revision ?? 0) > (record.revision ?? 0),
      )
    }
    try {
      const response = await fetch('/api/schedules', {
        method: sent.method,
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify(doseRequestBody(sent)),
      })
      if (!this.active) return
      if ([400, 403, 413, 415].includes(response.status)) {
        settle({
          problem: { kind: 'rejected' },
          error:
            outcome === 'Taken'
              ? `${saveMessages.notSaved} ${saveMessages.takenTimeInPast}`
              : outcome === 'Cleared'
                ? saveMessages.notSaved
                : saveMessages.cannotSkip,
        })
      } else if (response.status === 401) {
        // Stays pending through the check. If the session is not over, the 401 says nothing about
        // the write, so it continues as an unconfirmed save; if it is, this store has ended.
        await confirmSessionEnd()
        if (!this.active) return
        throw new Error('uncertain')
      } else if (response.status === 409) {
        this.update(key, { clearingDose: undefined })
        await this.checkRecorded(dose, request.today)
        if (!this.active) return
        // A saved Taken dose's review change keeps the drawer open, read-only, until she checks (#519).
        const inReview = request.form?.savedAmount !== undefined
        settle({
          attempt: null,
          correction: null,
          form: undefined,
          error: inReview
            ? saveMessages.doseChanged
            : correction
              ? "This dose changed somewhere else, so your change didn't save. Check what's saved now before changing it again."
              : "This dose is already logged. Check what's saved.",
          needsReview: true,
        })
        if (!inReview) this.finish(key)
      } else if (response.ok) {
        const body = await response.json()
        if (!this.active) return
        if (outcome === 'Cleared') {
          const record = parseClearedDoseRecord(body.record)
          if (!matchesClearDoseReceipt(record, sent)) throw new Error('acknowledgment')
          discardDoseDrawerDraft(this.client, dose.id)
          void applyClearedDose(this.client, record).catch(() => {})
          this.set(key, undefined)
          this.finish(key)
          toast.add({
            title: clearedConfirmation(request.medicine.label, record.dueAt, request.today()),
          })
          return
        }
        const record = parseDoseOutcomeRecord(body.record)
        if (!matchesDoseReceipt(record, sent)) throw new Error('acknowledgment')
        confirm(record)
      } else {
        throw new Error('uncertain')
      }
    } catch {
      if (!this.active) return
      const check = navigator.onLine ? await this.checkRecorded(dose, request.today) : 'unknown'
      if (!this.active) return
      const found = typeof check === 'object' ? check.record : null
      if (outcome === 'Cleared') {
        settle({
          problem: { kind: 'uncertain', checked: false },
          error: saveMessages.mightNotHaveSaved,
        })
      } else if (found && matchesDoseReceipt(found, sent)) {
        confirm(found)
      } else if (found && (!correction || (found.revision ?? 0) !== correction.revision)) {
        // Current outcome is known; receipt of this attempt is still unknown. Keep its details.
        settle({
          problem: { kind: 'uncertain', checked: false },
          error: saveMessages.doseChanged,
          needsReview: true,
        })
      } else {
        settle({
          problem: { kind: 'uncertain', checked: check === 'missing' },
          error: `${saveMessages.mightNotHaveSaved} Check your connection and try again with the same details.`,
        })
      }
    }
  }

  /** A result that arrives with no drawer watching reaches the user wherever they are. */
  private notifyAway(key: string, dose: DoseOccurrence) {
    const save = this.entries.get(key)
    if (!save || this.observers.get(key)) return
    const head = `${save.medicine.label} ${formatTime(dose.dueAt)} ·`
    const date = historyDate(dose.dueAt)
    const today = save.today()
    // Today shows only doses due today; History shows every dose on its History date.
    const open = date === today ? 'Open Today' : `Open History for ${formatShortDay(date, today)}`
    toast.add({
      title: isUnconfirmed(save)
        ? `${head} might not have saved. ${open} to try again`
        : save.needsReview
          ? `${head} not saved. ${open} to check what's saved`
          : `${head} not saved. ${open} to try again`,
      type: 'warning',
      timeout: 0,
    })
  }

  /**
   * A record matching an unconfirmed attempt confirms it once, with "already saved" wording.
   * A different current outcome leaves a closed row explicit review instead of a lasting
   * "Might not have saved"; an open drawer keeps offering Retry (#126).
   */
  private reconcile(records: DoseOutcomeRecord[]) {
    if (!this.active) return
    for (const [key, save] of this.entries) {
      if (!isUnconfirmed(save) || !save.attempt) continue
      const attempt = save.attempt.payload
      if (attempt.outcome === 'Cleared') continue
      const found = records.find((record) => sameDose(record, attempt))
      if (!found) continue
      if (!matchesDoseReceipt(found, save.attempt)) {
        const changed = !save.correction || (found.revision ?? 0) !== save.correction.revision
        if (changed && !this.openDrawers.has(key))
          this.update(key, {
            problem: { kind: 'uncertain', checked: false },
            error: saveMessages.doseChanged,
            needsReview: true,
          })
        continue
      }
      this.publish(save.doseId, found)
      this.set(key, undefined)
      this.finish(key)
      toast.add({
        title: reconciledConfirmation({ ...save.medicine, record: found, today: save.today() }),
        type: found.outcome === 'Taken' ? 'success' : 'skipped',
      })
    }
  }

  end() {
    this.active = false
    this.stop()
    this.entries.clear()
    this.presentations.clear()
    this.version++
    this.listeners.forEach((listener) => listener())
    this.listeners.clear()
  }
}

const stores = new WeakMap<QueryClient, DoseSaves>()

/** The session's dose saves; they end with the session's other saves (#122). */
export function doseSaves(client: QueryClient) {
  let store = stores.get(client)
  if (!store) {
    const session = sessionSaves(client)
    const created = new DoseSaves(client)
    stores.set(client, created)
    if (session.active) {
      session.onEnd(() => created.end())
      session.addOutstanding(() => created.outstanding())
      created.subscribe(() => session.emit())
    } else created.end()
    store = created
  }
  return store
}
