'use client'

import { ChevronRight } from 'lucide-react'
import type { Ref } from 'react'
import { rowPressClassName } from '@/components/ui/press-feedback'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import type { Medicine } from '@/features/medicines/contract'
import { medicineForDose } from '@/features/medicines/dose-strength'
import { TypeTile } from '@/features/medicines/type-tile'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { quantityLabel } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import { istanbulDate, type DoseOccurrence } from './contract'
import { DoseActions, type DoseDrawerOpener } from './dose-actions'
import { doseSaveKey } from './dose-saves'
import { DoseStatusBadge } from './dose-status-badge'
import { UpNextHeader } from './next-dose'
import { useDoseSaves } from './use-dose-outcome-mutation'

export const todayRowClassName = cn(
  'grid grid-cols-[2.875rem_minmax(0,1fr)_auto] max-[360px]:grid-cols-[2.875rem_minmax(0,1fr)] [&_[data-slot=alert]]:col-span-full',
  rowPressClassName,
)

const upNextStatusId = 'up-next-status'

/**
 * The Up next card for doses due together is a run of items in Today's list, each painting its
 * slice of the card, so a dose moving between the card and a group keeps its row mounted: its
 * drawer stays open and its focus stays put (592·A1). The slices touch: each row cancels the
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
export const UpNextBottom = () => (
  <li role="presentation" className={cn(cardSlice, '-mt-2.5 h-5 rounded-b-3xl border-b')} />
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
  const attempt = saves.retryDetails(doseSaveKey(dose))
  /** F6: what an unconfirmed attempt tried to save. */
  const retryNote =
    attempt &&
    (attempt.takenAt
      ? `Taken at ${formatTime(attempt.takenAt)}, ${quantityLabel(attempt.quantity, currentMedicine?.unit ?? 'tablet')} · might not have saved · open to try again`
      : 'Skipped · might not have saved · open to try again')
  // Yesterday's unresolved doses show their short day (#275).
  const dueDate = istanbulDate(new Date(dose.dueAt))
  const dueDay = dueDate === date ? '' : formatShortDay(dueDate, date)
  const recordedAt =
    dose.status === 'Taken'
      ? dose.record.takenAt
      : dose.status === 'Skipped'
        ? dose.record.recordedAt
        : ''
  const badge = (
    <DoseStatusBadge
      className={cn(
        'max-w-full whitespace-normal',
        upNext ? 'mt-1 self-start' : 'max-[360px]:col-start-2 max-[360px]:justify-self-start',
      )}
      id={`dose-status-${dose.id}`}
      pending={pending}
      status={dose.status}
      time={recordedAt ? <time dateTime={recordedAt}>{formatTime(recordedAt)}</time> : undefined}
    />
  )
  return (
    <li data-dose-id={dose.id} className={upNext ? cn(cardSlice, '-mt-2.5 px-3') : undefined}>
      <Item
        variant={
          upNext
            ? 'default'
            : dose.status === 'Not logged' || dose.status === 'Due now'
              ? 'attention'
              : 'card'
        }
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
            className={cn('w-11.5 shrink-0 font-extrabold', done && 'text-muted-foreground')}
          >
            <time dateTime={dose.dueAt}>{formatTime(dose.dueAt)}</time>
          </span>
        )}
        <ItemContent className={cn('min-w-0', upNext ? 'gap-0.5' : 'gap-0.75')}>
          <ItemTitle className={cn(upNext && 'text-body-lg')}>
            <h4 id={`dose-${dose.id}`} tabIndex={-1} className="outline-none">
              <span className="sr-only">
                {formatTime(dose.dueAt)}
                {dueDay && ` on ${dueDay}`} ·{' '}
              </span>
              {name}
            </h4>
          </ItemTitle>
          <ItemDescription className={cn(upNext && 'text-secondary-foreground')}>
            {[!upNext && dueDay, medicine?.strength, quantityLabel(dose.quantity, unit)]
              .filter(Boolean)
              .join(' · ')}
            {dose.status === 'Taken' &&
              dose.record.quantity !== dose.quantity &&
              ` · took ${quantityLabel(dose.record.quantity, unit)}`}
            {recordedAt &&
              istanbulDate(new Date(recordedAt)) !== date &&
              ` · ${dose.status === 'Taken' ? 'taken' : 'skipped'} on ${formatShortDay(recordedAt, date)}`}
            {retryNote && <span className="block font-bold text-foreground">{retryNote}</span>}
          </ItemDescription>
          {/* The card's header already says the status; a save says its own (592·A1). */}
          {upNext && pending && badge}
        </ItemContent>
        {upNext
          ? medicine && (
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-accent-foreground" />
            )
          : badge}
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
