import { dehydrate, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { PrivateQueryHandoff } from '@/lib/private-query-handoff'
import { expect, test } from 'vitest'
import {
  applyRecord,
  applySchedule,
  useScheduleSnapshot,
  toScheduleSnapshot,
  historyDayQuery,
  readFreshSnapshot,
  scheduleKeys,
  type ScheduleSnapshot,
} from '../src/features/schedules/queries'
import { scheduleToday } from '../src/features/schedules/occurrences'
import { parseSchedule } from '../src/features/schedules/contract'
import type { DoseOccurrence, DoseOutcomeRecord } from '../src/features/schedules/contract'
import { createQueryClient } from '../src/lib/session-query-client'
import { delay, http, HttpResponse } from 'msw'
import { medicinesQuery } from '../src/features/medicines/queries'
import type { Medicine } from '../src/features/medicines/contract'
import { server } from './helpers/msw-server'

const base: ScheduleSnapshot = {
  schedules: [],
  records: [],
  now: '2026-11-14T06:00:00.000Z',
  date: '2026-11-14',
}
const original: DoseOutcomeRecord = {
  scheduleId: '00000000-0000-4000-8000-000000000001',
  dueAt: base.now,
  outcome: 'Skipped',
  recordedAt: base.now,
  revision: 0,
}
const latest: DoseOutcomeRecord = {
  ...original,
  revision: 2,
  actionId: '00000000-0000-4000-8000-000000000002',
}

test('a late hydration, stale read or older receipt cannot erase a confirmed revision', async () => {
  const client = createQueryClient()
  const incoming = createQueryClient()
  client.setQueryData(scheduleKeys.snapshot(), { ...base, records: [latest] }, { updatedAt: 1 })
  incoming.setQueryData(scheduleKeys.snapshot(), { ...base, records: [] }, { updatedAt: 2 })
  render(
    <QueryClientProvider client={client}>
      <PrivateQueryHandoff state={dehydrate(incoming)}>
        <span />
      </PrivateQueryHandoff>
    </QueryClientProvider>,
  )
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([latest])
  server.use(
    http.get('/api/schedules', () =>
      HttpResponse.json({ ...base, records: [original], today: base }),
    ),
  )
  await readFreshSnapshot(client)
  await applyRecord(client, { ...original, revision: 1 })
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([latest])
  client.clear()
  incoming.clear()
})

const scheduleId = original.scheduleId
// Due 22:30 on Thu 5 Nov in Istanbul, taken 00:10 on Fri 6 Nov.
const lateDueAt = '2026-11-05T19:30:00.000Z'
const lateDose: DoseOccurrence = {
  id: `${scheduleId}:22:30`,
  scheduleId,
  medicineId: '00000000-0000-4000-8000-0000000000f1',
  dueAt: lateDueAt,
  quantity: 1,
  status: 'Not logged',
}
const lateTaken: DoseOutcomeRecord = {
  scheduleId,
  dueAt: lateDueAt,
  outcome: 'Taken',
  takenAt: '2026-11-05T21:10:00.000Z',
  quantity: 1,
  revision: 0,
}

test('a confirmed record lands on its History date and on Today only when due today or yesterday', async () => {
  const client = createQueryClient()
  client.setQueryData(scheduleKeys.snapshot(), { ...base, date: '2026-11-07' })
  client.setQueryData(scheduleKeys.history('2026-11-05'), [lateDose])
  client.setQueryData(scheduleKeys.history('2026-11-06'), [])
  await applyRecord(client, lateTaken)
  // Taken on Fri 6 Nov, still shown on its due date's row.
  expect(client.getQueryData(scheduleKeys.history('2026-11-05'))).toEqual([
    { ...lateDose, status: 'Taken', record: lateTaken },
  ])
  expect(client.getQueryData(scheduleKeys.history('2026-11-06'))).toEqual([])
  // Two days on, Today's snapshot no longer covers the dose's date.
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([])
  // The day after, Today still lists yesterday's doses, so its records cover them (#275).
  client.setQueryData(scheduleKeys.snapshot(), { ...base, date: '2026-11-06' })
  await applyRecord(client, lateTaken)
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([
    lateTaken,
  ])
  client.clear()
})

test('a stale History read or late History hydration cannot erase a confirmed revision', async () => {
  const client = createQueryClient()
  const incoming = createQueryClient()
  const corrected = { ...lateTaken, revision: 2, actionId: latest.actionId } as DoseOutcomeRecord
  const confirmed = { ...lateDose, status: 'Taken', record: corrected } as DoseOccurrence
  client.setQueryData(scheduleKeys.history('2026-11-05'), [confirmed], { updatedAt: 1 })
  incoming.setQueryData(scheduleKeys.history('2026-11-05'), [lateDose], { updatedAt: 2 })
  render(
    <QueryClientProvider client={client}>
      <PrivateQueryHandoff state={dehydrate(incoming)}>
        <span />
      </PrivateQueryHandoff>
    </QueryClientProvider>,
  )
  expect(client.getQueryData(scheduleKeys.history('2026-11-05'))).toEqual([confirmed])
  server.use(
    http.get('/api/schedules/history', () =>
      HttpResponse.json({
        doses: [{ ...lateDose, status: 'Taken', record: { ...lateTaken, revision: 1 } }],
      }),
    ),
  )
  await client.fetchQuery({ ...historyDayQuery('2026-11-05'), staleTime: 0 })
  expect(client.getQueryData(scheduleKeys.history('2026-11-05'))).toEqual([confirmed])
  client.clear()
  incoming.clear()
})

for (const [screen, key, data] of [
  ['Today', scheduleKeys.snapshot(), base],
  ['History', scheduleKeys.history('2026-11-05'), [lateDose]],
] as const) {
  test(`${screen} handoff preserves a newly confirmed medicine after a late server read`, () => {
    const client = createQueryClient()
    const incoming = createQueryClient()
    const saved = { id: 'saved', label: 'Saved medication', unit: 'tablet', strength: null }
    client.setQueryData(['medicines', 'list'], [saved], { updatedAt: 1 })
    incoming.setQueryData(['medicines', 'list'], [], { updatedAt: 2 })
    incoming.setQueryData(key, data, { updatedAt: 2 })
    render(
      <QueryClientProvider client={client}>
        <PrivateQueryHandoff state={dehydrate(incoming)}>
          <span />
        </PrivateQueryHandoff>
      </QueryClientProvider>,
    )
    expect(client.getQueryData(['medicines', 'list'])).toEqual([saved])
    client.clear()
    incoming.clear()
  })
}

test('Today cache retains earlier-version doses while the medication list exposes only the current schedule', () => {
  const earlier = {
    ...parseSchedule({
      id: original.scheduleId,
      medicineId: '00000000-0000-4000-8000-000000000002',
      startDate: '2026-11-03',
      times: [{ time: '10:00', quantity: 1 }],
    }),
    confirmedAt: '2026-11-03T04:00:00.000Z',
    replacedAt: '2026-11-03T06:00:00.000Z',
  }
  const current = {
    ...earlier,
    id: '00000000-0000-4000-8000-000000000003',
    times: [{ time: '11:00', quantity: 1 }],
    confirmedAt: earlier.replacedAt,
    replacedAt: null,
  }
  const snapshot = toScheduleSnapshot({
    schedules: [current],
    earlierSchedules: [earlier],
    records: [
      {
        scheduleId: earlier.id,
        dueAt: '2026-11-03T07:00:00.000Z',
        outcome: 'Taken',
        takenAt: '2026-11-03T05:30:00.000Z',
        quantity: 1,
      },
    ],
    today: { now: earlier.replacedAt, date: '2026-11-03' },
  })
  const client = createQueryClient()
  client.setQueryData(scheduleKeys.snapshot(), snapshot)
  function Consumer() {
    const { schedules, snapshot } = useScheduleSnapshot({ serverEntry: true })
    const today = scheduleToday(snapshot!.schedules, new Date(snapshot!.now), snapshot!.records)
    return (
      <>
        <p>Current: {schedules.map((s) => s.id).join(',')}</p>
        <p>Doses: {today.doses.map((d) => d.status).join(',')}</p>
      </>
    )
  }
  render(
    <QueryClientProvider client={client}>
      <Consumer />
    </QueryClientProvider>,
  )
  expect(screen.getByText(`Current: ${current.id}`)).toBeInTheDocument()
  expect(screen.getByText('Doses: Taken,Upcoming')).toBeInTheDocument()
})

test('a confirmed change ends the version it edits in the cached snapshot at its Edit time', () => {
  const earlier = {
    ...parseSchedule({
      id: original.scheduleId,
      medicineId: '00000000-0000-4000-8000-000000000002',
      startDate: '2026-11-03',
      times: [{ time: '10:00', quantity: 1 }],
    }),
    confirmedAt: '2026-11-03T04:00:00.000Z',
  }
  const changed = {
    ...earlier,
    id: '00000000-0000-4000-8000-000000000003',
    times: [{ time: '11:00', quantity: 1 }],
    confirmedAt: '2026-11-03T06:00:00.000Z',
    basedOnId: earlier.id,
    replacedAt: null,
  }
  const client = createQueryClient()
  client.setQueryData(
    scheduleKeys.snapshot(),
    toScheduleSnapshot({
      schedules: [earlier],
      records: [],
      today: { now: earlier.confirmedAt, date: '2026-11-03' },
    }),
  )
  server.use(http.get('/api/schedules', () => new HttpResponse(null, { status: 503 })))
  void applySchedule(client, changed).catch(() => {})
  const { schedules } = client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())!
  expect(schedules).toEqual([{ ...earlier, replacedAt: changed.confirmedAt }, changed])
  client.clear()
})

