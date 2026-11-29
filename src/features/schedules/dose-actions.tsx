'use client'

import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import { toast } from '@/components/ui/toast'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { medicineForDose } from '@/features/medicines/dose-strength'
import type { Medicine } from '@/features/medicines/contract'
import { istanbulDate, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { SkippedForm } from './skipped-form'
import { TakenForm } from './taken-form'
import { DoseDrawer } from './dose-drawer'
import { OutcomeChoice } from './outcome-choice'
import { outcomeConfirmation } from './dose-confirmation'
import { ScheduledChip } from './scheduled-chip'
import { DoseStatusLine } from './dose-status-line'
import { DoseReviewAlert, RecordedDoseReview } from './taken-review'
import { useTakenAmount } from './use-taken-amount'
import { RecordedElsewhere } from './recorded-outcome'
import type { AttemptForm, DoseCommand } from './dose-saves'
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
export type DoseDrawerOpener = { open: (outcome: Outcome) => void }

export function DoseActions({
  dose,
  medicine: currentMedicine,
  onRecorded,
  appearance = 'button',
  opener,
  todayDate,
  describedBy,
}: {
  dose: DoseOccurrence
  medicine: Medicine
  onRecorded?: (record: DoseOutcomeRecord) => void
  appearance?: 'row' | 'button'
  opener?: Ref<DoseDrawerOpener>
  todayDate?: string
  describedBy?: string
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
  const [editingDose, setEditingDose] = useState<DoseOccurrence | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(draft.initial !== undefined)
  const rowTrigger = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const nowChoice = useRef<HTMLButtonElement>(null)
  const focusNowOnOpen = useRef(false)
  const [openedWithoutOutcome, setOpenedWithoutOutcome] = useState(!!draft.initial?.editor)
  const [savingOutcome, setSavingOutcome] = useState<Outcome>('Taken')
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
    clearError,
    cancelCorrection,
    dismissReview,
    reviewCurrent,
    pinCorrection,
    resetRetry,
  } = useDoseOutcomeMutation({
    dose,
    medicine,
    drawerOpen,
    today: () => istanbulDate(clock.now()),
    onRecorded(record, superseded) {
      onRecorded?.(record)
      // Confirmed by the server: a Toast without Undo.
      toast.add({
        title: superseded
          ? 'Your earlier save went through. This dose has changed since then.'
          : outcomeConfirmation({
              label: medicine.label,
              unit: medicine.unit,
              previous: dose.status,
              previousTakenAt: dose.status === 'Taken' ? dose.record.takenAt : undefined,
              record,
              today: istanbulDate(clock.now()),
            }),
        type: record.outcome === 'Taken' ? 'success' : 'skipped',
      })
    },
    onFinished() {
      draft.discard()
      setCorrecting(false)
      amount.reset()
      pinCorrection(null)
      setEditingDose(null)
      setEditor(null)
      setDrawerOpen(false)
      setOpenedWithoutOutcome(false)
      // Up next's button now shows the following dose, so the close must not return to it.
      returnFocus.current = rowTrigger.current
      requestAnimationFrame(() => rowTrigger.current?.focus())
    },
  })

  function save(command: DoseCommand, form?: AttemptForm) {
    setSavingOutcome(command.outcome)
    return submit(command, form)
  }

  const amount = useTakenAmount({
    unit: medicine.unit,
    saving,
    needsReview,
    problem,
    retryQuantity: amountRetry?.quantity,
    onPin: pinCorrection,
    onCancel: cancelCorrection,
    onSave: (command, savedAmount, value) =>
      save(command, { savedAmount, values: value, now: clock.now().toISOString() }),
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
    focusNowOnOpen.current = false
    clearFeedback()
    setDrawerOpen(true)
    if (dose.status === 'Taken' && amountRetry) amount.restore(amountRetry)
    if (!recorded && unconfirmed && attempt) choose(attempt.outcome)
  }
  // A Reminder link for this dose opens its drawer like a row tap (#367).
  useReminderLinkOpen(dose.id, openDrawer)

  useImperativeHandle(opener, () => ({
    open(outcome: Outcome) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      // Taken on Up next starts at its form's first control (#108 Open rule).
      focusNowOnOpen.current = outcome === 'Taken'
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
  // Taken at opens the existing editor on the saved values, pinned to the reviewed revision.
  function editTaken(open: boolean) {
    clearError()
    // Only a Taken dose's facts open the editor.
    const editing = open && dose.status === 'Taken' ? dose : null
    if (!editing) amount.reset()
    setEditingDose(editing)
    pinCorrection(editing && { outcome: 'Taken', revision: editing.record.revision ?? 0 })
    if (editing) return
    resetRetry()
    setDrawerOpen(false)
  }

  const amountFooter = dose.status === 'Taken' && !correcting && !editingDose && amount.footer
  const reviewAlert = needsReview && drawerOpen && (
    <DoseReviewAlert error={error} onReview={reviewCurrent} />
  )
  const StatusLine = recorded ? DoseStatusLine : ScheduledChip
  const choosing = !recorded || correcting || (openedWithoutOutcome && editor !== null)

  return (
    <div className={appearance === 'row' ? 'contents' : undefined}>
      {appearance === 'row' ? (
        <button
          ref={rowTrigger}
          id={`dose-actions-${dose.id}`}
          type="button"
          data-row-trigger
          aria-describedby={describedBy}
          className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-haspopup="dialog"
          aria-expanded={drawerOpen}
          aria-label={triggerLabel}
          onClick={openDrawer}
        >
          <span className="sr-only">{verb} dose</span>
        </button>
      ) : (
        <Button
          ref={rowTrigger}
          id={`dose-actions-${dose.id}`}
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          aria-expanded={drawerOpen}
          aria-label={triggerLabel}
          onClick={openDrawer}
        >
          {verb} dose
        </Button>
      )}
      {!drawerOpen &&
        error &&
        !unconfirmed &&
        editor === null &&
        !correcting &&
        editingDose === null && (
          <DoseReviewAlert
            className="relative z-10 mt-1 basis-full [overflow-wrap:anywhere]"
            error={error}
            onReview={
              needsReview
                ? () => {
                    void refresh()
                    // A closed unconfirmed attempt ends here; a conflict only hides its button.
                    if (attempt) reviewCurrent()
                    else dismissReview()
                  }
                : undefined
            }
          />
        )}
      <DoseDrawer
        open={drawerOpen}
        saving={saving || snoozeSaving}
        triggerId={`dose-actions-${dose.id}`}
        type={medicine.unit}
        title={medicine.label}
        description={[medicine.strength, medicine.unit].filter(Boolean).join(' · ')}
        layout={recorded ? 'review' : 'record'}
        footer={
          amountFooter && (
            <>
              {reviewAlert}
              {amountFooter}
            </>
          )
        }
        initialFocus={() => (focusNowOnOpen.current ? nowChoice.current : null)}
        finalFocus={returnFocus}
        onClose={() => {
          draft.discard()
          setDrawerOpen(false)
          setEditor(null)
          setCorrecting(false)
          amount.reset()
          pinCorrection(null)
          setEditingDose(null)
          setOpenedWithoutOutcome(false)
        }}
      >
        <div className="flex flex-col gap-1.5">
          {/* A recorded dose's review shows its status line; a record shows the Scheduled chip. */}
          <StatusLine
            dose={dose}
            today={reference}
            savingOutcome={saving ? savingOutcome : null}
            unconfirmed={problem?.kind === 'uncertain'}
          />
          {!recorded && snoozeResult && <SnoozeResultLine snooze={snoozeResult} />}
        </div>
        {!amountFooter && reviewAlert}
        {openedWithoutOutcome && recorded && editor !== null && <RecordedElsewhere dose={dose} />}
        {recorded && (!correcting || needsReview) && (
          <RecordedDoseReview
            dose={dose}
            editing={editingDose}
            medicine={medicine}
            today={reference}
            saving={saving}
            reviewRequired={needsReview}
            problem={problem}
            amount={amount}
            onEditing={editTaken}
            onSubmit={(details) => save({ outcome: 'Taken', ...details })}
            onSwitch={(pin) => {
              amount.reset()
              pinCorrection(pin)
              setCorrecting(true)
            }}
          />
        )}
        {choosing && (
          <OutcomeChoice
            doseId={dose.id}
            value={editor}
            disabled={outcomeBlocked}
            onChoose={choose}
          />
        )}
        {(!recorded || correcting || editor === 'Taken') && (
          <TakenForm
            dose={dose}
            medicine={medicine}
            nowRef={nowChoice}
            open={editor === 'Taken'}
            saving={saving}
            reviewRequired={needsReview}
            problem={editor === 'Taken' && attemptMatches('Taken') ? problem : null}
            mode={correcting && recorded ? 'correct' : 'record'}
            restore={attempt?.outcome === 'Taken' ? attempt.form : undefined}
            // An unconfirmed attempt's own values win over any draft.
            draftKey={correcting || attempt?.outcome === 'Taken' ? null : draft.takenKey}
            onOpen={closeEditor}
            onSubmit={(details, form) => save({ outcome: 'Taken', ...details }, form)}
          />
        )}
        {(!recorded || correcting || editor === 'Skipped') && (
          <SkippedForm
            dose={dose}
            medicine={medicine}
            open={editor === 'Skipped'}
            saving={saving}
            reviewRequired={needsReview}
            problem={editor === 'Skipped' && attemptMatches('Skipped') ? problem : null}
            onOpen={closeEditor}
            onSubmit={() => void save({ outcome: 'Skipped' })}
            refresh={refresh}
          />
        )}
        {choosing && editor === null && (
          <div className="flex flex-col gap-4.5">
            <div className="flex flex-col gap-2.5">
              {(canSnooze || snooze.attempt?.reason) && <SnoozeFeedback state={snooze} />}
              <Button type="button" size="drawer" className="w-full" disabled>
                Choose what happened
              </Button>
              <div className={canSnooze ? 'grid grid-cols-2 gap-2.5' : 'contents'}>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={snoozeSaving}
                  onClick={() => closeEditor(false)}
                >
                  Cancel
                </Button>
                {canSnooze && (
                  <SnoozeButton
                    state={snooze}
                    context={`${medicine.label} scheduled at ${formatTime(dose.dueAt)}${dueDay}`}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </DoseDrawer>
    </div>
  )
}
