'use client'

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Medicine } from '@/features/medicines/contract'
import { discardSessionFormDraft, readSessionDraft, writeSessionDraft } from '@/lib/session-drafts'
import { istanbulDate, type DoseOccurrence } from '../schedules/contract'
import { DoseActions } from '../schedules/dose-actions'
import { LogDoseChoice } from './log-dose-choice'
import { DoseDrawer } from '../schedules/dose-drawer'
import { useSchedulingClock } from '../schedules/scheduling-clock'
import { takenFormDefaults } from '../schedules/taken-time'
import { NotOnScheduleChip } from './not-on-schedule-chip'
import { UnscheduledDoseForm } from './unscheduled-dose-form'
import { logDraftKey, logSaveKey } from './unscheduled-saves'
import { useUnscheduledSave } from './use-unscheduled-save'

const labels = { save: 'Save as taken', retry: 'Try saving as taken again' }

/**
 * Log a dose on Medication detail (241·A1 to A4): a button under the schedule for any medication,
 * offering today's unresolved doses and the next Scheduled dose before an Unscheduled dose
 * (#593). A scheduled choice uses the shared Taken drawer and save. Its caller picks the weight
 * (238·A3): the page's primary when the medication has no schedule (#275), outline while Resume
 * leads, else soft. Unsaved details reopen the drawer after navigation; dismissal is its Clear form.
 */
export function LogDose({
  medicine,
  doses = [],
  disabled = false,
  variant = 'outline',
}: {
  medicine: Medicine
  doses?: DoseOccurrence[]
  disabled?: boolean
  variant?: 'default' | 'soft' | 'outline'
}) {
  const client = useQueryClient()
  const clock = useSchedulingClock()
  const draftKey = logDraftKey(medicine.id)
  const choiceKey = `log-dose-choice:${medicine.id}`
  const [choice, setChoice] = useState<DoseOccurrence | 'unscheduled' | null>(() => {
    const selected = readSessionDraft<DoseOccurrence>(client, choiceKey)
    // The shared save clears this dose's drawer draft even when confirmation arrives elsewhere.
    if (selected && readSessionDraft(client, `dose-drawer:${selected.id}`)) return selected
    return readSessionDraft(client, draftKey) ? 'unscheduled' : null
  })
  const [open, setOpen] = useState(
    () => readSessionDraft(client, draftKey) !== undefined || choice !== null,
  )
  const trigger = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const triggerId = `log-dose-${medicine.id}`
  const today = istanbulDate(clock.now())
  const unresolved = doses.filter(
    (dose) =>
      istanbulDate(new Date(dose.dueAt)) === today &&
      (dose.status === 'Due now' || dose.status === 'Not logged' || dose.status === 'Upcoming'),
  )
  const next = unresolved.find((dose) => dose.status === 'Upcoming')
  const offered = unresolved.filter((dose) => dose.status !== 'Upcoming' || dose.id === next?.id)
  const asking = choice === null && offered.length > 0
  function close() {
    discardSessionFormDraft(client, draftKey)
    discardSessionFormDraft(client, choiceKey)
    setChoice(null)
    setOpen(false)
  }
  const save = useUnscheduledSave(logSaveKey(medicine.id), {
    medicine,
    onFinished() {
      close()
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
          if (
            !offered.length ||
            save.unconfirmed ||
            readSessionDraft(client, draftKey) !== undefined
          )
            setChoice('unscheduled')
          setOpen(true)
        }}
      >
        <Plus aria-hidden="true" data-icon="inline-start" />
        Log a dose
      </Button>
      {open && choice && choice !== 'unscheduled' ? (
        <DoseActions
          dose={doses.find((dose) => dose.id === choice.id) ?? choice}
          medicine={medicine}
          logFrom={{ trigger, onClose: close }}
        />
      ) : (
        <DoseDrawer
          open={open}
          saving={save.saving}
          triggerId={triggerId}
          type={medicine.unit}
          title={medicine.label}
          titleRef={title}
          description={[medicine.strength, medicine.unit].filter(Boolean).join(' · ')}
          footer={
            asking ? (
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
            close()
          }}
        >
          {asking ? (
            <LogDoseChoice
              medicineId={medicine.id}
              doses={offered}
              onChoose={(chosen) => {
                title.current?.focus()
                setChoice(chosen)
                if (chosen !== 'unscheduled') {
                  writeSessionDraft(client, choiceKey, chosen)
                  writeSessionDraft(client, `dose-drawer:${chosen.id}`, { editor: 'Taken' })
                }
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
