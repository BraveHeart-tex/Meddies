'use client'

import { SchedulingClockProvider } from './scheduling-clock'
import { useScheduleSnapshot } from './queries'
import { TodaySchedule } from './today-schedule'

/**
 * Today's own panel (#648): it imports only Today's dose list, so Today's first load carries
 * none of the Medications screens `SchedulePanel` renders.
 */
export function TodayPanel({
  initialNow,
}: {
  /** The server scheduling time at render, until a newer schedules snapshot replaces it. */
  initialNow: string
}) {
  const schedulesRead = useScheduleSnapshot({ serverEntry: true })
  const { snapshot } = schedulesRead
  // The latest server scheduling time anchors the clock: a snapshot cached before this render
  // is older than `initialNow`, one read since is newer.
  const now = snapshot && snapshot.now > initialNow ? snapshot.now : initialNow
  return (
    <SchedulingClockProvider serverNow={now}>
      <div className="space-y-10">
        <TodaySchedule schedulesRead={schedulesRead} serverNow={now} />
      </div>
    </SchedulingClockProvider>
  )
}
