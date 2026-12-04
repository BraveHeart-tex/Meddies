import type { ReactNode } from 'react'
import { AppHeader } from '@/components/layout/app-header'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { SchedulingClockProvider } from '@/features/schedules/scheduling-clock'
import { TodayHeader } from '@/features/schedules/today-header'
import { FixtureQuery } from '../fixture-query'
import { FRIDAY_NOW, takenRowsFixtures } from './taken-rows-model'

function Screen({ current, children }: { current: '/' | '/history'; children: ReactNode }) {
  return (
    <FixtureQuery {...takenRowsFixtures}>
      <SchedulingClockProvider serverNow={FRIDAY_NOW}>
        <AppShell current={current}>
          <ScreenStack>{children}</ScreenStack>
        </AppShell>
      </SchedulingClockProvider>
    </FixtureQuery>
  )
}

/** Today at 14:05 on Friday 15 June, around a direction's rows. */
export const TodayAround = ({ children }: { children: ReactNode }) => (
  <Screen current="/">
    <TodayHeader initialNow={FRIDAY_NOW} />
    {children}
  </Screen>
)

/** History on Thursday 14 June, around a direction's rows. */
export const HistoryAround = ({ children }: { children: ReactNode }) => (
  <Screen current="/history">
    <AppHeader title="History" />
    {children}
  </Screen>
)
