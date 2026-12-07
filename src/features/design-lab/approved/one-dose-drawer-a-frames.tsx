import type { LabFrame } from '../frames'
import { OneDoseDrawer } from './one-dose-drawer-a-drawers'
import { Behind } from './one-dose-drawer-a-screens'
import {
  dueDose,
  laterDose,
  olderDose,
  savedOlder,
  savedSkipped,
  savedTaken,
  savedUnscheduled,
  scheduledMedicine,
  skippedDose,
  takenDose,
  unscheduledDose,
  unscheduledMedicine,
} from './one-dose-drawer-model'

/** One dose drawer for logging and for reviewing a saved dose (#715). */
export const oneDoseDrawerAFrames: readonly LabFrame[] = [
  {
    slug: '715-a1',
    citation: '715·A1',
    title: 'Due now, before an answer',
    render: () => (
      <Behind>
        <OneDoseDrawer medicine={scheduledMedicine} dose={dueDose} />
      </Behind>
    ),
  },
  {
    slug: '715-a2',
    citation: '715·A2',
    title: 'Answered I took it',
    render: () => (
      <Behind>
        <OneDoseDrawer medicine={scheduledMedicine} dose={dueDose} start={{ outcome: 'Taken' }} />
      </Behind>
    ),
  },
  {
    slug: '715-a3',
    citation: '715·A3',
    title: 'Answered I skipped it',
    render: () => (
      <Behind>
        <OneDoseDrawer medicine={scheduledMedicine} dose={dueDose} start={{ outcome: 'Skipped' }} />
      </Behind>
    ),
  },
  {
    slug: '715-a4',
    citation: '715·A4',
    title: 'Taken at open with its quick picks',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={dueDose}
          start={{ outcome: 'Taken', open: true }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a5',
    citation: '715·A5',
    title: 'Later today, answered I took it',
    render: () => (
      <Behind>
        <OneDoseDrawer medicine={scheduledMedicine} dose={laterDose} start={{ outcome: 'Taken' }} />
      </Behind>
    ),
  },
  {
    slug: '715-a6',
    citation: '715·A6',
    title: 'Taken review as saved',
    render: () => (
      <Behind>
        <OneDoseDrawer medicine={scheduledMedicine} dose={takenDose} saved={savedTaken} />
      </Behind>
    ),
  },
  {
    slug: '715-a7',
    citation: '715·A7',
    title: 'Time and amount changed',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={takenDose}
          saved={savedTaken}
          start={{ key: 'ago30', local: '2026-11-09T09:30', amount: '2' }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a8',
    citation: '715·A8',
    title: 'Taken switched to Skipped',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={takenDose}
          saved={savedTaken}
          start={{ outcome: 'Skipped' }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a9',
    citation: '715·A9',
    title: 'Closing with unsaved changes',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={takenDose}
          saved={savedTaken}
          start={{ key: 'ago30', local: '2026-11-09T09:30', step: 'discard' }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a10',
    citation: '715·A10',
    title: 'Skipped switched to Taken',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={skippedDose}
          saved={savedSkipped}
          start={{ outcome: 'Taken' }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a11',
    citation: '715·A11',
    title: 'Taken two days ago, Taken at open',
    render: () => (
      <Behind screen="history">
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={olderDose}
          saved={savedOlder}
          start={{ open: true }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a12',
    citation: '715·A12',
    title: 'A change that might not have saved',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={takenDose}
          saved={savedTaken}
          start={{ key: 'ago30', local: '2026-11-09T09:30', unconfirmed: true }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a13',
    citation: '715·A13',
    title: 'Clear dose: what goes',
    render: () => (
      <Behind>
        <OneDoseDrawer
          medicine={scheduledMedicine}
          dose={takenDose}
          saved={savedTaken}
          start={{ step: 'clear' }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a14',
    citation: '715·A14',
    title: 'Unscheduled dose review',
    render: () => (
      <Behind screen="medication">
        <OneDoseDrawer
          medicine={unscheduledMedicine}
          unscheduled={unscheduledDose}
          saved={savedUnscheduled}
          start={{ open: true }}
        />
      </Behind>
    ),
  },
  {
    slug: '715-a15',
    citation: '715·A15',
    title: 'Unscheduled dose changed',
    render: () => (
      <Behind screen="medication">
        <OneDoseDrawer
          medicine={unscheduledMedicine}
          unscheduled={unscheduledDose}
          saved={savedUnscheduled}
          start={{ amount: '2' }}
        />
      </Behind>
    ),
  },
]
