import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, test, vi } from 'vitest'
import type { Medicine } from '../src/features/medicines/contract'
import { medicineKeys } from '../src/features/medicines/queries'
import type { DailySchedule, DoseOutcomeRecord } from '../src/features/schedules/contract'
import { scheduleToday } from '../src/features/schedules/occurrences'
import { server } from './helpers/msw-server'
import { firstTimeControl } from './helpers/taken-time'
import {
  setUpTodayClient,
  medicine,
  scheduleFor,
  initialNow,
  doses,
  schedulesApi,
  client,
  renderToday,
} from './helpers/today-schedule'
import { doseFacts } from './helpers/dose-facts'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/',
}))

setUpTodayClient()

test('a dose row shows pressed until a scroll takes the touch', async () => {
  schedulesApi(initialNow)
  renderToday()
  const trigger = within(await doses()).getByRole('button', {
    name: 'Record dose for Morning Tablet scheduled at 09:00',
  })
  fireEvent.pointerDown(trigger)
  expect(trigger).toHaveAttribute('data-pressing')
  fireEvent.pointerCancel(trigger)
  expect(trigger).not.toHaveAttribute('data-pressing')
})

describe('wording', () => {
  const failMedicines = () =>
    server.use(http.get('/api/medicines', () => HttpResponse.json({}, { status: 503 })))

  // Catches Today writing raw decimals ('1.5 tablets', '0.5 tablets') unlike History (#282), and a
  // changed amount shown beside the planned one instead of in its place (644·C2).
  test('dose amounts use the half glyph, like History and the save toast', async () => {
    const schedule: DailySchedule = {
      ...scheduleFor('09:00'),
      times: [
        { time: '08:00', quantity: 1 },
        { time: '09:00', quantity: 0.5 },
      ],
    }
    const record: DoseOutcomeRecord = {
      scheduleId: schedule.id,
      dueAt: '2026-11-14T05:00:00.000Z',
      outcome: 'Taken',
      takenAt: '2026-11-14T05:10:00.000Z',
      quantity: 1.5,
      revision: 0,
    }
    server.use(
      http.get('/api/medicines', () => HttpResponse.json({ medicines: [medicine] })),
      http.get('/api/schedules', () =>
        HttpResponse.json({
          schedules: [schedule],
          records: [record],
          today: scheduleToday([schedule], new Date(initialNow), [record]),
        }),
      ),
    )
    renderToday()
    const rows = within(await doses()).getAllByRole('listitem')
    const taken = rows.find((row) => row.textContent?.startsWith('08:00'))
    const planned = rows.find((row) => row.textContent?.startsWith('09:00'))
    expect(doseFacts(taken!)).toEqual(['1½ tablets (changed)'])
    expect(planned).toHaveTextContent('½ tablet')
    expect(planned).not.toHaveTextContent('0.5')
    const upNext = screen.getByRole('heading', { name: 'Up next' }).closest('[data-slot="card"]')
    expect(upNext).toHaveTextContent('½ tablet')
    expect(upNext).not.toHaveTextContent('0.5')
  })

  test('medications that never loaded say Today cannot show doses', async () => {
    schedulesApi(initialNow)
    failMedicines()
    client.removeQueries({ queryKey: medicineKeys.list() })
    renderToday()
    expect(
      await screen.findByText('Couldn’t load medications. Check your connection.'),
    ).toBeVisible()
  })

  test('a failed medication refresh says the last list is showing', async () => {
    schedulesApi(initialNow)
    failMedicines()
    client.setQueryData(medicineKeys.list(), [medicine], { updatedAt: 0 })
    renderToday()
    expect(
      await screen.findByText(
        'Couldn’t update medication details. Showing previously loaded details.',
      ),
    ).toBeVisible()
  })
})

describe('focus when the drawer opens', () => {
  test('Taken on Up next focuses the first time control', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    await doses()
    await user.click(screen.getByRole('button', { name: 'I took it, Morning Tablet at 09:00' }))
    await waitFor(() => expect(firstTimeControl()).toHaveFocus())
  })

  test('a row with nothing preselected focuses the title', async () => {
    schedulesApi(initialNow)
    const user = renderToday()
    const list = await doses()
    await user.click(within(list).getByRole('button', { name: /^Record dose for Morning Tablet/ }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Morning Tablet' })).toHaveFocus(),
    )
  })
})

describe('empty states', () => {
  const otherMedicineId = '00000000-0000-4000-8000-000000000002'
  const emptyStateIcon = (name: string) =>
    document.querySelector(`[data-slot="empty-state"] .lucide-${name}`)
  const serveMedicines = (medicines: Medicine[]) => {
    client.setQueryData(medicineKeys.list(), medicines)
    server.use(http.get('/api/medicines', () => HttpResponse.json({ medicines })))
  }

  test('no medicines goes straight to the add Drawer', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No medications yet' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Add medication' })).toHaveAttribute(
      'href',
      '/medications?add',
    )
    expect(emptyStateIcon('pill')).toBeInTheDocument()
  })

  test('one medicine with no schedule points to logging and links to its setup', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([medicine])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No scheduled doses' })).toBeVisible()
    expect(screen.getByText('You can log a dose from Medications.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Set schedule' })).toHaveAttribute(
      'href',
      `/medications?schedule=${medicine.id}#schedule-heading`,
    )
    expect(emptyStateIcon('clock')).toBeInTheDocument()
  })

  test('several medicines with no schedule point to Medications', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([medicine, { ...medicine, id: otherMedicineId, label: 'Evening Tablet' }])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No scheduled doses' })).toBeVisible()
    expect(screen.getByText('You can log a dose from Medications.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open Medications' })).toHaveAttribute(
      'href',
      '/medications',
    )
    expect(emptyStateIcon('clock')).toBeInTheDocument()
  })

  test('a day with no dose says when the next one is, with no action', async () => {
    schedulesApi(initialNow, [{ ...scheduleFor('09:00'), startDate: '2026-11-15' }])
    serveMedicines([medicine])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No doses scheduled today' })).toBeVisible()
    expect(screen.getByText('Next is Morning Tablet on Sun 15 Nov at 09:00.')).toBeVisible()
    expect(emptyStateIcon('calendar')).toBeInTheDocument()
    expect(document.querySelector('[data-slot="empty-state-action"]')).not.toBeInTheDocument()
  })

  test('a day with no dose and no next dose shows only the heading', async () => {
    schedulesApi(initialNow, [{ ...scheduleFor('09:00'), confirmedAt: '2027-01-01T00:00:00.000Z' }])
    serveMedicines([medicine])
    renderToday()
    expect(await screen.findByRole('heading', { name: 'No doses scheduled today' })).toBeVisible()
    expect(screen.queryByText(/Next is/)).not.toBeInTheDocument()
  })

  test('Today drops the time zone line and keeps Refresh Today', async () => {
    schedulesApi(initialNow, [])
    serveMedicines([medicine])
    renderToday()
    await screen.findByRole('heading', { name: 'No scheduled doses' })
    expect(screen.queryByText(/Istanbul time/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh Today' })).toBeVisible()
  })
})
