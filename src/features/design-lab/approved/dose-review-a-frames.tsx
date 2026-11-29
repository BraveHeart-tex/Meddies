import type { LabFrame } from '../frames'
import { DoseReviewScreen } from './dose-review-a-screens'

/**
 * #515 Review and change a recorded dose, Direction A "Fact rows": the dose drawer opened from
 * Today (`238·A1`) or History (`238·A4`) on Magnesium's 08:00 dose, taken at 08:05. Taken at and
 * Amount show each fact once in one inset group; a change shows in berry and brings Save changes
 * and Cancel into the pinned footer. Saving and its problems reuse the existing badges and Alerts.
 * Production Dose review (515·A1) covers Taken, Skipped and both inline fact panels.
 * #519 covers the remaining save states.
 */
export const doseReviewAFrames = [
  {
    slug: '515-a6',
    citation: '515·A6',
    title: 'Dose review - Saving',
    render: () => <DoseReviewScreen state={{ quantity: '0.5', save: 'saving' }} />,
  },
  {
    slug: '515-a7',
    citation: '515·A7',
    title: 'Dose review - Might not have saved',
    render: () => <DoseReviewScreen state={{ quantity: '0.5', save: 'unconfirmed' }} />,
  },
  {
    slug: '515-a9',
    citation: '515·A9',
    title: 'Dose review - Offline',
    render: () => <DoseReviewScreen state={{ quantity: '0.5', save: 'offline' }} />,
  },
  {
    slug: '515-a10',
    citation: '515·A10',
    title: 'Dose review - Changed elsewhere',
    render: () => <DoseReviewScreen state={{ quantity: '0.5', save: 'conflict' }} />,
  },
] satisfies readonly LabFrame[]
