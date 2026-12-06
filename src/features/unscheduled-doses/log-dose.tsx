'use client'

import { useMemo, useRef, useState } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Medicine } from '@/features/medicines/contract'
import { discardSessionFormDraft, readSessionDraft, writeSessionDraft } from '@/lib/session-drafts'
import { istanbulDate, type DoseOccurrence } from '../schedules/contract'
import { DoseActions } from '../schedules/dose-actions'
import { readDoseDrawerDraft, writeDoseDrawerDraft } from '../schedules/dose-drawer-draft'
import { scheduleToday } from '../schedules/occurrences'
import type { ScheduleSnapshot } from '../schedules/queries'
import { LogDoseChoice, type LogDoseChoiceValue } from './log-dose-choice'
import { DoseDrawer } from '../schedules/dose-drawer'
import { useSchedulingClock } from '../schedules/scheduling-clock'
import { takenFormDefaults } from '../schedules/taken-time'
import { NotOnScheduleChip } from './not-on-schedule-chip'
import { UnscheduledDoseForm } from './unscheduled-dose-form'
import { logDraftKey, logSaveKey } from './unscheduled-saves'
import { useUnscheduledSave } from './use-unscheduled-save'

const labels = { save: 'Save as taken', retry: 'Try saving as taken again' }
const unscheduledChoice: LogDoseChoiceValue = { kind: 'unscheduled' }
const choiceDraftKey = (medicineId: string) => `log-dose-choice:${medicineId}`
const openStatuses = new Set<DoseOccurrence['status']>(['Due now', 'Not logged', 'Upcoming'])

/** Today's snapshot as the live clock sees it, while the medication's schedule runs. */
type LogDoseSchedule = { snapshot: ScheduleSnapshot; now: string }

/**
 * This medication's doses on Today, and those Which dose did you take? offers: today's Due now
 * and Not logged doses and the next Upcoming one (#593).
 */
function dosesToLog(snapshot: ScheduleSnapshot | undefined, now: string, medicineId: string) {
  if (!snapshot) return { todays: [], offered: [] }
  const todays = scheduleToday(
    snapshot.schedules,
    new Date(now),
    snapshot.records,
    snapshot.snoozes,
  ).doses.filter((dose) => dose.medicineId === medicineId)
  const today = istanbulDate(new Date(now))
  const unresolved = todays.filter(
    (dose) => istanbulDate(new Date(dose.dueAt)) === today && openStatuses.has(dose.status),
  )
  const firstUpcoming = unresolved.find((dose) => dose.status === 'Upcoming')
  const offered = unresolved.filter((dose) => dose.status !== 'Upcoming' || dose === firstUpcoming)
  return { todays, offered }
}

/** The answer kept from before navigation, while its form's draft still exists. */
function restoredChoice(client: QueryClient, medicineId: string): LogDoseChoiceValue | null {
  const doseId = readSessionDraft<string>(client, choiceDraftKey(medicineId))
  // The shared save clears this dose's drawer draft even when confirmation arrives elsewhere.
  if (doseId && readDoseDrawerDraft(client, doseId)) return { kind: 'scheduled', doseId }
  return hasUnscheduledDraft(client, medicineId) ? unscheduledChoice : null
}

function hasUnscheduledDraft(client: QueryClient, medicineId: string) {
  return readSessionDraft(client, logDraftKey(medicineId)) !== undefined
}

/**
 * Log a dose on Medication detail (241·A1 to A4): a button under the schedule for any medication,
 * offering today's unresolved doses and the next Scheduled dose before an Unscheduled dose
 * (#593). A scheduled choice uses the shared Taken drawer and save. Its caller picks the weight
 * (238·A3): the page's primary when the medication has no schedule (#275), outline while Resume
 * leads, else soft. Unsaved details reopen the drawer after navigation; dismissal is its Clear form.
 */
