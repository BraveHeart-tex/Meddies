import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import { server } from './helpers/msw-server'
import {
  medicine,
  open,
  repairConflicts,
  serveRepairQueue,
  enterRepairQueue,
} from './helpers/medicine-record'

// #442: public form + authenticated read boundary. No Type correction write is permitted.
test('Type review counts conflicts and compatible amounts and reaches final review directly with Stock off', async () => {
  const requests: { method: string; body: unknown }[] = []
  let stockTracked = true
  let conflicts = [
    { key: 'dose:1', kind: 'scheduled', quantity: 0.5, time: '2026-11-01T06:00:00.000Z' },
    {
      key: 'schedule:1',
      kind: 'schedule',
      quantity: 0.5,
      time: '09:00',
      version: {
        id: '44444444-4444-4444-8444-444444444444',
        startDate: '2026-11-01',
        confirmedAt: '2026-11-01T00:00:00.000Z',
        replacedAt: null,
      },
    },
  ]
  server.use(
    http.all('/api/medicines/type-correction', async ({ request }) => {
      requests.push({ method: request.method, body: await request.json() })
      return HttpResponse.json({
        review: {
          medicineId: medicine.id,
          unit: 'capsule',
          fromUnit: 'tablet',
          revision: 1,
          reviewVersion: 5,
          stockTracked,
          compatibleAmounts: 7,
          conflicts,
        },
      })
    }),
  )
  const { user, onSaved } = open('fix', medicine, medicine.strengthRevisions[0].id)
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(await screen.findByRole('option', { name: 'Capsule' }))
  await user.click(screen.getByRole('button', { name: 'Review Type change' }))
  expect(await screen.findByRole('heading', { name: 'Change to Capsule?' })).toHaveFocus()
  expect(screen.getByText('Every strength period, dose and schedule.')).toBeVisible()
  expect(screen.getByText('1 tablet is recorded as 1 capsule.')).toBeVisible()
  expect(screen.getByRole('heading', { name: '2 amounts to check' })).toBeVisible()
  expect(screen.getByText(/1 dose and 1 schedule amount/)).toBeVisible()
  expect(screen.getByText('7 compatible amounts keep their number.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Check first amount' })).toBeVisible()
  for (const tracked of [true, false]) {
    await user.click(screen.getByRole('button', { name: 'Edit details' }))
    conflicts = []
    stockTracked = tracked
    await user.click(screen.getByRole('button', { name: 'Review Type change' }))
    expect(await screen.findByRole('heading', { name: 'All saved amounts fit' })).toBeVisible()
    expect(
      screen.getByText(tracked ? 'Next, count your capsules.' : 'Stock tracking stays off.'),
    ).toBeVisible()
    if (!tracked) {
      await user.click(screen.getByRole('button', { name: 'Review changes' }))
      expect(screen.getByRole('heading', { name: 'Review your changes' })).toHaveFocus()
      expect(screen.getByText('Same numbers, now in capsules')).toBeVisible()
      expect(screen.getByText('Stays off')).toBeVisible()
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    }
  }
  expect(requests).toEqual(
    Array(3).fill({ method: 'POST', body: { medicineId: medicine.id, unit: 'capsule' } }),
  )
  expect(onSaved).not.toHaveBeenCalled()
})

test('compatible tracked Type correction requires a fresh count and accepts zero', async () => {
  const tracked = { ...medicine, stock: { tracked: true as const, count: 18, threshold: 5 } }
  server.use(
    http.post('/api/medicines/type-correction', () =>
      HttpResponse.json({
        review: {
          medicineId: medicine.id,
          fromUnit: 'tablet',
          unit: 'capsule',
          revision: 1,
          reviewVersion: 5,
          stockTracked: true,
          compatibleAmounts: 7,
          conflicts: [],
        },
      }),
    ),
  )
  const { user, onSaved } = open('fix', tracked)
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(await screen.findByRole('option', { name: 'Capsule' }))
  await user.click(screen.getByRole('button', { name: 'Review Type change' }))
  await user.click(await screen.findByRole('button', { name: 'Continue to Stock' }))
  expect(screen.getByRole('heading', { name: 'How many capsules do you have?' })).toHaveFocus()
  expect(screen.getByText(/saved count of 18 tablets/)).toBeVisible()
  expect(screen.getByRole('note')).toHaveTextContent('Your Low-stock alert will turn off')
  const count = screen.getByRole('textbox', { name: 'Current count' })
  const next = screen.getByRole('button', { name: 'Review changes' })
  expect(count).toHaveValue('')
  await user.click(next)
  expect(count).toHaveFocus()
  expect(screen.getByText('Enter your current count.')).toBeVisible()
  await user.type(count, '1.5')
  await user.click(next)
  expect(count).toHaveFocus()
  expect(screen.getByText('Use whole capsules.')).toBeVisible()
  await user.clear(count)
  await user.type(count, '0')
  await user.click(next)
  expect(screen.getByRole('heading', { name: 'Review your changes' })).toHaveFocus()
  expect(screen.getByText('0 capsules')).toBeVisible()
  expect(screen.getByText('Below 5 tablets → Off')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByRole('textbox', { name: 'Current count' })).toHaveValue('0')
  expect(onSaved).not.toHaveBeenCalled()
})

