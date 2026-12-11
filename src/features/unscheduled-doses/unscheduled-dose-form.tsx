'use client'

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { DoseStrength } from '@/features/medicines/dose-strength'
import type { StrengthSnapshot } from '@/lib/strength-snapshot'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FieldLegend, FieldSet } from '@/components/ui/field'
import type { Medicine } from '@/features/medicines/contract'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { saveMessages } from '@/lib/save-messages'
import { useKnownOffline } from '@/lib/use-known-offline'
import { useSessionFormDraft } from '@/lib/use-session-form-draft'
import type { AttemptForm, SaveProblem } from '../schedules/dose-save-state'
import { DoseSaveProblem } from '../schedules/dose-save-problem'
import {
  takenFormSchema,
  type TakenFormOutput,
  type TakenFormValues,
} from '../schedules/taken-form-schema'
import { agoLabel, takenAtLocal, takenDayOptions } from '../schedules/taken-time'
import { PinnedActions, type ActionsSlot } from '../schedules/pinned-actions'
import { TakenAmountField } from '../schedules/taken-amount-field'
import { TakenTimeRow } from '../schedules/taken-time-row'
import { useCurrentMinute } from '../schedules/use-current-minute'
import { conflictMessage } from './unscheduled-saves'

const screenOrder = ['when', 'date', 'time', 'quantity'] as const

/**
 * What an Unscheduled dose took (595·A6): the Taken at (today or yesterday) and Amount rows, under
 * the Taken form rules with no scheduled time, and how long ago under a chosen minute. Reviewing a
 * saved dose shows no footer until a value differs, or a save problem needs one; a changed amount
 * keeps the saved one under it, with Save changes and Cancel (715·A15). Values stay here; the
 * session save owns saving, retry identity and errors.
 */
