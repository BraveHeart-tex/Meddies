'use client'

import { useState, type ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Check, Clock, InfoIcon, X } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { TypeTile } from '@/features/medicines/type-tile'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { DoseActions } from '@/features/schedules/dose-actions'
import { DoseStatusBadge } from '@/features/schedules/dose-status-badge'
import { DoseStatusLine } from '@/features/schedules/dose-status-line'
import { offsetLabel } from '@/features/schedules/taken-form'
import {
  localMinute,
  takenAtLocal,
  takenDayOptions,
  takenFormDefaults,
  type TakenFormOutput,
  type TakenFormValues,
} from '@/features/schedules/taken-form-schema'
import { TakenTimeRow } from '@/features/schedules/taken-time-row'
import { formatTime } from '@/lib/calendar-date'
import { quantityLabel } from '@/lib/quantity-policy'
import { saveMessages } from '@/lib/save-messages'
import { NOW, TODAY } from '../lab-fixtures'
import { isDue, medicineOf } from './up-next-model'

const NOW_LOCAL = localMinute(NOW)

/** 'both' for two doses, 'all 3' for more. */
export const countWord = (count: number) => (count === 2 ? 'both' : `all ${count}`)

export const doseDetail = (dose: DoseOccurrence) => {
  const { strength, unit } = medicineOf(dose)
  return [strength, quantityLabel(dose.quantity, unit)].filter(Boolean).join(' · ')
}

/** Up next's card with its eyebrow and shared due time; each direction fills the rest. */
export function UpNextCard({ doses, children }: { doses: DoseOccurrence[]; children: ReactNode }) {
  const [first] = doses
  if (!first) return null
  return (
    <Card variant="accent" className="gap-4 [overflow-wrap:anywhere]">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-label leading-none tracking-eyebrow text-accent-foreground uppercase">
          <h3>Up next</h3>
        </CardTitle>
        <p className="flex flex-wrap items-center gap-1.5 text-label font-bold text-accent-foreground [&>svg]:size-3.5">
          <Clock aria-hidden="true" />
          <span>
            {first.status} · <time dateTime={first.dueAt}>{formatTime(first.dueAt)}</time>
          </span>
        </p>
      </CardHeader>
      {children}
    </Card>
  )
}

/** 'I took all 3', or 'I took both'. */
export function TookAllButton({ count }: { count: number }) {
  return (
    <CardContent className="flex">
      <Button size="lg" className="w-full">
        <Check aria-hidden="true" data-icon="inline-start" />I took {countWord(count)}
      </Button>
    </CardContent>
  )
}

