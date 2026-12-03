'use client'

import { Controller, type Control } from 'react-hook-form'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import type { MedicineType } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'
import type { TakenFormValues } from './taken-form-schema'

/** Amount with its stepper in the row. `className` gives the row its surface. */
export function TakenAmountField({
  id,
  control,
  unit,
  saving,
  className,
}: {
  id: string
  control: Control<TakenFormValues, unknown, unknown>
  unit: MedicineType
  saving: boolean
  className: string
}) {
  return (
    <Controller
      name="quantity"
      control={control}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid} className={cn('gap-2', className)}>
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
