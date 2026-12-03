import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { medicineKeys } from '../src/features/medicines/queries'
import { MedicineRecordForm } from '../src/features/medicines/medicine-record-form'
import type { MedicineRecord } from '../src/features/medicines/contract'
import { readSessionDraft } from '../src/lib/session-drafts'
import { medicineRecordKey } from '../src/features/medicines/use-medicine-record-save'
import { endSessionQueryClient, sessionQueryClient } from '../src/lib/session-query-client'
import { sessionSaves } from '../src/lib/session-saves'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { server } from './helpers/msw-server'
import {
  medicine,
  open,
  repairConflicts,
  serveRepairQueue,
  enterRepairQueue,
} from './helpers/medicine-record'

// Catches repairs surviving explicit discard or disappearing during Session navigation.
test('Type repair Keep editing and remount retain the draft while Discard changes clears every entry without writes', async () => {
  serveRepairQueue()
  const writes = vi.fn()
  server.use(
    http.patch('/api/medicines', () => {
      writes()
      return HttpResponse.json({ error: 'unexpected' }, { status: 400 })
    }),
  )
  const { user, client, onSaved, onCancel, unmount } = open(
    'fix',
    medicine,
    medicine.strengthRevisions[0].id,
  )
  client.setQueryData(medicineKeys.list(), [medicine])
  await user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Draft Magnesium')
  await user.clear(screen.getByRole('textbox', { name: 'Strength' }))
  await user.type(screen.getByRole('textbox', { name: 'Strength' }), '250 mg')
  await enterRepairQueue(user)
  await user.type(screen.getByRole('textbox', { name: 'Amount' }), '02')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await user.type(screen.getByRole('textbox', { name: 'Amount' }), '1.')
  await user.click(screen.getByRole('button', { name: 'Cancel change' }))
  expect(screen.getByRole('dialog', { name: 'Discard these changes?' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Keep editing' }))
  expect(screen.getByText('Amount 2 of 4')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('1.')
  unmount()
  function reopen() {
    return render(
      <QueryClientProvider client={client}>
        <SchedulingClockProvider serverNow="2026-11-15T07:00:00.000Z">
          <MedicineRecordForm
            medicine={medicine}
            mode="fix"
            periodId={medicine.strengthRevisions[0].id}
            onSaved={onSaved}
            onCancel={onCancel}
          />
        </SchedulingClockProvider>
      </QueryClientProvider>,
    )
  }
  const restored = reopen()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Draft Magnesium')
  expect(screen.getByRole('textbox', { name: 'Strength' })).toHaveValue('250 mg')
  expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('Capsule')
  await user.click(screen.getByRole('button', { name: 'Review Type change' }))
  await user.click(await screen.findByRole('button', { name: 'Check first amount' }))
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('02')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('1.')
  await user.click(screen.getByRole('button', { name: 'Cancel change' }))
  await user.click(screen.getByRole('button', { name: 'Discard changes' }))
  expect(onCancel).toHaveBeenCalledOnce()
  restored.unmount()
  reopen()
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Magnesium')
  expect(screen.getByRole('textbox', { name: 'Strength' })).toHaveValue('200 mg')
  await enterRepairQueue(user)
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('')
  expect(writes).not.toHaveBeenCalled()
  expect(onSaved).not.toHaveBeenCalled()
  expect(client.getQueryData(medicineKeys.list())).toEqual([medicine])
})

test('offline Type correction retains final review and saves only after explicit action', async () => {
  serveRepairQueue(true)
  const record: MedicineRecord = { ...medicine, stock: { tracked: true, count: 12, threshold: 3 } }
  const commands: unknown[] = []
  server.use(
    http.patch('/api/medicines/type-correction', async ({ request }) => {
      commands.push(await request.json())
      return HttpResponse.json({ error: 'validation' }, { status: 400 })
    }),
  )

  const { user } = open('fix', record)
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' corrected')
  await enterRepairQueue(user)
  for (const quantity of ['2', '3', '4', '5']) {
    await user.type(screen.getByRole('textbox', { name: 'Amount' }), quantity)
    await user.click(
      screen.getByRole('button', { name: quantity === '5' ? 'Continue to Stock' : 'Continue' }),
    )
  }
  await user.type(screen.getByRole('textbox', { name: 'Current count' }), '16')
  await user.click(screen.getByRole('button', { name: 'Review changes' }))

  const connection = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    fireEvent(window, new Event('offline'))
    const connect = await screen.findByRole('button', { name: 'Connect to save' })
    expect(connect).toBeDisabled()
    await user.click(connect)
    expect(screen.getByText('16 capsules')).toBeVisible()
    expect(commands).toEqual([])

    connection.mockReturnValue(true)
    fireEvent(window, new Event('online'))
    const save = await screen.findByRole('button', { name: 'Save details' })
    expect(save).toBeEnabled()
    expect(screen.getByText('16 capsules')).toBeVisible()
    expect(commands).toEqual([])
    await user.click(save)
    await screen.findByText('Your changes weren’t saved.')
    expect(commands).toEqual([
      expect.objectContaining({
        unit: 'capsule',
        stockCount: 16,
        repairs: repairConflicts.map(({ key }, index) => ({ key, quantity: index + 2 })),
        details: {
          strengthRevisionId: record.currentStrengthRevisionId,
          label: 'Magnesium corrected',
          strength: '400 mg',
        },
      }),
    ])
  } finally {
    connection.mockRestore()
  }
})

// A lost response must preserve the entire atomic command across a route remount.
test('Type correction locks its submitted draft and retries the identical command after navigation', async () => {
  serveRepairQueue(true)
  const record: MedicineRecord = { ...medicine, stock: { tracked: true, count: 12, threshold: 3 } }
  const commands: Record<string, unknown>[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  let saved: MedicineRecord = record
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [saved] })),
    http.patch('/api/medicines/type-correction', async ({ request }) => {
      const command = (await request.json()) as Record<string, unknown>
      commands.push(command)
      if (commands.length === 1) await held
      else
        saved = {
          ...record,
          unit: 'capsule',
          stock: { tracked: true, count: 16 },
          revision: 2,
          lastActionId: command.actionId as string,
          strengthRevisions: record.strengthRevisions.map((period) => ({
            ...period,
            unit: 'capsule',
          })),
        }
      return HttpResponse.error()
    }),
  )
  const { user, client, onSaved, onCancel, unmount } = open('fix', record)
  await enterRepairQueue(user)
  for (const quantity of ['2', '3', '4', '5']) {
    await user.type(screen.getByRole('textbox', { name: 'Amount' }), quantity)
    await user.click(
      screen.getByRole('button', { name: quantity === '5' ? 'Continue to Stock' : 'Continue' }),
    )
  }
  await user.type(screen.getByRole('textbox', { name: 'Current count' }), '16')
  await user.click(screen.getByRole('button', { name: 'Review changes' }))
  await user.click(screen.getByRole('button', { name: 'Save details' }))
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Review entered amounts' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Cancel change' })).toBeNull()
  await waitFor(() =>
    expect(commands).toEqual([
      {
        actionId: expect.any(String),
        medicineId: record.id,
        expectedRevision: 1,
        reviewVersion: 5,
        unit: 'capsule',
        stockCount: 16,
        repairs: [
          { key: 'dose:scheduled', quantity: 2 },
          { key: 'dose:unscheduled', quantity: 3 },
          { key: 'schedule:current', quantity: 4 },
          { key: 'schedule:earlier', quantity: 5 },
        ],
        details: {
          strengthRevisionId: record.currentStrengthRevisionId,
          label: 'Magnesium',
          strength: '400 mg',
        },
      },
    ]),
  )
  unmount()
  release()
  render(
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow="2026-11-15T07:00:00.000Z">
        <MedicineRecordForm
          medicine={record}
          mode="fix"
          periodId={record.currentStrengthRevisionId}
          onSaved={onSaved}
          onCancel={onCancel}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  expect(await screen.findByText('That might not have saved.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Retry save' }))
  await waitFor(() => expect(commands).toHaveLength(2))
  expect(commands[1]).toEqual(commands[0])
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved, 'type'))
  expect(client.getQueryData(medicineKeys.list())).toEqual([saved])
})

