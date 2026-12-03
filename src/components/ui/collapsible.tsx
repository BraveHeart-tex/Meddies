'use client'

import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

function Collapsible({ className, ...props }: CollapsiblePrimitive.Root.Props) {
  return (
    <CollapsiblePrimitive.Root
      data-slot="collapsible"
      className={cn(
        'transition-colors duration-300 ease-expand motion-reduce:duration-0',
        className,
      )}
      {...props}
    />
  )
}

function CollapsibleTrigger(props: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />
}

/** Turns over while the Item it sits in, rendered as a CollapsibleTrigger, is open. */
function CollapsibleChevron() {
  return (
    <ChevronDownIcon
      aria-hidden="true"
      className="size-5 shrink-0 text-muted-foreground transition-transform duration-300 ease-expand group-data-panel-open/item:rotate-180 motion-reduce:duration-0"
    />
  )
}

// Padding belongs on the children, so the panel can close to nothing. It clips rather than hides
// its overflow: focusing a field while it opens would scroll a hidden-overflow panel. Reduced
// motion zeroes the duration, which Base UI reads as no motion to wait for.
function CollapsibleContent({
  className,
  ...props
}: Omit<CollapsiblePrimitive.Panel.Props, 'className'> & { className?: string }) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-content"
      className={cn(
        'h-(--collapsible-panel-height) overflow-clip transition-[height,opacity] duration-300 ease-expand motion-reduce:duration-0 data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0',
        className,
      )}
      {...props}
    />
  )
}

export { Collapsible, CollapsibleChevron, CollapsibleContent, CollapsibleTrigger }
