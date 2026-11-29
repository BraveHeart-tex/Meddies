'use client'

import { useCallback, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  formatQuantity,
  parseQuantity,
  quantityProblem,
  type MedicineType,
} from '@/lib/quantity-policy'
import { saveMessages } from '@/lib/save-messages'
import { useKnownOffline } from '@/lib/use-known-offline'
import { isTakenDateAllowed, type DoseOccurrence } from './contract'
import { instantOf, localMinute } from './taken-form-schema'
import { useSchedulingClock } from './scheduling-clock'
import { DoseSaveProblem } from './dose-save-problem'
import type { DoseCommand, PinnedCorrection, SaveProblem } from './dose-saves'

type TakenDose = Extract<DoseOccurrence, { status: 'Taken' }>

/** The first disclosure pins both saved facts across edits and background reads. */
export function useTakenAmount({
  unit,
  saving,
  needsReview,
  problem,
  retry,
  onPin,
  onCancel,
  onSave,
}: {
  unit: MedicineType
  saving: boolean
  needsReview: boolean
  problem: SaveProblem | null
  retry: { quantity: number; takenAt: string } | null
  onPin: (pin: PinnedCorrection) => void
  onCancel: () => void
  onSave: (command: DoseCommand, savedAmount: number, value: string) => Promise<void>
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const setInput = useCallback((node: HTMLInputElement | null) => {
    input.current = node
    node?.focus()
  }, [])
  const setTrigger = useCallback((node: HTMLButtonElement | null) => {
    trigger.current = node
  }, [])
  const offline = useKnownOffline()
  const clock = useSchedulingClock()
  const [open, setOpen] = useState(false)
  const [timeOpen, setTimeOpen] = useState(false)
  const timeTrigger = useRef<HTMLButtonElement>(null)
  const setTimeTrigger = useCallback((node: HTMLButtonElement | null) => {
    timeTrigger.current = node
  }, [])
  const [time, setTime] = useState<{ local: string; shortcut?: 'scheduled' | 'now' } | null>(null)
  const [timeIssue, setTimeIssue] = useState<string>()
  const [draft, setDraft] = useState<{
    dose: TakenDose
    savedAmount: number
    value: string
  } | null>(null)
  const [invalid, setInvalid] = useState(false)
  const quantity = draft ? parseQuantity(draft.value) : null
  const recordedAt = draft?.dose.record.takenAt
  const timeChanged = !!(time && recordedAt && time.local !== localMinute(recordedAt))
  const takenAt = timeChanged ? instantOf(time.local).toISOString() : recordedAt
  const changed = draft !== null && (quantity !== draft.savedAmount || timeChanged)
  const changedSinceSave = quantity !== retry?.quantity || takenAt !== retry?.takenAt

  function reset() {
    setOpen(false)
    setTimeOpen(false)
    setTime(null)
    setTimeIssue(undefined)
    setDraft(null)
    setInvalid(false)
  }

  function pin(dose: TakenDose) {
    if (draft) return
    onPin({ outcome: 'Taken', revision: dose.record.revision ?? 0 })
    setDraft({
      dose,
      savedAmount: dose.record.quantity,
      value: formatQuantity(dose.record.quantity, unit),
    })
  }

  function submit() {
    if (!draft || !takenAt || !changed || saving || offline || needsReview) return
    if (timeChanged) {
      const issue = !isTakenDateAllowed(time.local.slice(0, 10), draft.dose.dueAt)
        ? 'Choose a date within a day of the dose.'
        : Date.parse(takenAt) > clock.now().getTime()
          ? 'Choose a time that has passed.'
          : undefined
      if (issue) {
        setTimeIssue(issue)
        setTimeOpen(true)
        return
      }
    }
    if (quantity === null || quantityProblem(draft.value, unit)) {
      setInvalid(true)
      if (open) input.current?.focus()
      else setOpen(true)
      return
    }
    if (timeChanged) setTimeOpen(true)
    void onSave({ outcome: 'Taken', takenAt, quantity }, draft.savedAmount, draft.value)
  }

  return {
    id,
    setInput,
    setTrigger,
    open,
    value: draft?.value,
    changed,
    quantityChanged: draft !== null && quantity !== draft.savedAmount,
    issue: invalid && draft ? quantityProblem(draft.value, unit) : null,
    toggle(dose: TakenDose) {
      pin(dose)
      setOpen(!open)
    },
    reviewedDose: draft?.dose,
    time,
    timeIssue,
    timeOpen,
    setTimeTrigger,
    toggleTime(dose: TakenDose) {
      pin(dose)
      setTimeOpen(!timeOpen)
    },
    closeTime() {
      setTimeOpen(false)
      timeTrigger.current?.focus()
    },
    changeTime(next: NonNullable<typeof time>) {
      setTime(next)
      setTimeIssue(undefined)
    },
    submit,
    reset,
    restore(dose: TakenDose, saved: { takenAt: string; quantity: number; savedAmount: number }) {
      setDraft({
        dose,
        savedAmount: saved.savedAmount,
        value: formatQuantity(saved.quantity, unit),
      })
      if (saved.takenAt !== dose.record.takenAt) {
        setTime({ local: localMinute(saved.takenAt) })
        setTimeOpen(true)
      }
    },
    change(value: string) {
      if (draft) setDraft({ ...draft, value })
    },
    footer: changed && (
      <>
        {!saving && !needsReview && (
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
          form={`${id}-form`}
          size="drawer"
          className="mt-1.5 w-full whitespace-normal"
          disabled={saving || offline || needsReview}
          aria-describedby={
            !saving && !needsReview && (problem || offline) ? `${id}-problem` : undefined
          }
        >
          {saving
            ? 'Saving...'
            : offline
              ? saveMessages.connectToSave
              : problem?.kind === 'uncertain' && !changedSinceSave
                ? 'Try saving changes again'
                : 'Save changes'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={saving}
          onClick={() => {
            const target = timeChanged ? timeTrigger : trigger
            reset()
            onCancel()
            target.current?.focus()
          }}
        >
          Cancel
        </Button>
      </>
    ),
  }
}

export type TakenAmount = ReturnType<typeof useTakenAmount>
