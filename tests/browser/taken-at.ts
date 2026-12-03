import type { Locator } from '@playwright/test'

/** The record drawer's Taken at row, its first time control. */
export const firstTimeControl = (dialog: Locator) =>
  dialog.getByRole('button', { name: /^Taken at\b/ })

/** Opens the Day and Time fields: Earlier in the Taken at row. */
export async function openAnotherTime(dialog: Locator) {
  await firstTimeControl(dialog).click()
  await dialog.getByRole('button', { name: 'Earlier', exact: true }).click()
}
