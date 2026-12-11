import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import type { ComponentProps, ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import { medicineKeys, useMedicines } from '../src/features/medicines/queries'
import { MedicineRecordForm } from '../src/features/medicines/medicine-record-form'
import type { MedicineRecord } from '../src/features/medicines/contract'
import { writeSessionDraft } from '../src/lib/session-drafts'
import { medicineRecordKey } from '../src/features/medicines/use-medicine-record-save'
import { createQueryClient } from '../src/lib/session-query-client'
import { SchedulingClockProvider } from '../src/features/schedules/scheduling-clock'
import { DoseActions } from '../src/features/schedules/dose-actions'
import { TakenForm } from '../src/features/schedules/taken-form'
import { UnscheduledDoseForm } from '../src/features/unscheduled-doses/unscheduled-dose-form'
import { server } from './helpers/msw-server'
import { nowTime, pickTakenTime } from './helpers/taken-time'
import { medicine, open } from './helpers/medicine-record'

test('strength change starts with explicit blank date/time and focuses its first missing control', async () => {
  const { user } = open('strength')
  expect(screen.getByRole('button', { name: /^Started on/ })).toHaveTextContent('Choose')
  await user.type(screen.getByRole('textbox', { name: 'New strength' }), '600 mg')
  await user.click(screen.getByRole('button', { name: 'Save strength change' }))
  await waitFor(() => expect(screen.getByRole('button', { name: /^Started on/ })).toHaveFocus())
  expect(screen.getByText('Choose a date.')).toBeVisible()
})

/** 200 mg until 09:00 today, then 400 mg; the clock reads 10:00. */
const changedToday = withPeriods('200 mg', '400 mg')
function withPeriods(earlier: string | null, current: string | null): MedicineRecord {
  const [first, second] = medicine.strengthRevisions
  return {
    ...medicine,
    strength: current,
    strengthRevisions: [
      { ...first, strength: earlier },
      { ...second, strength: current, effectiveAt: '2026-11-15T06:00:00.000Z' },
    ],
  }
}
const scheduledDose = {
  id: 'dose',
  scheduleId: medicine.id,
  medicineId: medicine.id,
  dueAt: '2026-11-15T05:00:00.000Z',
  quantity: 1,
}
const earlierPeriod = {
  strengthRevisionId: medicine.strengthRevisions[0].id,
  strength: '200 mg',
  medicineLabel: medicine.label,
  unit: medicine.unit,
}

function openDose(children: ReactNode) {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <SchedulingClockProvider serverNow="2026-11-15T07:00:00.000Z">
        {children}
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}
const openScheduled = (record: MedicineRecord, skipped = false) =>
  openDose(
    <TakenForm
      medicine={record}
      dose={
        skipped
          ? {
              ...scheduledDose,
              status: 'Skipped',
              record: {
                ...earlierPeriod,
                outcome: 'Skipped',
                scheduleId: scheduledDose.scheduleId,
                dueAt: scheduledDose.dueAt,
                recordedAt: scheduledDose.dueAt,
              },
            }
          : { ...scheduledDose, status: 'Due now' }
      }
      open
      saving={false}
      problem={null}
      onOpen={vi.fn()}
      onSubmit={vi.fn()}
    />,
  )
function openUnscheduled(
  record: MedicineRecord,
  props: Partial<ComponentProps<typeof UnscheduledDoseForm>> = {},
) {
  const onSubmit = vi.fn()
  const user = openDose(
    <UnscheduledDoseForm
      medicine={record}
      defaults={{ when: 'other', date: '2026-11-14', time: '08:00', quantity: '1' }}
      saving={false}
      problem={null}
      conflict={false}
      labels={{ save: 'Save changes', retry: 'Retry save' }}
      draftKey={null}
      onSubmit={onSubmit}
      {...props}
    />,
  )
  return { user, onSubmit }
}
const strengthLine = () => screen.queryByText(/based on the time taken\.$/)

test('scheduled Taken disclosure shows only for a Taken time in an earlier Strength period', async () => {
  const user = openScheduled(changedToday)
  expect(strengthLine()).not.toBeInTheDocument()
  await pickTakenTime(user, 'At 08:00')
  expect(strengthLine()).toHaveTextContent('This dose will use 200 mg, based on the time taken.')
  expect(screen.getByText(/Same as scheduled/)).toBeVisible()
  await pickTakenTime(user, nowTime)
  expect(strengthLine()).not.toBeInTheDocument()
})

test('changing Skipped to Taken compares with the Strength period saved with the dose', async () => {
  const user = openScheduled(changedToday, true)
  expect(strengthLine()).toHaveTextContent('This dose will use 400 mg, based on the time taken.')
  await pickTakenTime(user, 'At 08:00')
  expect(strengthLine()).not.toBeInTheDocument()
})

test('Unscheduled disclosure hides when an earlier Taken time changes to Now before saving', async () => {
  const { user, onSubmit } = openUnscheduled(changedToday)
  expect(strengthLine()).toHaveTextContent('This dose will use 200 mg, based on the time taken.')
  await pickTakenTime(user, nowTime)
  expect(strengthLine()).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  await waitFor(() =>
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ takenAt: '2026-11-15T07:00:00.000Z' }),
      expect.anything(),
    ),
  )
})

