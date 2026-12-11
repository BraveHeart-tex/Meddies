'use client'

import { Controller, type Control } from 'react-hook-form'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import type { MedicineType } from '@/lib/quantity-policy'
import type { TakenFormValues } from './taken-form-schema'

/** Amount with its stepper in the row, under the Taken at row; a review keeps the saved amount under a change. */
export function TakenAmountField({
  id,
  control,
  unit,
  saving,
  saved,
}: {
  id: string
  control: Control<TakenFormValues, unknown, unknown>
  unit: MedicineType
  saving: boolean
  /** "1 tablet" once the amount differs from what is saved. */
  saved?: string
}) {
  return (
    <Controller
      name="quantity"
      control={control}
      render={({ field, fieldState }) => {
        const describedBy = [
          saved && `${id}-quantity-saved`,
          fieldState.invalid && `${id}-quantity-error`,
        ].filter(Boolean)
        return (
          <Field
            data-invalid={fieldState.invalid}
            className="min-h-15 justify-center gap-2 py-1.5 pr-3.5 pl-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <FieldLabel htmlFor={`${id}-quantity`} className="font-extrabold">
                Amount
              </FieldLabel>
              {/* A swipe that starts on a control never closes the drawer. */}
              <div data-base-ui-swipe-ignore="y">
                <QuantityStepper
                  ref={field.ref}
                  id={`${id}-quantity`}
                  label="Amount"
                  unit={unit}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={saving}
                  aria-invalid={fieldState.invalid}
                  aria-describedby={describedBy.length ? describedBy.join(' ') : undefined}
                />
              </div>
            </div>
            {saved && (
              <span
                id={`${id}-quantity-saved`}
                className="self-end text-right text-label font-semibold text-muted-foreground"
              >
                Saved {saved}
              </span>
            )}
            <FieldError id={`${id}-quantity-error`} errors={[fieldState.error]} />
          </Field>
        )
      }}
    />
  )
}
