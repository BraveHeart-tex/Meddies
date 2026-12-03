import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { server } from './helpers/msw-server'
import {
  openAdd,
  name,
  strength,
  button,
  type,
  chooseType,
  fill,
  setUpAdd,
} from './helpers/medicine-add'

setUpAdd()

test('submit-first validation focuses the first invalid field and clears corrected errors', async () => {
  let posts = 0
  server.use(
    http.post('/api/medicines', () => {
      posts++
      return HttpResponse.error()
    }),
  )
  const { user } = openAdd()
  expect(type()).toHaveTextContent('Choose')
  expect(name()).toHaveAttribute('placeholder', 'On your pack')
  expect(strength()).toHaveAttribute('placeholder', 'Optional')
  expect(strength()).toHaveAccessibleDescription('On the pack, e.g. 200 mg. Not your dose amount.')
  expect(type()).not.toHaveAccessibleDescription()
  expect(
    screen.queryByText('Schedules use whole or half tablets, or whole capsules.'),
  ).not.toBeInTheDocument()
  await user.type(strength(), 'x'.repeat(121))
  expect(screen.queryByText('Use 120 characters or fewer.')).not.toBeInTheDocument()
  await user.clear(strength())
  expect(screen.queryByText('Enter the medication name.')).not.toBeInTheDocument()
  await user.click(button('Save medication'))
  await waitFor(() => expect(name()).toHaveFocus())
  expect(name()).toHaveAccessibleDescription('Enter the medication name.')
  expect(type()).toHaveAccessibleDescription('Choose a type.')
  await user.type(strength(), 'x'.repeat(121))
  await waitFor(() => expect(strength()).toHaveAttribute('aria-invalid', 'true'))
  await user.click(button('Save medication'))
  await waitFor(() => expect(name()).toHaveFocus())
  expect(name()).toHaveAttribute('aria-invalid', 'true')
  expect(name()).toHaveAccessibleDescription(/Enter the medication name\./)
  expect(strength()).toHaveAccessibleDescription(
    'Use 120 characters or fewer. On the pack, e.g. 200 mg. Not your dose amount.',
  )
  expect(type()).toHaveAccessibleDescription('Choose a type.')
  expect(
    screen.queryByText('Schedules use whole or half tablets, or whole capsules.'),
  ).not.toBeInTheDocument()
  expect(screen.getByText('Choose a type.')).toBeVisible()
  await user.type(name(), `Medicine ${'L'.repeat(60)}`)
  await waitFor(() => expect(name()).toHaveAttribute('aria-invalid', 'false'))
  await user.clear(strength())
  await user.type(strength(), ' 5 mg ')
  expect(screen.queryByText('Use 120 characters or fewer.')).not.toBeInTheDocument()
  await user.click(button('Save medication'))
  await waitFor(() => expect(type()).toHaveFocus())
  await chooseType(user, 'Capsule')
  expect(type()).toHaveTextContent('Capsule')
  expect(type()).not.toHaveAccessibleDescription()
  await waitFor(() => expect(screen.queryByText('Choose a type.')).not.toBeInTheDocument())
  expect(posts).toBe(0)
})

