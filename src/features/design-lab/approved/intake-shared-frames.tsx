import type { LabFrame } from '../frames'
import { State } from './intake-shared-parts'
export const sharedFrames: readonly LabFrame[] = [
  {
    slug: '794-s4',
    citation: '794·S4',
    title: 'Earlier days',
    render: () => <State state="paging" />,
  },
  {
    slug: '794-s5',
    citation: '794·S5',
    title: 'Earlier days retry',
    render: () => <State state="retry" />,
  },
  {
    slug: '794-s6',
    citation: '794·S6',
    title: 'Unconfirmed save',
    render: () => <State state="saving" />,
  },
  {
    slug: '794-s7',
    citation: '794·S7',
    title: 'Archived, mixed strengths',
    render: () => <State state="archive" />,
  },
]
