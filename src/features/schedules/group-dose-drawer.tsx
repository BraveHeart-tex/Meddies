'use client'

import { InfoIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Controller } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { FieldLegend, FieldSet } from '@/components/ui/field'
import { useKnownOffline } from '@/lib/use-known-offline'
import { saveMessages } from '@/lib/save-messages'
import { parseQuantity } from '@/lib/quantity-policy'
import { currentRecord } from './queries'
import { istanbulDate } from './contract'
import { DoseDrawer } from './dose-drawer'
import { DoseStatusLine } from './dose-status-line'
import { GroupDoseResults } from './group-dose-results'
import { GroupDoseAmount } from './group-dose-amount'
import type { GroupDoseDraft } from './group-dose-actions'
import { saveGroupDoses } from './group-dose-save'
import { doseSaveKey, type DoseCommand } from './dose-saves'
import { useDoseSaves } from './use-dose-outcome-mutation'
import { useSchedulingClock } from './scheduling-clock'
import { useGroupDoseForm } from './use-group-dose-form'
import { TakenTimeRow } from './taken-time-row'
import { offsetLabel, takenDayOptions } from './taken-time'

/** One explicit Save, with shared time and separate amounts; no optimistic recorded outcomes. */
export function GroupDoseDrawer({
  draft,
  restored,
  update,
  close,
}: {
  draft: GroupDoseDraft
  restored: boolean
  update: (patch: Partial<GroupDoseDraft>) => void
  close: () => void
}) {
  const client = useQueryClient()
  const saves = useDoseSaves()
  const clock = useSchedulingClock()
  const id = useId()
  const timeRef = useRef<HTMLButtonElement>(null)
  const first = draft.members[0].dose
  const count = draft.members.length
  const all = count === 2 ? 'both' : `all ${count}`
  const offline = useKnownOffline()
  const saving = draft.members.some(({ dose }) => saves.get(doseSaveKey(dose))?.pending)
  const {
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
  } = useGroupDoseForm(draft, update)
  const [reviewError, setReviewError] = useState('')
  useEffect(() => {
    const stop = draft.members.flatMap(({ dose }) => {
      const key = doseSaveKey(dose)
      return [saves.observe(key), saves.openDrawer(key)]
    })
    return () => stop.forEach((unsubscribe) => unsubscribe())
  }, [draft.members, saves])

  const version = saves.snapshot()
  useEffect(() => {
    if (!draft.started) return
    const records = { ...draft.records }
    let changed = false
    for (const { dose } of draft.members) {
      if (records[dose.id] || draft.reviewed?.includes(dose.id) || saves.get(doseSaveKey(dose)))
        continue
      const record = currentRecord(client, dose)
      if (record) {
        records[dose.id] = record
        changed = true
      }
    }
    if (!changed) return
    update({ records })
    if (draft.members.every(({ dose }) => records[dose.id] || draft.reviewed?.includes(dose.id)))
      close()
  }, [client, saves, version, draft, update, close])

  const unresolved = draft.members.filter(
    ({ dose }) => !draft.records[dose.id] && !draft.reviewed?.includes(dose.id),
  )
  const conflicts = unresolved.filter(({ dose }) => saves.get(doseSaveKey(dose))?.needsReview)
  const uncertain = unresolved.filter(
    ({ dose }) => saves.get(doseSaveKey(dose))?.problem?.kind === 'uncertain',
  )
  const namesOf = (members: typeof unresolved) =>
    new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(
      members.map(({ medicine }) => medicine.label),
    )
  const names = namesOf(uncertain.length ? uncertain : unresolved)
  const rejected = unresolved.filter(({ dose }) => {
    const save = saves.get(doseSaveKey(dose))
    return !save?.needsReview && save?.problem?.kind !== 'uncertain'
  })
  const notSaved = (members: typeof unresolved) =>
    members.length
      ? `${namesOf(members)} ${members.length === 1 ? "wasn't" : "weren't"} saved.`
      : ''
  const problemTitle = [
    notSaved(conflicts),
    uncertain.length ? `${namesOf(uncertain)} might not have saved.` : '',
    notSaved(rejected),
  ]
    .filter(Boolean)
    .join(' ')

  async function review() {
    const checks = await Promise.all(
      conflicts.map(({ dose }) => saves.checkRecorded(dose, () => istanbulDate(clock.now()))),
    )
    if (checks.includes('unknown')) {
      setReviewError("Couldn't check what's saved. Check your connection, then try again.")
      return
    }
    const reviewed = [...(draft.reviewed ?? []), ...conflicts.map(({ dose }) => dose.id)]
    conflicts.forEach(({ dose }) => saves.reviewCurrent(doseSaveKey(dose)))
    update({ reviewed })
    if (unresolved.every(({ dose }) => reviewed.includes(dose.id))) close()
  }

  async function submit() {
    if (saving || offline) return
    if (!draft.started && draft.outcome === 'Taken') {
      let validTime = false
      await form.handleSubmit(() => {
        validTime = true
      }, focusTimeError)()
      if (!validTime) return
      let validAmounts = false
      await amounts.handleSubmit(() => {
        validAmounts = true
      }, focusAmountError)()
      if (!validAmounts) return
    }
    const commands: Record<string, DoseCommand> = {}
    for (const { dose } of unresolved) {
      if (saves.get(doseSaveKey(dose))?.needsReview) continue
      const retry = draft.started && saves.retryDetails(doseSaveKey(dose))
      commands[dose.id] =
        retry ||
        (draft.outcome === 'Skipped'
          ? { outcome: 'Skipped' }
          : {
              outcome: 'Taken',
              takenAt: new Date(`${local}+03:00`).toISOString(),
              quantity: parseQuantity(draft.amounts[dose.id])!,
            })
    }
    const attempt = { ...draft, now, time: form.getValues(), started: true }
    update(attempt)
    const records = { ...draft.records }
    await saveGroupDoses(
      client,
      attempt,
      commands,
      () => istanbulDate(clock.now()),
      (doseId, record) => {
        records[doseId] = record
        update({ records: { ...records } })
      },
    )
    if (draft.members.every(({ dose }) => records[dose.id] || draft.reviewed?.includes(dose.id)))
      close()
  }

  return (
    <DoseDrawer
      open
      saving={saving}
      triggerId="group-dose-actions"
      title={`${count} doses`}
      description=""
      onClose={close}
      initialFocus={() => timeRef.current}
      footer={
        <>
          {offline && (
            <Alert>
              <AlertDescription>{saveMessages.offlineFormDetails}</AlertDescription>
            </Alert>
          )}
          {draft.started && !saving && !offline && unresolved.length > 0 && (
            <Alert variant="destructive">
              <AlertTitle>{problemTitle}</AlertTitle>
              <AlertDescription>
                {reviewError ||
                  (conflicts.length
                    ? saveMessages.doseChanged
                    : uncertain.length
                      ? saveMessages.retrySameSave
                      : 'Check the details, then try again.')}
              </AlertDescription>
            </Alert>
          )}
          <Button
            type={conflicts.length ? 'button' : 'submit'}
            onClick={conflicts.length ? () => void review() : undefined}
            form={id}
            size="drawer"
            className="w-full"
            disabled={saving || offline || (!draft.started && draft.outcome === 'Taken' && !local)}
          >
            {saving
              ? 'Saving...'
              : offline
                ? saveMessages.connectToSave
                : !draft.started && draft.outcome === 'Taken' && !local
                  ? 'Choose when you took it'
                  : conflicts.length
                    ? "Check what's saved"
                    : draft.started
                      ? `Try saving ${names} again`
                      : `Save ${all} as ${draft.outcome.toLowerCase()}`}
          </Button>
          {!draft.started && (
            <Button
              variant="ghost"
              className="w-full"
              onClick={() => update({ outcome: draft.outcome === 'Taken' ? 'Skipped' : 'Taken' })}
            >
              I {draft.outcome === 'Taken' ? 'skipped' : 'took'} {all} instead
            </Button>
          )}
        </>
      }
    >
      {!draft.started && (
        <DoseStatusLine
          dose={first}
          today={istanbulDate(clock.now())}
          savingOutcome={null}
          unconfirmed={false}
        />
      )}
      <form
        id={id}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        aria-busy={saving}
      >
        <FieldSet disabled={saving} className="min-w-0 gap-4.5">
          <FieldLegend className="sr-only">What you took: {count} doses</FieldLegend>
          {restored && (
            <p className="text-body-sm text-muted-foreground">{saveMessages.draftRestored}</p>
          )}
          {draft.started ? (
            <GroupDoseResults draft={draft} />
          ) : draft.outcome === 'Taken' ? (
            <>
              {values.when === 'now' && now < scheduled && (
                <Alert>
                  <InfoIcon aria-hidden="true" />
                  <AlertDescription>Saving now records an early dose.</AlertDescription>
                </Alert>
              )}
              <Card className="gap-0 py-0">
                <TakenTimeRow
                  form={form}
                  values={values}
                  open={timeOpen}
                  onOpenChange={setTimeOpen}
                  triggerRef={timeRef}
                  local={local}
                  now={now}
                  scheduled={scheduled}
                  dueAt={first.dueAt}
                  days={takenDayOptions({ today: now.slice(0, 10), dueAt: first.dueAt })}
                  offset={local ? offsetLabel(local, first.dueAt) : ''}
                  saving={saving}
                />
                {draft.members.map(({ dose, medicine }, index) => (
                  <Controller
                    key={dose.id}
                    name={`amounts.${index}`}
                    control={amounts.control}
                    render={({ field, fieldState }) => (
                      <GroupDoseAmount
                        id={`group-amount-${dose.id}`}
                        medicine={medicine}
                        value={field.value}
                        onChange={field.onChange}
                        inputRef={field.ref}
                        onBlur={field.onBlur}
                        error={fieldState.error?.message}
                        saving={saving}
                        takenAt={local}
                      />
                    )}
                  />
                ))}
              </Card>
            </>
          ) : (
            <Alert>
              <InfoIcon aria-hidden="true" />
              <AlertDescription>Skip {all}?</AlertDescription>
            </Alert>
          )}
        </FieldSet>
      </form>
    </DoseDrawer>
  )
}
