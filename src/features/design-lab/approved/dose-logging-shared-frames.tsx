import type { LabFrame } from '../frames'
import { dueDose, scheduledMedicine } from './dose-logging-model'
import { AskFirstDrawer, DoseLogDrawer } from './dose-logging-shared-parts'
import { Behind } from './dose-logging-shared-screens'

/** States every direction shares. */
export const doseLoggingSharedFrames: readonly LabFrame[] = [
  {
    slug: '595-s1',
    citation: '595·S1',
    title: 'Opened from To log: asks first',
    render: () => (
      <Behind>
        <AskFirstDrawer medicine={scheduledMedicine} dose={dueDose} />
      </Behind>
    ),
  },
  {
    slug: '595-s2',
    citation: '595·S2',
    title: 'I skipped it',
    render: () => (
      <Behind>
        <DoseLogDrawer medicine={scheduledMedicine} dose={dueDose} skipped />
      </Behind>
    ),
  },
  {
    slug: '595-s3',
    citation: '595·S3',
    title: 'A save that might not have gone through',
    render: () => (
      <Behind>
        <DoseLogDrawer medicine={scheduledMedicine} dose={dueDose} skipped unconfirmed />
      </Behind>
    ),
  },
]
