'use client'

import { Controller, type UseFormReturn } from 'react-hook-form'
import { Field, FieldError, FieldLabel, FieldTitle } from '@/components/ui/field'
import { TimePicker } from '@/components/ui/time-picker'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatLongDay, formatShortDay } from '@/lib/calendar-date'
import type { TakenFormOutput, TakenFormValues } from './taken-form-schema'
import { useSchedulingClock } from './scheduling-clock'

// A swipe that starts on a control never closes the drawer.
const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }
const sublabel = 'text-body-sm font-bold text-muted-foreground'

/**
 * The Taken at row's own day and time (595·A4, A5): the day as a ToggleGroup of `days`
 * (takenDayOptions) shown as short days and named as long days, with today named beside Day, then
 * the time on its own row so its digits stay on one line (#277). Changing either chooses it.
 */
export function TakenOtherFields({
  id,
  form,
  days,
  today,
  saving,
}: {
  id: string
  form: UseFormReturn<TakenFormValues, unknown, TakenFormOutput>
  days: string[]
  today: string
  saving: boolean
}) {
  const clock = useSchedulingClock()
  return (
    <>
      <Controller
        name="date"
        control={form.control}
        // The time is checked on its day, so once errors show, a new day rechecks it too.
        rules={{ deps: 'time' }}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid} className="gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <FieldTitle id={`${id}-date`} className={sublabel}>
                Day
              </FieldTitle>
              <span id={`${id}-today`} className="text-label font-semibold text-muted-foreground">
                Today is {formatShortDay(today, today)}
              </span>
            </div>
            <ToggleGroup
              {...swipeIgnore}
              aria-labelledby={`${id}-date`}
              aria-describedby={`${id}-today` + (fieldState.invalid ? ` ${id}-date-error` : '')}
              variant="outline"
              className="w-full flex-wrap"
              value={field.value ? [field.value] : []}
              onValueChange={(value) => {
                const next = value[0] as string | undefined
                if (!next) return
                form.setValue('when', 'other')
                field.onChange(next)
              }}
              onBlur={field.onBlur}
            >
              {days.map((day, index) => {
                // Invalid-submit focus lands on the chosen day, or the first with none chosen.
                const focusTarget = field.value ? field.value === day : index === 0
                return (
                  <ToggleGroupItem
                    key={day}
                    ref={focusTarget ? field.ref : undefined}
                    value={day}
                    className="flex-1"
                    aria-label={formatLongDay(day, today)}
                    aria-invalid={fieldState.invalid || undefined}
                  >
                    {formatShortDay(day, today)}
                  </ToggleGroupItem>
                )
              })}
            </ToggleGroup>
            <FieldError id={`${id}-date-error`} errors={[fieldState.error]} />
          </Field>
        )}
      />
      <Controller
        name="time"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid} {...swipeIgnore} className="gap-2">
            <FieldLabel htmlFor={`${id}-time`} className={sublabel}>
              Time
            </FieldLabel>
            <TimePicker
              now={clock.now}
              ref={field.ref}
              id={`${id}-time`}
              label="Taken time in Istanbul"
              value={field.value}
              onValueChange={(next) => {
                form.setValue('when', 'other')
                field.onChange(next)
              }}
              onBlur={field.onBlur}
              disabled={saving}
              aria-invalid={fieldState.invalid}
              aria-describedby={fieldState.invalid ? `${id}-time-error` : undefined}
            />
            <FieldError id={`${id}-time-error`} errors={[fieldState.error]} />
          </Field>
        )}
      />
    </>
  )
}
