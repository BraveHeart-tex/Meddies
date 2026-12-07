import type { ReactNode } from 'react'
import { AppHeader } from '@/components/layout/app-header'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { MedicinePanel } from '@/features/medicines/medicine-panel'
import { TodayHeader } from '@/features/schedules/today-header'
import { TodayPanel } from '@/features/schedules/today-panel'
import { FixtureQuery } from '../fixture-query'
import { NOW, routine } from '../lab-fixtures'
import { unscheduledMedicine } from './one-dose-drawer-model'

/** The screen each drawer opens over. */
export function Behind({
  screen = 'today',
  children,
}: {
  screen?: 'today' | 'history' | 'medication'
  children: ReactNode
}) {
  return (
    <FixtureQuery {...routine}>
      {screen === 'today' && (
        <AppShell current="/">
          <ScreenStack>
            <TodayHeader initialNow={NOW} />
            <TodayPanel initialNow={NOW} />
          </ScreenStack>
        </AppShell>
      )}
      {screen === 'history' && (
        <AppShell current="/history">
          <ScreenStack>
            <AppHeader title="History" />
          </ScreenStack>
        </AppShell>
      )}
      {screen === 'medication' && (
        <AppShell current="/medications">
          <ScreenStack>
            <MedicinePanel
              scheduleMode="detail"
              detailMedicineId={unscheduledMedicine.id}
              initialNow={NOW}
              serverEntry
            />
          </ScreenStack>
        </AppShell>
      )}
      {children}
    </FixtureQuery>
  )
}
