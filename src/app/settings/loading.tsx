import { LoadingSection, Skeleton } from '@/components/ui/skeleton'
import { DeviceNotificationsRow } from '@/features/device-registrations/device-notifications-row'
import { MedicationNamesRow } from '@/features/medication-names/medication-names-row'
import { QuietHoursRow } from '@/features/quiet-hours/quiet-hours-row'
import { SettingsFrame } from './settings-frame'

// Keep sign-out a placeholder while the session is unknown.
export default function Loading() {
  return (
    <SettingsFrame
      device={<DeviceNotificationsRow state="checking" />}
      quietHours={<QuietHoursRow state="loading" />}
      medicationNames={<MedicationNamesRow state="loading" />}
    >
      <LoadingSection label="Opening Settings" className="pb-3">
        <Skeleton className="min-h-13 rounded-lg" />
      </LoadingSection>
    </SettingsFrame>
  )
}