test('changing an Unscheduled dose shows its strength only after the Taken time changes period', async () => {
  const { user } = openUnscheduled(changedToday, {
    original: {
      ...earlierPeriod,
      local: '2026-11-14T08:00',
      instant: '2026-11-14T05:00:42.123Z',
      quantity: 1,
    },
  })
  expect(strengthLine()).not.toBeInTheDocument()
  await pickTakenTime(user, nowTime)
  expect(strengthLine()).toHaveTextContent('This dose will use 400 mg, based on the time taken.')
})

test.each([
  [
    'scheduled drawer',
    async () => pickTakenTime(openScheduled(withPeriods(null, '400 mg')), 'At 08:00'),
  ],
  ['Unscheduled drawer', async () => void openUnscheduled(withPeriods(null, '400 mg'))],
  [
    'Taken at panel',
    async () => {
      const user = openDose(
        <DoseActions
          medicine={withPeriods('200 mg', null)}
          dose={{
            ...scheduledDose,
            status: 'Taken',
            record: {
              ...earlierPeriod,
              outcome: 'Taken',
              scheduleId: scheduledDose.scheduleId,
              dueAt: scheduledDose.dueAt,
              takenAt: scheduledDose.dueAt,
              quantity: 1,
              revision: 1,
            },
          }}
          todayDate="2026-11-15"
        />,
      )
      await user.click(screen.getByRole('button', { name: /^Review dose for Magnesium/ }))
      await user.click(screen.getByRole('button', { name: /^Taken at/ }))
      expect(strengthLine()).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: nowTime }))
    },
  ],
])('a Strength period with no strength says so in the %s', async (_, choose) => {
  await choose()
  expect(strengthLine()).toHaveTextContent(
    'This dose will be saved without a strength, based on the time taken.',
  )
})

test('strength bounds reject future and before latest Taken without sending a save', async () => {
  let writes = 0
  server.use(
    http.patch('/api/medicines', () => {
      writes++
      return HttpResponse.error()
    }),
  )
  const before = open('strength', medicine, medicine.currentStrengthRevisionId, {
    date: '2026-11-15',
    time: '08:00',
  })
  await before.user.click(screen.getByRole('button', { name: 'Save strength change' }))
  expect(
    await screen.findByText('Choose a time no earlier than the latest dose recorded as Taken.'),
  ).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'Started at hour' })).toHaveFocus()
  before.unmount()
  const future = open('strength', medicine, medicine.currentStrengthRevisionId, {
    date: '2026-11-15',
    time: '10:01',
  })
  await future.user.click(screen.getByRole('button', { name: 'Save strength change' }))
  expect(await screen.findByText('Choose a time no later than now.')).toBeVisible()
  expect(writes).toBe(0)
})

