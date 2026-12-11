import { expect, test } from 'vitest'
import { http, HttpResponse } from 'msw'
import { doseSaveKey, doseSaves, type DoseSaveRequest } from '../src/features/schedules/dose-saves'
import type { DoseOccurrence } from '../src/features/schedules/contract'
import { createQueryClient } from '../src/lib/session-query-client'
import { server } from './helpers/msw-server'

// The Worker rejects with a bare validation code; the browser names the time only when its own
// Taken time window check fails the submitted time (#718).
const dueAt = '2026-11-14T06:00:00.000Z'
const due = {
  id: 'dose',
  scheduleId: '00000000-0000-4000-8000-000000000001',
  dueAt,
  medicineId: 'medicine',
  quantity: 1,
  status: 'Due now',
} as DoseOccurrence
const timeMessage =
  'Not saved. The time taken has to be in the past and within a day of the dose. Change the time and save again.'
const generic = 'Not saved. Check the details and save again.'

async function rejected(request: Partial<DoseSaveRequest> & { takenAt: string; when: string }) {
  server.use(http.put('/api/schedules', () => HttpResponse.json({}, { status: 400 })))
  server.use(http.patch('/api/schedules', () => HttpResponse.json({}, { status: 400 })))
  const client = createQueryClient()
  const saves = doseSaves(client)
  const dose = request.dose ?? due
  const key = doseSaveKey(dose)
  await saves.submit(key, {
    dose,
    command: { outcome: 'Taken', takenAt: request.takenAt, quantity: 1 },
    correction: request.correction ?? null,
    form: { values: { when: request.when }, now: '2026-11-14T09:00' },
    medicine: { label: 'Tablet', unit: 'tablet' },
    today: () => '2026-11-14',
    now: request.now ?? (() => new Date('2026-11-16T12:00:00.000Z')),
  })
  const save = saves.get(key)
  saves.end()
  client.clear()
  return { problem: save?.problem, error: save?.error }
}

test.each([
  [
    'a time two days after the due date',
    '2026-11-16T08:00:00.000Z',
    () => new Date('2026-11-16T12:00:00.000Z'),
  ],
  [
    'a time the clock has not reached',
    '2026-11-14T09:00:00.000Z',
    () => new Date('2026-11-14T08:00:00.000Z'),
  ],
])('a chosen Taken time outside the window names the time: %s', async (_, takenAt, now) => {
  expect(await rejected({ takenAt, when: 'other', now })).toEqual({
    problem: { kind: 'rejected', takenTime: true },
    error: timeMessage,
  })
})

test('a chosen Taken time inside the window names no cause', async () => {
  expect(await rejected({ takenAt: dueAt, when: 'scheduled' })).toEqual({
    problem: { kind: 'rejected', takenTime: false },
    error: generic,
  })
})

test('a Now save names no cause, even outside the window', async () => {
  const takenAt = '2026-11-16T08:00:00.000Z'
  expect((await rejected({ takenAt, when: 'now' })).error).toBe(generic)
})

test('a correction that keeps the saved time names no cause', async () => {
  const takenAt = '2026-11-16T08:00:00.000Z'
  const record = {
    scheduleId: due.scheduleId,
    dueAt,
    outcome: 'Taken',
    takenAt,
    quantity: 1,
    revision: 0,
  }
  const dose = { ...due, status: 'Taken', record } as DoseOccurrence
  const correction = { outcome: 'Taken', revision: 0 } as const
  expect((await rejected({ dose, takenAt, when: 'other', correction })).error).toBe(generic)
})
