'use client'

import { useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { medicineForDose } from '@/features/medicines/dose-strength'
import type { Medicine } from '@/features/medicines/contract'
import { istanbulDate, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { SkippedForm } from './skipped-form'
import { ClearDoseConfirm } from './clear-dose-confirm'
import { DoseTrigger } from './dose-trigger'
import { DoseDrawer } from './dose-drawer'
import { OutcomeChoice } from './outcome-choice'
import { showDoseReceipt } from './dose-save-feedback'
import { DoseStatusLine } from './dose-status-line'
import { DoseReviewAlert, RecordedDoseReview } from './taken-review'
import { useTakenAmount } from './use-taken-amount'
import { RecordedElsewhere } from './recorded-outcome'
import { useDoseDrawerDraft } from './use-dose-drawer-draft'
import { useDoseOutcomeMutation } from './use-dose-outcome-mutation'
import { useSchedulingClock } from './scheduling-clock'
import {
  SnoozeButton,
  SnoozeFeedback,
  SnoozeResultLine,
  snoozeNeedsReview,
} from '@/features/snoozes/dose-snooze'
import { useSnooze } from '@/features/snoozes/use-snooze'
import { useReminderLinkOpen } from './reminder-link-provider'
import { deferredComponent } from '@/lib/deferred-component'

// The Taken form and its form libraries stay off the screen's first load (#660).
const takenForm = deferredComponent(() => import('./taken-form').then((module) => module.TakenForm))
const TakenForm = takenForm.Deferred

type Outcome = DoseOutcomeRecord['outcome']
export type DoseDrawerOpener = { open: (outcome: Outcome) => void }
export type LogDoseEntry = {
  trigger: RefObject<HTMLButtonElement | null>
  triggerId: string
  onClose: () => void
}

export function DoseActions({
  dose,
  medicine: currentMedicine,
  onRecorded,
  appearance = 'button',
  opener,
  todayDate,
  describedBy,
  logFrom,
}: {
  dose: DoseOccurrence
  medicine: Medicine
  onRecorded?: (record: DoseOutcomeRecord) => void
  appearance?: 'row' | 'button'
  opener?: Ref<DoseDrawerOpener>
  todayDate?: string
  describedBy?: string
  /**
   * Log a dose's entry after choosing a scheduled dose (#593): no trigger of its own, Taken only.
   * The caller writes the Taken drawer draft first, so the drawer opens on the Taken form.
   */
  logFrom?: LogDoseEntry
}) {
  const medicine = medicineForDose(
    currentMedicine,
    dose.status === 'Taken' || dose.status === 'Skipped' ? dose.record : {},
  )
  const clock = useSchedulingClock()
  // Unsaved drawer details survive navigation for the session (#127).
  const draft = useDoseDrawerDraft(dose.id)
  const [editor, setEditor] = useState<Outcome | null>(draft.initial?.editor ?? null)
  const [correcting, setCorrecting] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(draft.initial !== undefined)
  const rowTrigger = useRef<HTMLButtonElement>(null)
  const clearTrigger = useRef<HTMLButtonElement>(null)
  // Where focus goes once the drawer is done: Log a dose's button, else this dose's own trigger.
  const homeTrigger = logFrom?.trigger ?? rowTrigger
  const skippable = !logFrom
  const returnFocus = useRef<HTMLElement | null>(logFrom?.trigger.current ?? null)
  const title = useRef<HTMLHeadingElement>(null)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const takenAtRow = useRef<HTMLButtonElement>(null)
  const focusTakenAtOnOpen = useRef(false)
  const [openedWithoutOutcome, setOpenedWithoutOutcome] = useState(!!draft.initial?.editor)
  takenForm.usePreload()
  const {
    submit,
    refresh,
    saving,
    error,
    needsReview,
    problem,
    attempt,
    amountRetry,
    clearFeedback,
    cancelCorrection,
    reviewCurrent,
    pinCorrection,
  } = useDoseOutcomeMutation({
    dose,
    medicine,
    drawerOpen,
    today: () => istanbulDate(clock.now()),
    onRecorded(record, superseded) {
      onRecorded?.(record)
      showDoseReceipt(
        {
          label: medicine.label,
          unit: medicine.unit,
          previous: dose.status,
          previousTakenAt: dose.status === 'Taken' ? dose.record.takenAt : undefined,
          record,
          today: istanbulDate(clock.now()),
        },
        superseded,
      )
    },
    onFinished() {
      draft.discard()
      setCorrecting(false)
      setClearing(false)
      amount.reset()
      pinCorrection(null)
      setEditor(null)
      setDrawerOpen(false)
      setOpenedWithoutOutcome(false)
      // Up next's button now shows the following dose, so the close must not return to it.
      returnFocus.current = homeTrigger.current
      requestAnimationFrame(() => returnFocus.current?.focus())
      logFrom?.onClose()
    },
  })

  const amount = useTakenAmount({
    unit: medicine.unit,
    saving,
    needsReview,
    problem,
    retry: amountRetry,
    onPin: pinCorrection,
    onCancel: cancelCorrection,
    onSave: (command, savedAmount, value) =>
      submit(command, { savedAmount, values: value, now: clock.now().toISOString() }),
  })

  function edit(outcome: Outcome | null) {
    setEditor(outcome)
    clearFeedback()
  }

  const snooze = useSnooze(dose, medicine.label)
  const snoozeResult = dose.snooze
  const snoozeSaving = snooze.attempt?.pending ?? false
  const recorded = dose.status === 'Taken' || dose.status === 'Skipped'
  const outcomeBlocked = (outcome: Outcome) =>
    saving ||
    snoozeSaving ||
    snoozeNeedsReview(snooze.attempt?.reason) ||
    needsReview ||
    (recorded && !openedWithoutOutcome && (!correcting || dose.status === outcome))

  function choose(outcome: Outcome) {
    edit(outcome)
    if (recorded) return
    setOpenedWithoutOutcome(true)
    draft.write(outcome)
  }

  function closeEditor(open: boolean) {
    if (open) return
    draft.discard()
    edit(null)
    setOpenedWithoutOutcome(false)
    setDrawerOpen(false)
    if (correcting) {
      setCorrecting(false)
      pinCorrection(null)
    }
  }

  // Reopening an unconfirmed attempt shows its details with Retry.
  const unconfirmed = problem?.kind === 'uncertain' && attempt !== null && !needsReview
  function openDrawer() {
    returnFocus.current = rowTrigger.current
    focusTakenAtOnOpen.current = false
    clearFeedback()
    setDrawerOpen(true)
    setClearing(attempt?.outcome === 'Cleared')
    if (dose.status === 'Taken' && amountRetry) amount.restore(dose, amountRetry)
    if (!recorded && unconfirmed && attempt && attempt.outcome !== 'Cleared')
      choose(attempt.outcome)
  }
  // A Reminder link for this dose opens its drawer like a row tap (#367).
  useReminderLinkOpen(dose.id, openDrawer)

  useImperativeHandle(opener, () => ({
    open(outcome: Outcome) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      // Taken on Up next starts at its form's first control (#108 Open rule).
      focusTakenAtOnOpen.current = outcome === 'Taken'
      clearFeedback()
      setDrawerOpen(true)
      choose(outcome)
    },
  }))

  // An unconfirmed attempt's problem belongs to its own outcome's form only.
  const attemptMatches = (outcome: Outcome) =>
    problem?.kind !== 'uncertain' || !attempt || attempt.outcome === outcome
  const verb = recorded ? 'Review' : 'Record'
  // A dose from another day names that day: 'Record dose for Melatonin scheduled at 22:30 on Thu 5 Nov'.
  const reference = todayDate ?? istanbulDate(clock.now())
  const dueDate = istanbulDate(new Date(dose.dueAt))
  const dueDay = dueDate === reference ? '' : ` on ${formatShortDay(dueDate, reference)}`
  const triggerLabel = `${verb} dose for ${medicine.label} scheduled at ${formatTime(dose.dueAt)}${dueDay}`
  const canSnooze =
    !recorded &&
    !snoozeResult &&
    (!snooze.attempt?.reason || snooze.attempt.reason === 'notificationsOff') &&
    (snoozeSaving ||
      snooze.attempt?.uncertain ||
      (clock.now().getTime() >= Date.parse(dose.dueAt) &&
        clock.now().getTime() <= Date.parse(dose.dueAt) + 80 * 60_000))
  const reviewAlert = needsReview && drawerOpen && (
    <DoseReviewAlert error={error} onReview={reviewCurrent} />
  )
  // Once answered, only a saved answer being changed keeps the question.
  const asking = !clearing && (correcting || (!recorded && editor === null))
  const other: Outcome = editor === 'Taken' ? 'Skipped' : 'Taken'
  const amountFooter = dose.status === 'Taken' && !correcting && amount.footer
  const actions =
    !clearing &&
    (amountFooter ||
      (editor !== null ? (
        <>
          <div ref={setActionsSlot} className="contents" />
          {!recorded && skippable && (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              disabled={outcomeBlocked(other)}
              onClick={() => choose(other)}
            >
              {other === 'Taken' ? 'I took it instead' : 'I skipped it instead'}
            </Button>
          )}
        </>
      ) : (
        asking && (
          <>
            {(canSnooze || snooze.attempt?.reason) && <SnoozeFeedback state={snooze} />}
            <Button type="button" size="drawer" className="w-full" disabled>
              Choose what happened
            </Button>
            {canSnooze && (
              <SnoozeButton
                state={snooze}
                context={`${medicine.label} scheduled at ${formatTime(dose.dueAt)}${dueDay}`}
              />
            )}
          </>
        )
      )))

  return (
    <div className={appearance === 'row' ? 'contents' : undefined}>
      {!logFrom && (
        <DoseTrigger
          appearance={appearance}
          triggerRef={rowTrigger}
          id={`dose-actions-${dose.id}`}
          describedBy={describedBy}
          label={triggerLabel}
          verb={verb}
          open={drawerOpen}
          onOpen={openDrawer}
        />
      )}
      {!drawerOpen && error && !unconfirmed && editor === null && !correcting && (
        <DoseReviewAlert
          className="relative z-10 mt-1 basis-full [overflow-wrap:anywhere]"
          error={error}
          onReview={needsReview ? () => void reviewCurrent() : undefined}
        />
      )}
      <DoseDrawer
        open={drawerOpen}
        saving={saving || snoozeSaving}
        triggerId={logFrom?.triggerId ?? `dose-actions-${dose.id}`}
        type={medicine.unit}
        title={medicine.label}
        description={[medicine.strength, medicine.unit].filter(Boolean).join(' · ')}
        titleRef={title}
        footer={
          actions && (
            <>
              {reviewAlert}
              {actions}
            </>
          )
        }
        initialFocus={() => (focusTakenAtOnOpen.current ? takenAtRow.current : null)}
        finalFocus={returnFocus}
        onClose={() => {
          // Doses due together replace Up next's buttons while a drawer opened from one is up.
          if (!returnFocus.current?.isConnected) returnFocus.current = homeTrigger.current
          draft.discard()
          setDrawerOpen(false)
          setClearing(false)
          setEditor(null)
          setCorrecting(false)
          amount.reset()
          pinCorrection(null)
          setOpenedWithoutOutcome(false)
          logFrom?.onClose()
        }}
      >
        <div className="flex flex-col gap-1.5">
          <DoseStatusLine
            dose={dose}
            today={reference}
            savingOutcome={saving ? (attempt?.outcome ?? 'Taken') : null}
            unconfirmed={problem?.kind === 'uncertain'}
          />
          {!recorded && snoozeResult && <SnoozeResultLine snooze={snoozeResult} />}
        </div>
        {!actions && reviewAlert}
        {openedWithoutOutcome && recorded && editor !== null && <RecordedElsewhere dose={dose} />}
        {recorded && !clearing && (!correcting || needsReview) && (
          <RecordedDoseReview
            dose={dose}
            medicine={medicine}
            today={reference}
            saving={saving}
            reviewRequired={needsReview}
            amount={amount}
            onSwitch={(pin) => {
              amount.reset()
              pinCorrection(pin)
              setCorrecting(true)
            }}
          />
        )}
        {recorded &&
          !correcting &&
          !clearing &&
          !amount.changed &&
          !amount.timeOpen &&
          !needsReview && (
            <Button
              ref={clearTrigger}
              type="button"
              variant="ghost"
              className="w-full text-destructive"
              disabled={saving || unconfirmed}
              onClick={() => {
                amount.reset()
                pinCorrection({ outcome: dose.status, revision: dose.record.revision ?? 0 })
                setClearing(true)
              }}
            >
              Clear dose
            </Button>
          )}
        {clearing && !needsReview && (
          <ClearDoseConfirm
            saving={saving}
            problem={problem}
            onClear={() => void submit({ outcome: 'Cleared' })}
            onCancel={() => {
              setClearing(false)
              if (unconfirmed) setDrawerOpen(false)
              else {
                cancelCorrection()
                requestAnimationFrame(() => clearTrigger.current?.focus())
              }
            }}
          />
        )}
        {asking && (
          <OutcomeChoice
            doseId={dose.id}
            value={editor}
            disabled={outcomeBlocked}
            onChoose={(outcome) => {
              // The question goes away with the answer, so focus can't stay on it.
              if (!recorded) title.current?.focus()
              choose(outcome)
            }}
          />
        )}
        {!clearing && (!recorded || correcting || editor === 'Taken') && (
          <TakenForm
            dose={dose}
            medicine={medicine}
            takenAtRef={takenAtRow}
            open={editor === 'Taken'}
            saving={saving}
            reviewRequired={needsReview}
            actionsSlot={actionsSlot}
            problem={editor === 'Taken' && attemptMatches('Taken') ? problem : null}
            restore={attempt?.outcome === 'Taken' ? attempt.form : undefined}
            // An unconfirmed attempt's own values win over any draft.
            draftKey={correcting || attempt?.outcome === 'Taken' ? null : draft.takenKey}
            onOpen={closeEditor}
            onSubmit={(details, form) => submit({ outcome: 'Taken', ...details }, form)}
          />
        )}
        {!clearing && skippable && (!recorded || correcting || editor === 'Skipped') && (
          <SkippedForm
            medicine={medicine}
            open={editor === 'Skipped'}
            saving={saving}
            reviewRequired={needsReview}
            actionsSlot={actionsSlot}
            problem={editor === 'Skipped' && attemptMatches('Skipped') ? problem : null}
            onSubmit={() => void submit({ outcome: 'Skipped' })}
            refresh={refresh}
          />
        )}
      </DoseDrawer>
    </div>
  )
}
