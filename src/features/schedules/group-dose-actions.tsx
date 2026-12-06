'use client'

import { Check } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import type { Medicine } from '@/features/medicines/contract'
import { discardSessionFormDraft, readSessionDraft, writeSessionDraft } from '@/lib/session-drafts'
import { deferredComponent } from '@/lib/deferred-component'
import { istanbulDate, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { doseSaveKey } from './dose-saves'
import { useDoseSaves } from './use-dose-outcome-mutation'
import type { TakenFormValues } from './taken-form-schema'

export type GroupDoseDraft = {
  members: { dose: DoseOccurrence; medicine: Medicine }[]
  amounts: Record<string, string>
  time: TakenFormValues
  outcome: 'Taken' | 'Skipped'
  records: Record<string, DoseOutcomeRecord>
  reviewed?: string[]
  started: boolean
  now?: string
}
const draftKey = 'group-dose-drawer'
const drawer = deferredComponent(() =>
  import('./group-dose-drawer').then((module) => module.GroupDoseDrawer),
)
const GroupDoseDrawer = drawer.Deferred

/** Eligible doses are pinned when opened; the session draft survives navigation and day rollover. */
export function useGroupDoseActions(doses: DoseOccurrence[], medicines: Medicine[], date: string) {
  const client = useQueryClient()
  const saves = useDoseSaves()
  const [draft, setDraft] = useState(
    () => readSessionDraft<GroupDoseDraft>(client, draftKey) ?? null,
  )
  const [restored] = useState(draft !== null)
  const current = useRef(draft)
  drawer.usePreload()
  const update = useCallback(
    (patch: Partial<GroupDoseDraft>) => {
      if (!current.current) return
      const next = { ...current.current, ...patch }
      current.current = next
      writeSessionDraft(client, draftKey, next)
      setDraft(next)
    },
    [client],
  )
  const close = useCallback(() => {
    current.current = null
    discardSessionFormDraft(client, draftKey)
    setDraft(null)
    requestAnimationFrame(() =>
      (
        document.getElementById('group-dose-actions') ?? document.getElementById('today-heading')
      )?.focus(),
    )
  }, [client])
  const eligible = doses.filter(
    (dose) =>
      !saves.pendingDose(doseSaveKey(dose)) && medicines.some(({ id }) => id === dose.medicineId),
  )
  const trigger =
    eligible.length >= 2 && istanbulDate(new Date(eligible[0].dueAt)) <= date ? (
      <Button
        id="group-dose-actions"
        size="lg"
        className="w-full"
        aria-haspopup="dialog"
        aria-expanded={draft !== null}
        onClick={() => {
          const next: GroupDoseDraft = {
            members: eligible.map((dose) => ({
              dose,
              medicine: medicines.find(({ id }) => id === dose.medicineId)!,
            })),
            amounts: Object.fromEntries(eligible.map((dose) => [dose.id, String(dose.quantity)])),
            time: { when: 'now', date: '', time: '', quantity: '1' },
            outcome: 'Taken',
            records: {},
            started: false,
          }
          current.current = next
          writeSessionDraft(client, draftKey, next)
          setDraft(next)
        }}
      >
        <Check aria-hidden="true" data-icon="inline-start" />
        {eligible.length === 2 ? 'I took both' : `I took all ${eligible.length}`}
      </Button>
    ) : null
  return {
    trigger,
    drawer: draft && (
      <GroupDoseDrawer draft={draft} restored={restored} update={update} close={close} />
    ),
  }
}