/** Today's grouped rows, as production lists them. */
export function TodayLists({ doses }: { doses: DoseOccurrence[] }) {
  const groups = [
    { label: 'To log', rows: doses.filter(isDue) },
    { label: 'Later today', rows: doses.filter(({ status }) => status === 'Upcoming') },
    {
      label: 'Logged',
      rows: doses.filter(({ status }) => status === 'Taken' || status === 'Skipped'),
    },
  ].filter(({ rows }) => rows.length)
  return (
    <section aria-label="Today’s doses" className="flex flex-col gap-3.5">
      {groups.map(({ label, rows }) => (
        <div key={label} className="flex flex-col gap-2.5">
          <h3 className="px-1 text-heading font-extrabold">
            {label} · {rows.length}
          </h3>
          <ul aria-label={label} className="flex flex-col gap-2.5">
            {rows.map((dose) => (
              <DoseRow key={dose.id} dose={dose} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function DoseRow({ dose }: { dose: DoseOccurrence }) {
  const recordedAt = dose.status === 'Taken' ? dose.record.takenAt : ''
  return (
    <Item
      render={<li />}
      variant={isDue(dose) ? 'attention' : 'card'}
      className="grid grid-cols-[2.875rem_minmax(0,1fr)_auto]"
    >
      <time dateTime={dose.dueAt} className="font-extrabold">
        {formatTime(dose.dueAt)}
      </time>
      <ItemContent className="min-w-0 gap-0.75">
        <ItemTitle>{medicineOf(dose).label}</ItemTitle>
        <ItemDescription>{doseDetail(dose)}</ItemDescription>
      </ItemContent>
      <DoseStatusBadge
        id={`dose-status-${dose.id}`}
        status={dose.status}
        time={recordedAt ? <time dateTime={recordedAt}>{formatTime(recordedAt)}</time> : undefined}
      />
      <DoseActions
        dose={dose}
        medicine={medicineOf(dose)}
        appearance="row"
        todayDate={TODAY}
        describedBy={`dose-status-${dose.id}`}
      />
    </Item>
  )
}

/** One Taken at for every dose in the form. All are due together, so the same days are allowed. */
export function SharedTimeRow({ dueAt }: { dueAt: string }) {
  const form = useForm<TakenFormValues, unknown, TakenFormOutput>({
    defaultValues: takenFormDefaults('tablet'),
  })
  const values = useWatch({ control: form.control })
  const [open, setOpen] = useState(false)
  const scheduled = localMinute(dueAt)
  const local = takenAtLocal(values, NOW_LOCAL, scheduled)
  return (
    <TakenTimeRow
      form={form}
      values={values}
      open={open}
      onOpenChange={setOpen}
      local={local}
      now={NOW_LOCAL}
      scheduled={scheduled}
      dueAt={dueAt}
      days={takenDayOptions({ today: TODAY, dueAt })}
      offset={local ? offsetLabel(local, dueAt) : ''}
      saving={false}
    />
  )
}

/** The form for several doses, held open. One Save, pinned in the footer. */
export function GroupDrawer({
  doses,
  footer,
  children,
}: {
  doses: DoseOccurrence[]
  footer: ReactNode
  children: ReactNode
}) {
  const [first] = doses
  if (!first) return null
  return (
    <Drawer open>
      <DrawerContent footer={footer}>
        <DrawerHeader className="flex-row items-center gap-3">
          <DrawerTitle className="min-w-0 flex-1 text-[1.4375rem] leading-[1.1]">
            {doses.length} doses
          </DrawerTitle>
          <DrawerClose
            render={<Button variant="outline" size="icon" className="rounded-full border-border" />}
            aria-label="Close dose details"
          >
            <X aria-hidden="true" data-icon="inline-start" />
          </DrawerClose>
        </DrawerHeader>
        {children}
      </DrawerContent>
    </Drawer>
  )
}

/** Taken for all, with the quiet switch to skipping all under Save (595·S2). */
export function TookAllDrawer({
  doses,
  children,
}: {
  doses: DoseOccurrence[]
  children: ReactNode
}) {
  const [skipped, setSkipped] = useState(false)
  const all = countWord(doses.length)
  return (
    <GroupDrawer
      doses={doses}
      footer={
        <>
          <Button type="button" size="drawer" className="w-full">
            Save {all} as {skipped ? 'skipped' : 'taken'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => setSkipped(!skipped)}
          >
            I {skipped ? 'took' : 'skipped'} {all} instead
          </Button>
        </>
      }
    >
      <DoseStatusLine dose={doses[0]!} today={TODAY} savingOutcome={null} unconfirmed={false} />
      {skipped ? (
        <Alert>
          <InfoIcon aria-hidden="true" />
          <AlertDescription>Skip {all}?</AlertDescription>
        </Alert>
      ) : (
        children
      )}
    </GroupDrawer>
  )
}

/** After Save: what saved stays saved, and only the dose that didn't is left to act on. */
export function PartlySavedDrawer({
  doses,
  problem,
}: {
  doses: DoseOccurrence[]
  problem: 'unconfirmed' | 'changed'
}) {
  const left = doses.find(isDue)
  if (!left) return null
  const { label } = medicineOf(left)
  const unconfirmed = problem === 'unconfirmed'
  return (
    <GroupDrawer
      doses={doses}
      footer={
        <>
          <Alert variant="destructive">
            <AlertTitle>
              {unconfirmed ? `${label} might not have saved.` : `${label} wasn't saved.`}
            </AlertTitle>
            <AlertDescription>
              {unconfirmed ? saveMessages.retrySameSave : saveMessages.doseChanged}
            </AlertDescription>
          </Alert>
          <Button type="button" size="drawer" className="w-full whitespace-normal">
            {unconfirmed ? `Try saving ${label} again` : saveMessages.checkWhatsSaved}
          </Button>
        </>
      }
    >
      <Card className="gap-0 divide-y py-0">
        {doses.map((dose) => (
          <div key={dose.id} className="flex min-h-15 flex-wrap items-center gap-3 px-4 py-2.5">
            <TypeTile type={medicineOf(dose).unit} />
            <div className="min-w-24 flex-1">
              <p className="font-extrabold">{medicineOf(dose).label}</p>
              <p className="text-label font-semibold text-muted-foreground">{doseDetail(dose)}</p>
            </div>
            {/* A dose that changed elsewhere has no known status until she checks it. */}
            {(unconfirmed || dose !== left) && (
              <DoseStatusBadge
                status={dose.status}
                pending={
                  unconfirmed && dose === left
                    ? { id: dose.id, outcome: 'Taken', unconfirmed: true }
                    : undefined
                }
                time={dose.status === 'Taken' ? formatTime(dose.record.takenAt) : undefined}
              />
            )}
          </div>
        ))}
      </Card>
    </GroupDrawer>
  )
}
