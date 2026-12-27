'use client'

import dynamic from 'next/dynamic'
import {
  MedicationDetailSkeleton,
  MedicationSetupSkeleton,
} from '@/features/medicines/medications-skeleton'
import type { ReactNode, Ref } from 'react'
import type { Medicine } from '@/features/medicines/contract'
import { useMedicines } from '@/features/medicines/queries'
import { SchedulingClockProvider } from './scheduling-clock'
import { useScheduleSnapshot } from './queries'
import { istanbulDate } from './contract'
import type { MedicineRecord } from '@/features/medicines/contract'
import { MedicationDetail } from './medication-detail'
import { MedicationsList } from './medications-list'
import { ArchivedMedications } from '@/features/medicines/archived-medications'
import type { MedicationRecord } from '@/features/medicines/routes'

// Keep the calendar and editing forms off the list navigation path.
const ScheduleSetupForm = dynamic(
  () => import('./schedule-setup-form').then((mod) => mod.ScheduleSetupForm),
  { loading: MedicationSetupSkeleton },
)
const ScheduleResumeScreen = dynamic(
  () => import('./schedule-resume-screen').then((mod) => mod.ScheduleResumeScreen),
  { loading: MedicationSetupSkeleton },
)
const MedicineRecordScreen = dynamic(
  () =>
    import('@/features/medicines/medicine-record-screen').then((mod) => mod.MedicineRecordScreen),
  { loading: MedicationDetailSkeleton },
)
const DoseHistoryScreen = dynamic(
  () => import('@/features/dose-history/dose-history-screen').then((mod) => mod.DoseHistoryScreen),
  { loading: MedicationDetailSkeleton },
)

export function SchedulePanel({
  mode = 'setup',
  initialMedicineId = '',
  onScheduleSaved,
  initialNow,
  serverEntry = false,
  focusMedicineId,
  onMedicineFocused,
  detailActions,
  detailHeadingRef,
  record,
  periodId,
  manage = false,
  onRecordSaved,
  onArchiveRequested,
  onRestoreRequested,
  onDeleteRequested,
}: {
  /** The server scheduling time at render, until a newer schedules snapshot replaces it. */
  initialNow: string
  mode?: 'setup' | 'resume' | 'list' | 'detail' | 'archived'
  initialMedicineId?: string
  /** Runs after the server confirms a first schedule. */
  onScheduleSaved?: (medicine: Medicine) => void
  /** This render's server read already refreshed both queries. */
  serverEntry?: boolean
  focusMedicineId?: string | null
  onMedicineFocused?: () => void
  detailActions?: ReactNode
  record?: MedicationRecord
  periodId?: string
  /** The Medication detail view is its Manage sub-screen. */
  manage?: boolean
  onArchiveRequested?: (medicine: Medicine) => void
  onRestoreRequested?: (medicine: Medicine) => void
  onDeleteRequested?: (medicine: Medicine) => void
  onRecordSaved?: (medicine: MedicineRecord, kind: 'fix' | 'strength' | 'type') => void
  detailHeadingRef?: Ref<HTMLHeadingElement>
}) {
  const schedulesRead = useScheduleSnapshot({ serverEntry })
  const { snapshot } = schedulesRead
  const medicinesRead = useMedicines({ serverEntry })
  // The latest server scheduling time anchors the clock: a snapshot cached before this render
  // is older than `initialNow`, one read since is newer.
  const now = snapshot && snapshot.now > initialNow ? snapshot.now : initialNow
  return (
    <SchedulingClockProvider serverNow={now}>
      <div className="space-y-10">
        {mode === 'list' && (
          <MedicationsList
            medicinesRead={medicinesRead}
            schedulesRead={schedulesRead}
            now={now}
            focusMedicineId={focusMedicineId}
            onMedicineFocused={onMedicineFocused}
          />
        )}
        {mode === 'archived' && <ArchivedMedications medicinesRead={medicinesRead} />}
        {mode === 'detail' && record === 'doses' && (
          <DoseHistoryScreen
            medicinesRead={medicinesRead}
            medicineId={initialMedicineId}
            today={istanbulDate(new Date(now))}
          />
        )}
        {mode === 'detail' && record && record !== 'doses' && (
          <MedicineRecordScreen
            medicinesRead={medicinesRead}
            medicineId={initialMedicineId}
            record={record}
            periodId={periodId}
            today={istanbulDate(new Date(now))}
            onSaved={(medicine, kind) => onRecordSaved?.(medicine, kind)}
          />
        )}
        {mode === 'detail' && !record && (
          <MedicationDetail
            medicineId={initialMedicineId}
            medicinesRead={medicinesRead}
            schedulesRead={schedulesRead}
            now={now}
            actions={detailActions}
            onArchiveRequested={onArchiveRequested}
            onRestoreRequested={onRestoreRequested}
            onDeleteRequested={onDeleteRequested}
            headingRef={detailHeadingRef}
            manage={manage}
          />
        )}
        {mode === 'resume' && (
          <ScheduleResumeScreen
            schedulesRead={schedulesRead}
            now={now}
            medicineId={initialMedicineId}
            serverEntry={serverEntry}
          />
        )}
        {mode === 'setup' && (
          <ScheduleSetupForm
            schedulesRead={schedulesRead}
            today={istanbulDate(new Date(now))}
            now={now}
            medicineId={initialMedicineId}
            onSaved={onScheduleSaved}
            serverEntry={serverEntry}
          />
        )}
      </div>
    </SchedulingClockProvider>
  )
}
