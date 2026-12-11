'use client'

import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { DoseStrength } from '@/features/medicines/dose-strength'
import { Button } from '@/components/ui/button'
import { FieldLegend, FieldSet } from '@/components/ui/field'
import { Card } from '@/components/ui/card'
import { useKnownOffline } from '@/lib/use-known-offline'
import { useSessionFormDraft } from '@/lib/use-session-form-draft'
import type { Medicine } from '@/features/medicines/contract'
import { saveMessages } from '@/lib/save-messages'
import { formatShortDay } from '@/lib/calendar-date'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { isTakenDateAllowed, type DoseOccurrence } from './contract'
import { DoseSaveProblem } from './dose-save-problem'
import { TakenAmountField } from './taken-amount-field'
import { TakenTimeRow } from './taken-time-row'
import { PinnedActions, type ActionsSlot } from './pinned-actions'
import { useCurrentMinute } from './use-current-minute'
import type { AttemptForm, SaveProblem } from './dose-saves'
import { takenFormSchema, type TakenFormOutput, type TakenFormValues } from './taken-form-schema'
import {
  instantOf,
  localMinute,
  offsetLabel,
  takenAtLocal,
  takenDayOptions,
  takenFormDefaults,
} from './taken-time'

const screenOrder = ['when', 'date', 'time', 'quantity'] as const

/** A saved Taken intake the review form starts from: its local minute, exact instant and amount. */
export type SavedIntake = { local: string; instant: string; quantity: number }

/**
 * Actual intake details for a Taken outcome: recorded first, changed from Skipped, or reviewed
 * (515·A1). Review starts from what is saved, keeps each saved value quietly under a changed one,
 * and offers Save changes and Cancel only once something differs. Values stay here; the parent's
 * mutation owns saving, the duplicate lock, retry identity and errors.
 */