test('Session end discards the Type correction draft and ignores its late confirmation', async () => {
  const client = sessionQueryClient('type-correction-expiry')
  const store = sessionSaves(client)
  const submit = vi.spyOn(store, 'submit')
  const key = medicineRecordKey(medicine.id, 'fix', medicine.currentStrengthRevisionId)
  let respond!: (value: Response) => void
  const held = new Promise<Response>((resolve) => (respond = resolve))
  let actionId: string | undefined
  server.use(
    http.post('/api/medicines/type-correction', () =>
      HttpResponse.json({
        review: {
          medicineId: medicine.id,
          unit: 'capsule',
          fromUnit: 'tablet',
          revision: 1,
          reviewVersion: 5,
          stockTracked: false,
          compatibleAmounts: 1,
          conflicts: [],
        },
      }),
    ),
    http.patch('/api/medicines/type-correction', async ({ request }) => {
      actionId = ((await request.json()) as { actionId: string }).actionId
      return held
    }),
  )
  try {
    client.setQueryData(medicineKeys.list(), [medicine])
    const { user, onSaved, unmount } = open(
      'fix',
      medicine,
      medicine.currentStrengthRevisionId,
      undefined,
      client,
    )
    await user.click(screen.getByRole('combobox', { name: 'Type' }))
    await user.click(await screen.findByRole('option', { name: 'Capsule' }))
    await user.click(screen.getByRole('button', { name: 'Review Type change' }))
    await user.click(await screen.findByRole('button', { name: 'Review changes' }))
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(actionId).toEqual(expect.any(String)))
    expect(readSessionDraft(client, key)).toBeDefined()

    act(() => endSessionQueryClient())
    unmount()
    expect(readSessionDraft(client, key)).toBeUndefined()
    respond(
      HttpResponse.json({
        medicines: [
          {
            ...medicine,
            unit: 'capsule',
            revision: 2,
            lastActionId: actionId,
            strengthRevisions: medicine.strengthRevisions.map((period) => ({
              ...period,
              unit: 'capsule',
            })),
          },
        ],
      }),
    )
    await act(() => submit.mock.results[0].value)
    expect(client.getQueryCache().getAll()).toEqual([])
    expect(store.entries.size).toBe(0)
    expect(onSaved).not.toHaveBeenCalled()
  } finally {
    endSessionQueryClient()
  }
})

