import { expect, type Locator } from '@playwright/test'
import { formatLongDay } from '../../src/lib/calendar-date'

// A saved dose's review is the logging form set to what is saved (515·A1): its Amount stepper is
// always open, and Taken at opens like logging's.

/** Opens Taken at with its Day and Time: Earlier, when the saved minute matches a quick time. */
export async function openTimeCorrection(review: Locator) {
  await review.getByRole('button', { name: /^Taken at\b/ }).click()
  const day = review.getByRole('group', { name: 'Day', exact: true })
  const earlier = review.getByRole('button', { name: 'Earlier', exact: true })
  await expect(day.or(earlier).first()).toBeVisible()
  if (!(await day.isVisible())) await earlier.click()
}

/** Switches the saved answer to Skipped: one tap on the review's "I skipped it". */
export const switchToSkipped = (review: Locator) =>
  review.getByRole('button', { name: 'I skipped it', exact: true }).click()

/** One long-date choice in the Taken at row's Day. */
export const correctionDay = (review: Locator, date: string) =>
  review
    .getByRole('group', { name: 'Day', exact: true })
    .getByRole('button', { name: formatLongDay(date, date), exact: true })
