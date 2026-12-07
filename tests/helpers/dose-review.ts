import { waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

// Dose review's Amount correction entry, by intent, through #517's rollout. Picks the first
// enabled control in priority order: the inline Amount row (#523), else Taken at (#522, which
// opens the existing editor with Amount), else the legacy "Change time or amount" button.
// Drop the legacy fallback once the rollout ships.
//
// Saved-answer switch to Skipped, by intent, through #722's rollout: the review's "I skipped it"
// choice, else today's "I skipped it instead" button. #722 drops the fallback.

const amountRow = /^Amount\b/
const takenAtRow = /^Taken at\b/
const legacyEditor = /^Change time or amount, /
const skippedChoice = /^I skipped it$/
const legacySkippedSwitch = /^I skipped it instead, /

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

/** Switches a saved dose's answer to Skipped: the review's choice, else the switch button. */
export const switchToSkipped = (user: UserEvent, scope: HTMLElement = document.body) =>
  openFirst(user, scope, [skippedChoice, legacySkippedSwitch])