// Definite rejection must keep the draft editable, and a changed preflight must
// prevent the edited attempt from silently applying to a new set of saved facts.
test('Type correction keeps rejected entries editable and restarts stale review from saved facts', async () => {
  serveRepairQueue(true)
  const record: MedicineRecord = { ...medicine, stock: { tracked: true, count: 12 } }
  const commands: Record<string, unknown>[] = []
  const fresh = {
    ...record,
    label: 'Saved Magnesium',
    strengthRevisions: record.strengthRevisions.map((period) => ({
      ...period,
      label: 'Saved Magnesium',
    })),
  }
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [fresh] })),
    http.patch('/api/medicines/type-correction', async ({ request }) => {
      commands.push((await request.json()) as Record<string, unknown>)
      return HttpResponse.json({}, { status: commands.length === 1 ? 400 : 409 })
    }),
  )
  const { user, client } = open('fix', record)
  client.setQueryData(medicineKeys.list(), [record])
  await enterRepairQueue(user)
  for (const quantity of ['2', '3', '4', '5']) {
    await user.type(screen.getByRole('textbox', { name: 'Amount' }), quantity)
    await user.click(
      screen.getByRole('button', { name: quantity === '5' ? 'Continue to Stock' : 'Continue' }),
    )
  }
  await user.type(screen.getByRole('textbox', { name: 'Current count' }), '16')
  await user.click(screen.getByRole('button', { name: 'Review changes' }))
  await user.click(screen.getByRole('button', { name: 'Save details' }))
  expect(await screen.findByText('Your changes weren’t saved.')).toBeVisible()
  expect(client.getQueryData(medicineKeys.list())).toEqual([record])
  await user.click(screen.getByRole('button', { name: 'Back' }))
  const count = screen.getByRole('textbox', { name: 'Current count' })
  expect(count).toHaveValue('16')
  await user.clear(count)
  await user.type(count, '18')
  await user.click(screen.getByRole('button', { name: 'Review changes' }))
  await user.click(screen.getByRole('button', { name: 'Try saving again' }))
  expect(await screen.findByText('This medication changed elsewhere.')).toBeVisible()
  expect(commands[1]?.actionId).not.toBe(commands[0]?.actionId)
  expect(commands[1]).toMatchObject({ stockCount: 18, reviewVersion: 5 })
  expect(client.getQueryData(medicineKeys.list())).toEqual([record])
  await user.click(screen.getByRole('button', { name: 'Review saved medication' }))
  await waitFor(() =>
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Saved Magnesium'),
  )
  expect(screen.getByRole('combobox', { name: 'Type' })).toHaveTextContent('Tablet')
  expect(screen.getByRole('heading', { name: 'Edit details' })).toHaveFocus()
  await enterRepairQueue(user)
  expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveValue('')
  expect(commands).toHaveLength(2)
})
