import type { ReactNode } from 'react'
import { AppShell } from '@/components/layout/app-shell'
import { AppHeader } from '@/components/layout/app-header'
import { SettingsGroup } from './settings-list'

/** Shared by Settings and its route fallback to keep Notifications and sign-out in place. */
export function SettingsFrame({
  device,
  quietHours,
  medicationNames,
  children,
}: {
  device: ReactNode
  quietHours: ReactNode
  medicationNames: ReactNode
  children: ReactNode
}) {
  return (
    // Named rather than read from the URL so the design lab frame (238·A5) selects it too.
    <AppShell current="/settings">
      <section className="space-y-5">
        <AppHeader title="Settings" />
        <SettingsGroup
          title="Notifications"
          note="Quiet hours and medication names apply to all your devices."
        >
          {device}
          {quietHours}
          {medicationNames}
        </SettingsGroup>
        {children}
      </section>
    </AppShell>
  )
}
