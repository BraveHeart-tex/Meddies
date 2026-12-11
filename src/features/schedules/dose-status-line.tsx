'use client'

import { TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { formatShortDay, formatTime } from '@/lib/calendar-date'
import { istanbulDate, type DoseOccurrence, type DoseOutcomeRecord } from './contract'
import { DoseStatusBadge } from './dose-status-badge'

/**
 * A scheduled dose's status in its drawer (515·A1): the status badge, then "Scheduled 08:00 today" or
 * "Scheduled 22:30 on Thu 5 Nov". A save in flight or unconfirmed takes the badge's slot, except
 * that a saved dose keeps its badge beside "Change might not have saved" (715·A12); a dose that
 * isn't due yet has no badge.
 */
export function DoseStatusLine({
  dose,
  today,
  savingOutcome,
  unconfirmed,
}: {
  dose: DoseOccurrence
  /** Istanbul today. */
  today: string
  /** The outcome being saved, or null. */
  savingOutcome: DoseOutcomeRecord['outcome'] | 'Cleared' | null
  unconfirmed: boolean
}) {
  const date = istanbulDate(new Date(dose.dueAt))
  const change =
    !savingOutcome && unconfirmed && (dose.status === 'Taken' || dose.status === 'Skipped')
  const pending =
    !change && (savingOutcome || unconfirmed)
      ? {
          id: dose.id,
          outcome: savingOutcome ?? (dose.status === 'Skipped' ? 'Skipped' : 'Taken'),
          unconfirmed: !savingOutcome && unconfirmed,
        }
      : undefined
  return (
    <div className="-mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-body-sm font-bold text-muted-foreground">
      {(pending || dose.status !== 'Upcoming') && (
        <DoseStatusBadge status={dose.status} pending={pending} />
      )}
      {change && (
        <Badge variant="unconfirmed">
          <TriangleAlert aria-hidden="true" />
          Change might not have saved
        </Badge>
      )}
      <span>
        Scheduled{' '}
        <time dateTime={dose.dueAt} className="font-extrabold text-foreground">
          {formatTime(dose.dueAt)} {date === today ? 'today' : `on ${formatShortDay(date, today)}`}
        </time>
      </span>
    </div>
  )
}
