'use client'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useRef, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { pressHandlers, rowPressClassName } from '@/components/ui/press-feedback'
import { istanbulDate } from '@/features/schedules/contract'
import { DoseActions, type DoseDrawerOpener } from '@/features/schedules/dose-actions'
import { DoseStatusBadge } from '@/features/schedules/dose-status-badge'
import { NextDose } from '@/features/schedules/next-dose'
import { formatLongDay, formatShortDay, formatTime } from '@/lib/calendar-date'
import { quantityLabel } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import {
  FRIDAY,
  fridayRows,
  medicineOf,
  saves,
  THURSDAY,
  thursdayRows,
  type RowDose,
} from './taken-rows-model'

const factClassName =
  "before:inline-block before:w-2.5 before:text-center before:font-semibold before:text-muted-foreground before:content-['·']"

/** When the dose was taken or skipped, if it was. */
function recordedAt(row: RowDose) {
  if (!row.scheduled) return row.dose.takenAt
  if (row.dose.status === 'Taken') return row.dose.record.takenAt
  return row.dose.status === 'Skipped' ? row.dose.record.recordedAt : undefined
}

/**
 * One dose, the same card on Today and History: scheduled time, medication, status. Every state
 * keeps these three places, and only the status changes color. A day other than the list's own
 * sits under the status.
 */
function DoseCard({
  row,
  date,
  heading: Heading,
  saving,
  opener,
}: {
  row: RowDose
  /** The list's day. */
  date: string
  heading: 'h3' | 'h4'
  saving: boolean
  opener?: Ref<DoseDrawerOpener>
}) {
  const { dose } = row
  const medicine = medicineOf(dose)
  const status = row.scheduled ? row.dose.status : 'Taken'
  const pending = saving ? saves[medicine.id] : undefined
  const doneAt = recordedAt(row)
  const scheduledAt = row.scheduled ? row.dose.dueAt : undefined
  const instant = doneAt ?? scheduledAt!
  const otherDay = istanbulDate(new Date(instant)) === date ? '' : formatShortDay(instant, date)
  // The amount she took is the amount the card names.
  const taken = row.scheduled && row.dose.status === 'Taken' ? row.dose.record.quantity : undefined
  const changed = taken !== undefined && taken !== dose.quantity
  const open =
    (status === 'Due now' || status === 'Not logged') && (!pending || pending.unconfirmed)
  const statusId = `dose-status-${dose.id}`
  return (
    <Item
      render={<li />}
      variant={open ? 'attention' : 'card'}
      className={cn(
        'grid grid-cols-[2.75rem_minmax(0,1fr)_auto] gap-x-2.5 px-3.5 py-2.5',
        rowPressClassName,
      )}
    >
      <span aria-hidden="true" className={cn('font-extrabold', doneAt && 'text-muted-foreground')}>
        {scheduledAt ? (
          <time dateTime={scheduledAt}>{formatTime(scheduledAt)}</time>
        ) : (
          <span className="block h-0.5 w-3 rounded-full bg-input" />
        )}
      </span>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle>
          <Heading id={`dose-${dose.id}`} tabIndex={-1} className="outline-none">
            <span className="sr-only">
              {scheduledAt ? formatTime(scheduledAt) : 'Not on a schedule'} ·{' '}
            </span>
            {medicine.label}
          </Heading>
        </ItemTitle>
        <ItemDescription className="overflow-hidden">
          {/* Each fact leads with its dot, and a line's first dot is clipped. */}
          <span className="-ml-2.5 flex flex-wrap">
            {medicine.strength && <span className={factClassName}>{medicine.strength}</span>}
            <span className={cn(factClassName, changed && 'font-extrabold text-foreground')}>
              {quantityLabel(taken ?? dose.quantity, medicine.unit)}
            </span>
          </span>
        </ItemDescription>
      </ItemContent>
      <div className="flex flex-col items-end gap-1">
        <DoseStatusBadge
          id={statusId}
          pending={pending}
          status={status}
          time={doneAt && <time dateTime={doneAt}>{formatTime(doneAt)}</time>}
        />
        {otherDay && <span className="px-2.5 text-label text-muted-foreground">{otherDay}</span>}
      </div>
      {row.scheduled ? (
        <DoseActions
          dose={row.dose}
          medicine={medicine}
          appearance="row"
          todayDate={FRIDAY}
          describedBy={statusId}
          opener={opener}
        />
      ) : (
        <button
          type="button"
          {...pressHandlers}
          aria-describedby={statusId}
          aria-label={`Review dose for ${medicine.label} taken at ${formatTime(row.dose.takenAt)}, not on a schedule`}
          className="absolute inset-0 rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
      )}
    </Item>
  )
}

