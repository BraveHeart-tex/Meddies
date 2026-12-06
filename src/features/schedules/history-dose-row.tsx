'use client'

import { Item, ItemContent, ItemTitle } from '@/components/ui/item'
import type { Medicine } from '@/features/medicines/contract'
import { medicineForDose } from '@/features/medicines/dose-strength'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { quantityLabel } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import { istanbulDate, type DoseOccurrence } from './contract'
import { DoseActions } from './dose-actions'
import { DoseFacts } from './dose-facts'
import { doseSaveKey } from './dose-saves'
import { DoseStatusBadge } from './dose-status-badge'
import { todayRowClassName } from './today-dose-row'
import { useDoseSaves } from './use-dose-outcome-mutation'

/**
 * History's scheduled card shares Today's anatomy (238·A4). Recorded times and actual amounts
 * replace planned details; another recorded day sits under the badge, relative to this History
 * date. Every card opens the shared dose drawer, keeping its row identity and focus target.
 */
export function HistoryDoseRow({
  dose,
  date,
  today,
  medicine: currentMedicine,
}: {
  dose: DoseOccurrence
  date: string
  today: string
  medicine?: Medicine
}) {
  const done = dose.status === 'Taken' || dose.status === 'Skipped'
  const medicine = currentMedicine && medicineForDose(currentMedicine, done ? dose.record : {})
  const saves = useDoseSaves()
  const pending = saves.pendingDose(doseSaveKey(dose))
  const recordedAt =
    dose.status === 'Taken'
      ? dose.record.takenAt
      : dose.status === 'Skipped'
        ? dose.record.recordedAt
        : ''
  const otherDay =
    recordedAt && istanbulDate(new Date(recordedAt)) !== date
      ? formatShortDay(recordedAt, date)
      : ''
  const changed = dose.status === 'Taken' && dose.record.quantity !== dose.quantity
  const amount = quantityLabel(
    changed ? dose.record.quantity : dose.quantity,
    medicine?.unit ?? 'tablet',
  )
  const attention =
    (dose.status === 'Not logged' || dose.status === 'Due now') && (!pending || pending.unconfirmed)
  return (
    <Item
      render={<li data-dose-id={dose.id} />}
      variant={attention ? 'attention' : 'card'}
      className={todayRowClassName}
    >
      <span aria-hidden="true" className={cn('font-extrabold', done && 'text-muted-foreground')}>
        <time dateTime={dose.dueAt}>{formatTime(dose.dueAt)}</time>
      </span>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle>
          <h3 id={`dose-${dose.id}`} tabIndex={-1} className="outline-none">
            <span className="sr-only">{formatTime(dose.dueAt)} · </span>
            {medicine?.label ?? 'Medication'}
          </h3>
        </ItemTitle>
        <DoseFacts strength={medicine?.strength} amount={amount} changed={changed} />
      </ItemContent>
      <div className="flex flex-col items-end gap-1 max-[360px]:col-start-2 max-[360px]:items-start">
        <DoseStatusBadge
          className="max-w-full whitespace-normal"
          id={`dose-status-${dose.id}`}
          pending={pending}
          status={dose.status}
          time={
            recordedAt ? (
              <time
                data-dose-intake-time={dose.status === 'Taken' ? '' : undefined}
                dateTime={recordedAt}
              >
                {formatTime(recordedAt)}
              </time>
            ) : undefined
          }
        />
        {otherDay && <span className="px-2.5 text-label text-muted-foreground">{otherDay}</span>}
      </div>
      {medicine && (
        <DoseActions
          dose={dose}
          medicine={medicine}
          appearance="row"
          todayDate={today}
          describedBy={`dose-status-${dose.id}`}
        />
      )}
    </Item>
  )
}
