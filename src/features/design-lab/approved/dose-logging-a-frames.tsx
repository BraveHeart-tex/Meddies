import type { LabFrame } from '../frames'
import { RowsDose } from './dose-logging-a-parts'
import { dueDose, olderDose, scheduledMedicine, unscheduledMedicine } from './dose-logging-model'
import { Behind } from './dose-logging-shared-screens'

/** Direction A: rows that open. */
export const doseLoggingAFrames: readonly LabFrame[] = [
  {
    slug: '595-a1',
    citation: '595·A1',
    title: 'Taken now, from I took it',
    render: () => (
      <Behind>
        <RowsDose medicine={scheduledMedicine} dose={dueDose} />
      </Behind>
    ),
  },
  {
    slug: '595-a2',
    citation: '595·A2',
    title: 'Taken at opened',
    render: () => (
      <Behind>
        <RowsDose medicine={scheduledMedicine} dose={dueDose} start={{ open: 'time' }} />
      </Behind>
    ),
  },
  {
    slug: '595-a3',
    citation: '595·A3',
    title: '2 tablets, 10 minutes ago',
    render: () => (
      <Behind>
        <RowsDose
          medicine={scheduledMedicine}
          dose={dueDose}
          start={{ key: 'ago10', amount: '2' }}
        />
      </Behind>
    ),
  },
  {
    slug: '595-a4',
    citation: '595·A4',
    title: 'Earlier: any other time',
    render: () => (
      <Behind>
        <RowsDose
          medicine={scheduledMedicine}
          dose={dueDose}
          start={{ key: 'earlier', local: '2026-11-09T08:15', open: 'time' }}
        />
      </Behind>
    ),
  },
  {
    slug: '595-a5',
    citation: '595·A5',
    title: 'Older dose from History',
    render: () => (
      <Behind screen="history">
        <RowsDose medicine={scheduledMedicine} dose={olderDose} />
      </Behind>
    ),
  },
  {
    slug: '595-a6',
    citation: '595·A6',
    title: 'Unscheduled dose',
    render: () => (
      <Behind screen="medication">
        <RowsDose medicine={unscheduledMedicine} />
      </Behind>
    ),
  },
]
