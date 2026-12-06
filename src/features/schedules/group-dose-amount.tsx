'use client'

import { useState, type Ref } from 'react'
import { QuantityStepper } from '@/components/quantity-stepper'
import {
  Collapsible,
  CollapsibleChevron,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Item } from '@/components/ui/item'
import { DoseStrength } from '@/features/medicines/dose-strength'
import type { Medicine } from '@/features/medicines/contract'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { cn } from '@/lib/utils'

/** Each medication keeps its own Quantity unit policy and strength at the shared Taken time. */
export function GroupDoseAmount({
  id,
  inputRef,
  onBlur,
  medicine,
  value,
  onChange,
  error,
  saving,
  takenAt,
}: {
  id: string
  inputRef: Ref<HTMLInputElement>
  onBlur: () => void
  medicine: Medicine
  value: string
  onChange: (value: string) => void
  error?: string
  saving: boolean
  takenAt: string | null
}) {
  const [open, setOpen] = useState(false)
  const quantity = parseQuantity(value)
  return (
    <Collapsible
      open={open || !!error}
      onOpenChange={setOpen}
      className={cn('not-last:border-b', (open || error) && 'bg-background/60')}
    >
      <Item
        className="min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4 text-left focus-visible:-outline-offset-2"
        render={<CollapsibleTrigger disabled={saving} />}
      >
        <span className="min-w-0 flex-1 font-extrabold [overflow-wrap:anywhere]">
          {medicine.label}
        </span>
        <span className="font-semibold text-muted-foreground">
          {quantity ? quantityLabel(quantity, medicine.unit) : value}
        </span>
        <CollapsibleChevron />
      </Item>
      <CollapsibleContent>
        <Field data-invalid={!!error} className="gap-2 px-4 pb-3.5">
          <FieldLabel htmlFor={id} className="sr-only">
            Amount of {medicine.label}
          </FieldLabel>
          <div data-base-ui-swipe-ignore="y" className="flex justify-end">
            <QuantityStepper
              id={id}
              ref={inputRef}
              onBlur={onBlur}
              label={`Amount of ${medicine.label}`}
              unit={medicine.unit}
              value={value}
              onValueChange={onChange}
              disabled={saving}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
            />
          </div>
          <FieldError id={`${id}-error`}>{error}</FieldError>
        </Field>
      </CollapsibleContent>
      <div className="px-4">
        <DoseStrength medicine={medicine} takenAt={takenAt} />
      </div>
    </Collapsible>
  )
}
