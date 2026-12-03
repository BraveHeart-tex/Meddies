import { QueryClientProvider, onlineManager, type QueryClient } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { Medicine } from '../../src/features/medicines/contract'
import type { DailySchedule } from '../../src/features/schedules/contract'
import { scheduleToday } from '../../src/features/schedules/occurrences'
import { SchedulePanel } from '../../src/features/schedules/schedule-panel'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'
import { listedOption } from './select'
import { Toaster } from '../../src/components/ui/toast'
import { type User, button } from './schedule-sheets'

// 09:00 on Friday 15 June in Istanbul.
export const initialNow = '2035-06-15T06:00:00.000Z'
export const scheduleId = '00000000-0000-4000-8000-0000000000a1'
export const capsules: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Omega-3',
  strength: '1000 mg',
  unit: 'capsule',
}
export const tablets: Medicine = {
  id: '00000000-0000-4000-8000-000000000002',
  label: 'Iron',
  strength: null,
  unit: 'tablet',
}
export const syrup: Medicine = {
  id: '00000000-0000-4000-8000-000000000003',
  label: 'Amoxicillin',
  strength: '250 mg/5 ml',
  unit: 'liquid',
}

export let client: QueryClient

type Respond = (payload: object) => Response | undefined | Promise<Response | undefined>

/** Serves one medicine and its schedules, recording every save. `respond` can override a save. */
export function api(medicine: Medicine, initial: DailySchedule[] = [], respond?: Respond) {
  let schedules = initial
  const posted: Record<string, unknown>[] = []
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
    http.get('/api/schedules', () =>
      HttpResponse.json({
        schedules,
        records: [],
        today: scheduleToday(schedules, new Date(initialNow), []),
      }),
    ),
    http.post('/api/schedules', async ({ request }) => {
      const payload = (await request.json()) as Record<string, unknown>
      posted.push(payload)
      const response = await respond?.(payload)
      if (response) return response
      schedules = [{ ...payload, confirmedAt: initialNow } as DailySchedule]
      return HttpResponse.json({ schedules })
    }),
  )
  return { posted }
}

export function panel(medicineId: string, mode: 'setup' | 'detail', onSaved: () => void) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <SchedulePanel
          mode={mode}
          initialMedicineId={medicineId}
          initialNow={initialNow}
          onScheduleSaved={onSaved}
        />
      </Toaster>
    </QueryClientProvider>
  )
}

export async function openSetup(medicineId: string) {
  const onSaved = vi.fn()
  const view = render(panel(medicineId, 'setup', onSaved))
  await waitFor(() =>
    expect(document.querySelector('[data-slot="skeleton"]')).not.toBeInTheDocument(),
  )
  return { ...view, user: userEvent.setup({ delay: null }), onSaved }
}
export const save = () => button('Save schedule')
export const addTime = () => button('Add another time')
export const hour = (row: number) => screen.getByRole('combobox', { name: `Time ${row} hour` })
export const minute = (row: number) => screen.getByRole('combobox', { name: `Time ${row} minute` })
export const quantity = (row: number) => screen.getByLabelText(`Amount for time ${row}`)
export const step = (row: number, direction: 'Fewer' | 'More') =>
  button(`${direction}: Time ${row} amount`)
export const startDate = () => button(/^Start date, /)
export const days = () => screen.getByRole('group', { name: 'Days' })

export async function pickPart(user: User, trigger: HTMLElement, value: string) {
  await user.click(trigger)
  await user.click(await listedOption(value))
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
}
export async function pickTime(user: User, row: number, time: string) {
  const [hh, mm] = time.split(':')
  await pickPart(user, hour(row), hh)
  await pickPart(user, minute(row), mm)
}
export async function pickDate(user: User, date: string) {
  await user.click(startDate())
  const calendar = await screen.findByRole('dialog', { name: 'Start date' })
  await user.click(calendar.querySelector(`button[data-day="${date}"]`)!)
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Start date' })).not.toBeInTheDocument(),
  )
}
export async function typeQuantity(user: User, row: number, value: string) {
  await user.clear(quantity(row))
  if (value) await user.paste(value)
}

/** Starts every test from a clean state. */
export function setUpScheduleSetup() {
  beforeEach(() => {
    client = createQueryClient()
  })
  afterEach(() => {
    onlineManager.setOnline(true)
    client.clear()
    vi.restoreAllMocks()
  })
}