// Regression (#47): a confirmed dose save left Medications and Medication detail on the old count.
test('a confirmed dose rereads medicines, and an older read cannot bring back the old count', async () => {
  const client = createQueryClient()
  let confirmed = false
  let requests = 0
  let started: () => void
  const staleReadStarted = new Promise<void>((resolve) => (started = resolve))
  server.use(
    http.get('/api/medicines', async () => {
      const count = confirmed ? 29 : 30
      requests += 1
      // The second read is a background refresh still in flight when the save confirms.
      if (requests === 2) started()
      await delay(requests === 2 ? 100 : 0)
      return HttpResponse.json({
        medicines: [
          {
            id: original.scheduleId,
            label: 'Magnesium',
            strength: null,
            unit: 'tablet',
            stock: { tracked: true, count },
            revision: 1,
            lastActionId: null,
            currentStrengthRevisionId: original.scheduleId,
            strengthRevisions: [
              {
                id: original.scheduleId,
                label: 'Magnesium',
                strength: null,
                unit: 'tablet',
                effectiveAt: '0001-01-01T00:00:00.000Z',
                previousValues: [],
              },
            ],
            everHadSchedule: true,
            everHadDose: true,
            latestTakenAt: null,
            archivedAt: null,
          },
        ],
      })
    }),
  )
  const observer = new QueryObserver(client, medicinesQuery(client))
  const unsubscribe = observer.subscribe(() => {})
  const count = () =>
    (
      client.getQueryData<Medicine[]>(medicinesQuery(client).queryKey)?.[0] as
        { stock?: { count?: number } } | undefined
    )?.stock?.count
  await waitFor(() => expect(count()).toBe(30))
  void observer.refetch()
  await staleReadStarted
  confirmed = true
  await applyRecord(client, {
    ...latest,
    outcome: 'Taken',
    takenAt: base.now,
    quantity: 1,
  } as DoseOutcomeRecord)
  await waitFor(() => expect(count()).toBe(29))
  await delay(150)
  expect(count()).toBe(29)
  unsubscribe()
  client.clear()
})

