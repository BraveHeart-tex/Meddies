import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect } from 'vitest'
import type { Medicine } from '../../src/features/medicines/contract'
import { MedicationsHeader } from '../../src/features/medicines/medications-header'
import { MedicinePanel } from '../../src/features/medicines/medicine-panel'
import { medicineKeys } from '../../src/features/medicines/queries'
import type { DailySchedule } from '../../src/features/schedules/contract'
import { scheduleToday } from '../../src/features/schedules/occurrences'
import { scheduleKeys } from '../../src/features/schedules/queries'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'

// 09:00 on Friday 15 June in Istanbul.
export const initialNow = '2035-06-15T06:00:00.000Z'
export const magnesium: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Magnesium',
  strength: '200 mg',
  unit: 'tablet',
}
export const unknownId = '00000000-0000-4000-8000-00000000ffff'
export const schedule: DailySchedule = {
  id: '00000000-0000-4000-8000-0000000000a1',
  medicineId: magnesium.id,
  startDate: '2035-06-15',
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  times: [{ time: '08:00', quantity: 1 }],
  confirmedAt: initialNow,
}
export const unchecked = "Magnesium's schedule couldn't be checked."
export const noSchedule: DailySchedule[] = []
export const draftRestored = 'Unsaved details restored.'
// Just past `createQueryClient`'s 30s stale time.
export const stale = 31_000

export type Read = () => Promise<void> | void

/** Serves both reads. A `before` hook can hold a read; `fail` answers 503 until cleared. */
export function api({
  medicines = [magnesium],
  schedules = noSchedule,
}: { medicines?: Medicine[]; schedules?: DailySchedule[] } = {}) {
  const state = {
    medicines,
    schedules,
    failMedicines: false,
    failSchedules: false,
    beforeMedicines: (() => {}) as Read,
    beforeSchedules: (() => {}) as Read,
    medicineReads: 0,
    scheduleReads: 0,
  }
  server.use(
    http.get('/api/medicines', async () => {
      state.medicineReads++
      await state.beforeMedicines()
      if (state.failMedicines) return HttpResponse.json({ error: 'x' }, { status: 503 })
      return HttpResponse.json({ medicines: state.medicines })
    }),
    http.get('/api/schedules', async () => {
      state.scheduleReads++
      await state.beforeSchedules()
      if (state.failSchedules) return HttpResponse.json({ error: 'x' }, { status: 503 })
      return HttpResponse.json({
        schedules: state.schedules,
        records: [],
        today: scheduleToday(state.schedules, new Date(initialNow), []),
      })
    }),
  )
  return state
}

/** A read that waits until `release` runs. */
export function gate() {
  let release = () => {}
  const wait = new Promise<void>((resolve) => (release = resolve))
  return { wait: () => wait, release: () => release() }
}

export let client: QueryClient

export function renderDetail(id = magnesium.id) {
  window.history.replaceState(null, '', `/medications?medicine=${id}`)
  render(
    <QueryClientProvider client={client}>
      <MedicationsHeader />
      <MedicinePanel scheduleMode="detail" detailMedicineId={id} initialNow={initialNow} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

export const backRow = (name: string) => screen.getByRole('link', { name })
export const setSchedule = () => screen.queryByRole('link', { name: 'Set schedule' })
export const identity = (name: string) => screen.findByRole('heading', { level: 1, name })
export const placeholders = () => document.querySelectorAll('[data-slot="skeleton"]')
export const hour = () => screen.getByRole('combobox', { name: 'Time 1 hour' })

export async function pickHour(user: ReturnType<typeof userEvent.setup>, value: string) {
  await user.click(await screen.findByRole('combobox', { name: 'Time 1 hour' }))
  await user.click(await screen.findByRole('option', { name: value }))
  await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument())
}

/** Seeds both session cache entries, last confirmed `age` ms ago. */
export function seedCache(medicines: Medicine[], age = 0) {
  const updatedAt = Date.now() - age
  client.setQueryData(medicineKeys.list(), medicines, { updatedAt })
  client.setQueryData(
    scheduleKeys.snapshot(),
    { schedules: [], records: [], date: '2035-06-15', now: initialNow },
    { updatedAt },
  )
}

/** Starts every test from a clean state. */
export function setUpSubScreenClient() {
  beforeEach(() => {
    client = createQueryClient()
  })
  afterEach(() => {
    client.clear()
  })
}
