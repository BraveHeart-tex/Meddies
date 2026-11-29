'use client'

import { ChevronDown, ChevronUp } from 'lucide-react'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Card } from '@/components/ui/card'
import { Item, ItemGroup } from '@/components/ui/item'
import { formatShortDay } from '@/lib/calendar-date'
import { formatQuantity, parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import type { TakenAmount } from './use-taken-amount'
import type { DoseOccurrence } from './contract'
import { offsetLabel } from './taken-form'
import type { Medicine } from '@/features/medicines/contract'
import { TakenTimePanel } from './taken-time-panel'
import { instantOf, localMinute } from './taken-form-schema'

type TakenDose = Extract<DoseOccurrence, { status: 'Taken' }>

// Medication detail's inset rows without icon tiles: the divider runs the row's full width.
const row =
  'relative not-first:before:absolute not-first:before:inset-x-0 not-first:before:top-0 not-first:before:h-px not-first:before:bg-border'
const rowBody = 'min-h-15 gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4'

/**
 * A Taken review's saved facts, each once, in one inset group (515·A1): Taken at with its day
 * and offset, then Amount. Both facts can be changed inline.
 */
export function TakenFacts({
  dose,
  medicine,
  today,
  disabled,
  amount,
}: {
  dose: TakenDose
  medicine: Medicine
  /** Istanbul today, so an intake on another day names that day. */
  today: string
  disabled: boolean
  amount: TakenAmount
}) {
  const { unit } = medicine
  const saved = localMinute(dose.record.takenAt)
  const local = amount.time?.local ?? saved
  const date = local.slice(0, 10)
  const time = local.slice(11)
  const day = date === today ? 'today' : `on ${formatShortDay(date, today)}`
  const offset = offsetLabel(local, dose.dueAt)
  const {
    id,
    open,
    quantityChanged,
    issue,
    setTrigger,
    setInput,
    change,
    toggle,
    timeOpen,
    setTimeTrigger,
    toggleTime,
  } = amount
  const timeId = `${id}-taken-at`
  const TimeChevron = timeOpen ? ChevronUp : ChevronDown
  const value = amount.value ?? formatQuantity(dose.record.quantity, unit)
  const parsed = parseQuantity(value)
  const summary = parsed !== null && Number.isFinite(parsed) ? quantityLabel(parsed, unit) : value

  return (
    <Card className="basis-full gap-0 py-0">
      <ItemGroup className="gap-0 has-data-[size=sm]:gap-0">
        <div role="listitem" className={cn(row, timeOpen && 'bg-background/60')}>
          <Item
            className={`${rowBody} w-full text-left focus-visible:-outline-offset-2 disabled:opacity-50`}
            render={
              <button
                type="button"
                ref={setTimeTrigger}
                aria-expanded={timeOpen}
                aria-controls={timeOpen ? timeId : undefined}
                aria-label={`Taken at ${time} ${day}, ${offset}`}
                disabled={disabled}
                onClick={() => toggleTime(dose)}
              />
            }
          >
            <span className="flex-1 font-extrabold">Taken at</span>
            <span className="flex flex-col items-end gap-0.5 text-right">
              <span
                className={cn(
                  'font-extrabold tabular-nums',
                  local !== saved && 'text-accent-foreground',
                )}
              >
                <time
                  dateTime={local === saved ? dose.record.takenAt : instantOf(local).toISOString()}
                >
                  {time}
                </time>{' '}
                {day}
              </span>
              <span className="text-label font-semibold text-muted-foreground">{offset}</span>
            </span>
            <TimeChevron aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          </Item>
          {timeOpen && (
            <TakenTimePanel
              id={timeId}
              dose={dose}
              medicine={medicine}
              correction={amount}
              disabled={disabled}
            />
          )}
        </div>
        <div role="listitem" className={cn(row, open && 'bg-background/60')}>
          <div className="flex flex-wrap items-center">
            <Item
              className={cn(
                rowBody,
                'text-left focus-visible:-outline-offset-2 disabled:opacity-50',
                open ? 'w-auto' : 'w-full',
              )}
              render={
                <button
                  ref={setTrigger}
                  aria-label={open ? undefined : `Amount ${summary}`}
                  type="button"
                  aria-expanded={open}
                  aria-controls={open ? id : undefined}
                  disabled={disabled}
                  onClick={() => toggle(dose)}
                />
              }
            >
              <span className="flex-1 font-extrabold">Amount</span>
              {!open && (
                <>
                  <span
                    className={cn(
                      'font-extrabold tabular-nums',
                      quantityChanged && 'text-accent-foreground',
                    )}
                  >
                    {summary}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className="size-5 shrink-0 text-muted-foreground"
                  />
                </>
              )}
            </Item>
            {open && (
              <div data-base-ui-swipe-ignore="y" className="ml-auto py-1.5 pr-3.5">
                <label htmlFor={id} className="sr-only">
                  Amount
                </label>
                <QuantityStepper
                  ref={setInput}
                  id={id}
                  label="Amount"
                  unit={unit}
                  value={value}
                  onValueChange={change}
                  disabled={disabled}
                  aria-invalid={!!issue}
                  aria-describedby={issue ? `${id}-error` : undefined}
                />
              </div>
            )}
          </div>
          {open && issue && (
            <p id={`${id}-error`} role="alert" className="px-4 pb-2 text-body-sm text-destructive">
              {issue}
            </p>
          )}
        </div>
      </ItemGroup>
    </Card>
  )
}
