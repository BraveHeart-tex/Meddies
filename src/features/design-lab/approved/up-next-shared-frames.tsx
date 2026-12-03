import type { LabFrame } from '../frames'
import { oneLeft } from './up-next-model'
import { PartlySavedDrawer } from './up-next-shared-parts'
import { TodayNow } from './up-next-shared-screens'

/** States every direction shares. */
export const upNextSharedFrames: readonly LabFrame[] = [
  {
    slug: '592-s1',
    citation: '592·S1',
    title: 'Two saved, one might not have',
    render: () => (
      <TodayNow
        day={oneLeft}
        drawer={<PartlySavedDrawer doses={oneLeft.group} problem="unconfirmed" />}
      />
    ),
  },
  {
    slug: '592-s2',
    citation: '592·S2',
    title: 'Two saved, one could not be',
    render: () => (
      <TodayNow
        day={oneLeft}
        drawer={<PartlySavedDrawer doses={oneLeft.group} problem="changed" />}
      />
    ),
  },
  {
    slug: '592-s3',
    citation: '592·S3',
    title: 'One dose left: today’s card',
    render: () => <TodayNow day={oneLeft} />,
  },
]