export function LogDose({
  medicine,
  schedule,
  disabled = false,
  variant = 'outline',
}: {
  medicine: Medicine
  /** Absent when no Scheduled dose can be offered: no running schedule, or another screen. */
  schedule?: LogDoseSchedule
  disabled?: boolean
  variant?: 'default' | 'soft' | 'outline'
}) {
  const client = useQueryClient()
  const clock = useSchedulingClock()
  const draftKey = logDraftKey(medicine.id)
  const [doseChoice, setDoseChoice] = useState(() => restoredChoice(client, medicine.id))
  const [open, setOpen] = useState(doseChoice !== null)
  const trigger = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const triggerId = `log-dose-${medicine.id}`
  const snapshot = schedule?.snapshot
  const now = schedule?.now ?? ''
  const { todays, offered } = useMemo(
    () => dosesToLog(snapshot, now, medicine.id),
    [snapshot, now, medicine.id],
  )
  const chosenDose =
    doseChoice?.kind === 'scheduled'
      ? todays.find((dose) => dose.id === doseChoice.doseId)
      : undefined
  const askingWhichDose = doseChoice === null && offered.length > 0
  function discardAndClose() {
    discardSessionFormDraft(client, draftKey)
    discardSessionFormDraft(client, choiceDraftKey(medicine.id))
    setDoseChoice(null)
    setOpen(false)
  }
  const save = useUnscheduledSave(logSaveKey(medicine.id), {
    medicine,
    onFinished() {
      discardAndClose()
      requestAnimationFrame(() => trigger.current?.focus())
    },
  })
  const restore = save.unconfirmed ? save.attempt?.form : undefined

  return (
    <>
      <Button
        ref={trigger}
        id={triggerId}
        type="button"
        variant={variant}
        size="lg"
        className="w-full"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          const skipQuestion =
            !offered.length || save.unconfirmed || hasUnscheduledDraft(client, medicine.id)
          setDoseChoice(skipQuestion ? unscheduledChoice : null)
          setOpen(true)
        }}
      >
        <Plus aria-hidden="true" data-icon="inline-start" />
        Log a dose
      </Button>
      {open && chosenDose ? (
        <DoseActions
          dose={chosenDose}
          medicine={medicine}
          logFrom={{ trigger, triggerId, onClose: discardAndClose }}
        />
      ) : doseChoice?.kind === 'scheduled' ? null : (
        // A kept scheduled answer waits for today's snapshot to show its dose.
        <DoseDrawer
          open={open}
          saving={save.saving}
          triggerId={triggerId}
          type={medicine.unit}
          title={medicine.label}
          titleRef={title}
          description={[medicine.strength, medicine.unit].filter(Boolean).join(' · ')}
          footer={
            askingWhichDose ? (
              <Button type="button" size="drawer" className="w-full" disabled>
                Choose a dose
              </Button>
            ) : (
              <div ref={setActionsSlot} className="contents" />
            )
          }
          finalFocus={trigger}
          onClose={() => {
            save.dismiss()
            discardAndClose()
          }}
        >
          {askingWhichDose ? (
            <LogDoseChoice
              medicineId={medicine.id}
              doses={offered}
              onChoose={(choice) => {
                title.current?.focus()
                if (choice.kind === 'scheduled') {
                  writeSessionDraft(client, choiceDraftKey(medicine.id), choice.doseId)
                  // DoseActions opens on the Taken form from this draft.
                  writeDoseDrawerDraft(client, choice.doseId, 'Taken')
                }
                setDoseChoice(choice)
              }}
            />
          ) : (
            <>
              <NotOnScheduleChip
                saving={save.saving}
                unconfirmed={save.unconfirmed}
                today={istanbulDate(clock.now())}
              />
              <UnscheduledDoseForm
                medicine={medicine}
                defaults={takenFormDefaults(medicine.unit)}
                saving={save.saving}
                problem={save.problem}
                conflict={save.conflict}
                labels={labels}
                actionsSlot={actionsSlot}
                restore={restore}
                // An unconfirmed attempt's own values win over any draft.
                draftKey={restore ? null : draftKey}
                onSubmit={(details, form) =>
                  void save.submit({ kind: 'log', medicineId: medicine.id, ...details }, form)
                }
              />
            </>
          )}
        </DoseDrawer>
      )}
    </>
  )
}
