'use client'

import { useId, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Card } from '@/components/ui/card'
import { Item } from '@/components/ui/item'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Medicine } from '@/features/medicines/contract'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { offsetLabel } from '@/features/schedules/taken-form'
import { formatShortDay } from '@/lib/calendar-date'
import { cn } from '@/lib/utils'
import { TODAY } from '../lab-fixtures'
import { agoLabel, type DoseLogStart, type TimeKey } from './dose-logging-model'
import {
  DayAndTime,
  DoseLogDrawer,
  swipeIgnore,
  useDoseLog,
  type DoseLog,
} from './dose-logging-shared-parts'

const pill = 'min-w-0 rounded-full px-1.5 text-body-sm font-bold tabular-nums'

/**
 * Direction A: the Dose review's two rows. Taken at opens in place only when tapped; Amount keeps
 * its stepper in the row, because tablets step by a half and opening it would cost a seventh tap.
 */
export function RowsDose({
  medicine,
  dose,
  start,
}: {
  medicine: Medicine
  dose?: DoseOccurrence
  start?: DoseLogStart
}) {
  const id = useId()
  const log = useDoseLog(dose, start)
  const [open, setOpen] = useState(start?.open === 'time' || !log.complete)
  const day = log.date === TODAY ? 'today' : `on ${formatShortDay(log.date || TODAY, TODAY)}`
  const value = !log.complete
    ? 'Choose a time'
    : log.key === 'now'
      ? `Now · ${log.time}`
      : `${log.time} ${day}`
  const detail =
    log.complete &&
    (dose ? offsetLabel(log.local, dose.dueAt) : log.key !== 'now' && agoLabel(log.local))
  const Chevron = open ? ChevronUp : ChevronDown

  return (
    <DoseLogDrawer medicine={medicine} dose={dose} ready={log.ready}>
      <Card className="gap-0 py-0">
        <div className={cn('border-b', open && 'bg-background/60')}>
          <Item
            className="min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4 text-left focus-visible:-outline-offset-2"
            render={
              <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? `${id}-time` : undefined}
                onClick={() => setOpen(!open)}
              />
            }
          >
            <span className="flex-1 font-extrabold">Taken at</span>
            <span className="flex flex-col items-end gap-0.5 text-right">
              <span className="font-extrabold tabular-nums">{value}</span>
              {detail && (
                <span className="text-label font-semibold text-muted-foreground">{detail}</span>
              )}
            </span>
            <Chevron aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          </Item>
          {open && <TimeChoices id={`${id}-time`} log={log} onDone={() => setOpen(false)} />}
        </div>
        <div className="flex min-h-15 flex-wrap items-center justify-between gap-3 py-1.5 pr-3.5 pl-4">
          <label htmlFor={`${id}-quantity`} className="font-extrabold">
            Amount
          </label>
          <div {...swipeIgnore}>
            <QuantityStepper
              id={`${id}-quantity`}
              label="Amount"
              unit={medicine.unit}
              value={log.amount}
              onValueChange={log.setAmount}
            />
          </div>
        </div>
      </Card>
    </DoseLogDrawer>
  )
}

/** One tap picks a time and closes the row; Earlier keeps it open for a day and a time. */
function TimeChoices({ id, log, onDone }: { id: string; log: DoseLog; onDone: () => void }) {
  const nowAllowed = log.times.some(({ key }) => key === 'now')
  return (
    <div id={id} className="flex flex-col gap-3.5 px-4 pt-1 pb-4">
      <ToggleGroup
        {...swipeIgnore}
        aria-label="Taken at"
        variant="choice"
        size="sm"
        className="grid w-full grid-cols-3"
        value={log.key ? [log.key] : []}
        onValueChange={([next]) => {
          if (!next) return
          log.choose(next as TimeKey)
          if (next !== 'earlier') onDone()
        }}
      >
        {log.times.map(({ key, label }) => (
          <ToggleGroupItem key={key} value={key} className={pill}>
            {label}
          </ToggleGroupItem>
        ))}
        {nowAllowed && (
          <ToggleGroupItem value="earlier" className={pill}>
            Earlier
          </ToggleGroupItem>
        )}
      </ToggleGroup>
      {(log.key === 'earlier' || !nowAllowed) && <DayAndTime id={id} log={log} />}
    </div>
  )
}
