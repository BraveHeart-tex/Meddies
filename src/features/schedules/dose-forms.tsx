'use client'

import type { ComponentProps } from 'react'
import { deferredComponent } from '@/lib/deferred-component'
import type { DoseOccurrence } from './contract'
import type { TakenForm as TakenFormModule } from './taken-form'
import { localMinute } from './taken-time'
import { DoseFormPlaceholder } from './dose-form-placeholder'

type TakenDose = Extract<DoseOccurrence, { status: 'Taken' }>

// The Taken form and its form libraries stay off the screen's first load (#660); an open one
// holds its place until they arrive (#716).
export const takenForm = deferredComponent(
  () => import('./taken-form').then((module) => module.TakenForm),
  ({ open, saved, actionsSlot, failed, retry }) =>
    open && (
      <DoseFormPlaceholder
        slot={actionsSlot}
        label={saved ? 'Save changes' : 'Save as taken'}
        offset
        failed={failed}
        retry={retry}
      />
    ),
)
export const TakenForm = takenForm.Deferred

/** A saved Taken dose's review: the logging form set to `shown`, the intake it started from. */
export function ReviewForm({
  shown,
  ...props
}: Omit<ComponentProps<typeof TakenFormModule>, 'open' | 'saved'> & { shown: TakenDose }) {
  const { revision = 0, takenAt, quantity } = shown.record
  return (
    <TakenForm
      // A new saved intake starts the form again from it.
      key={`${revision}-${takenAt}-${quantity}`}
      {...props}
      open
      saved={{ local: localMinute(takenAt), instant: takenAt, quantity }}
    />
  )
}
