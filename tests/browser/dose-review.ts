import { expect, type Locator } from '@playwright/test'
import { formatLongDay } from '../../src/lib/calendar-date'

// Dose review correction entries, by intent, through #517's rollout. Each helper waits for any
// entry, then clicks the first enabled one in priority order:
// - Amount: the inline Amount row (#523), else Taken at (#522, which opens the existing editor
//   with Amount), else the legacy "Change time or amount" button.
// - Time: the Taken at row (#522, later the inline time panel of #518), else the legacy button.
// - Skipped (#722's rollout): the review's "I skipped it" choice, else today's
//   "I skipped it instead" button. #722 drops this fallback.
// Drop the legacy fallback once the rollout ships.

const amountRow = /^Amount\b/
const takenAtRow = /^Taken at\b/
const legacyEditor = /^Change time or amount, /
const skippedChoice = /^I skipped it$/
const legacySkippedSwitch = /^I skipped it instead, /

async function openFirst(review: Locator, names: RegExp[]) {
  const entries = names.map((name) => review.getByRole('button', { name, disabled: false }))
  await expect(entries.reduce((any, entry) => any.or(entry)).first()).toBeVisible()
  for (const entry of entries) {
    if ((await entry.count()) > 0) return entry.first().click()
  }
}

/** Opens the review's Amount correction: the inline row when present, else the editor. */
export const openAmountCorrection = (review: Locator) =>
  openFirst(review, [amountRow, takenAtRow, legacyEditor])

/** Opens the review's Taken at correction: the Taken at row when present, else the editor. */
export const openTimeCorrection = (review: Locator) => openFirst(review, [takenAtRow, legacyEditor])

/** Switches the saved answer to Skipped: the review's choice, else the switch button. */
export const switchToSkipped = (review: Locator) =>
  openFirst(review, [skippedChoice, legacySkippedSwitch])

/** One long-date choice in the inline Taken at panel. */
export const correctionDay = (review: Locator, date: string) =>
  review
    .getByRole('group', { name: 'Day', exact: true })
    .getByRole('button', { name: formatLongDay(date, date), exact: true })
