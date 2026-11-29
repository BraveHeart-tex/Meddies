import { waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

// Dose review correction entries, by intent, through #517's rollout. Each helper picks the
// first enabled control in priority order:
// - Amount: the inline Amount row (#523), else Taken at (#522, which opens the existing editor
//   with Amount), else the legacy "Change time or amount" button.
// - Time: the Taken at row (#522, later the inline time panel of #518), else the legacy button.
// Drop the legacy fallback once the rollout ships.

const amountRow = /^Amount\b/
const takenAtRow = /^Taken at\b/
const legacyEditor = /^Change time or amount, /

async function openFirst(user: UserEvent, scope: HTMLElement, names: RegExp[]) {
  const target = await waitFor(() => {
    const found = names
      .flatMap((name) => within(scope).queryAllByRole('button', { name }))
      .find((button) => !(button as HTMLButtonElement).disabled)
    if (!found) throw new Error(`No enabled dose review control matches ${names.join(' or ')}`)
    return found
  })
  await user.click(target)
}

/** Opens the review's Amount correction: the inline row when present, else the editor. */
export const openAmountCorrection = (user: UserEvent, scope: HTMLElement = document.body) =>
  openFirst(user, scope, [amountRow, takenAtRow, legacyEditor])

/** Opens the review's Taken at correction: the Taken at row when present, else the editor. */
export const openTimeCorrection = (user: UserEvent, scope: HTMLElement = document.body) =>
  openFirst(user, scope, [takenAtRow, legacyEditor])
