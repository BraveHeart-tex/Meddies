import type { LabFrame } from '../frames'
import { DoseReviewScreen } from './dose-review-a-screens'

/**
 * #515 Review and change a recorded dose, Direction A "Fact rows": the dose drawer opened from
 * Today (`238·A1`) or History (`238·A4`) on Magnesium's 08:00 dose, taken at 08:05. Taken at and
 * Amount show each fact once in one inset group; a change shows in berry and brings Save changes
 * and Cancel into the pinned footer. Saving and its problems reuse the existing badges and Alerts.
 * #517 builds A1, A2 and A5, #518 A3, A4 and A8, and #519 A6, A7, A9 and A10.
 */
export const doseReviewAFrames = [
  {
    slug: '515-a1',
    citation: '515·A1',
    title: 'Dose review - Taken',
    render: () => <DoseReviewScreen state={{ status: 'Taken' }} />,
  },
  {
    slug: '515-a2',
    citation: '515·A2',
    title: 'Dose review - Amount changed',
    render: () => (
      <DoseReviewScreen state={{ status: 'Taken', amountOpen: true, quantity: '0.5' }} />
    ),
  },
  {
    slug: '515-a3',
    citation: '515·A3',
    title: 'Dose review - Time panel',
    render: () => (
      <DoseReviewScreen
        state={{ status: 'Taken', timeOpen: true, takenAt: { when: 'scheduled' } }}
      />
    ),
  },
  {
    slug: '515-a4',
    citation: '515·A4',
    title: 'Dose review - Both open, new strength',
    render: () => (
      <DoseReviewScreen
        state={{
          status: 'Taken',
          timeOpen: true,
          amountOpen: true,
          takenAt: { when: 'other', date: '2026-11-08', time: '23:30' },
        }}
      />
    ),
  },
  {
    slug: '515-a5',
    citation: '515·A5',
    title: 'Dose review - Skipped',
    render: () => <DoseReviewScreen state={{ status: 'Skipped' }} />,
  },
  {
    slug: '515-a6',
    citation: '515·A6',
    title: 'Dose review - Saving',
    render: () => <DoseReviewScreen state={{ status: 'Taken', quantity: '0.5', save: 'saving' }} />,
  },
  {
    slug: '515-a7',
    citation: '515·A7',
    title: 'Dose review - Might not have saved',
    render: () => (
      <DoseReviewScreen state={{ status: 'Taken', quantity: '0.5', save: 'unconfirmed' }} />
    ),
  },
  {
    slug: '515-a8',
    citation: '515·A8',
    title: 'Dose review - Not saved',
    render: () => (
      <DoseReviewScreen
        state={{
          status: 'Taken',
          timeOpen: true,
          takenAt: { when: 'other', date: '2026-11-08', time: '07:30' },
          save: 'rejected',
        }}
      />
    ),
  },
  {
    slug: '515-a9',
    citation: '515·A9',
    title: 'Dose review - Offline',
    render: () => (
      <DoseReviewScreen state={{ status: 'Taken', quantity: '0.5', save: 'offline' }} />
    ),
  },
  {
    slug: '515-a10',
    citation: '515·A10',
    title: 'Dose review - Changed elsewhere',
    render: () => (
      <DoseReviewScreen state={{ status: 'Taken', quantity: '0.5', save: 'conflict' }} />
    ),
  },
] satisfies readonly LabFrame[]
