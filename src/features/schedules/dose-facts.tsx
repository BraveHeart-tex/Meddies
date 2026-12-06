import { ItemDescription } from '@/components/ui/item'
import { cn } from '@/lib/utils'

const factClassName =
  "before:inline-block before:w-2.5 before:text-center before:font-semibold before:text-muted-foreground before:content-['·']"

/**
 * A dose card's dosage line: the strength, if the medication has one, then the amount (644·C1).
 * A `changed` amount is what was taken in place of the planned one, in darker text (644·C2).
 * Each fact leads with its dot, and a line's first dot is clipped, so a wrapped fact starts clean.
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
      <span className="-ml-2.5 flex flex-wrap">
        {strength && <span className={factClassName}>{strength}</span>}
        <span className={cn(factClassName, changed && 'font-extrabold text-foreground')}>
          {amount}
        </span>
      </span>
    </ItemDescription>
  )
}
