import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/d1'
import { beforeAll } from 'vitest'
import { saveDeviceRegistration } from '../../worker/device-registrations'
import {
  runDueReminders,
  type ProviderAnswer,
  type ReminderMessage,
  type ReminderProvider,
} from '../../worker/due-reminders'
import { setQuietHours } from '../../worker/quiet-hours'
import { snoozeDose } from '../../worker/snoozes'
import {
  call,
  medicine,
  runtime,
  startWorkerRuntime,
  versionFixture,
} from './medicine-storage-runtime'

// Shared setup for the reminder suites: the due-reminder operation on real D1 with controlled
// time and a fake provider (#366, #31, #35, #36, #37).
// Runs are global, so each case in a file uses its own date and Last day: no other case's
// Occurrence falls inside its +80 minute window.
export let db: D1Database

export function startReminderRuntime() {
  startWorkerRuntime()
  beforeAll(async () => {
    db = await runtime.getD1Database('DB')
  })
}

type Answer = (message: ReminderMessage) => ProviderAnswer | Promise<ProviderAnswer>

export const accepted: Answer = () => ({ outcome: 'accepted' })

export const fake = (answer: Answer = accepted) => {
  const sent: ReminderMessage[] = []
  const provider: ReminderProvider = {
    submit: async (message) => {
      sent.push(message)
      return answer(message)
    },
  }
  return { provider, sent }
}

export const run = (provider: ReminderProvider, at: string, batch?: number) =>
  runDueReminders(drizzle(db), provider, () => new Date(at), batch)

export async function anotherMedicine(ownerId: string) {
  const id = randomUUID()
  const saved = await call({ operation: 'save', ownerId, medicine: { ...medicine, id } })
  assert.equal(saved.status, 200)
  return id
}

/** Saves one Schedule of `medicineId` with `times` on `date` only. */
export async function schedule(
  o: Awaited<ReturnType<typeof owner>>,
  date: string,
  medicineId: string,
  times: string[],
) {
  const id = randomUUID()
  await o.operations.save({
    id,
    medicineId,
    startDate: date,
    endDate: date,
    times: times.map((time) => ({ time, quantity: 1 })),
  })
  return id
}

/**
 * One owner with `schedules` Schedules per time on `date` only (09:00 Istanbul is 06:00Z), each for
 * its own medication so no newer Occurrence suppresses another's reminders (#34), and `devices`
 * Device registrations. `ids(time)` names a time's Schedules, sorted; `scheduleId` the first one of
 * the first time.
 */
export async function owner(date: string, times: string[], devices = 1, schedules = 1) {
  const f = await versionFixture()
  f.setNow(`${date}T04:00:00.000Z`)
  const slots = times.flatMap((time) =>
    Array.from({ length: schedules }, () => ({ time, id: randomUUID() })),
  )
  for (const [index, { time, id }] of slots.entries()) {
    const medicineId = index ? await anotherMedicine(f.ownerId) : f.medicineId
    await f.operations.save({
      id,
      medicineId,
      startDate: date,
      endDate: date,
      times: [{ time, quantity: 1 }],
    })
  }
  const ids = (time: string) =>
    slots
      .filter((slot) => slot.time === time)
      .map((slot) => slot.id)
      .toSorted()
  const scheduleId = slots[0]?.id
  const tokens: string[] = []
  for (let index = 0; index < devices; index++) {
    const token = `token-${randomUUID()}`
    tokens.push(token)
    await saveDeviceRegistration(
      drizzle(db),
      f.ownerId,
      { installationId: randomUUID(), token },
      new Date(`${date}T04:00:00.000Z`),
    )
  }
  const due = (time: string) => new Date(`${date}T${time}:00+03:00`).toISOString()
  return { ...f, scheduleId, ids, scheduleIds: ids(times[0]), tokens, due }
}

export const registrations = async (ownerId: string) =>
  (
    await db
      .prepare('SELECT installation_id AS id, token FROM device_registrations WHERE owner_id=?')
      .bind(ownerId)
      .all<{ id: string; token: string }>()
  ).results

export const followUpState = async (ownerId: string) =>
  (
    await db
      .prepare(
        'SELECT reminder, state FROM follow_up_reminders WHERE owner_id=? ORDER BY due_at, reminder',
      )
      .bind(ownerId)
      .all<{ reminder: number; state: string }>()
  ).results

/** What `sent` held: each message as `<due instant> #<reminder> x<doses>`, sorted. */
export const summary = (sent: ReminderMessage[]) =>
  sent
    .map(
      (m) =>
        `${m.dueAt} #${m.reminder} x${m.scheduleIds.length}${m.snoozedTo ? ` snoozed ${m.snoozedTo}` : ''}`,
    )
    .toSorted()

export const reminderState = async (ownerId: string) =>
  (
    await db
      .prepare(
        'SELECT due_at AS dueAt, state FROM original_reminders WHERE owner_id=? ORDER BY due_at',
      )
      .bind(ownerId)
      .all<{ dueAt: string; state: string }>()
  ).results

/** The claim token on `table`'s rows due at `dueAt`, read while a run is mid-flight. */
export const claimTokens = async (table: string, ownerId: string, dueAt: string) =>
  (
    await db
      .prepare(`SELECT claim_token AS token FROM ${table} WHERE owner_id=? AND due_at=?`)
      .bind(ownerId, dueAt)
      .all<{ token: string | null }>()
  ).results.map((row) => row.token)

export const attemptedSchedules = async (ownerId: string, dueAt: string, reminder: number) =>
  (
    await db
      .prepare(
        'SELECT schedule_id AS scheduleId FROM delivery_attempts WHERE owner_id=? AND due_at=? AND reminder=?',
      )
      .bind(ownerId, dueAt, reminder)
      .all<{ scheduleId: string }>()
  ).results.map((row) => row.scheduleId)

export const quiet = (ownerId: string, quietHours: boolean) =>
  setQuietHours(
    drizzle(db),
    ownerId,
    { actionId: randomUUID(), quietHours },
    new Date('2026-11-17T10:00:00.000Z'),
  )

/** Runs at each Istanbul time on `date`, answering each run's counts. */
export const runAt = async (provider: ReminderProvider, date: string, times: string[]) => {
  const runs = []
  for (const time of times) runs.push(await run(provider, `${date}T${time}:00+03:00`))
  return runs
}

export const counts = (submitted: number, dropped: number) => ({ submitted, dropped, retrying: 0 })

// Snoozes (#36). Times are Istanbul; `ist` turns `<date>`, `<HH:MM[:SS]>` into an instant.
export const ist = (date: string, time: string) =>
  new Date(`${date}T${time.length === 5 ? `${time}:00` : time}+03:00`).toISOString()

export const snooze = (
  o: Awaited<ReturnType<typeof owner>>,
  at: string,
  scheduleId = o.scheduleId,
) =>
  snoozeDose(
    drizzle(db),
    o.ownerId,
    { actionId: randomUUID(), scheduleId, dueAt: o.due('09:00') },
    new Date(at),
  )

export const snoozeState = async (ownerId: string) =>
  (
    await db
      .prepare(
        'SELECT reminder, target_at AS targetAt, state FROM snoozes WHERE owner_id=? ORDER BY reminder',
      )
      .bind(ownerId)
      .all<{ reminder: number; targetAt: string; state: string }>()
  ).results

export const runIst = async (provider: ReminderProvider, date: string, times: string[]) => {
  for (const time of times) await run(provider, ist(date, time))
}
