'use client'

import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { medicineForDose } from '@/features/medicines/dose-strength'
import type { Medicine } from '@/features/medicines/contract'
import { istanbulDate, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { SkippedForm } from './skipped-form'
import { ReviewForm, TakenForm, takenForm } from './dose-forms'
import { ClearDoseButton, ClearDoseConfirm } from './clear-dose-confirm'
import { DoseTrigger } from './dose-trigger'
import { DoseDrawer, openDrawerHasFocus } from './dose-drawer'
import { OutcomeChoice } from './outcome-choice'
import { showDoseReceipt } from './dose-save-feedback'
import { DoseStatusLine } from './dose-status-line'
import { DoseReviewAlert } from './dose-review-alert'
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

type Outcome = DoseOutcomeRecord['outcome']
type TakenDose = Extract<DoseOccurrence, { status: 'Taken' }>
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
  // The saved Taken dose a review change started from, pinned at its first difference.
  const [reviewPin, setReviewPin] = useState<TakenDose | null>(null)
  const [clearing, setClearing] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(draft.initial !== undefined)
  const rowTrigger = useRef<HTMLButtonElement>(null)
  const clearTrigger = useRef<HTMLButtonElement>(null)
  const choiceRef = useRef<HTMLDivElement>(null)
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
  const takenFormLoaded = takenForm.useLoaded()
  const {
    submit,
    refresh,
    saving,
    error,
    needsReview,
    problem,
    attempt,
    clearFeedback,
    cancelCorrection,
    reviewCurrent,
    pinCorrection,
  } = useDoseOutcomeMutation({
    dose,
    medicine,
    drawerOpen,
    today: () => istanbulDate(clock.now()),
    now: () => clock.now(),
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
      setClearing(false)
      setReviewPin(null)
      pinCorrection(null)
      setEditor(null)
      setDrawerOpen(false)
      setOpenedWithoutOutcome(false)
      // Up next's button now shows the following dose, so the close must not return to it.
      returnFocus.current = homeTrigger.current
      requestAnimationFrame(() => openDrawerHasFocus() || returnFocus.current?.focus())
      logFrom?.onClose()
    },
  })

  function edit(outcome: Outcome | null) {
    setEditor(outcome)
    clearFeedback()
  }

  const snooze = useSnooze(dose, medicine.label)
  const snoozeResult = dose.snooze
  const snoozeSaving = snooze.attempt?.pending ?? false
  const recorded = dose.status === 'Taken' || dose.status === 'Skipped'
  // Review opens on the saved answer; tapping the other one switches it.
  const reviewing = recorded && !openedWithoutOutcome
  const switching = reviewing && editor !== null && editor !== dose.status
  const reviewTaken = reviewing && !switching && dose.status === 'Taken'
  const outcomeBlocked = () =>
    saving || snoozeSaving || snoozeNeedsReview(snooze.attempt?.reason) || needsReview

  const savedPin = () =>
    dose.status === 'Taken' || dose.status === 'Skipped'
      ? { outcome: dose.status, revision: dose.record.revision ?? 0 }
      : null

  function cancelSwitch() {
    setEditor(null)
    cancelCorrection()
    requestAnimationFrame(() =>
      choiceRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus(),
    )
  }

  function choose(outcome: Outcome) {
    if (reviewing) {
      if (outcome === dose.status) return cancelSwitch()
      clearFeedback()
      setReviewPin(null)
      pinCorrection(savedPin())
      setEditor(outcome)
      return
    }
    edit(outcome)
    if (recorded) return
    setOpenedWithoutOutcome(true)
    draft.write(outcome)
  }

  // A review change pins the saved revision and intake at its first difference (#519).
  function reviewChange(changed: boolean) {
    if (dose.status !== 'Taken' || needsReview || changed === !!reviewPin) return
    pinCorrection(changed ? savedPin() : null)
    setReviewPin(changed ? dose : null)
  }

  // Reopening an unconfirmed attempt shows its details with Retry.
  const unconfirmed = problem?.kind === 'uncertain' && attempt !== null && !needsReview
  function openDrawer() {
    returnFocus.current = rowTrigger.current
    focusTakenAtOnOpen.current = false
    clearFeedback()
    setDrawerOpen(true)
    setClearing(attempt?.outcome === 'Cleared')
    if (!recorded && unconfirmed && attempt && attempt.outcome !== 'Cleared')
      choose(attempt.outcome)
  }
  // Closes like navigation: a started log keeps its draft, and a review starts over.
  function leaveDrawer() {
    if (!drawerOpen) return
    setDrawerOpen(false)
    setClearing(false)
    if (!reviewing) return
    setEditor(null)
    setReviewPin(null)
    pinCorrection(null)
  }
  // A Reminder link for this dose opens its drawer like a row tap (#367).
  useReminderLinkOpen(dose.id, openDrawer, leaveDrawer)
  // A Taken form that arrives after the drawer opened still takes the open focus from the title.
  useEffect(() => {
    const waiting = focusTakenAtOnOpen.current && document.activeElement === title.current
    if (drawerOpen && takenFormLoaded && waiting) takenAtRow.current?.focus()
  }, [drawerOpen, takenFormLoaded])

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
  // The question stays with its answer, in logging and in review alike.
  const asking = !clearing && (reviewing ? skippable : !recorded && (editor === null || skippable))
  // Review has no footer until something differs from what is saved, or while its form loads.
  const formOpen = reviewing
    ? switching || (reviewTaken && (!!reviewPin || !takenFormLoaded))
    : editor !== null
  // A dismissal asks before dropping a change or a started log (715·A9); an unconfirmed attempt
  // keeps its values for its retry.
  const unsaved =
    saving || unconfirmed
      ? null
      : reviewing
        ? switching || reviewPin
          ? 'changes'
          : null
        : editor !== null
          ? 'log'
          : null
  const actions =
    !clearing &&
    (formOpen ? (
      <div ref={setActionsSlot} className="contents" />
    ) : (
      !recorded &&
      asking &&
      (canSnooze || snooze.attempt?.reason) && (
        <>
          <SnoozeFeedback state={snooze} />
          {canSnooze && (
            <SnoozeButton
              state={snooze}
              context={`${medicine.label} scheduled at ${formatTime(dose.dueAt)}${dueDay}`}
            />
          )}
        </>
      )
    ))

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
      {!drawerOpen && error && !unconfirmed && editor === null && (
        <DoseReviewAlert
          className="relative z-10 mt-1 basis-full [overflow-wrap:anywhere]"
          error={error}
          onReview={needsReview ? () => void reviewCurrent() : undefined}
        />
      )}
      <DoseDrawer
        open={drawerOpen}
        saving={saving || snoozeSaving}
        unsaved={unsaved}
        triggerId={logFrom?.triggerId ?? `dose-actions-${dose.id}`}
        type={medicine.unit}
        title={medicine.label}
        description={[medicine.strength, medicine.unit].filter(Boolean).join(', ')}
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
          setReviewPin(null)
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
        {asking && (
          <div ref={choiceRef} className="contents">
            <OutcomeChoice
              doseId={dose.id}
              value={reviewing ? (editor ?? dose.status) : editor}
              disabled={outcomeBlocked}
              onChoose={choose}
            />
          </div>
        )}
        {!clearing && reviewTaken && dose.status === 'Taken' && (
          <ReviewForm
            dose={dose}
            shown={reviewPin ?? dose}
            medicine={medicine}
            takenAtRef={takenAtRow}
            saving={saving}
            reviewRequired={needsReview}
            actionsSlot={actionsSlot}
            problem={attemptMatches('Taken') ? problem : null}
            restore={attempt?.outcome === 'Taken' ? attempt.form : undefined}
            onChange={reviewChange}
            onCancel={() => {
              setReviewPin(null)
              cancelCorrection()
            }}
            onSubmit={(details, form) => submit({ outcome: 'Taken', ...details }, form)}
          />
        )}
        {!clearing && !reviewTaken && (!recorded || editor === 'Taken') && (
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
            draftKey={switching || attempt?.outcome === 'Taken' ? null : draft.takenKey}
            onCancel={switching ? cancelSwitch : undefined}
            onSubmit={(details, form) => submit({ outcome: 'Taken', ...details }, form)}
          />
        )}
        {!clearing && skippable && (!recorded || editor === 'Skipped') && (
          <SkippedForm
            open={editor === 'Skipped'}
            saving={saving}
            reviewRequired={needsReview}
            actionsSlot={actionsSlot}
            problem={editor === 'Skipped' && attemptMatches('Skipped') ? problem : null}
            onSubmit={() => void submit({ outcome: 'Skipped' })}
            onCancel={switching ? cancelSwitch : undefined}
            refresh={refresh}
          />
        )}
        {reviewing && !switching && !clearing && !reviewPin && !needsReview && (
          <ClearDoseButton
            ref={clearTrigger}
            disabled={saving || unconfirmed}
            onClick={() => {
              pinCorrection(savedPin())
              setClearing(true)
            }}
          />
        )}
        {clearing && !needsReview && (
          <ClearDoseConfirm
            takenAt={dose.status === 'Taken' ? dose.record.takenAt : undefined}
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
      </DoseDrawer>
    </div>
  )
}