test('failed Type preflight retains selected-period details, retries only the read and permits cancellation', async () => {
  const methods: string[] = []
  server.use(
    http.all('/api/medicines/type-correction', async ({ request }) => {
      methods.push(request.method)
      expect(await request.json()).toEqual({ medicineId: medicine.id, unit: 'capsule' })
      return methods.length === 1
        ? HttpResponse.error()
        : HttpResponse.json({
            review: {
              medicineId: medicine.id,
              unit: 'capsule',
              fromUnit: 'tablet',
              revision: 1,
              reviewVersion: 2,
              stockTracked: false,
              compatibleAmounts: 1,
              conflicts: [],
            },
          })
    }),
  )
  const period = medicine.strengthRevisions[0].id
  const { user, client, onSaved, onCancel } = open('fix', medicine, period)
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(await screen.findByRole('option', { name: 'Capsule' }))
  await user.click(screen.getByRole('button', { name: 'Review Type change' }))
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Corrected Magnesium')
  await user.clear(screen.getByRole('textbox', { name: 'Strength' }))
  await user.type(screen.getByRole('textbox', { name: 'Strength' }), '250 mg')
  await user.click(screen.getByRole('button', { name: 'Review Type change' }))
  expect(await screen.findByText('Couldn’t load the review.')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Review Type change' })).toHaveFocus()
  expect(methods).toEqual(['POST'])
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('dialog', { name: 'Discard these changes?' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Keep editing' }))
  await user.click(screen.getByRole('button', { name: 'Try loading again' }))
  expect(await screen.findByRole('heading', { name: 'Change to Capsule?' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Edit details' }))
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Corrected Magnesium')
  expect(screen.getByRole('textbox', { name: 'Strength' })).toHaveValue('250 mg')
  expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('Capsule')
  expect(screen.getByText(/This period ran from/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Discard changes' }))
  expect(onCancel).toHaveBeenCalledOnce()
  expect(onSaved).not.toHaveBeenCalled()
  expect(methods).toEqual(['POST', 'POST'])
  expect(client.getQueryData(medicineKeys.list())).toBeUndefined()
})
test.each([true, false])(
  'Type repair preserves keyed raw entries through final review (Stock tracked: %s)',
  async (tracked) => {
    serveRepairQueue(tracked)
    const { user, onSaved } = open(
      'fix',
      tracked ? { ...medicine, stock: { tracked: true, count: 18, threshold: 5 } } : medicine,
    )
    await enterRepairQueue(user)
    const heading = 'How many capsules was this dose?'
    expect(screen.getByRole('heading', { name: heading })).toHaveFocus()
    expect(screen.getByText('Amount 1 of 4')).toBeVisible()
    expect(screen.getByText('Taken on Sun 1 Nov at 09:10')).toBeVisible()
    expect(screen.getByText(/Saved as/)).toHaveTextContent('½ tablet')
    const amount = () => screen.getByRole('textbox', { name: 'Amount' })
    expect(amount()).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Enter a quantity.')).toBeVisible()
    expect(amount()).toHaveFocus()
    await user.type(amount(), '1.5')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Use whole capsules.')).toBeVisible()
    expect(screen.getByText('Amount 1 of 4')).toBeVisible()
    expect(amount()).toHaveFocus()
    await user.clear(amount())
    await user.type(amount(), '02')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Amount 2 of 4')).toBeVisible()
    expect(screen.getByText('Taken on Mon 2 Nov at 21:15')).toBeVisible()
    expect(screen.getByText('Unscheduled dose')).toBeVisible()
    expect(amount()).toHaveValue('')
    await user.type(amount(), '3')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(amount()).toHaveValue('02')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(await screen.findByRole('button', { name: 'Check first amount' }))
    expect(amount()).toHaveValue('02')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(amount()).toHaveValue('3')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Amount 3 of 4')).toBeVisible()
    expect(screen.getByText('Current schedule at 09:00')).toBeVisible()
    expect(screen.getByText('From Sun 1 Nov')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'How many capsules per dose?' })).toHaveFocus()
    expect(amount()).toHaveValue('')
    await user.type(amount(), '4')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Amount 4 of 4')).toBeVisible()
    expect(screen.getByText('Earlier schedule at 20:00')).toBeVisible()
    expect(screen.getByText('Thu 1 Oct to Sun 1 Nov')).toBeVisible()
    expect(amount()).toHaveValue('')
    await user.type(amount(), '5')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(amount()).toHaveValue('4')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(amount()).toHaveValue('5')
    await user.click(
      screen.getByRole('button', { name: tracked ? 'Continue to Stock' : 'Review changes' }),
    )
    if (tracked) {
      const count = screen.getByRole('textbox', { name: 'Current count' })
      expect(count).toHaveValue('')
      await user.type(count, '16')
      await user.click(screen.getByRole('button', { name: 'Review changes' }))
      expect(screen.getByText('16 capsules')).toBeVisible()
    } else {
      expect(screen.getByText('Stays off')).toBeVisible()
    }
    expect(screen.getByRole('heading', { name: 'Review your changes' })).toHaveFocus()
    expect(screen.getByText('2 doses, 2 schedules')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Review entered amounts' }))
    expect(amount()).toHaveValue('02')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(amount()).toHaveValue('3')
    await user.clear(amount())
    await user.type(amount(), '3.5')
    await user.click(screen.getByRole('button', { name: 'Back to review' }))
    expect(amount()).toHaveFocus()
    await user.clear(amount())
    await user.type(amount(), '6')
    await user.click(screen.getByRole('button', { name: 'Back to review' }))
    expect(screen.getByRole('heading', { name: 'Review your changes' })).toHaveFocus()
    if (tracked) expect(screen.getByText('16 capsules')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Review entered amounts' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(amount()).toHaveValue('6')
    expect(onSaved).not.toHaveBeenCalled()
  },
)

test.each([
  ['suppository', 'Suppository', 'suppositories'],
  ['ovule', 'Ovule', 'ovules'],
  ['spray', 'Spray', 'sprays'],
] as const)(
  'Detail correction requires a whole replacement when changing to %s',
  async (unit, label, plural) => {
    server.use(
      http.post('/api/medicines/type-correction', async ({ request }) => {
        expect(await request.json()).toEqual({ medicineId: medicine.id, unit })
        return HttpResponse.json({
          review: {
            medicineId: medicine.id,
            unit,
            fromUnit: 'tablet',
            revision: 1,
            reviewVersion: 5,
            stockTracked: false,
            compatibleAmounts: 0,
            conflicts: [repairConflicts[0]],
          },
        })
      }),
    )
    const { user } = open('fix', medicine)
    await user.click(screen.getByRole('combobox', { name: 'Type' }))
    await user.click(await screen.findByRole('option', { name: label }))
    await user.click(screen.getByRole('button', { name: 'Review Type change' }))
    await user.click(await screen.findByRole('button', { name: 'Check first amount' }))
    expect(screen.getByRole('heading', { name: `How many ${plural} was this dose?` })).toHaveFocus()
    const amount = screen.getByRole('textbox', { name: 'Amount' })
    await user.type(amount, '1.5')
    await user.click(screen.getByRole('button', { name: 'Review changes' }))
    expect(screen.getByText(`Use whole ${plural}.`)).toBeVisible()
    await user.clear(amount)
    await user.type(amount, '2')
    await user.click(screen.getByRole('button', { name: 'Review changes' }))
    expect(screen.getByRole('heading', { name: 'Review your changes' })).toHaveFocus()
  },
)
