import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import type { Medicine } from '../../src/features/medicines/contract'
import type { DailySchedule } from '../../src/features/schedules/contract'
import { scheduleToday } from '../../src/features/schedules/occurrences'
import { SchedulePanel } from '../../src/features/schedules/schedule-panel'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'
import { type User, button, everyRow, chooseHours, chooseFirstTime } from './schedule-sheets'

// 10:00 on Monday 9 November in Istanbul, the worked example in #212.
const initialNow = '2026-11-09T07:00:00.000Z'
export const scheduleId = '00000000-0000-4000-8000-0000000000a1'
export const magnesium: Medicine = {
  id: '00000000-0000-4000-8000-000000000001',
  label: 'Magnesium',
  strength: '400 mg',
  unit: 'tablet',
}
/** Magnesium's record as a Liquid, for the ml rules (#265). */
export const syrup: Medicine = {
  ...magnesium,
  label: 'Amoxicillin',
  strength: '250 mg/5 ml',
  unit: 'liquid',
}
/** Magnesium's record as an Inhaler, for whole puffs (#265). */
export const inhaler: Medicine = {
  ...magnesium,
  label: 'Salbutamol',
  strength: '100 mcg per puff',
  unit: 'inhaler',
}

export let client: QueryClient

type Respond = (payload: object) => Response | undefined

export function api(
  initial: DailySchedule[] = [],
  respond?: Respond,
  medicine: Medicine = magnesium,
) {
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
      const response = respond?.(payload)
      if (response) return response
      schedules = [{ ...payload, confirmedAt: initialNow } as DailySchedule]
      return HttpResponse.json({ schedules })
    }),
  )
  return { posted }
}

export function panel(mode: 'setup' | 'list' | 'detail', onSaved = vi.fn()) {
  return (
    <QueryClientProvider client={client}>
      <SchedulePanel
        mode={mode}
        initialMedicineId={magnesium.id}
        initialNow={initialNow}
        onScheduleSaved={onSaved}
      />
    </QueryClientProvider>
  )
}

export async function openSetup() {
  const onSaved = vi.fn()
  const view = render(panel('setup', onSaved))
  await screen.findByRole('button', { name: 'Save schedule' })
  return { ...view, user: userEvent.setup(), onSaved }
}
export const nextDoses = () => screen.getByRole('region', { name: 'Next 3 doses' })
export const doseLines = () =>
  within(nextDoses())
    .getAllByRole('listitem')
    .map((item) => item.textContent)

export async function chooseEveryFewHours(user: User) {
  await user.click(button('Every few hours'))
  await waitFor(() => expect(everyRow()).toBeVisible())
}

export async function fillIn(user: User, hours = '8 hours', time = '08:00') {
  await chooseEveryFewHours(user)
  await chooseHours(user, hours)
  await chooseFirstTime(user, time)
}

/** Starts every test from a clean state. */
export function setUpIntervalSetup() {
  beforeEach(() => {
    client = createQueryClient()
    window.history.replaceState(null, '', `/medications?schedule=${magnesium.id}`)
  })
  afterEach(() => {
    client.clear()
    vi.restoreAllMocks()
  })
}
