import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Medicine } from '../../src/features/medicines/contract'
import { ALL_WEEKDAYS } from '../../src/features/schedules/weekdays'
import type { DailySchedule } from '../../src/features/schedules/contract'
import { scheduleToday } from '../../src/features/schedules/occurrences'
import { scheduleChangeDefaults } from '../../src/features/schedules/schedule-form-schema'
import { SchedulePanel } from '../../src/features/schedules/schedule-panel'
import { Toaster } from '../../src/components/ui/toast'
import { createQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'
import { seedScheduleDraft } from './schedule-draft'
import { type User, button, pickPart } from './schedule-sheets'

// 10:00 on Monday 9 November in Istanbul, the worked example in #215.
export const initialNow = '2026-11-09T07:00:00.000Z'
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
/** Magnesium's record as Drops, for whole drops (#265). */
export const drops: Medicine = {
  ...magnesium,
  label: 'Eye drops',
  strength: '0.5%',
  unit: 'drops',
}
export const setupSearch = `?schedule=${magnesium.id}`
export const detailSearch = `?medicine=${magnesium.id}`

/** Every day at 08:00 and 20:00 since Mon 2 Nov (215·A2). */
export const clockVersion: DailySchedule = {
  id: '00000000-0000-4000-8000-0000000000a1',
  medicineId: magnesium.id,
  startDate: '2026-11-02',
  times: [
    { time: '08:00', quantity: 1 },
    { time: '20:00', quantity: 1 },
  ],
  weekdays: [...ALL_WEEKDAYS],
  endDate: null,
  intervalHours: null,
  confirmedAt: '2026-11-01T18:00:00.000Z',
}
/** Every 8 hours from Mon 2 Nov at 08:00 (215·A4). */
export const intervalVersion: DailySchedule = {
  ...clockVersion,
  times: [{ time: '08:00', quantity: 1 }],
  intervalHours: 8,
}

let client: QueryClient

type Respond = (
  payload: Record<string, unknown>,
) => Response | undefined | Promise<Response | undefined>

/** The Worker's edit rules in miniature: the successor starts at the Edit time. */
export function api(initial: DailySchedule[], respond?: Respond, medicine: Medicine = magnesium) {
  let schedules = initial
  const edits: Record<string, unknown>[] = []
  server.use(
    http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
    http.get('/api/schedules', () =>
      HttpResponse.json({
        schedules: schedules.filter((item) => !item.replacedAt),
        earlierSchedules: schedules.filter((item) => item.replacedAt),
        records: [],
        today: scheduleToday(schedules, new Date(initialNow), []),
      }),
    ),
    http.post('/api/schedules/edit', async ({ request }) => {
      const payload = (await request.json()) as Record<string, unknown>
      edits.push(payload)
      const response = await respond?.(payload)
      if (response) return response
      const parent = schedules.find((item) => item.id === payload.basedOnId) as DailySchedule
      const interval = payload.intervalHours != null
      const version = {
        id: payload.id,
        medicineId: parent.medicineId,
        startDate: interval ? (payload.anchorDate ?? parent.startDate) : '2026-11-09',
        times: payload.times,
        weekdays: interval ? [...ALL_WEEKDAYS] : payload.weekdays,
        endDate: payload.endDate,
        intervalHours: payload.intervalHours,
        confirmedAt: initialNow,
        basedOnId: parent.id,
        replacedAt: null,
      } as DailySchedule
      schedules = [
        ...schedules.map((item) =>
          item.id === parent.id ? { ...item, replacedAt: initialNow } : item,
        ),
        version,
      ]
      return HttpResponse.json({ schedules: [version] })
    }),
  )
  return { edits }
}

export function panel(mode: 'setup' | 'detail', onSaved = vi.fn(), manage = false) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <SchedulePanel
          mode={mode}
          initialMedicineId={magnesium.id}
          initialNow={initialNow}
          onScheduleSaved={onSaved}
          manage={manage}
        />
      </Toaster>
    </QueryClientProvider>
  )
}

export async function openChange() {
  const onSaved = vi.fn()
  const view = render(panel('setup', onSaved))
  await screen.findByRole('button', { name: 'Save changes' })
  return { ...view, user: userEvent.setup(), onSaved }
}
export const saveChanges = () => button(/^Save changes$/)
export const preview = () => screen.getByRole('region', { name: 'Next 3 doses after 10:00' })
export const doseLines = () =>
  within(preview())
    .getAllByRole('listitem')
    .map((item) => item.textContent)

export async function addTime(user: User, time: string) {
  const [hour, minute] = time.split(':')
  await user.click(button('Add another time'))
  const row = screen.getAllByRole('combobox', { name: /^Time \d+ hour$/ }).length
  await pickPart(user, `Time ${row} hour`, hour)
  await pickPart(user, `Time ${row} minute`, minute)
}

export function seedAddedTime(current: DailySchedule) {
  const defaults = scheduleChangeDefaults(current, magnesium.unit, '2026-11-09')
  seedScheduleDraft(
    client,
    magnesium.id,
    {
      kind: 'times',
      values: { ...defaults, times: [...defaults.times, { time: '14:00', quantity: '1' }] },
    },
    current,
  )
}

export function renderDetail(schedules: DailySchedule[]) {
  window.history.replaceState(null, '', `/medications${detailSearch}`)
  api(schedules)
  render(panel('detail'))
}

/** Starts every test from a clean state. */
export function setUpScheduleChange() {
  beforeEach(() => {
    client = createQueryClient()
    window.history.replaceState(null, '', `/medications${setupSearch}`)
  })
  afterEach(() => {
    client.clear()
    vi.restoreAllMocks()
  })
}
