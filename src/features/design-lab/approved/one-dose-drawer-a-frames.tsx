import type { LabFrame } from '../frames'
import { OneDoseDrawer } from './one-dose-drawer-a-drawers'
import { Behind } from './one-dose-drawer-a-screens'
import {
  dueDose,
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
