'use client'

import { useId, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { QuantityStepper } from '@/components/quantity-stepper'
import { Card, CardContent } from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleChevron,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Item } from '@/components/ui/item'
import { TypeTile } from '@/features/medicines/type-tile'
import type { DoseOccurrence } from '@/features/schedules/contract'
import { DoseActions } from '@/features/schedules/dose-actions'
import { cn } from '@/lib/utils'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { TODAY } from '../lab-fixtures'
import { isDue, medicineOf, type UpNextDay } from './up-next-model'
import {
  doseDetail,
  SharedTimeRow,
  TodayLists,
  TookAllButton,
  TookAllDrawer,
  UpNextCard,
} from './up-next-shared-parts'

/** Direction A: each dose is a row in the card that opens its own drawer; To log drops them. */
export function RowsToday({ day }: { day: UpNextDay }) {
  const due = day.group.filter(isDue)
  return (
    <div className="flex flex-col gap-5">
      <UpNextCard doses={due}>
        <CardContent>
          <ul aria-label="Due together" className="-mx-2 flex flex-col">
            {due.map((dose) => (
              <li
                key={dose.id}
                className="relative flex min-h-14 items-center gap-3 rounded-xl px-2 py-1 has-[[data-pressing]]:bg-accent-pressed"
              >
                <TypeTile type={medicineOf(dose).unit} size="md" onAccent />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="text-body-lg font-extrabold">{medicineOf(dose).label}</p>
                  <p className="text-label font-semibold text-secondary-foreground">
                    {doseDetail(dose)}
                  </p>
                </div>
                <ChevronRight
                  aria-hidden="true"
                  className="size-5 shrink-0 text-accent-foreground"
                />
                <DoseActions
                  dose={dose}
                  medicine={medicineOf(dose)}
                  appearance="row"
                  todayDate={TODAY}
                />
              </li>
            ))}
          </ul>
        </CardContent>
        <TookAllButton count={due.length} />
      </UpNextCard>
      <TodayLists doses={day.doses.filter((dose) => !due.includes(dose))} />
    </div>
  )
}

/** One time for all; each amount opens to its stepper. */
export function RowsDrawer({
  doses,
  opened,
}: {
  doses: DoseOccurrence[]
  /** The dose whose amount starts open. */
  opened?: string
}) {
  return (
    <TookAllDrawer doses={doses}>
      <Card className="gap-0 py-0">
        <SharedTimeRow dueAt={doses[0]!.dueAt} />
        {doses.map((dose) => (
          <AmountRow key={dose.id} dose={dose} startOpen={dose.id === opened} />
        ))}
      </Card>
    </TookAllDrawer>
  )
}

function AmountRow({ dose, startOpen }: { dose: DoseOccurrence; startOpen: boolean }) {
  const id = useId()
  const { label, unit } = medicineOf(dose)
  const [open, setOpen] = useState(startOpen)
  const [amount, setAmount] = useState(String(dose.quantity))
  const parsed = parseQuantity(amount)
  return (
    <Collapsible
      className={cn('not-last:border-b', open && 'bg-background/60')}
      open={open}
      onOpenChange={setOpen}
    >
      <Item
        className="min-h-15 w-full gap-3 rounded-none border-0 py-2.5 pr-3.5 pl-4 text-left focus-visible:-outline-offset-2"
        render={<CollapsibleTrigger />}
      >
        <span className="min-w-0 flex-1 font-extrabold [overflow-wrap:anywhere]">{label}</span>
        <span className="font-semibold text-muted-foreground">
          {parsed ? quantityLabel(parsed, unit) : amount}
        </span>
        <CollapsibleChevron />
      </Item>
      <CollapsibleContent>
        <div data-base-ui-swipe-ignore="y" className="flex justify-end px-4 pb-3.5">
          <QuantityStepper
            id={id}
            label={`Amount of ${label}`}
            unit={unit}
            value={amount}
            onValueChange={setAmount}
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
