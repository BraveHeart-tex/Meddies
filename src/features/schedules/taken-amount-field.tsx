'use client'

import { Controller, type Control } from 'react-hook-form'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import type { MedicineType } from '@/lib/quantity-policy'
import type { TakenFormValues } from './taken-form-schema'

/** Amount with its stepper in the row, under the Taken at row. */
export function TakenAmountField({
  id,
  control,
  unit,
  saving,
}: {
  id: string
  control: Control<TakenFormValues, unknown, unknown>
  unit: MedicineType
  saving: boolean
}) {
  return (
    <Controller
      name="quantity"
      control={control}
      render={({ field, fieldState }) => (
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
                aria-describedby={fieldState.invalid ? `${id}-quantity-error` : undefined}
              />
            </div>
          </div>
          <FieldError id={`${id}-quantity-error`} errors={[fieldState.error]} />
        </Field>
      )}
    />
  )
}
