'use client'

import { useId, useRef, useState, type Ref } from 'react'
import { Controller, type UseFormReturn } from 'react-hook-form'
import {
  Collapsible,
  CollapsibleChevron,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Field, FieldError } from '@/components/ui/field'
import { Item } from '@/components/ui/item'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatShortDay } from '@/lib/calendar-date'
import { cn } from '@/lib/utils'
import type { TakenFormOutput, TakenFormValues } from './taken-form-schema'
import { quickTakenTimes } from './taken-time'
import { TakenOtherFields } from './taken-other-fields'

// A swipe that starts on a control never closes the drawer.
const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }
const pill = 'min-w-0 rounded-full px-1.5 text-body-sm font-bold tabular-nums'

/**
 * The Taken at row of the dose drawers (595·A1 to A6). One tap on a quick time picks it and closes
 * the row; Earlier keeps it open for a day and a time, which show without it when Now isn't
 * allowed. A picked "10 min ago" is stored as its minute (`other`), so only Now follows the clock.
 */
export function TakenTimeRow({
  form,
  values,
  open,
  onOpenChange,
  triggerRef,
  local,
  now,
  scheduled,
  dueAt,
  days,
  offset,
  saving,
}: {
  form: UseFormReturn<TakenFormValues, unknown, TakenFormOutput>
  values: Partial<TakenFormValues>
  open: boolean
  onOpenChange: (open: boolean) => void
  triggerRef?: Ref<HTMLButtonElement>
  /** The chosen minute, or null while none is. */
  local: string | null
  now: string
  /** A scheduled dose's minute and due instant; an Unscheduled dose has neither. */
  scheduled?: string
  dueAt?: string
  days: string[]
  /** How far the chosen time is from the scheduled one. */
  offset?: string
  saving: boolean
}) {
  const id = useId()
  const row = useRef<HTMLDivElement>(null)
  const [earlier, setEarlier] = useState(false)
  const today = now.slice(0, 10)
  const quick = quickTakenTimes(now, dueAt)
  const nowAllowed = quick.length > 0
  // A minute that no longer matches a quick time shows as Earlier, with its day and time.
  const selected =
    values.when !== 'other'
      ? (values.when ?? 'now')
      : (!earlier && quick.find((time) => time.local === local)?.key) || 'earlier'
  const date = local?.slice(0, 10)
  const day = date === today ? 'today' : date && `on ${formatShortDay(date, today)}`
  const value = !local
    ? 'Choose a time'
    : values.when === 'now'
      ? `Now · ${local.slice(11)}`
      : `${local.slice(11)} ${day}`

  function close() {
    onOpenChange(false)
    row.current?.querySelector('button')?.focus()
  }

  function choose(key: string) {
    const time =
      key === 'earlier'
        ? local
        : key === 'scheduled'
          ? scheduled
          : quick.find((item) => item.key === key)?.local
    form.clearErrors(['when', 'date', 'time'])
    setEarlier(key === 'earlier')
    // Now keeps no day, so one that stops being allowed leaves nothing chosen.
    if (time) {
      form.setValue('date', key === 'now' ? '' : time.slice(0, 10))
      form.setValue('time', key === 'now' ? '' : time.slice(11))
    }
    form.setValue('when', key === 'now' || key === 'scheduled' ? key : 'other')
    if (key !== 'earlier') close()
  }

  return (
    <Collapsible
      ref={row}
      className={cn('border-b', open && 'bg-background/60')}
      open={open}
      onOpenChange={onOpenChange}
    >
      <Item
        className="min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4 text-left focus-visible:-outline-offset-2 disabled:opacity-50"
        render={
          <CollapsibleTrigger
            ref={triggerRef}
            aria-label={['Taken at ' + value, offset].filter(Boolean).join(', ')}
          />
        }
      >
        <span className="flex-1 font-extrabold">Taken at</span>
        <span className="flex flex-col items-end gap-0.5 text-right">
          <span className="font-extrabold tabular-nums">{value}</span>
          {offset && (
            <span className="text-label font-semibold text-muted-foreground">{offset}</span>
          )}
        </span>
        <CollapsibleChevron />
      </Item>
      <CollapsibleContent>
        <div
          className="pb-0.5"
          onKeyDown={(event) => {
            // Picker popups are portaled; their Escape only closes the popup.
            if (event.key !== 'Escape' || !event.currentTarget.contains(event.target as Node))
              return
            event.preventDefault()
            event.stopPropagation()
            close()
          }}
        >
          <Controller
            name="when"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid} className="gap-2 px-4 pt-1 pb-3.5">
                <ToggleGroup
                  {...swipeIgnore}
                  aria-label="Taken at"
                  aria-describedby={fieldState.invalid ? `${id}-when-error` : undefined}
                  variant="choice"
                  size="sm"
                  className="grid w-full grid-cols-3"
                  value={[selected]}
                  // Tapping the chosen time again picks it again.
                  onValueChange={([next]) => choose(next ?? selected)}
                >
                  {[
                    ...quick,
                    // A restored scheduled choice stays shown during its own minute.
                    ...(scheduled && (scheduled < now || values.when === 'scheduled')
                      ? [{ key: 'scheduled', label: `At ${scheduled.slice(11)}` }]
                      : []),
                    ...(nowAllowed ? [{ key: 'earlier', label: 'Earlier' }] : []),
                  ].map(({ key, label }) => (
                    <ToggleGroupItem
                      key={key}
                      ref={key === selected ? field.ref : undefined}
                      value={key}
                      className={pill}
                      aria-invalid={(key === selected && fieldState.invalid) || undefined}
                    >
                      {label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <FieldError id={`${id}-when-error`} errors={[fieldState.error]} />
              </Field>
            )}
          />
          <Collapsible open={selected === 'earlier' || !nowAllowed}>
            <CollapsibleContent>
              <div className="flex flex-col gap-3.5 px-4 pb-3.5">
                <TakenOtherFields id={id} form={form} days={days} now={now} saving={saving} />
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
