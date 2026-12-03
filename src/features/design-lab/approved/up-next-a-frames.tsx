import type { LabFrame } from '../frames'
import { RowsDrawer, RowsToday } from './up-next-a-parts'
import { threeDue } from './up-next-model'
import { TodayAround } from './up-next-shared-screens'

/** Direction A: rows in the card. */
export const upNextAFrames: readonly LabFrame[] = [
  {
    slug: '592-a1',
    citation: '592·A1',
    title: 'Three due together',
    render: () => (
      <TodayAround day={threeDue}>
        <RowsToday day={threeDue} />
      </TodayAround>
    ),
  },
  {
    slug: '592-a2',
    citation: '592·A2',
    title: 'I took all 3',
    render: () => (
      <TodayAround day={threeDue} drawer={<RowsDrawer doses={threeDue.group} />}>
        <RowsToday day={threeDue} />
      </TodayAround>
    ),
  },
  {
    slug: '592-a3',
    citation: '592·A3',
    title: 'One amount changed in the form',
    render: () => (
      <TodayAround
        day={threeDue}
        drawer={<RowsDrawer doses={threeDue.group} opened={threeDue.group[1]?.id} />}
      >
        <RowsToday day={threeDue} />
      </TodayAround>
    ),
  },
  {
    slug: '592-a4',
    citation: '592·A4',
    title: 'One dose on its own, from its row',
    render: () => (
      <TodayAround day={threeDue} openDose={threeDue.group[1]?.id}>
        <RowsToday day={threeDue} />
      </TodayAround>
    ),
  },
]
