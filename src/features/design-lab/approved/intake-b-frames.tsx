import type { LabFrame } from '../frames'
import { Month } from './intake-b-parts'
export const bFrames: readonly LabFrame[] = [
  { slug: '794-b4', citation: '794·B4', title: 'Month, today', render: () => <Month /> },

  {
    slug: '794-b5',
    citation: '794·B5',
    title: 'Month, Sunday selected',
    render: () => <Month initial="2026-11-08" />,
  },
  {
    slug: '794-b6',
    citation: '794·B6',
    title: 'Month, empty Saturday',
    render: () => <Month initial="2026-11-07" />,
  },
]
