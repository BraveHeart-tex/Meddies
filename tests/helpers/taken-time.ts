import { within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

// The Taken time choices of the dose drawer, through #595's rollout: behind the Taken at row
// (#601, #599) when it is there, else today's buttons, always in view. Drop the fallbacks, and
// Other from `earlierTime`, once the rollout ships.

/** The Now choice, whatever its minute. */
export const nowTime = /^Now · /
/** The choice that opens the day and time fields. */
export const earlierTime = /^(Earlier|Other)$/

const takenAtRow = (scope: HTMLElement) =>
  within(scope)
    .queryAllByRole('button', { name: /^Taken at/ })
    .find((button) => button.hasAttribute('aria-expanded'))

/** The choice's button, or null. Open the choices first, or a closed row hides every choice. */
export const queryTakenTime = (name: string | RegExp, scope: HTMLElement = document.body) =>
  within(scope).queryByRole('button', { name })

/** Puts the choices in view. */
export async function openTakenTimes(user: UserEvent, scope: HTMLElement = document.body) {
  const row = takenAtRow(scope)
  if (row?.getAttribute('aria-expanded') === 'false') await user.click(row)
}

/** Picks a choice by its label, opening the choices when needed. */
export async function pickTakenTime(
  user: UserEvent,
  name: string | RegExp,
  scope: HTMLElement = document.body,
) {
  await openTakenTimes(user, scope)
  await user.click(within(scope).getByRole('button', { name }))
}

/** The first time control, where the drawer starts after "I took it" on Up next. */
export const firstTimeControl = (scope: HTMLElement = document.body) =>
  takenAtRow(scope) ?? within(scope).getByRole('button', { name: nowTime })
