'use client'

import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch, type FieldErrors } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { quantityProblem } from '@/lib/quantity-policy'
import { isTakenDateAllowed } from './contract'
import type { GroupDoseDraft } from './group-dose-actions'
import { takenFormSchema, type TakenFormOutput, type TakenFormValues } from './taken-form-schema'
import { localMinute, takenAtLocal } from './taken-time'
import { useCurrentMinute } from './use-current-minute'

export type GroupAmounts = { amounts: string[] }

/** Shared time and individually validated amounts keep raw Session draft values until Save. */
export function useGroupDoseForm(
  draft: GroupDoseDraft,
  update: (patch: Partial<GroupDoseDraft>) => void,
) {
  const first = draft.members[0]
  const now = useCurrentMinute(!draft.started, draft.now)
  const scheduled = localMinute(first.dose.dueAt)
  const form = useForm<TakenFormValues, unknown, TakenFormOutput>({
    resolver: zodResolver(
      takenFormSchema({ unit: first.medicine.unit, now, scheduled, dueAt: first.dose.dueAt }),
    ),
    defaultValues: draft.time,
    shouldFocusError: false,
  })
  const schema = z.object({ amounts: z.array(z.string()) }).superRefine(({ amounts }, context) => {
    for (const [index, { medicine }] of draft.members.entries()) {
      const problem = quantityProblem(amounts[index], medicine.unit)
      if (problem) context.addIssue({ code: 'custom', message: problem, path: ['amounts', index] })
    }
  })
  const amounts = useForm<GroupAmounts>({
    resolver: zodResolver(schema),
    defaultValues: { amounts: draft.members.map(({ dose }) => draft.amounts[dose.id]) },
    shouldFocusError: false,
  })
  const values = useWatch({ control: form.control })
  const allowed = isTakenDateAllowed(now.slice(0, 10), first.dose.dueAt)
  const [timeOpen, setTimeOpen] = useState(!allowed)
  const local = values.when === 'now' && !allowed ? null : takenAtLocal(values, now, scheduled)
  useEffect(
    () =>
      form.subscribe({
        formState: { values: true },
        callback: ({ values }) => update({ time: values }),
      }),
    [form, update],
  )
  useEffect(
    () =>
      amounts.subscribe({
        formState: { values: true },
        callback: ({ values }) =>
          update({
            amounts: Object.fromEntries(
              draft.members.map(({ dose }, index) => [dose.id, values.amounts[index]]),
            ),
          }),
      }),
    [amounts, update, draft.members],
  )

  function focusTimeError(errors: FieldErrors<TakenFormValues>) {
    const field = (['when', 'date', 'time'] as const).find((name) => errors[name])
    if (!field) return
    flushSync(() => setTimeOpen(true))
    form.setFocus(field)
  }
  function focusAmountError(errors: FieldErrors<GroupAmounts>) {
    const first = draft.members.find((_, index) => errors.amounts?.[index])
    if (first)
      requestAnimationFrame(() => document.getElementById(`group-amount-${first.dose.id}`)?.focus())
  }
  return {
    form,
    amounts,
    values,
    now,
    scheduled,
    local,
    timeOpen,
    setTimeOpen,
    focusTimeError,
    focusAmountError,
  }
}
