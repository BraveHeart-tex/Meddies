import { expect, type Locator } from '@playwright/test'

// The record drawer's time controls, through #595's rollout: the Taken at row (#601), else the
// Now and Other buttons. #599 drops the button fallback.

const takenAtRow = /^Taken at\b/
const nowButton = /^Now · /

/**
 * The first time control: the Taken at row when present, else the Now button. The open row also
 * holds a Now choice, after the row itself.
 */
export const firstTimeControl = (dialog: Locator) =>
  dialog
    .getByRole('button', { name: takenAtRow })
    .or(dialog.getByRole('button', { name: nowButton }))
    .first()

/** Opens the Day and Time fields: Earlier in the Taken at row when present, else Other. */
export async function openAnotherTime(dialog: Locator) {
  await expect(firstTimeControl(dialog)).toBeVisible()
  const row = dialog.getByRole('button', { name: takenAtRow })
  if ((await row.count()) === 0) {
    return dialog.getByRole('button', { name: 'Other', exact: true }).click()
  }
  await row.click()
  await dialog.getByRole('button', { name: 'Earlier', exact: true }).click()
}
