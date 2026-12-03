import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { expect, test, vi } from 'vitest'
import { MedicineRecordScreen } from '../src/features/medicines/medicine-record-screen'
import { medicineKeys, useMedicines } from '../src/features/medicines/queries'
import { MedicinePanel } from '../src/features/medicines/medicine-panel'
import { Toaster } from '../src/components/ui/toast'
import { scheduleKeys, type ScheduleSnapshot } from '../src/features/schedules/queries'
import { MedicineRecordForm } from '../src/features/medicines/medicine-record-form'
import { writeSessionDraft } from '../src/lib/session-drafts'
import { medicineRecordKey } from '../src/features/medicines/use-medicine-record-save'
import { createQueryClient } from '../src/lib/session-query-client'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { server } from './helpers/msw-server'
import { findConfirmation } from './helpers/toasts'
import { medicine, open } from './helpers/medicine-record'

test('selected-period correction allows used Type and retains its unchanged-Type save', async () => {
  let payload: Record<string, unknown> = {}
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as { correction: Record<string, unknown> }
      payload = body.correction
      return HttpResponse.json({
        medicines: [
          {
            ...medicine,
            revision: 2,
            lastActionId: payload.actionId,
            strengthRevisions: medicine.strengthRevisions.map((r, i) =>
              i === 0 ? { ...r, strength: '250 mg' } : r,
            ),
          },
        ],
      })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
  )
  const { user, onSaved } = open('fix', medicine, medicine.strengthRevisions[0].id)
  expect(screen.getByRole('textbox', { name: /Strength/ })).toHaveValue('200 mg')
  expect(screen.getByRole('combobox', { name: 'Type' })).toBeVisible()
  expect(screen.getByText('tablet', { exact: true })).toBeVisible()
  expect(
    screen.getByText(/Name and strength change only for this period and its doses\./),
  ).toBeVisible()
  expect(
    screen.getByText(
      'Type and dose unit change throughout this medication, including every strength period, dose and saved schedule.',
    ),
  ).toBeVisible()
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(await screen.findByRole('option', { name: 'Liquid' }))
  expect(screen.getByText('ml', { exact: true })).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Strength' })).toHaveValue('200 mg')
  expect(screen.getByRole('textbox', { name: 'Strength' })).toHaveAccessibleDescription(
    'On the bottle, e.g. 250 mg/5 ml. Not your dose amount.',
  )
  expect(screen.getByRole('button', { name: 'Review Type change' })).toBeVisible()
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(await screen.findByRole('option', { name: 'Tablet' }))
  await user.clear(screen.getByRole('textbox', { name: /Strength/ }))
  await user.type(screen.getByRole('textbox', { name: /Strength/ }), '250 mg')
  await user.click(screen.getByRole('button', { name: 'Save details' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
  expect(payload).toMatchObject({
    strengthRevisionId: medicine.strengthRevisions[0].id,
    strength: '250 mg',
    expectedRevision: 1,
    unit: 'tablet',
  })
})

test('unknown receipt retries the same action and rejected saves retain details', async () => {
  const actions: unknown[] = []
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as { correction: Record<string, unknown> }
      actions.push(body.correction.actionId)
      return actions.length === 1
        ? HttpResponse.error()
        : HttpResponse.json({ error: 'validation' }, { status: 400 })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
  )
  const { user } = open()
  const input = screen.getByRole('textbox', { name: 'Name' })
  await user.clear(input)
  await user.type(input, 'Fixed name')
  await user.click(screen.getByRole('button', { name: 'Save details' }))
  await user.click(await screen.findByRole('button', { name: 'Retry save' }))
  await screen.findByText('Your change wasn’t saved')
  expect(actions).toHaveLength(2)
  expect(actions[0]).toBe(actions[1])
  expect(input).toHaveValue('Fixed name')
})

test('offline never auto-saves on reconnect; dirty Cancel requires explicit discard', async () => {
  const { user, onCancel } = open()
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' fixed')
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fireEvent(window, new Event('offline'))
  expect(await screen.findByRole('button', { name: 'Connect to save' })).toBeDisabled()
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  fireEvent(window, new Event('online'))
  expect(await screen.findByRole('button', { name: 'Save details' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
  expect(onCancel).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(await screen.findByRole('button', { name: 'Discard changes' }))
  expect(onCancel).toHaveBeenCalledOnce()
})

test('pending correction disables controls and survives form unmount with its draft', async () => {
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  let action: unknown
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as { correction: Record<string, unknown> }
      action = body.correction.actionId
      await held
      return HttpResponse.json({
        medicines: [
          {
            ...medicine,
            label: 'Fixed name',
            revision: 2,
            lastActionId: action,
            strengthRevisions: medicine.strengthRevisions.map((r) =>
              r.id === medicine.currentStrengthRevisionId ? { ...r, label: 'Fixed name' } : r,
            ),
          },
        ],
      })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
  )
  const first = open()
  const snapshot: ScheduleSnapshot = {
    date: '2026-11-15',
    now: '2026-11-15T07:00:00.000Z',
    schedules: [],
    records: [
      {
        scheduleId: medicine.id,
        dueAt: '2026-11-15T05:00:00.000Z',
        takenAt: '2026-11-15T05:00:00.000Z',
        quantity: 1,
        outcome: 'Taken',
        revision: 0,
        strengthRevisionId: medicine.currentStrengthRevisionId,
        strength: '400 mg',
        medicineLabel: 'Magnesium',
        unit: 'tablet',
      },
    ],
  }
  first.client.setQueryData(scheduleKeys.snapshot(), snapshot)

  await first.user.clear(screen.getByRole('textbox', { name: 'Name' }))
  await first.user.type(screen.getByRole('textbox', { name: 'Name' }), 'Fixed name')
  await first.user.click(screen.getByRole('button', { name: 'Save details' }))
  expect(await screen.findByRole('button', { name: 'Saving...' })).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled()
  expect(
    first.client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records[0].medicineLabel,
  ).toBe('Magnesium')
  first.unmount()
  render(
    <QueryClientProvider client={first.client}>
      <SchedulingClockProvider serverNow="2026-11-15T07:00:00.000Z">
        <MedicineRecordForm
          medicine={medicine}
          mode="fix"
          periodId={medicine.currentStrengthRevisionId}
          onSaved={first.onSaved}
          onCancel={first.onCancel}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Fixed name')
  expect(screen.getByRole('button', { name: 'Saving...' })).toBeDisabled()
  release()
  await waitFor(() => expect(first.onSaved).toHaveBeenCalledOnce())
  expect(
    first.client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records[0],
  ).toMatchObject({ medicineLabel: 'Fixed name', strength: '400 mg', revision: 0 })
})

function ReadScreen() {
  const read = useMedicines()
  return (
    <MedicineRecordScreen
      medicinesRead={read}
      medicineId={medicine.id}
      record="history"
      today="2026-11-15"
      onSaved={vi.fn()}
    />
  )
}
test('record read keeps its shell through loading and error, retries, and identifies correction periods', async () => {
  let succeeds = false
  server.use(
    http.get('/api/medicines', () =>
      succeeds
        ? HttpResponse.json({
            medicines: [
              {
                ...medicine,
                strengthRevisions: medicine.strengthRevisions.map((period, index) =>
                  index === 0 ? { ...period, effectiveAt: '0001-01-01T00:00:00.000Z' } : period,
                ),
              },
            ],
          })
        : HttpResponse.json({ error: 'unavailable' }, { status: 503 }),
    ),
  )
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ReadScreen />
    </QueryClientProvider>,
  )
  expect(screen.getByText('Loading medication')).toBeInTheDocument()
  const retry = await screen.findByRole('button', { name: 'Try again' })
  expect(screen.getByRole('link', { name: 'Medication' })).toBeVisible()
  succeeds = true
  await userEvent.setup().click(retry)
  // 346·C2: the note sits above the periods, only the current period has the Current badge,
  // and each period links to its own Detail correction.
  const current = (await screen.findByText('400 mg')).closest('[data-slot="item"]') as HTMLElement
  const earlier = screen.getByText('200 mg').closest('[data-slot="item"]') as HTMLElement
  expect(within(current).getByText('Current')).toBeVisible()
  expect(within(earlier).queryByText('Current')).not.toBeInTheDocument()
  expect(screen.getAllByText('Current')).toHaveLength(1)
  expect(screen.queryByText(/Earlier strength/)).not.toBeInTheDocument()
  expect(screen.queryByText(/1901/)).not.toBeInTheDocument()
  expect(screen.getByText(/First strength period/)).toBeVisible()
  const note = screen.getByText(
    'Editing a period updates the doses logged in it. Changing strength starts a new period.',
  )
  expect(note.compareDocumentPosition(current) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.queryByText(/Fixing a mistake/)).not.toBeInTheDocument()
  expect(
    within(current).getByRole('link', { name: 'Edit details for this period' }),
  ).toHaveAttribute('href', expect.stringContaining(`period=${medicine.strengthRevisions[1].id}`))
  expect(
    within(earlier).getByRole('link', { name: 'Edit details for this period' }),
  ).toHaveAttribute('href', expect.stringContaining(`period=${medicine.strengthRevisions[0].id}`))
})

test('a restored correction sends the revision first edited rather than silently rebasing', async () => {
  let expectedRevision: unknown
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as { correction: { expectedRevision: number } }
      expectedRevision = body.correction.expectedRevision
      return HttpResponse.json({ error: 'conflict' }, { status: 409 })
    }),
  )
  const { user } = open('fix', medicine, medicine.currentStrengthRevisionId, {
    label: 'Old draft',
    strength: '400 mg',
    expectedRevision: 0,
  })
  await user.click(screen.getByRole('button', { name: 'Save details' }))
  await screen.findByRole('button', { name: 'Review saved medication' })
  expect(expectedRevision).toBe(0)
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Old draft')
})

