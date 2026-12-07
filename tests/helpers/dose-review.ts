import { waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

/** Switches a saved Taken dose's answer to Skipped: one tap on the review's "I skipped it". */
export async function switchToSkipped(user: UserEvent, scope: HTMLElement = document.body) {
  const choice = await waitFor(() => within(scope).getByRole('button', { name: /^I skipped it$/ }))
  await user.click(choice)
}
