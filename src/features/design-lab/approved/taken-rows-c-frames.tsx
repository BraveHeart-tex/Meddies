import type { LabFrame } from '../frames'
import { CalmHistory, CalmToday } from './taken-rows-c-parts'
import { HistoryAround, TodayAround } from './taken-rows-shared-screens'

/** Direction C: one calm card per dose, with the time on the left and the status on the right. */
export const takenRowsCFrames: readonly LabFrame[] = [
  {
    slug: '644-c1',
    citation: '644·C1',
    title: 'Today, To log and Later today',
    render: () => (
      <TodayAround>
        <CalmToday />
      </TodayAround>
    ),
  },
  {
    slug: '644-c2',
    citation: '644·C2',
    title: 'Today, Logged',
    render: () => (
      <TodayAround>
        <CalmToday at="logged" />
      </TodayAround>
    ),
  },
  {
    slug: '644-c3',
    citation: '644·C3',
    title: 'History, a past day',
    render: () => (
      <HistoryAround>
        <CalmHistory />
      </HistoryAround>
    ),
  },
  {
    slug: '644-c4',
    citation: '644·C4',
    title: 'History, the end of that day',
    render: () => (
      <HistoryAround>
        <CalmHistory scrolled />
      </HistoryAround>
    ),
  },
  {
    slug: '644-c5',
    citation: '644·C5',
    title: 'Saving and might not have saved',
    render: () => (
      <TodayAround>
        <CalmToday at="to-log" saving />
      </TodayAround>
    ),
  },
]
