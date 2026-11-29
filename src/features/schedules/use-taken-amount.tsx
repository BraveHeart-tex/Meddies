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
import type { DoseOccurrence } from './contract'
import { DoseSaveProblem } from './dose-save-problem'
import type { DoseCommand, PinnedCorrection, SaveProblem } from './dose-saves'

type TakenDose = Extract<DoseOccurrence, { status: 'Taken' }>

/** The first Amount tap pins the saved facts across disclosure and background reads. */
export function useTakenAmount({
  unit,
  saving,
  needsReview,
  problem,
  retryQuantity,
  onPin,
  onCancel,
  onSave,
}: {
  unit: MedicineType
  saving: boolean
  needsReview: boolean
  problem: SaveProblem | null
  retryQuantity: number | undefined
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
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<{
    savedAmount: number
    takenAt: string
    value: string
  } | null>(null)
  const [invalid, setInvalid] = useState(false)
  const quantity = draft ? parseQuantity(draft.value) : null
  const changed = draft !== null && quantity !== draft.savedAmount
  const changedSinceSave = quantity !== retryQuantity

  function reset() {
    setOpen(false)
    setDraft(null)
    setInvalid(false)
  }

  function toggle(dose: TakenDose) {
    if (!draft) {
      onPin({ outcome: 'Taken', revision: dose.record.revision ?? 0 })
      setDraft({
        savedAmount: dose.record.quantity,
        takenAt: dose.record.takenAt,
        value: formatQuantity(dose.record.quantity, unit),
      })
    }
    setOpen(!open)
  }

  function submit() {
    if (!draft || !changed || saving || offline || needsReview) return
    if (quantity === null || quantityProblem(draft.value, unit)) {
      setInvalid(true)
      if (open) input.current?.focus()
      else setOpen(true)
      return
    }
    void onSave(
      { outcome: 'Taken', takenAt: draft.takenAt, quantity },
      draft.savedAmount,
      draft.value,
    )
  }

  return {
    id,
    setInput,
    setTrigger,
    open,
    value: draft?.value,
    changed,
    issue: invalid && draft ? quantityProblem(draft.value, unit) : null,
    toggle,
    submit,
    reset,
    restore({
      takenAt,
      quantity,
      savedAmount,
    }: {
      takenAt: string
      quantity: number
      savedAmount: number
    }) {
      setDraft({ takenAt, savedAmount, value: formatQuantity(quantity, unit) })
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
            reset()
            onCancel()
            trigger.current?.focus()
          }}
        >
          Cancel
        </Button>
      </>
    ),
  }
}

export type TakenAmount = ReturnType<typeof useTakenAmount>
