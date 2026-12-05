'use client'

import { useId, useState, type KeyboardEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { DoseStrength } from '@/features/medicines/dose-strength'
import { InfoIcon } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { FieldLegend, FieldSet } from '@/components/ui/field'
import { Card } from '@/components/ui/card'
import { useKnownOffline } from '@/lib/use-known-offline'
import { useSessionFormDraft } from '@/lib/use-session-form-draft'
import type { Medicine } from '@/features/medicines/contract'
import { saveMessages } from '@/lib/save-messages'
import { isTakenDateAllowed, type DoseOccurrence } from './contract'
import { DoseSaveProblem } from './dose-save-problem'
import { TakenAmountField } from './taken-amount-field'
import { TakenTimeRow } from './taken-time-row'
import { PinnedActions, type ActionsSlot } from './pinned-actions'
import { useCurrentMinute } from './use-current-minute'
import type { AttemptForm, SaveProblem } from './dose-saves'
import {
  instantOf,
  localMinute,
  takenAtLocal,
  takenDayOptions,
  takenFormDefaults,
  takenFormSchema,
  type TakenFormOutput,
  type TakenFormValues,
} from './taken-form-schema'

/** How far the intake is from the scheduled time: '25 min after scheduled'. */
export function offsetLabel(local: string, dueAt: string) {
  const minutes = Math.round((instantOf(local).getTime() - new Date(dueAt).getTime()) / 60000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes === 0) return 'Same as scheduled'
  const size = Math.abs(minutes)
  const span =
    size < 60 ? `${size} min` : `${Math.floor(size / 60)} h${size % 60 ? ` ${size % 60} min` : ''}`
  return `${span} ${minutes > 0 ? 'after' : 'before'} scheduled`
}

const screenOrder = ['when', 'date', 'time', 'quantity'] as const

/**
 * Actual intake details for a Taken outcome, recorded first or changed from Skipped. Values stay
 * here; the parent's mutation owns saving, the duplicate lock, retry identity and errors.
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
  })
  const form = useForm<TakenFormValues, unknown, TakenFormOutput>({
    resolver: zodResolver(schema),
    // The row's pickers register after Amount, so focus follows screen order instead (onInvalid).
    shouldFocusError: false,
    defaultValues:
      (restore?.values as TakenFormValues | undefined) ??
      takenFormDefaults(
        medicine.unit,
        dose.status === 'Taken' ? dose.record.quantity : dose.quantity,
      ),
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

  // Only Now saves an early dose; another chosen time shows its own offset instead.
  const earlyNow = values.when === 'now' && now < scheduled
  const today = now.slice(0, 10)
  const nowAllowed = isTakenDateAllowed(today, dose.dueAt)
  const takenAt = values.when === 'now' && !nowAllowed ? null : takenAtLocal(values, now, scheduled)
  const offset = takenAt ? offsetLabel(takenAt, dose.dueAt) : ''
  // Opens by itself when there is no Now to start from, unless a retry brings its own time.
  const [timeOpen, setTimeOpen] = useState(restore ? false : undefined)

  async function save(details: TakenFormOutput) {
    setSubmitted(JSON.stringify(details))
    await onSubmit(details, { values: form.getValues(), now })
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
        <FieldSet disabled={saving} className="min-w-0 gap-4.5">
          <FieldLegend className="sr-only">What you took: {medicine.label}</FieldLegend>
          {/* Closing the drawer is this form's Clear form: dismissal discards the draft. */}
          {draft.restored && (
            <p className="text-body-sm text-muted-foreground">{saveMessages.draftRestored}</p>
          )}
          {earlyNow && (
            <Alert>
              <InfoIcon aria-hidden="true" />
              <AlertDescription>Saving now records an early dose.</AlertDescription>
            </Alert>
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
              days={takenDayOptions({ today, dueAt: dose.dueAt })}
              offset={offset}
              saving={saving}
            />
            <TakenAmountField id={id} control={form.control} unit={medicine.unit} saving={saving} />
          </Card>
          <DoseStrength
            medicine={medicine}
            takenAt={takenAt}
            saved={dose.status === 'Taken' || dose.status === 'Skipped' ? dose.record : undefined}
          />
          {open && (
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
                      : uncertain && !changedSinceSave
                        ? 'Try saving as taken again'
                        : 'Save as taken'}
              </Button>
            </PinnedActions>
          )}
        </FieldSet>
      </form>
    </>
  )
}