export function UnscheduledDoseForm({
  medicine,
  defaults,
  original,
  saving,
  problem,
  conflict,
  labels,
  restore,
  draftKey,
  actionsSlot,
  onActions,
  onChange,
  onCancel,
  onSubmit,
}: {
  medicine: Medicine
  defaults: TakenFormValues
  /** A saved dose's intake: an unchanged minute keeps its exact instant. */
  original?: StrengthSnapshot & { local: string; instant: string; quantity: number }
  saving: boolean
  /** Why the last save was not confirmed; an uncertain retry with unchanged details saves once. */
  problem: SaveProblem | null
  conflict: boolean
  labels: { save: string; retry: string }
  /** An unconfirmed attempt's values and Now minute, so reopening retries it exactly. */
  restore?: AttemptForm
  /** Keeps unsaved values for the session across navigation. */
  draftKey: string | null
  actionsSlot?: ActionsSlot
  /** Whether the form has a footer: always when logging, in review once something differs. */
  onActions?: (shown: boolean) => void
  /** Review only: whether any value differs from what is saved. */
  onChange?: (changed: boolean) => void
  /** Review only: Cancel returned the values to what is saved. */
  onCancel?: () => void
  onSubmit: (details: TakenFormOutput, form: AttemptForm) => void
}) {
  const id = useId()
  // A pending or unconfirmed Now save keeps its minute, so a retry has the same details.
  const uncertain = problem?.kind === 'uncertain'
  const now = useCurrentMinute(!saving && !uncertain, uncertain ? restore?.now : undefined)
  const offline = useKnownOffline()
  const schema = takenFormSchema({ unit: medicine.unit, now, scheduled: now, original })
  const form = useForm<TakenFormValues, unknown, TakenFormOutput>({
    resolver: zodResolver(schema),
    // The row's pickers register after Amount, so focus follows screen order instead (onInvalid).
    shouldFocusError: false,
    defaultValues: (restore?.values as TakenFormValues | undefined) ?? defaults,
  })
  const draft = useSessionFormDraft(draftKey, form)
  const values = useWatch({ control: form.control })
  // Validated details of the last submit; a change after an unconfirmed save starts a new one.
  const [submitted, setSubmitted] = useState<string | null>(() =>
    restore ? JSON.stringify(schema.safeParse(restore.values).data ?? null) : null,
  )
  const changedSinceSave =
    uncertain && submitted !== JSON.stringify(schema.safeParse(values).data ?? null)
  const today = now.slice(0, 10)
  const takenAt = takenAtLocal(values, now, now)
  const quantityChanged = !!original && parseQuantity(values.quantity ?? '') !== original.quantity
  const changed = (!!original && takenAt !== original.local) || quantityChanged
  const actions = !original || changed || conflict || !!problem
  const reportActions = useEffectEvent((shown: boolean) => onActions?.(shown))
  useEffect(() => reportActions(actions), [actions])
  const reportChange = useEffectEvent((next: boolean) => onChange?.(next))
  useEffect(() => reportChange(changed), [changed])
  const [timeOpen, setTimeOpen] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  function cancel() {
    form.reset(defaults)
    setTimeOpen(false)
    onCancel?.()
    requestAnimationFrame(() => formRef.current?.querySelector('button')?.focus())
  }

  function save(details: TakenFormOutput) {
    // Enter on an unchanged review has nothing to save.
    if (!actions) return
    setSubmitted(JSON.stringify(details))
    onSubmit(details, { values: form.getValues(), now })
  }

  function focusFirstInvalid(errors: FieldErrors<TakenFormValues>) {
    const first = screenOrder.find((name) => errors[name])
    if (!first) return
    // A closed Taken at row has no control to focus, and would hide its error.
    if (first !== 'quantity') flushSync(() => setTimeOpen(true))
    form.setFocus(first)
  }

  return (
    <form
      ref={formRef}
      id={id}
      noValidate
      onSubmit={(event) => void form.handleSubmit(save, focusFirstInvalid)(event)}
      aria-busy={saving}
    >
      <FieldSet disabled={saving} className="min-w-0 gap-4.5">
        <FieldLegend className="sr-only">What you took: {medicine.label}</FieldLegend>
        {draft.restored && (
          <p className="text-body-sm text-muted-foreground">{saveMessages.draftRestored}</p>
        )}
        <Card className="gap-0 py-0">
          <TakenTimeRow
            form={form}
            values={values}
            open={timeOpen}
            onOpenChange={setTimeOpen}
            local={takenAt}
            now={now}
            days={takenDayOptions({ today, saved: original?.local.slice(0, 10) })}
            offset={takenAt && values.when !== 'now' ? agoLabel(takenAt, now) : ''}
            saving={saving}
          />
          <TakenAmountField
            id={id}
            control={form.control}
            unit={medicine.unit}
            saving={saving}
            saved={
              original && quantityChanged
                ? quantityLabel(original.quantity, medicine.unit)
                : undefined
            }
          />
        </Card>
        <DoseStrength
          medicine={medicine}
          takenAt={takenAt}
          saved={original && { ...original, takenAt: original.instant }}
        />
        {actions && (
          <PinnedActions slot={actionsSlot}>
            {conflict ? (
              <Alert id={`${id}-problem`} variant="destructive">
                <AlertDescription>{conflictMessage}</AlertDescription>
              </Alert>
            ) : (
              !saving && (
                <DoseSaveProblem
                  id={`${id}-problem`}
                  outcome="Taken"
                  problem={problem}
                  offline={offline}
                  changed={changedSinceSave}
                />
              )
            )}
            <Button
              type="submit"
              form={id}
              size="drawer"
              className="w-full whitespace-normal"
              disabled={saving || offline || conflict}
              aria-describedby={
                !saving && (problem || offline || conflict) ? `${id}-problem` : undefined
              }
            >
              {saving
                ? 'Saving...'
                : offline
                  ? saveMessages.connectToSave
                  : uncertain && !changedSinceSave
                    ? labels.retry
                    : labels.save}
            </Button>
            {changed && (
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
  )
}