/** Scrolls the page to a section once it shows, as if she had scrolled there. */
function useScrolledTo(id?: string) {
  useEffect(() => {
    // After the bottom bar has measured its highlight, so that doesn't slide.
    const timer = setTimeout(() => id && document.getElementById(id)?.scrollIntoView(), 50)
    return () => clearTimeout(timer)
  }, [id])
}

/** Today's Up next card and its three groups. `at` names the group the page is scrolled to. */
export function CalmToday({
  at,
  saving = false,
}: {
  at?: 'to-log' | 'logged'
  /** Shows the saves under way. */
  saving?: boolean
}) {
  const opener = useRef<DoseDrawerOpener>(null)
  useScrolledTo(at)
  const { upNext, toLog, later, logged } = fridayRows
  const medicine = medicineOf(upNext)
  const groups = [
    { id: 'to-log', label: 'To log', rows: toLog },
    { id: 'later', label: 'Later today', rows: later },
    { id: 'logged', label: 'Logged', rows: logged },
  ]
  return (
    <section aria-label="Your doses" className="flex flex-col gap-5">
      <NextDose
        dose={upNext}
        pending={saving ? saves[medicine.id] : undefined}
        date={FRIDAY}
        medicine={medicine}
        name={medicine.label}
        doseText={quantityLabel(upNext.quantity, medicine.unit)}
        onRecord={(outcome) => opener.current?.open(outcome)}
      />
      {groups.map(({ id, label, rows }) => (
        <section key={id} id={id} className="flex scroll-mt-5 flex-col gap-2.5">
          <h3 className="px-1 text-heading font-extrabold">
            {label} · {rows.length}
          </h3>
          <ul aria-label={label} className="flex flex-col gap-2.5">
            {rows.map((row) => (
              <DoseCard
                key={row.dose.id}
                row={row}
                date={FRIDAY}
                heading="h4"
                saving={saving}
                opener={row.dose.id === upNext.id ? opener : undefined}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}

/** Thursday in History, under its date bar. The production bar reads its date from the URL. */
export function CalmHistory({ scrolled = false }: { scrolled?: boolean }) {
  useScrolledTo(scrolled ? 'history-end' : undefined)
  const day = formatLongDay(THURSDAY, FRIDAY)
  return (
    <>
      <nav aria-label="History date" className="flex min-w-0 items-center gap-2">
        <Button type="button" variant="outline" size="icon" aria-label="Previous day">
          <ChevronLeft aria-hidden="true" data-icon="inline-start" />
        </Button>
        <div className="min-w-0 flex-1">
          <DatePicker
            id="history-date"
            label="Choose a date"
            today={FRIDAY}
            max={FRIDAY}
            value={THURSDAY}
            onValueChange={() => {}}
          />
        </div>
        <Button type="button" variant="outline" size="icon" aria-label="Next day">
          <ChevronRight aria-hidden="true" data-icon="inline-start" />
        </Button>
      </nav>
      <section aria-labelledby="history-day" className="flex flex-col gap-3.5">
        <div className="px-1">
          <h2 id="history-day" className="text-heading font-extrabold">
            {day}
          </h2>
          <p className="text-caption font-bold text-muted-foreground">
            {thursdayRows.logged} of {thursdayRows.scheduled} scheduled doses logged
          </p>
        </div>
        <ol aria-label={`Doses for ${day}`} className="flex flex-col gap-2.5">
          {thursdayRows.rows.map((row) => (
            <DoseCard key={row.dose.id} row={row} date={THURSDAY} heading="h3" saving={false} />
          ))}
        </ol>
        <span id="history-end" />
      </section>
    </>
  )
}
