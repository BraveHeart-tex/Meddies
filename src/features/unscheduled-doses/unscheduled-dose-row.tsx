'use client'

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Item, ItemContent, ItemTitle } from '@/components/ui/item'
import { medicineForDose } from '@/features/medicines/dose-strength'
import type { Medicine } from '@/features/medicines/contract'
import { formatTime } from '@/lib/calendar-date'
import { quantityLabel } from '@/lib/quantity-policy'
import { saveMessages } from '@/lib/save-messages'
import { discardSessionFormDraft, readSessionDraft } from '@/lib/session-drafts'
import type { SaveProblem } from '../schedules/dose-save-state'
import { DoseDrawer } from '../schedules/dose-drawer'
import { DoseFacts } from '../schedules/dose-facts'
import { DoseSaveProblem } from '../schedules/dose-save-problem'
import { DoseStatusBadge } from '../schedules/dose-status-badge'
import { useReminderLinkLeave } from '../schedules/reminder-link-provider'
import { localMinute, takenFormDefaults } from '../schedules/taken-time'
import type { UnscheduledDose } from './contract'
import { takenWhen } from './messages'
import { NotOnScheduleChip } from './not-on-schedule-chip'
import { changeDraftKey, conflictMessage, doseSaveKey } from './unscheduled-saves'
import { useUnscheduledSave } from './use-unscheduled-save'
import { pressHandlers } from '@/components/ui/press-feedback'
import { deferredComponent } from '@/lib/deferred-component'
import { DoseFormPlaceholder } from '../schedules/dose-form-placeholder'

const labels = { save: 'Save changes', retry: 'Try saving changes again' }

// The form and its form libraries stay off Today's and History's first load (#660); the drawer
// holds its place until they arrive (#716).
const unscheduledDoseForm = deferredComponent(
  () => import('./unscheduled-dose-form').then((module) => module.UnscheduledDoseForm),
  ({ actionsSlot, failed, retry }) => (
    <DoseFormPlaceholder slot={actionsSlot} label={labels.save} failed={failed} retry={retry} />
  ),
)
const UnscheduledDoseForm = unscheduledDoseForm.Deferred

/**
 * An Unscheduled dose on Today or History (238·A1): a small dash in the time column, its strength
 * and amount, and "Taken 11:15" in its badge. "Not on a schedule" is only in its accessible names.
 * The row opens its drawer to change the intake or remove the dose (241·A8, A9). `heading`
 * matches the screen's outline.
 */