// #377: a confirmed record save returns to Medication detail with its Toast. Catches the
// confirmation going back inline or dropping its check.
test.each([
  ['fix', 'Save details', 'Fixed details saved'],
  ['strength', 'Save strength change', 'Strength change saved'],
] as const)('a confirmed %s save shows its Toast', async (mode, saveLabel, title) => {
  const now = '2026-11-15T07:00:00.000Z'
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as {
        correction?: { actionId: string; strength: string }
        change?: { actionId: string; effectiveAt: string; strength: string }
      }
      const { change, correction } = body
      const actionId = (change ?? correction)!.actionId
      return HttpResponse.json({
        medicines: [
          {
            ...medicine,
            revision: 2,
            lastActionId: actionId,
            ...(correction && {
              strength: correction.strength,
              strengthRevisions: medicine.strengthRevisions.map((r, i) =>
                i === 1 ? { ...r, strength: correction.strength } : r,
              ),
            }),
            ...(change && {
              strength: change.strength,
              currentStrengthRevisionId: actionId,
              strengthRevisions: [
                ...medicine.strengthRevisions,
                {
                  id: actionId,
                  strength: change.strength,
                  label: medicine.label,
                  unit: medicine.unit,
                  effectiveAt: change.effectiveAt,
                  previousValues: [],
                },
              ],
            }),
          },
        ],
      })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
    http.get('/api/schedules', () =>
      HttpResponse.json({ schedules: [], records: [], date: '2026-11-15', now }),
    ),
  )
  const periodId = medicine.currentStrengthRevisionId
  const client = createQueryClient()
  client.setQueryData(medicineKeys.list(), [medicine])
  client.setQueryData<ScheduleSnapshot>(scheduleKeys.snapshot(), {
    schedules: [],
    records: [],
    now,
    date: '2026-11-15',
  })
  if (mode === 'strength')
    writeSessionDraft(client, medicineRecordKey(medicine.id, mode, periodId), {
      label: medicine.label,
      strength: '600 mg',
      unit: medicine.unit,
      date: '2026-11-15',
      time: '09:00',
      expectedRevision: medicine.revision,
    })
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <MedicinePanel
          scheduleMode="detail"
          detailMedicineId={medicine.id}
          record={mode}
          periodId={periodId}
          initialNow={now}
          serverEntry
        />
      </Toaster>
    </QueryClientProvider>,
  )
  const user = userEvent.setup()
  if (mode === 'fix') {
    await user.clear(await screen.findByRole('textbox', { name: /Strength/ }))
    await user.type(screen.getByRole('textbox', { name: /Strength/ }), '450 mg')
  }
  await user.click(await screen.findByRole('button', { name: saveLabel }))
  await findConfirmation(title, 'check')
})