export function TakenForm({
  dose,
  medicine,
  open,
  saving,
  reviewRequired = false,
  problem,
  onOpen,
  onSubmit,
  restore,
  draftKey = null,
  takenAtRef,
  actionsSlot,
  saved,
  onChange,
  onCancel,
}: {
  dose: DoseOccurrence
  medicine: Medicine
  open: boolean
  saving: boolean
  reviewRequired?: boolean
  /** Why the last save was not confirmed; an uncertain retry with unchanged details saves once. */
  problem: SaveProblem | null
  onOpen: (open: boolean) => void
  onSubmit: (details: TakenFormOutput, form: AttemptForm) => Promise<void>
  /** An unconfirmed attempt's values and Now minute, so reopening retries it exactly. */
  restore?: AttemptForm
  /** Keeps unsaved values for the session across navigation (#120 store). */
  draftKey?: string | null
  /** The Taken at row, the form's first control, for the drawer's open focus. */
  takenAtRef?: RefObject<HTMLButtonElement | null>
  actionsSlot?: ActionsSlot
  /** Reviews this saved intake instead of logging a new one. */
  saved?: SavedIntake
  /** Review only: whether any value differs from what is saved. */
  onChange?: (changed: boolean) => void
  /** Shows Cancel beside Save; review also returns its values to what is saved. */
  onCancel?: () => void
}) {
  const id = useId()
  // A pending or unconfirmed Now save keeps its minute, so a retry has the same details.
  const uncertain = problem?.kind === 'uncertain'
  const now = useCurrentMinute(!saving && !uncertain, uncertain ? restore?.now : undefined)
  const offline = useKnownOffline()
  const scheduled = localMinute(dose.dueAt)
  const schema = takenFormSchema({
    unit: medicine.unit,
    now,
    scheduled,
    dueAt: dose.dueAt,
    original: saved,
  })
  const defaults = () =>
    takenFormDefaults(
      medicine.unit,
      saved?.quantity ?? (dose.status === 'Taken' ? dose.record.quantity : dose.quantity),
      saved,
    )
  const form = useForm<TakenFormValues, unknown, TakenFormOutput>({
    resolver: zodResolver(schema),
    // The row's pickers register after Amount, so focus follows screen order instead (onInvalid).
    shouldFocusError: false,
    defaultValues: (restore?.values as TakenFormValues | undefined) ?? defaults(),
  })
  const draft = useSessionFormDraft(draftKey, form)
  const values = useWatch({ control: form.control })
  // Validated details of the last submit. The mutation reuses its action id while they match,
  // so a change after an unconfirmed save starts a new one.
  const [submitted, setSubmitted] = useState<string | null>(() =>
    restore ? JSON.stringify(schema.safeParse(restore.values).data ?? null) : null,
  )
  const changedSinceSave =
    uncertain && submitted !== JSON.stringify(schema.safeParse(values).data ?? null)

  const today = now.slice(0, 10)
  const nowAllowed = isTakenDateAllowed(today, dose.dueAt)
  const takenAt = values.when === 'now' && !nowAllowed ? null : takenAtLocal(values, now, scheduled)
  const timeChanged = !!saved && takenAt !== saved.local
  const quantityChanged = !!saved && parseQuantity(values.quantity ?? '') !== saved.quantity
  const changed = timeChanged || quantityChanged
  const savedDate = saved?.local.slice(0, 10)
  const offset = timeChanged
    ? `Saved ${saved.local.slice(11)}${savedDate === today ? '' : ` ${formatShortDay(savedDate as string, today)}`}`
    : takenAt
      ? offsetLabel(takenAt, dose.dueAt)
      : ''
  // Opens by itself when there is no Now to start from, unless a retry or review brings its time.
  const [timeOpen, setTimeOpen] = useState(restore || saved ? false : undefined)
  const formRef = useRef<HTMLFormElement>(null)
  const reportChange = useEffectEvent((next: boolean) => onChange?.(next))
  useEffect(() => reportChange(changed), [changed])

  async function save(details: TakenFormOutput) {
    // Enter on an unchanged review has nothing to save.
    if (saved && !changed) return
    setSubmitted(JSON.stringify(details))
    await onSubmit(details, {
      values: form.getValues(),
      now,
      ...(saved && { savedAmount: saved.quantity }),
    })
  }

  function cancel() {
    if (saved) {
      form.reset(defaults())
      setTimeOpen(false)
    }
    onCancel?.()
    requestAnimationFrame(() => formRef.current?.querySelector('button')?.focus())
  }

  function focusFirstInvalid(errors: FieldErrors<TakenFormValues>) {
    const first = screenOrder.find((name) => errors[name])
    if (!first) return
    // A closed Taken at row has no control to focus, and would hide its error.
    if (first !== 'quantity') flushSync(() => setTimeOpen(true))
    form.setFocus(first)
  }

  return (
    <>
      <form
        ref={formRef}
        id={id}
        noValidate
        hidden={!open}
        className="basis-full"
        // Wrapped so building the handler during render never touches the submit ref.
        onSubmit={(event) => void form.handleSubmit(save, focusFirstInvalid)(event)}
        aria-busy={saving}
        onKeyDown={(event: KeyboardEvent<HTMLFormElement>) => {
          // Picker popups are portaled; their Escape only closes the popup.
          const inForm = event.currentTarget.contains(event.target as Node)
          if (event.key === 'Escape' && !saving && inForm) {
            event.preventDefault()
            onOpen(false)
          }
        }}
      >
        <FieldSet disabled={saving || (!!saved && reviewRequired)} className="min-w-0 gap-4.5">
          <FieldLegend className="sr-only">What you took: {medicine.label}</FieldLegend>
          {/* Closing the drawer is this form's Clear form: dismissal discards the draft. */}
          {draft.restored && (
            <p className="text-body-sm text-muted-foreground">{saveMessages.draftRestored}</p>
          )}
          <Card className="gap-0 py-0">
            <TakenTimeRow
              form={form}
              values={values}
              open={timeOpen ?? !nowAllowed}
              onOpenChange={setTimeOpen}
              triggerRef={takenAtRef}
              local={takenAt}
              now={now}
              scheduled={scheduled}
              dueAt={dose.dueAt}
              days={takenDayOptions({ today, dueAt: dose.dueAt, saved: savedDate })}
              offset={offset}
              saving={saving}
            />
            <TakenAmountField
              id={id}
              control={form.control}
              unit={medicine.unit}
              saving={saving}
              saved={
                saved && quantityChanged ? quantityLabel(saved.quantity, medicine.unit) : undefined
              }
            />
          </Card>
          <DoseStrength
            medicine={medicine}
            takenAt={takenAt}
            saved={dose.status === 'Taken' || dose.status === 'Skipped' ? dose.record : undefined}
          />
          {open && (!saved || changed) && (
            <PinnedActions slot={actionsSlot}>
              {!saving && (
                <DoseSaveProblem
                  id={`${id}-problem`}
                  outcome="Taken"
                  problem={problem}
                  offline={offline}
                  changed={changedSinceSave}
                />
              )}
              <Button
                type="submit"
                form={id}
                size="drawer"
                className="w-full whitespace-normal"
                disabled={saving || offline || reviewRequired || !takenAt}
                aria-describedby={!saving && (problem || offline) ? `${id}-problem` : undefined}
              >
                {saving
                  ? 'Saving...'
                  : offline
                    ? saveMessages.connectToSave
                    : !takenAt
                      ? 'Choose when you took it'
                      : saved
                        ? uncertain && !changedSinceSave
                          ? 'Try saving changes again'
                          : 'Save changes'
                        : uncertain && !changedSinceSave
                          ? 'Try saving as taken again'
                          : 'Save as taken'}
              </Button>
              {onCancel && (
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  disabled={saving}
                  onClick={cancel}
                >
                  Cancel
                </Button>
              )}
            </PinnedActions>
          )}
        </FieldSet>
      </form>
    </>
  )
}