test('Type sits between Name and Strength, opens above, and Liquid saves', async () => {
  const posted: Medicine[] = []
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      const payload = (await request.json()) as Medicine
      posted.push(payload)
      return HttpResponse.json({ medicines: [payload] })
    }),
  )
  const { user, onSaved } = openAdd()
  const rows = [name(), type(), strength()]
  for (const [index, row] of rows.slice(1).entries())
    expect(rows[index].compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const packHelp = 'On the pack, e.g. 200 mg. Not your dose amount.'
  expect(strength()).toHaveAccessibleDescription(packHelp)
  await user.type(name(), 'Amoxicillin')
  await user.click(type())
  const options = await screen.findAllByRole('option')
  expect(options.map((option) => option.textContent)).toEqual([
    'Tablet',
    'Capsule',
    'Liquid',
    'Inhaler',
    'Drops',
    'Suppository',
    'Ovule',
    'Spray',
  ])
  for (const option of options) {
    expect(option).toHaveAttribute('aria-selected', 'false')
    expect(option.querySelector('[aria-hidden="true"] svg')).toBeInTheDocument()
  }
  expect(screen.getByRole('listbox').closest('[data-side]')).toHaveAttribute('data-side', 'top')
  for (const label of ['Tablet', 'Capsule']) {
    if (label !== 'Tablet') await user.click(type())
    await user.click(await screen.findByRole('option', { name: label }))
    expect(strength()).toHaveAccessibleDescription(packHelp)
  }
  await chooseType(user, 'Liquid')
  expect(type()).toHaveTextContent('Liquid')
  expect(strength()).toHaveAccessibleDescription(
    'On the bottle, e.g. 250 mg/5 ml. Not your dose amount.',
  )
  await user.type(strength(), '250 mg/5 ml')
  await user.click(button('Save medication'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(posted[0]).toMatchObject({ label: 'Amoxicillin', strength: '250 mg/5 ml', unit: 'liquid' })
})

// Catches Inhaler or Drops losing its Strength help or saving as another Type.
test.each([
  {
    label: 'Inhaler',
    unit: 'inhaler',
    medicine: 'Salbutamol',
    value: '100 mcg per puff',
    help: 'On the inhaler, e.g. 100 mcg per puff. Not your dose amount.',
  },
  {
    label: 'Drops',
    unit: 'drops',
    medicine: 'Eye drops',
    value: '0.5%',
    help: 'On the bottle, e.g. 0.5%. Not your dose amount.',
  },
])('$label shows its Strength help and saves', async ({ label, unit, medicine, value, help }) => {
  const posted: Medicine[] = []
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      const payload = (await request.json()) as Medicine
      posted.push(payload)
      return HttpResponse.json({ medicines: [payload] })
    }),
  )
  const { user, onSaved } = openAdd()
  await user.type(name(), medicine)
  await chooseType(user, label)
  expect(type()).toHaveTextContent(label)
  expect(strength()).toHaveAccessibleDescription(help)
  await user.type(strength(), value)
  await user.click(button('Save medication'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(posted[0]).toMatchObject({ label: medicine, strength: value, unit })
})

const stock = () => screen.getByRole('textbox', { name: 'Stock' })

// Regression: a count dropped from the save (stock stays off), or an empty row turning stock on.
test('a Stock count saves with stock on; an empty Stock row saves stock off', async () => {
  const posted: Record<string, unknown>[] = []
  server.use(
    http.post('/api/medicines', async ({ request }) => {
      const payload = (await request.json()) as Medicine & { startingCount?: number }
      posted.push(payload)
      const { startingCount, ...medicine } = payload
      return HttpResponse.json({
        medicines: [
          {
            ...medicine,
            revision: 1,
            lastActionId: null,
            currentStrengthRevisionId: medicine.id,
            strengthRevisions: [
              { ...medicine, effectiveAt: '2026-11-19T09:00:00.000Z', previousValues: [] },
            ],
            everHadSchedule: false,
            everHadDose: false,
            latestTakenAt: null,
            archivedAt: null,
            stock:
              startingCount === undefined
                ? { tracked: false }
                : { tracked: true, count: startingCount },
          },
        ],
      })
    }),
  )
  const { user, onSaved } = openAdd()
  expect(stock()).toHaveAttribute('placeholder', 'Optional')
  expect(stock()).toHaveAccessibleDescription(
    'How many you have now. Leave empty to skip tracking.',
  )
  await fill(user)
  expect(stock()).toHaveAccessibleDescription(
    'capsules How many capsules you have now. Leave empty to skip tracking.',
  )
  await user.type(stock(), '28')
  await user.click(button('Save medication'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  expect(posted[0]).toMatchObject({ unit: 'capsule', startingCount: 28 })
  expect(onSaved.mock.calls[0][0]).toMatchObject({ stock: { tracked: true, count: 28 } })
  expect(stock()).toHaveValue('')

  await fill(user)
  await user.click(button('Save medication'))
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2))
  expect(posted[1]).not.toHaveProperty('startingCount')
  expect(onSaved.mock.calls[1][0]).toMatchObject({ stock: { tracked: false } })
})

// Regression: a count checked against the Type chosen earlier instead of the one at save.
test('the Stock row rejects 7.5 capsules and rechecks when the Type changes', async () => {
  let posts = 0
  server.use(
    http.post('/api/medicines', () => {
      posts++
      return HttpResponse.error()
    }),
  )
  const { user } = openAdd()
  await fill(user)
  await user.type(stock(), '7.5')
  await user.click(button('Save medication'))
  await waitFor(() => expect(stock()).toHaveFocus())
  expect(stock()).toHaveAttribute('aria-invalid', 'true')
  expect(stock()).toHaveAccessibleDescription(
    'capsules Use whole capsules. How many capsules you have now. Leave empty to skip tracking.',
  )
  await chooseType(user, 'Tablet')
  await waitFor(() => expect(stock()).toHaveAttribute('aria-invalid', 'false'))
  expect(screen.queryByText('Use whole capsules.')).not.toBeInTheDocument()
  await chooseType(user, 'Capsule')
  expect(await screen.findByText('Use whole capsules.')).toBeVisible()
  expect(posts).toBe(0)
})