export function UnscheduledDoseRow({
  dose,
  medicine: currentMedicine,
  today,
  heading: Heading,
  className,
  focusAfterRemove,
}: {
  dose: UnscheduledDose
  medicine?: Medicine
  today: string
  heading: 'h3' | 'h4'
  className?: string
  /** Where focus goes once a removal takes the row and its drawer away. */
  focusAfterRemove: string
}) {
  const medicine = currentMedicine ? medicineForDose(currentMedicine, dose) : undefined
  const client = useQueryClient()
  const draftKey = changeDraftKey(dose.id)
  const label = medicine?.label ?? 'Medication'
  // The review has no footer until the form has actions, or while its form loads (#716).
  const [hasActions, setHasActions] = useState(false)
  // A changed value hides Remove dose, and a dismissal asks first (715·A15).
  const [changed, setChanged] = useState(false)
  const [open, setOpen] = useState(() => readSessionDraft(client, draftKey) !== undefined)
  unscheduledDoseForm.usePreload()
  const formLoaded = unscheduledDoseForm.useLoaded()
  const save = useUnscheduledSave(doseSaveKey(dose.id), {
    medicine: { label, unit: medicine?.unit ?? 'tablet' },
    onFinished() {
      setOpen(false)
      setHasActions(false)
      setChanged(false)
      setConfirming(false)
    },
  })
  // An unconfirmed removal reopens on its confirm step, with its retry.
  const [confirming, setConfirming] = useState(save.attempt?.command.kind === 'remove')
  const trigger = useRef<HTMLButtonElement>(null)
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const time = formatTime(dose.takenAt)
  const triggerId = `unscheduled-dose-${dose.id}`
  const statusId = `unscheduled-status-${dose.id}`
  const pending = save.saving
    ? { id: dose.id, outcome: 'Taken' as const }
    : save.unconfirmed
      ? { id: dose.id, outcome: 'Taken' as const, unconfirmed: true }
      : undefined
  const local = localMinute(dose.takenAt)
  // Each step shows only its own attempt's problem.
  const attemptKind = save.attempt?.command.kind
  const restore = attemptKind === 'change' && save.unconfirmed ? save.attempt?.form : undefined

  function close() {
    discardSessionFormDraft(client, draftKey)
    save.dismiss()
    setConfirming(false)
    hide()
  }
  function hide() {
    setOpen(false)
    setHasActions(false)
    setChanged(false)
  }
  // A Reminder link closes the drawer like navigation, keeping a started change.
  useReminderLinkLeave(() => {
    if (!open) return
    hide()
    setConfirming(save.unconfirmed && attemptKind === 'remove')
  })

  return (
    <Item render={<li data-dose-id={dose.id} />} variant="card" className={className}>
      <span aria-hidden="true" className="w-11.5 shrink-0">
        <span className="block h-0.5 w-3 rounded-full bg-input" />
      </span>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle>
          <Heading id={`dose-${dose.id}`} tabIndex={-1} className="outline-none">
            <span className="sr-only">{time}, Not on a schedule: </span>
            {label}
          </Heading>
        </ItemTitle>
        {medicine && (
          <DoseFacts
            strength={medicine.strength}
            amount={quantityLabel(dose.quantity, medicine.unit)}
          />
        )}
      </ItemContent>
      <DoseStatusBadge
        id={statusId}
        className="max-w-full whitespace-normal max-[360px]:col-start-2 max-[360px]:justify-self-start"
        pending={pending}
        status="Taken"
        time={<time dateTime={dose.takenAt}>{time}</time>}
      />
      {medicine && (
        <>
          <button
            ref={trigger}
            id={triggerId}
            type="button"
            {...pressHandlers}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-describedby={statusId}
            aria-label={`Review dose for ${label} taken at ${time}, not on a schedule`}
            className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => setOpen(true)}
          />
          <DoseDrawer
            open={open}
            saving={save.saving}
            triggerId={triggerId}
            type={medicine.unit}
            title={medicine.label}
            description={[medicine.strength, medicine.unit].filter(Boolean).join(', ')}
            footer={
              !confirming &&
              (hasActions || !formLoaded) && <div ref={setActionsSlot} className="contents" />
            }
            finalFocus={trigger}
            unsaved={changed && !confirming && !save.saving && !save.unconfirmed ? 'changes' : null}
            onClose={close}
          >
            <NotOnScheduleChip
              saving={save.saving}
              unconfirmed={save.unconfirmed}
              dose={dose}
              today={today}
            />
            {confirming ? (
              <RemoveConfirm
                dose={dose}
                medicine={medicine}
                today={today}
                saving={save.saving}
                problem={attemptKind === 'remove' ? save.problem : null}
                conflict={save.conflict}
                onRemove={() =>
                  void save.submit({ kind: 'remove', dose }).then((removed) => {
                    if (removed)
                      requestAnimationFrame(() =>
                        document.getElementById(focusAfterRemove)?.focus(),
                      )
                  })
                }
                onKeep={() => {
                  save.dismiss()
                  setConfirming(false)
                }}
              />
            ) : (
              <>
                <UnscheduledDoseForm
                  medicine={medicine}
                  defaults={takenFormDefaults(medicine.unit, dose.quantity, { local })}
                  original={{ ...dose, local, instant: dose.takenAt }}
                  saving={save.saving}
                  problem={attemptKind === 'change' ? save.problem : null}
                  conflict={save.conflict}
                  labels={labels}
                  actionsSlot={actionsSlot}
                  onActions={setHasActions}
                  onChange={setChanged}
                  onCancel={save.dismiss}
                  restore={restore}
                  draftKey={restore ? null : draftKey}
                  onSubmit={(details, form) =>
                    void save.submit({ kind: 'change', dose, ...details }, form)
                  }
                />
                {/* Last, below a divider, while nothing is changed. */}
                {!changed && (
                  <div className="mt-2 border-t pt-4">
                    <Button
                      type="button"
                      variant="destructive"
                      size="lg"
                      className="w-full"
                      disabled={save.saving}
                      onClick={() => {
                        save.dismiss()
                        setConfirming(true)
                      }}
                    >
                      Remove dose
                    </Button>
                  </div>
                )}
              </>
            )}
          </DoseDrawer>
        </>
      )}
    </Item>
  )
}

/** Remove dose's confirm step in place of the fields (241·A9, S9). */
function RemoveConfirm({
  dose,
  medicine,
  today,
  saving,
  problem,
  conflict,
  onRemove,
  onKeep,
}: {
  dose: UnscheduledDose
  medicine: Medicine
  today: string
  saving: boolean
  problem: SaveProblem | null
  conflict: boolean
  onRemove: () => void
  onKeep: () => void
}) {
  const problemId = `remove-problem-${dose.id}`
  const uncertain = problem?.kind === 'uncertain'
  return (
    <div className="flex flex-col gap-4.5" aria-busy={saving}>
      <div className="flex flex-col gap-1.5">
        <p className="text-heading font-extrabold">Remove this dose?</p>
        <p className="text-body-sm text-muted-foreground">
          {quantityLabel(dose.quantity, medicine.unit)} at {takenWhen(dose, today)} leaves Today and
          History.
        </p>
      </div>
      {conflict ? (
        <Alert id={problemId} variant="destructive">
          <AlertDescription>{conflictMessage}</AlertDescription>
        </Alert>
      ) : uncertain ? (
        !saving && (
          <DoseSaveProblem id={problemId} outcome="Skipped" problem={problem} offline={false} />
        )
      ) : (
        problem && (
          <Alert id={problemId} variant="destructive">
            <AlertTitle>{saveMessages.notSaved}</AlertTitle>
            <AlertDescription>
              Close this and open the dose again to see what&apos;s saved.
            </AlertDescription>
          </Alert>
        )
      )}
      <div className="flex flex-col gap-1.5">
        <Button
          type="button"
          size="drawer"
          variant="destructive"
          className="w-full whitespace-normal"
          disabled={saving || conflict}
          aria-describedby={!saving && (problem || conflict) ? problemId : undefined}
          onClick={onRemove}
        >
          {saving ? 'Removing...' : uncertain ? 'Try removing again' : 'Remove dose'}
        </Button>
        <Button type="button" variant="ghost" className="w-full" disabled={saving} onClick={onKeep}>
          Keep dose
        </Button>
      </div>
    </div>
  )
}
