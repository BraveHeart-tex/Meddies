import type { ReactNode } from 'react'
import { AppShell } from '@/components/layout/app-shell'
import { ScreenStack } from '@/components/layout/screen-stack'
import { ReminderLinkProvider } from '@/features/schedules/reminder-link-provider'
import { SchedulePanel } from '@/features/schedules/schedule-panel'
import { SchedulingClockProvider } from '@/features/schedules/scheduling-clock'
import { TodayHeader } from '@/features/schedules/today-header'
import { FixtureQuery } from '../fixture-query'
import { NOW } from '../lab-fixtures'
import type { UpNextDay } from './up-next-model'

/** Today around a direction's card and lists, with a dose's own drawer open when named. */
export function TodayAround({
  day,
  openDose = null,
  drawer,
  children,
}: {
  day: UpNextDay
  openDose?: string | null
  drawer?: ReactNode
  children: ReactNode
}) {
  return (
    <FixtureQuery {...day.fixtures}>
      <SchedulingClockProvider serverNow={NOW}>
        <AppShell current="/">
          <ScreenStack>
            <TodayHeader initialNow={NOW} />
            <ReminderLinkProvider occurrence={openDose}>{children}</ReminderLinkProvider>
          </ScreenStack>
        </AppShell>
        {drawer}
      </SchedulingClockProvider>
    </FixtureQuery>
  )
}

/** Today as it ships. */
export function TodayNow({ day, drawer }: { day: UpNextDay; drawer?: ReactNode }) {
  return (
    <TodayAround day={day} drawer={drawer}>
      <SchedulePanel mode="today" initialNow={NOW} />
    </TodayAround>
  )
}
