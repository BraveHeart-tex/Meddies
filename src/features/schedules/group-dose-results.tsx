import { Card } from '@/components/ui/card'
import { TypeTile } from '@/features/medicines/type-tile'
import { formatTime } from '@/lib/calendar-date'
import { parseQuantity, quantityLabel } from '@/lib/quantity-policy'
import { DoseStatusBadge } from './dose-status-badge'
import { doseSaveKey } from './dose-saves'
import { useDoseSaves } from './use-dose-outcome-mutation'
import type { GroupDoseDraft } from './group-dose-actions'

/** Confirmed facts and unresolved saves stay separate, including conflicts with no status badge. */
export function GroupDoseResults({ draft }: { draft: GroupDoseDraft }) {
  const saves = useDoseSaves()
  return (
    <Card className="gap-0 py-0">
      <ul aria-label="Dose save results" className="flex flex-col">
        {draft.members.map(({ dose, medicine }) => {
          const record = draft.records[dose.id]
          const pending = saves.pendingDose(doseSaveKey(dose))
          return (
            <li
              key={dose.id}
              className="flex min-h-15 flex-wrap items-center gap-3 px-4 py-2.5 not-last:border-b"
            >
              <TypeTile type={medicine.unit} size="sm" />
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <p className="font-extrabold">{medicine.label}</p>
                <p className="text-label font-semibold text-muted-foreground">
                  {[
                    medicine.strength,
                    quantityLabel(
                      record?.outcome === 'Taken'
                        ? record.quantity
                        : draft.outcome === 'Taken'
                          ? (parseQuantity(draft.amounts[dose.id]) ?? dose.quantity)
                          : dose.quantity,
                      medicine.unit,
                    ),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {(record || pending) && (
                <DoseStatusBadge
                  status={record?.outcome ?? dose.status}
                  pending={pending}
                  time={
                    record &&
                    formatTime(record.outcome === 'Taken' ? record.takenAt : record.recordedAt)
                  }
                />
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
