import type { LabFrame } from '../frames'
import { OneDoseDrawer } from './one-dose-drawer-a-drawers'
import { Behind } from './one-dose-drawer-a-screens'
import {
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
