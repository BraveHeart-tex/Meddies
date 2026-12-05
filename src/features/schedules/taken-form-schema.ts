import { z } from 'zod'
import { isTimeOfDay } from '@/lib/time-of-day'
import { parseQuantity, quantityProblem, type MedicineType } from '@/lib/quantity-policy'
import { isScheduleDate, isTakenDateAllowed } from './contract'
import { instantOf, previousDate, takenAtLocal } from './taken-time'

// Client-side Taken intake rules for inline feedback; the Worker stays authoritative. A scheduled
// dose (dueAt given) follows the Taken time window (isTakenTimeAllowed); an Unscheduled dose keeps
// today or yesterday. Times are Istanbul local minutes, 'YYYY-MM-DDTHH:MM'.

export type TakenFormOptions = {
  unit: MedicineType
  /** The Now minute on screen; Save stores this minute. */
  now: string
  /** The dose's scheduled minute; never changes. */
  scheduled: string
  /** A scheduled dose's due instant: its Taken time window limits the date. */
  dueAt?: string
  /** A correction's current intake: an unchanged minute keeps its exact instant. */
  original?: { local: string; instant: string }
}

export function takenFormSchema({ unit, now, scheduled, dueAt, original }: TakenFormOptions) {
  const today = now.slice(0, 10)
  const yesterday = previousDate(today)
  // A scheduled correction may keep its saved minute even when an earlier save put it outside.
  const allowed = (local: string) =>
    dueAt
      ? original?.local === local || isTakenDateAllowed(local.slice(0, 10), dueAt)
      : local.slice(0, 10) === today || local.slice(0, 10) === yesterday
  const dateMessage = dueAt
    ? 'Choose a date within a day of the dose.'
    : 'Choose today or yesterday.'
  return z
    .object({
      when: z.enum(['now', 'scheduled', 'other']),
      date: z.string(),
      time: z.string(),
      quantity: z.string(),
    })
    .superRefine((values, ctx) => {
      if (values.when === 'scheduled' && scheduled > now)
        ctx.addIssue({ code: 'custom', message: 'Choose a time that has passed.', path: ['when'] })
      if (values.when === 'now' && !allowed(now))
        ctx.addIssue({
          code: 'custom',
          message: 'Choose a time within a day of the dose.',
          path: ['when'],
        })
      if (values.when === 'other') {
        if (!isScheduleDate(values.date))
          ctx.addIssue({ code: 'custom', message: 'Choose a date.', path: ['date'] })
        else if (!allowed(`${values.date}T${values.time}`))
          ctx.addIssue({ code: 'custom', message: dateMessage, path: ['date'] })
        else if (!isTimeOfDay(values.time))
          ctx.addIssue({ code: 'custom', message: 'Choose a time.', path: ['time'] })
        else if (`${values.date}T${values.time}` > now)
          ctx.addIssue({
            code: 'custom',
            message: 'Choose a time that has passed.',
            path: ['time'],
          })
      }
      const problem = quantityProblem(values.quantity, unit)
      if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['quantity'] })
    })
    .transform((values) => {
      // superRefine has passed, so Other is complete here.
      const local = takenAtLocal(values, now, scheduled) as string
      return {
        takenAt: original?.local === local ? original.instant : instantOf(local).toJSON(),
        quantity: parseQuantity(values.quantity) as number,
      }
    })
}

/** Editing values: the date and time may be blank or half chosen, the quantity any text. */
export type TakenFormValues = z.input<ReturnType<typeof takenFormSchema>>
/** Validated values, shaped like the Taken request details. */
export type TakenFormOutput = z.output<ReturnType<typeof takenFormSchema>>
