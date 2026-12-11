'use client'

import { ChevronDownIcon, InfoIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Item } from '@/components/ui/item'
import { LoadingSection } from '@/components/ui/skeleton'
import { deferredComponent, type DeferredLoad } from '@/lib/deferred-component'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { saveMessages } from '@/lib/save-messages'
import { useKnownOffline } from '@/lib/use-known-offline'
import { istanbulDate } from './contract'
import { DoseDrawer } from './dose-drawer'
import { PlaceholderPrimary, TakenAtPlaceholder } from './dose-form-placeholder'
import { doseSaveKey } from './dose-saves'
import { DoseStatusLine } from './dose-status-line'
import type { GroupDoseDraft } from './group-dose-actions'
import { PinnedActions, type ActionsSlot } from './pinned-actions'
import { useSchedulingClock } from './scheduling-clock'
import { localMinute } from './taken-time'
import { useCurrentMinute } from './use-current-minute'
import { useDoseSaves } from './use-dose-outcome-mutation'

type GroupDoseFormProps = {
  draft: GroupDoseDraft
  restored: boolean
  update: (patch: Partial<GroupDoseDraft>) => void
  close: () => void
  actionsSlot: ActionsSlot
  timeRef: React.RefObject<HTMLButtonElement | null>
}

// The group form and its form libraries stay off Today's first load (#660); the drawer opens at
// once and its placeholder holds the form's place until they arrive (#762).
export const groupDoseForm = deferredComponent<GroupDoseFormProps>(
  () => import('./group-dose-form').then((module) => module.GroupDoseForm),
  GroupDoseFormPlaceholder,
)
const GroupDoseForm = groupDoseForm.Deferred

/** The group drawer: its title and status line, and the group form or its placeholder. */
export function GroupDoseDrawer(props: Omit<GroupDoseFormProps, 'actionsSlot' | 'timeRef'>) {
  const { draft, close } = props
  const saves = useDoseSaves()
  const clock = useSchedulingClock()
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null)
  const timeRef = useRef<HTMLButtonElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  // A drawer opened before the form loaded takes focus on its title. Whichever comes second, the
  // form's arrival or that opening focus, moves it on to Taken at, where a drawer opened once
  // loaded starts; focus she moved herself stays.
  const loaded = groupDoseForm.useLoaded()
  const opening = useRef(true)
  useEffect(() => {
    const moved = (event: FocusEvent) => {
      const title = titleRef.current
      if (
        title &&
        event.target !== title &&
        title.closest('[role="dialog"]')?.contains(event.target as Node)
      )
        opening.current = false
    }
    document.addEventListener('focusin', moved)
    return () => document.removeEventListener('focusin', moved)
  }, [])
  useEffect(() => {
    const title = titleRef.current
    if (!loaded || !title || !opening.current) return
    const handOff = () => {
      if (opening.current) timeRef.current?.focus()
      opening.current = false
    }
    if (document.activeElement === title) return handOff()
    title.addEventListener('focus', handOff, { once: true })
    return () => title.removeEventListener('focus', handOff)
  }, [loaded])
  return (
    <DoseDrawer
      open
      saving={draft.members.some(({ dose }) => saves.get(doseSaveKey(dose))?.pending)}
      triggerId="group-dose-actions"
      title={`${draft.members.length} doses`}
      description=""
      onClose={close}
      titleRef={titleRef}
      initialFocus={() => timeRef.current}
      footer={<div ref={setActionsSlot} className="contents" />}
    >
      {!draft.started && (
        <DoseStatusLine
          dose={draft.members[0].dose}
          today={istanbulDate(clock.now())}
          savingOutcome={null}
          unconfirmed={false}
        />
      )}
      <GroupDoseForm {...props} actionsSlot={actionsSlot} timeRef={timeRef} />
    </DoseDrawer>
  )
}

/**
 * The group form's place while its code loads or failed to load (#762): the Taken at placeholder
 * and each medication's amount where the form lays them out, and its primary disabled, Connect to
 * save while known offline, or Try again after a failed load (`DoseFormPlaceholder`'s rules).
 */
function GroupDoseFormPlaceholder({
  draft,
  restored,
  actionsSlot,
  failed,
  retry,
}: GroupDoseFormProps & DeferredLoad) {
  const now = useCurrentMinute(!draft.started, draft.now)
  const offline = useKnownOffline()
  const first = draft.members[0].dose
  const all = draft.members.length === 2 ? 'both' : `all ${draft.members.length}`
  const taken = draft.outcome === 'Taken'
  return (
    <LoadingSection
      label={offline || failed ? '' : 'Loading dose details'}
      className="flex flex-col gap-4.5"
    >
      {restored && (
        <p className="text-body-sm text-muted-foreground">{saveMessages.draftRestored}</p>
      )}
      {taken ? (
        <>
          {draft.time.when === 'now' && now < localMinute(first.dueAt) && (
            <Alert>
              <InfoIcon aria-hidden="true" />
              <AlertDescription>Saving now records an early dose.</AlertDescription>
            </Alert>
          )}
          <Card aria-hidden="true" className="gap-0 py-0">
            <TakenAtPlaceholder offset />
            {draft.members.map(({ dose, medicine }) => {
              const quantity = parseQuantity(draft.amounts[dose.id])
              return (
                // The border sits outside the row, as on the form's collapsible rows.
                <div key={dose.id} className="not-last:border-b">
                  <Item className="min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4">
                    <span className="min-w-0 flex-1 font-extrabold [overflow-wrap:anywhere]">
                      {medicine.label}
                    </span>
                    <span className="font-semibold text-muted-foreground">
                      {quantity ? quantityLabel(quantity, medicine.unit) : draft.amounts[dose.id]}
                    </span>
                    <ChevronDownIcon className="size-5 shrink-0 text-muted-foreground" />
                  </Item>
                </div>
              )
            })}
          </Card>
        </>
      ) : (
        <Alert>
          <InfoIcon aria-hidden="true" />
          <AlertDescription>Skip {all}?</AlertDescription>
        </Alert>
      )}
      <PinnedActions slot={actionsSlot}>
        <PlaceholderPrimary
          label={`Save ${all} as ${draft.outcome.toLowerCase()}`}
          failed={failed}
          retry={retry}
        />
        <Button variant="ghost" className="w-full" disabled>
          I {taken ? 'skipped' : 'took'} {all} instead
        </Button>
      </PinnedActions>
    </LoadingSection>
  )
}
