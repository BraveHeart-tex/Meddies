import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import { MedicineForm } from '../../src/features/medicines/medicine-form'
import { createQueryClient } from '../../src/lib/session-query-client'

export let client: QueryClient

export function openAdd(onSaved = vi.fn()) {
  const view = render(
    <QueryClientProvider client={client}>
      <MedicineForm onSaved={onSaved} />
    </QueryClientProvider>,
  )
  return { ...view, user: userEvent.setup(), onSaved }
}
export const name = () => screen.getByRole('textbox', { name: 'Name' })
export const strength = () => screen.getByRole('textbox', { name: /^Strength/ })
export const button = (label: string) => screen.getByRole('button', { name: label })
export const type = () => screen.getByRole('combobox', { name: 'Type' })
export async function chooseType(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(type())
  await user.click(await screen.findByRole('option', { name: label }))
}
export async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(name(), 'Test Medicine')
  await user.type(strength(), ' 5 mg ')
  await chooseType(user, 'Capsule')
}

/** Starts every test from a clean state. */
export function setUpAdd() {
  beforeEach(() => {
    client = createQueryClient()
  })
  afterEach(() => {
    client.clear()
    vi.restoreAllMocks()
  })
}
