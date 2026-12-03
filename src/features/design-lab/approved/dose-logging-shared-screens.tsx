import type { ReactNode } from 'react'
import { AppHeader } from '@/components/layout/app-header'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { MedicinePanel } from '@/features/medicines/medicine-panel'
import { SchedulePanel } from '@/features/schedules/schedule-panel'
import { TodayHeader } from '@/features/schedules/today-header'
import { FixtureQuery } from '../fixture-query'
import { NOW } from '../lab-fixtures'
import { dueRoutine, unscheduledMedicine } from './dose-logging-model'

/** The screen each drawer opens over. */
export function Behind({
  screen = 'today',
  children,
}: {
  screen?: 'today' | 'history' | 'medication'
  children: ReactNode
}) {
  return (
    <FixtureQuery {...dueRoutine}>
      {screen === 'today' && (
        <AppShell current="/">
          <ScreenStack>
            <TodayHeader initialNow={NOW} />
            <SchedulePanel mode="today" initialNow={NOW} />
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
