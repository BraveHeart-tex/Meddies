'use client'

import { Controller, type UseFormReturn } from 'react-hook-form'
import { Field, FieldError, FieldLabel, FieldTitle } from '@/components/ui/field'
import { TimePicker } from '@/components/ui/time-picker'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatLongDay, formatShortDay } from '@/lib/calendar-date'
import { isTimeOfDay } from '@/lib/time-of-day'
import type { TakenFormOutput, TakenFormValues } from './taken-form-schema'
import { useSchedulingClock } from './scheduling-clock'

// A swipe that starts on a control never closes the drawer.
const swipeIgnore = { 'data-base-ui-swipe-ignore': 'y' }
const sublabel = 'text-body-sm font-bold text-muted-foreground'

/**
 * The Taken at row's own day and time (595·A4, A5): the day as a ToggleGroup of `days`
 * (takenDayOptions) shown as short days and named as long days, with today named beside Day, then
 * the time on its own row so its digits stay on one line (#277). Changing either chooses it, and
 * a minute after `now` shows its error at once rather than on Save (docs/forms.md, Validation).
 */
export function TakenOtherFields({
  id,
  form,
  days,
  now,
  saving,
}: {
  id: string
  form: UseFormReturn<TakenFormValues, unknown, TakenFormOutput>
  days: string[]
  /** The Now minute on screen, 'YYYY-MM-DDTHH:MM'. */
  now: string
  saving: boolean
}) {
  const clock = useSchedulingClock()
  const today = now.slice(0, 10)

  function choose(next: string, onChange: (value: string) => void) {
    form.setValue('when', 'other')
    onChange(next)
    const { date, time } = form.getValues()
    // A shown error also rechecks, so it clears once the minute has passed.
    if (form.getFieldState('time').error || (isTimeOfDay(time) && `${date}T${time}` > now))
      void form.trigger('time')
  }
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
                if (next) choose(next, field.onChange)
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
              onValueChange={(next) => choose(next, field.onChange)}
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