test('server conflict retains values and explicitly reloads current bounds before another edit', async () => {
  let reads = 0
  server.use(
    http.patch('/api/medicines', () => HttpResponse.json({ error: 'conflict' }, { status: 409 })),
    http.get('/api/medicines', () => {
      reads++
      return HttpResponse.json({
        medicines: [{ ...medicine, latestTakenAt: '2026-11-15T06:30:00.000Z' }],
      })
    }),
  )
  const { user, onCancel } = open('strength', medicine, medicine.currentStrengthRevisionId, {
    date: '2026-11-15',
    time: '09:00',
  })
  await user.click(screen.getByRole('button', { name: 'Save strength change' }))
  const review = await screen.findByRole('button', { name: 'Review saved medication' })
  expect(screen.getByRole('textbox', { name: 'New strength' })).toHaveValue('600 mg')
  expect(reads).toBe(0)
  await user.click(review)
  await waitFor(() => expect(onCancel).toHaveBeenCalledOnce())
  expect(reads).toBe(1)
})

test('strength receipt confirms the new period and exact explicit effective instant', async () => {
  server.use(
    http.patch('/api/medicines', async ({ request }) => {
      const body = (await request.json()) as {
        change: {
          actionId: string
          effectiveAt: string
          expectedRevision: number
          strength: string
        }
      }
      expect(body.change).toMatchObject({
        effectiveAt: '2026-11-15T06:00:00.000Z',
        expectedRevision: 1,
        strength: '600 mg',
      })
      return HttpResponse.json({
        medicines: [
          {
            ...medicine,
            revision: 2,
            strength: '600 mg',
            lastActionId: body.change.actionId,
            currentStrengthRevisionId: body.change.actionId,
            strengthRevisions: [
              ...medicine.strengthRevisions,
              {
                id: body.change.actionId,
                strength: '600 mg',
                label: medicine.label,
                unit: medicine.unit,
                effectiveAt: body.change.effectiveAt,
                previousValues: [],
              },
            ],
          },
        ],
      })
    }),
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
  )
  const { user, onSaved } = open('strength', medicine, medicine.currentStrengthRevisionId, {
    date: '2026-11-15',
    time: '09:00',
  })
  await user.click(screen.getByRole('button', { name: 'Save strength change' }))
  await waitFor(() =>
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ revision: 2, strength: '600 mg' }),
    ),
  )
})

function EditReadScreen() {
  const read = useMedicines()
  const record = read.medicines[0] as MedicineRecord
  return record ? (
    <MedicineRecordForm
      medicine={record}
      mode="strength"
      periodId={record.currentStrengthRevisionId}
      onSaved={vi.fn()}
      onCancel={vi.fn()}
    />
  ) : null
}
test('a newly changed Taken bound reloads after rejection without resetting the strength draft', async () => {
  const client = createQueryClient()
  const { medicineKeys } = await import('../src/features/medicines/queries')
  client.setQueryData(medicineKeys.list(), [medicine])
  writeSessionDraft(
    client,
    medicineRecordKey(medicine.id, 'strength', medicine.currentStrengthRevisionId),
    {
      label: medicine.label,
      strength: '600 mg',
      unit: medicine.unit,
      date: '2026-11-15',
      time: '09:00',
      expectedRevision: 1,
    },
  )
  server.use(
    http.patch('/api/medicines', () => HttpResponse.json({ error: 'validation' }, { status: 400 })),
    http.get('/api/medicines', () =>
      HttpResponse.json({
        medicines: [{ ...medicine, latestTakenAt: '2026-11-15T06:30:00.000Z' }],
      }),
    ),
  )
  render(
    <QueryClientProvider client={client}>
      <SchedulingClockProvider serverNow="2026-11-15T07:00:00.000Z">
        <EditReadScreen />
      </SchedulingClockProvider>
    </QueryClientProvider>,
  )
  await userEvent.setup().click(screen.getByRole('button', { name: 'Save strength change' }))
  expect(
    await screen.findByText('Choose a time no earlier than the latest dose recorded as Taken.'),
  ).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'New strength' })).toHaveValue('600 mg')
  expect(screen.getByRole('combobox', { name: 'Started at hour' })).toHaveFocus()
  expect(screen.getByText(/latest dose recorded as Taken:/)).toHaveTextContent('09:30')
})
