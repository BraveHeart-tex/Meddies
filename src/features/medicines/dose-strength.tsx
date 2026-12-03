import type { StrengthSnapshot } from '@/lib/strength-snapshot'
import { isMedicineType } from '@/lib/quantity-policy'
import { instantOf, localMinute } from '../schedules/taken-form-schema'
import type { Medicine } from './contract'

/** Saved facts win over current medication details until an authoritative dose read updates them. */
export function medicineForDose(medicine: Medicine, snapshot: StrengthSnapshot): Medicine {
  if (!snapshot.strengthRevisionId) return medicine
  return {
    ...medicine,
    label: snapshot.medicineLabel ?? medicine.label,
    strength: snapshot.strength ?? null,
    unit: isMedicineType(snapshot.unit) ? snapshot.unit : medicine.unit,
  }
}

/** Server order is effective time, then revision sequence. Retain input order for equal instants. */
function strengthAt(medicine: Medicine, instant: string) {
  return medicine.strengthRevisions
    ?.filter((period) => Date.parse(period.effectiveAt) <= Date.parse(instant))
    .at(-1)
}

/** The strength a dose will save, shown only when its Taken time changes it (#275): from the period
 * now in effect for a new dose, or from the one saved with a recorded dose. A correction keeping its
 * saved minute keeps its saved period, so it never shows.
 */
export function DoseStrength({
  medicine,
  takenAt,
  saved,
}: {
  medicine: Medicine
  takenAt: string | null
  /** A recorded dose's snapshot; a Skipped dose has no Taken time. */
  saved?: StrengthSnapshot & { takenAt?: string }
}) {
  if (!takenAt || (saved?.takenAt && localMinute(saved.takenAt) === takenAt)) return null
  const period = strengthAt(medicine, instantOf(takenAt).toISOString())
  const savedPeriodId =
    saved?.strengthRevisionId ?? (saved?.takenAt && strengthAt(medicine, saved.takenAt)?.id)
  if (!period || period.id === (savedPeriodId ?? medicine.currentStrengthRevisionId)) return null
  return (
    <p role="status" className="text-body-sm text-muted-foreground">
      {period.strength ? (
        <>
          This dose will use <strong className="text-foreground">{period.strength}</strong>, based
          on the time taken.
        </>
      ) : (
        'This dose will be saved without a strength, based on the time taken.'
      )}
    </p>
  )
}
