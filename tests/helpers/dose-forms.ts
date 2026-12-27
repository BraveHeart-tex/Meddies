import { screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'

/**
 * A dose form's button once the form has loaded. Before, its drawer shows the form's primary
 * disabled under the same name (#716), so finding the name alone can return the placeholder's.
 */
export function findLoadedButton(name: string) {
  return waitFor(() => {
    const button = screen.getByRole('button', { name })
    expect(button).toBeEnabled()
    return button
  })
}

export function doseDiscardButton(drawer: HTMLElement) {
  const alert = within(drawer.ownerDocument.body).getByRole('alertdialog', {
    name: 'Discard changes?',
  })
  return within(alert).getByRole('button', { name: 'Discard' })
}
