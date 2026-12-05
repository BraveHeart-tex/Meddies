'use client'

import * as React from 'react'
import type { PickerHandle } from '@/components/ui/date-picker'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCompositeBlur } from '@/components/ui/use-composite-blur'
import { istanbulHour } from '@/lib/calendar-date'
import { joinTime, timeParts, type TimeParts } from '@/lib/time-of-day'

const twoDigits = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const value = String(index).padStart(2, '0')
    return { value, label: value }
  })
const HOURS = twoDigits(24)
const MINUTES = twoDigits(60)

const optionElements = (items: typeof HOURS) =>
  items.map((item) => (
    <SelectItem key={item.value} value={item.value}>
      {item.label}
    </SelectItem>
  ))

// Reuse the fixed elements across renders and pickers. Base UI context still updates each
// mounted item's selection and highlight independently.
const HOUR_OPTIONS = optionElements(HOURS)
const MINUTE_OPTIONS = optionElements(MINUTES)
// Two digits never break apart, even in a narrow trigger at enlarged text (#277 F4).
const HOUR_VALUE = (
  <SelectValue placeholder="HH" className="whitespace-nowrap [overflow-wrap:normal]" />
)
const MINUTE_VALUE = (
  <SelectValue placeholder="MM" className="whitespace-nowrap [overflow-wrap:normal]" />
)

/**
 * Controlled 24-hour time from hour and minute selects. Choosing an hour fills in 00
 * minutes unless minutes are chosen. The value is '' until a half is chosen, then ':MM' or
 * 'HH:MM', so a time with only its minute keeps it and stays distinguishable from a complete
 * one (check with `isTimeOfDay`). Both halves always show the value, so a reset
 * clears them. Lists open at the chosen part, or the current Istanbul hour when unchosen,
 * without selecting that fallback. `id` lands on the hour trigger for an external label;
 * `ref` focuses the hour; `onBlur` runs when focus leaves both halves and their lists.
 */
export function TimePicker({
  ref,
  id,
  label,
  value,
  now,
  onValueChange,
  onBlur,
  required,
  disabled,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: {
  ref?: React.Ref<PickerHandle>
  id: string
  /** Accessible name prefix: triggers announce '<label> hour' and '<label> minute'. */
  label: string
  value: string
  /** Read the scheduling clock at opening, without choosing its hour. */
  now: () => Date
  onValueChange: (value: string) => void
  onBlur?: () => void
  required?: boolean
  disabled?: boolean
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  const parts = timeParts(value)
  const triggers = React.useRef<Record<keyof TimeParts, HTMLButtonElement | null>>({
    hour: null,
    minute: null,
  })
  const popups = React.useRef<Record<keyof TimeParts, HTMLDivElement | null>>({
    hour: null,
    minute: null,
  })
  const openingTargets = React.useRef<TimeParts>({ hour: '', minute: '' })
  const { track, onPartBlur } = useCompositeBlur(onBlur)
  React.useImperativeHandle(ref, () => ({ focus: () => triggers.current.hour?.focus() }), [])
  const choose = (part: keyof TimeParts, next: string) => {
    const chosen = { ...parts, [part]: next }
    if (chosen.hour && !chosen.minute) chosen.minute = '00'
    onValueChange(joinTime(chosen))
  }

  // The popup wrappers carry only stable blur tracking and fixed children. Retaining them
  // avoids rebuilding their subtree on unrelated form updates; Select context stays live.
  const optionLists = React.useMemo(() => {
    const list = (part: keyof TimeParts, options: React.ReactNode) => (
      <SelectContent
        ref={(node) => {
          popups.current[part] = node
          const untrack = track(node)
          return () => {
            popups.current[part] = null
            untrack?.()
          }
        }}
        className="max-h-[min(var(--available-height),18rem)]"
        onBlur={onPartBlur}
      >
        {options}
      </SelectContent>
    )
    return { hour: list('hour', HOUR_OPTIONS), minute: list('minute', MINUTE_OPTIONS) }
  }, [track, onPartBlur])

  const field = (part: keyof TimeParts, items: typeof HOURS, options: React.ReactNode) => (
    <Select
      items={items}
      value={parts[part] || null}
      onValueChange={(next) => choose(part, next ?? '')}
      onOpenChange={(open) => {
        if (open) {
          openingTargets.current[part] =
            parts[part] ||
            (part === 'hour' ? String(istanbulHour(now().toISOString())).padStart(2, '0') : '')
        } else onPartBlur()
      }}
      onOpenChangeComplete={(open) => {
        if (!open) return
        // Wait for positioning and opening motion before revealing the target. This scroll
        // never changes selection or highlight; an unchosen half stays unchosen. It moves
        // only the list: scrollIntoView would also scroll the page behind a Drawer.
        const target = openingTargets.current[part]
        const popup = popups.current[part]
        const option = Array.from(popup?.querySelectorAll('[role="option"]') ?? []).find(
          (item) => item.textContent?.trim() === target,
        )
        if (popup && option) centerInList(popup, option)
      }}
      required={required}
      disabled={disabled}
    >
      <SelectTrigger
        ref={(node: HTMLButtonElement | null) => {
          triggers.current[part] = node
          const untrack = track(node)
          return () => {
            triggers.current[part] = null
            untrack?.()
          }
        }}
        id={part === 'hour' ? id : `${id}-minute`}
        aria-label={`${label} ${part}`}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className="min-w-0 flex-1 font-extrabold"
        onBlur={onPartBlur}
      >
        {part === 'hour' ? HOUR_VALUE : MINUTE_VALUE}
      </SelectTrigger>
      {options}
    </Select>
  )

  return (
    <div role="group" aria-label={label} className="flex min-w-0 items-center gap-1.5">
      {field('hour', HOURS, optionLists.hour)}
      <span aria-hidden="true" className="text-body-lg font-extrabold text-muted-foreground">
        :
      </span>
      {field('minute', MINUTES, optionLists.minute)}
    </div>
  )
}

/** Scrolls `list` so `option` sits at its vertical center, touching no other scroller. */
function centerInList(list: HTMLElement, option: Element) {
  const listBox = list.getBoundingClientRect()
  const optionBox = option.getBoundingClientRect()
  const optionCenter = optionBox.top + optionBox.height / 2
  const listCenter = listBox.top + list.clientTop + list.clientHeight / 2
  list.scrollTop += optionCenter - listCenter
}
