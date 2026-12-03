import { screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import type userEvent from '@testing-library/user-event'

export type User = ReturnType<typeof userEvent.setup>

export const button = (name: string | RegExp) => screen.getByRole('button', { name })
export const everyRow = () => button(/^Every:/)
export const startsRow = () => button(/^Starts:/)
export const takeRow = () => button(/^Amount:/)
export const sheet = (name: string) => screen.findByRole('dialog', { name })

export async function sheetClosed(name: string) {
  await waitFor(() => expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument())
}

export async function pickPart(user: User, name: string, value: string) {
  await user.click(screen.getByRole('combobox', { name }))
  await user.click(await screen.findByRole('option', { name: value }))
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
}

export async function chooseHours(user: User, label: string) {
  await user.click(everyRow())
  const dialog = await sheet('Every')
  await user.click(within(dialog).getByRole('button', { name: label }))
  await user.click(within(dialog).getByRole('button', { name: 'Done' }))
  await sheetClosed('Every')
}

export async function chooseFirstTime(user: User, time: string) {
  const [hour, minute] = time.split(':')
  await user.click(startsRow())
  const dialog = await sheet('Starts')
  await pickPart(user, 'First time hour', hour)
  await pickPart(user, 'First time minute', minute)
  await user.click(within(dialog).getByRole('button', { name: 'Done' }))
  await sheetClosed('Starts')
}
