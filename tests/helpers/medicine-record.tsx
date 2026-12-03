import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import { MedicineRecordForm } from '../../src/features/medicines/medicine-record-form'
import type { MedicineRecord } from '../../src/features/medicines/contract'
import { writeSessionDraft } from '../../src/lib/session-drafts'
import { medicineRecordKey } from '../../src/features/medicines/use-medicine-record-save'
import { createQueryClient } from '../../src/lib/session-query-client'
import { SchedulingClockProvider } from '../../src/features/schedules/scheduling-clock'
import { server } from './msw-server'

export const medicine: MedicineRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  label: 'Magnesium',
  strength: '400 mg',
  unit: 'tablet',
  stock: { tracked: false },
  revision: 1,
  lastActionId: null,
  currentStrengthRevisionId: '22222222-2222-4222-8222-222222222222',
  everHadSchedule: true,
  everHadDose: true,
  latestTakenAt: '2026-11-15T05:05:00.000Z',
  archivedAt: null,
  strengthRevisions: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      strength: '200 mg',
      label: 'Magnesium',
      unit: 'tablet',
      effectiveAt: '2026-11-01T00:00:00.000Z',
      previousValues: [],
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      strength: '400 mg',
      label: 'Magnesium',
      unit: 'tablet',
      effectiveAt: '2026-11-09T06:00:00.000Z',
      previousValues: [],
    },
  ],
}
export function open(
  mode: 'fix' | 'strength' = 'fix',
  record = medicine,
  periodId = record.currentStrengthRevisionId,
  draft?: Record<string, unknown>,
  client = createQueryClient(),
) {
  if (draft)
    writeSessionDraft(client, medicineRecordKey(record.id, mode, periodId), {
      label: record.label,
      strength: '600 mg',
      unit: record.unit,
      date: '',
      time: '',
      expectedRevision: record.revision,
      ...draft,
    })
  const onSaved = vi.fn()
  const onCancel = vi.fn()
  const view = render(
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow="2026-11-15T07:00:00.000Z">
        <MedicineRecordForm
          medicine={record}
          mode={mode}
          periodId={periodId}
          onSaved={onSaved}
          onCancel={onCancel}
        />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  return { ...view, client, onSaved, onCancel, user: userEvent.setup() }
}

// #450: the complete production form proves queue identity, explicit entry and focus.
export const repairConflicts = [
  { key: 'dose:scheduled', kind: 'scheduled', quantity: 0.5, time: '2026-11-01T06:10:00.000Z' },
  { key: 'dose:unscheduled', kind: 'unscheduled', quantity: 1.5, time: '2026-11-02T18:15:00.000Z' },
  {
    key: 'schedule:current',
    kind: 'schedule',
    quantity: 0.5,
    time: '09:00',
    version: {
      id: '44444444-4444-4444-8444-444444444444',
      startDate: '2026-11-01',
      confirmedAt: '2026-10-31T21:00:00.000Z',
      replacedAt: null,
    },
  },
  {
    key: 'schedule:earlier',
    kind: 'schedule',
    quantity: 1.5,
    time: '20:00',
    version: {
      id: '55555555-5555-4555-8555-555555555555',
      startDate: '2026-10-01',
      confirmedAt: '2026-09-30T21:00:00.000Z',
      replacedAt: '2026-10-31T21:00:00.000Z',
    },
  },
]
export function serveRepairQueue(stockTracked = false) {
  server.use(
    http.post('/api/medicines/type-correction', () =>
      HttpResponse.json({
        review: {
          medicineId: medicine.id,
          unit: 'capsule',
          fromUnit: 'tablet',
          revision: 1,
          reviewVersion: 5,
          stockTracked,
          compatibleAmounts: 7,
          conflicts: repairConflicts,
        },
      }),
    ),
  )
}
export async function enterRepairQueue(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('combobox', { name: 'Type' }))
  await user.click(await screen.findByRole('option', { name: 'Capsule' }))
  await user.click(screen.getByRole('button', { name: 'Review Type change' }))
  await user.click(await screen.findByRole('button', { name: 'Check first amount' }))
}
