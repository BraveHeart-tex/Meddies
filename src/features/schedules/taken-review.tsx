'use client'

import { useRef } from 'react'
import type { Medicine } from '@/features/medicines/contract'
import type { DoseOccurrence } from './contract'
import type { SaveProblem } from './dose-saves'
import { TakenFacts } from './taken-facts'
import { TakenForm } from './taken-form'
import type { TakenFormOutput } from './taken-form-schema'

/**
 * A Taken review's facts, or the existing editor its Taken at row opens on the saved values
 * until the time panel (#518) and inline Amount (#523) ship. Opening moves focus to the saved
 * Taken at choice. The parent owns the correction pin, saving and closing.
 */
export function TakenReview({
  dose,
  editing,
  medicine,
  today,
  saving,
  reviewRequired,
  problem,
  onEditing,
  onSubmit,
}: {
  dose: DoseOccurrence
  /** The dose as it was when Taken at opened the editor, or null. */
  editing: DoseOccurrence | null
  medicine: Medicine
  today: string
  saving: boolean
  reviewRequired: boolean
  problem: SaveProblem | null
  onEditing: (open: boolean) => void
  onSubmit: (details: TakenFormOutput) => Promise<void>
}) {
  const root = useRef<HTMLDivElement>(null)
  if (dose.status !== 'Taken' && editing?.status !== 'Taken') return null
  return (
    <div ref={root} className="contents">
      {editing?.status === 'Taken' ? (
        <TakenForm
          dose={editing}
          medicine={medicine}
          open
          saving={saving}
          reviewRequired={reviewRequired}
          problem={problem}
          mode="edit"
          onOpen={onEditing}
          onSubmit={onSubmit}
        />
      ) : (
        dose.status === 'Taken' &&
        !editing && (
          <TakenFacts
            dose={dose}
            unit={medicine.unit}
            today={today}
            disabled={saving}
            onChangeTime={() => {
              onEditing(true)
              // The editor replaces the facts; its saved Taken at choice takes focus.
              requestAnimationFrame(() =>
                root.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus(),
              )
            }}
          />
        )
      )}
    </div>
  )
}
