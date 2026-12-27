import { ItemDescription } from '@/components/ui/item'
import { cn } from '@/lib/utils'

/**
 * A dose card's dosage line: the strength, if the medication has one, then the amount (238·A1).
 * A `changed` amount is what was taken in place of the planned one, in darker text (238·A1).
 */
export function DoseFacts({
  strength,
  amount,
  changed = false,
}: {
  strength?: string | null
  amount: string
  changed?: boolean
}) {
  return (
    <ItemDescription className="overflow-hidden">
      <span className="flex flex-wrap gap-x-1">
        {strength && <span>{strength}, </span>}
        <span className={cn(changed && 'font-extrabold text-foreground')}>{amount}</span>
      </span>
    </ItemDescription>
  )
}
