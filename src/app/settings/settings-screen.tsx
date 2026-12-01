import { AuthControl } from '@/features/auth/controls'
import { DeviceNotifications } from '@/features/device-registrations/device-notifications'
import { MedicationNamesSetting } from '@/features/medication-names/medication-names-setting'
import { QuietHoursSetting } from '@/features/quiet-hours/quiet-hours-setting'
import { SettingsFrame } from './settings-frame'

/** The signed-in Settings screen holds notification preferences and sign-out. */
export function SettingsScreen() {
  return (
    <SettingsFrame
      device={<DeviceNotifications />}
      quietHours={<QuietHoursSetting />}
      medicationNames={<MedicationNamesSetting />}
    >
      <AuthControl signedIn />
    </SettingsFrame>
  )
}
