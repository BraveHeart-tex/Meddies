'use client'

import { ChevronRight } from 'lucide-react'
import type { Ref, ReactNode } from 'react'
import { rowPressClassName } from '@/components/ui/press-feedback'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import type { Medicine } from '@/features/medicines/contract'
import { medicineForDose } from '@/features/medicines/dose-strength'
import { TypeTile } from '@/features/medicines/type-tile'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { quantityLabel } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import { DoseFacts } from './dose-facts'
import { istanbulDate, type DoseOccurrence } from './contract'
import { DoseActions, type DoseDrawerOpener } from './dose-actions'
import { doseSaveKey } from './dose-saves'
import { DoseStatusBadge } from './dose-status-badge'
import { UpNextHeader } from './next-dose'
import { useDoseSaves } from './use-dose-outcome-mutation'

export const todayRowClassName = cn(
  'grid grid-cols-[2.75rem_minmax(0,1fr)_auto] gap-x-2.5 px-3.5 py-2.5 max-[360px]:grid-cols-[2.75rem_minmax(0,1fr)] [&_[data-slot=alert]]:col-span-full',
  rowPressClassName,
)

const upNextStatusId = 'up-next-status'

/**
 * The Up next card for doses due together is a run of items in Today's list, each painting its
 * slice of the card, so a dose moving between the card and a group keeps its row mounted: its
 * drawer stays open and its focus stays put (238·A1). The slices touch: each row cancels the
 * list's gap.
 */
const cardSlice = 'border-x border-transparent bg-accent'

/** The card's top, with the status and due time its doses share. */
export function UpNextTop({ dose, date }: { dose: DoseOccurrence; date: string }) {
  return (
    <li
      role="presentation"
      className={cn(cardSlice, 'rounded-t-3xl border-t pt-5 pb-4 [--card-spacing:--spacing(5)]')}
    >
      <UpNextHeader dose={dose} date={date} statusId={upNextStatusId} />
    </li>
  )
}

/** The card's bottom edge. */
export const UpNextBottom = ({ children }: { children?: ReactNode }) => (
  <li
    role="presentation"
    className={cn(cardSlice, '-mt-2.5 rounded-b-3xl border-b', children ? 'px-5 pt-3 pb-5' : 'h-5')}
  >
    {children}
  </li>
)

/** A scheduled dose on Today: a card in its group, or a row in the Up next card (`upNext`). */
export function TodayDoseRow({
  dose,
  medicine: currentMedicine,
  date,
  upNext = false,
  opener,
  onRecorded,
}: {
  dose: DoseOccurrence
  medicine?: Medicine
  /** Today, in Istanbul time. */
  date: string
  upNext?: boolean
  opener?: Ref<DoseDrawerOpener>
  onRecorded: () => void
}) {
  // Saves belong to the session, so their badges survive leaving Today (#127).
  const saves = useDoseSaves()
  const pending = saves.pendingDose(doseSaveKey(dose))
  const done = dose.status === 'Taken' || dose.status === 'Skipped'
  const medicine = currentMedicine && medicineForDose(currentMedicine, done ? dose.record : {})
  const name = medicine?.label ?? 'Medication'
  const unit = medicine?.unit ?? 'tablet'
  // Yesterday's unresolved doses show their short day (#275).
  const dueDate = istanbulDate(new Date(dose.dueAt))
  const dueDay = dueDate === date ? '' : formatShortDay(dueDate, date)
  const recordedAt =
    dose.status === 'Taken'
      ? dose.record.takenAt
      : dose.status === 'Skipped'
        ? dose.record.recordedAt
        : ''
  // The card's other day: when it was taken or skipped, else when it was due (644·C1, C2).
  const otherDay = recordedAt
    ? istanbulDate(new Date(recordedAt)) === date
      ? ''
      : formatShortDay(recordedAt, date)
    : dueDay
  // A changed amount replaces the planned one (644·C2).
  const changed = dose.status === 'Taken' && dose.record.quantity !== dose.quantity
  const amount = quantityLabel(changed ? dose.record.quantity : dose.quantity, unit)
  // A saving card has the plain border; one that might not have saved keeps attention (644·C5).
  const attention =
    (dose.status === 'Not logged' || dose.status === 'Due now') && (!pending || pending.unconfirmed)
  const badge = (
    <DoseStatusBadge
      className={cn('max-w-full whitespace-normal', upNext && 'mt-1 self-start')}
      id={`dose-status-${dose.id}`}
      pending={pending}
      status={dose.status}
      time={recordedAt ? <time dateTime={recordedAt}>{formatTime(recordedAt)}</time> : undefined}
    />
  )
  return (
    <li data-dose-id={dose.id} className={upNext ? cn(cardSlice, '-mt-2.5 px-3') : undefined}>
      <Item
        variant={upNext ? 'default' : attention ? 'attention' : 'card'}
        className={
          upNext
            ? 'min-h-14 gap-x-3 gap-y-0 rounded-xl border-0 px-2 py-1 has-[[data-pressing]]:bg-accent-pressed has-[[data-pressing]]:delay-80'
            : todayRowClassName
        }
      >
        {upNext ? (
          medicine && <TypeTile type={medicine.unit} size="md" onAccent />
        ) : (
          <span
            aria-hidden="true"
            className={cn('font-extrabold', done && 'text-muted-foreground')}
          >
            <time dateTime={dose.dueAt}>{formatTime(dose.dueAt)}</time>
          </span>
        )}
        <ItemContent className="min-w-0 gap-0.5">
          <ItemTitle className={cn(upNext && 'text-body-lg')}>
            <h4 id={`dose-${dose.id}`} tabIndex={-1} className="outline-none">
              <span className="sr-only">
                {formatTime(dose.dueAt)}
                {dueDay && ` on ${dueDay}`} ·{' '}
              </span>
              {name}
            </h4>
          </ItemTitle>
          {upNext ? (
            <ItemDescription className="text-secondary-foreground">
              {[medicine?.strength, amount].filter(Boolean).join(' · ')}
            </ItemDescription>
          ) : (
            <DoseFacts strength={medicine?.strength} amount={amount} changed={changed} />
          )}
          {/* The card's header already says the status; a save says its own (238·A1). */}
          {upNext && pending && badge}
        </ItemContent>
        {upNext ? (
          medicine && (
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-accent-foreground" />
          )
        ) : (
          <div className="flex flex-col items-end gap-1 max-[360px]:col-start-2 max-[360px]:items-start">
            {badge}
            {otherDay && (
              <span className="px-2.5 text-label text-muted-foreground">{otherDay}</span>
            )}
          </div>
        )}
        {medicine && (
          <DoseActions
            dose={dose}
            medicine={medicine}
            appearance="row"
            todayDate={date}
            describedBy={upNext && !pending ? upNextStatusId : `dose-status-${dose.id}`}
            opener={opener}
            onRecorded={onRecorded}
          />
        )}
      </Item>
    </li>
  )
}