test('a confirmed clear survives stale reads and hydration, removes replaced-only doses, and admits a newer re-log', async () => {
  const { applyClearedDose } = await import('../src/features/schedules/clear-dose-publication')
  const client = createQueryClient()
  const incoming = createQueryClient()
  const schedule = {
    ...parseSchedule({
      id: scheduleId,
      medicineId: lateDose.medicineId,
      startDate: '2026-11-01',
      times: [{ time: '22:30', quantity: 1 }],
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      confirmedAt: '2026-10-31T06:00:00.000Z',
    }),
    confirmedAt: '2026-10-31T06:00:00.000Z',
  }
  const snapshot = { ...base, date: '2026-11-05', schedules: [schedule], records: [lateTaken] }
  const recorded = { ...lateDose, status: 'Taken', record: lateTaken } as DoseOccurrence
  client.setQueryData(scheduleKeys.snapshot(), snapshot, { updatedAt: 1 })
  client.setQueryData(scheduleKeys.history('2026-11-05'), [recorded], { updatedAt: 1 })
  const cleared = {
    scheduleId,
    dueAt: lateDueAt,
    actionId: latest.actionId!,
    revision: 1,
    clearedAt: '2026-11-05T19:00:00.000Z',
  }
  await applyClearedDose(client, cleared)
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([])
  expect(
    client.getQueryData<DoseOccurrence[]>(scheduleKeys.history('2026-11-05'))?.[0],
  ).toMatchObject({ status: 'Upcoming' })
  incoming.setQueryData(scheduleKeys.snapshot(), snapshot, { updatedAt: Date.now() + 100 })
  incoming.setQueryData(scheduleKeys.history('2026-11-05'), [recorded], {
    updatedAt: Date.now() + 100,
  })
  render(
    <QueryClientProvider client={client}>
      <PrivateQueryHandoff state={dehydrate(incoming)}>
        <span />
      </PrivateQueryHandoff>
    </QueryClientProvider>,
  )
  server.use(
    http.get('/api/schedules', () => HttpResponse.json({ ...snapshot, today: snapshot })),
    http.get('/api/schedules/history', () => HttpResponse.json({ doses: [recorded] })),
  )
  await readFreshSnapshot(client)
  await client.fetchQuery({ ...historyDayQuery('2026-11-05'), staleTime: 0 })
  await applyRecord(client, lateTaken)
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([])
  expect(
    client.getQueryData<DoseOccurrence[]>(scheduleKeys.history('2026-11-05'))?.[0],
  ).not.toHaveProperty('record')
  const relogged = { ...lateTaken, revision: 2, actionId: crypto.randomUUID() }
  await applyRecord(client, relogged)
  await applyClearedDose(client, cleared)
  expect(client.getQueryData<ScheduleSnapshot>(scheduleKeys.snapshot())?.records).toEqual([
    relogged,
  ])
  client.setQueryData(scheduleKeys.snapshot(), {
    ...snapshot,
    schedules: [{ ...schedule, replacedAt: '2026-11-05T19:00:00.000Z' }],
    records: [relogged],
  })
  await applyClearedDose(client, { ...cleared, revision: 3 })
  expect(client.getQueryData(scheduleKeys.history('2026-11-05'))).toEqual([])
  expect(
    scheduleToday(
      [{ ...schedule, replacedAt: '2026-11-05T19:00:00.000Z' }],
      new Date('2026-11-05T19:10:00.000Z'),
      [],
    ).doses.map((dose) => dose.dueAt),
  ).not.toContain(lateDueAt)
  client.clear()
  incoming.clear()
})
