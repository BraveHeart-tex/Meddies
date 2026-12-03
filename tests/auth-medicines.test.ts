import {
  parseMedicine,
  parseMedicineRecord,
  type Medicine,
} from '../src/features/medicines/contract'
import type {
  DailyScheduleInput,
  DoseCorrectionInput,
  DoseOccurrence,
} from '../src/features/schedules/contract'
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { createWorker } from '../worker/index'
import { istanbulDate } from '../src/features/schedules/contract'
import {
  base,
  cookie,
  installAuthServer,
  request,
  valid,
  worker,
  workerSecret,
} from './helpers/auth-server'

// Medication, schedule and dose requests over HTTP, from session to stored record.
installAuthServer()

test('medication edit HTTP boundary preserves ownership and reloads Strength changes and dose snapshots', async () => {
  const alice = { cookie: await cookie({ ...valid(), sub: 'google:strength-http' }) }
  const bob = { cookie: await cookie({ ...valid(), sub: 'google:strength-http-other' }) }
  const id = '30000000-0000-4000-8000-000000000001'
  const medicine = { id, label: 'Example strength', strength: '200 mg', unit: 'tablet' }
  const post = (
    path: string,
    input: unknown,
    method = 'POST',
    headers: Record<string, string> = alice,
  ) =>
    request(path, {
      method,
      headers: { ...headers, origin: base, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
  const created = await post('/api/medicines', medicine)
  assert.equal(created.status, 200)
  const initial = parseMedicineRecord(
    ((await created.json()) as { medicines: unknown[] }).medicines[0],
  )
  const takenAt = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString()
  const dose = {
    actionId: '30000000-0000-4000-8000-000000000002',
    medicineId: id,
    takenAt,
    quantity: 1,
  }
  const recorded = await post('/api/schedules/unscheduled', dose)
  assert.equal(recorded.status, 200)
  const change = {
    actionId: '30000000-0000-4000-8000-000000000003',
    medicineId: id,
    expectedRevision: 0,
    strength: '400 mg',
    effectiveAt: takenAt,
    timeZone: 'Europe/Istanbul',
    ownerId: 'google:strength-http-other',
  }
  const command = { operation: 'changeStrength', change }
  assert.equal((await post('/api/medicines', command, 'PATCH', {})).status, 401)
  assert.equal((await post('/api/medicines', command, 'PATCH', bob)).status, 400)
  const unsafe = await request('/api/medicines', {
    method: 'PATCH',
    headers: { ...alice, origin: 'https://other.example', 'content-type': 'application/json' },
    body: JSON.stringify(command),
  })
  assert.equal(unsafe.status, 403)
  const changed = await post('/api/medicines', command, 'PATCH')
  assert.equal(changed.status, 200)
  const current = parseMedicineRecord((await changed.json()).medicines[0])
  assert.equal(current.lastActionId, change.actionId)
  assert.equal(current.strengthRevisions.length, 2)
  const correction = {
    actionId: '30000000-0000-4000-8000-000000000004',
    medicineId: id,
    expectedRevision: 1,
    strengthRevisionId: initial.currentStrengthRevisionId,
    label: medicine.label,
    strength: '250 mg',
    unit: 'tablet',
  }
  assert.equal(
    (await post('/api/medicines', { operation: 'correctDetails', correction }, 'PATCH')).status,
    200,
  )
  const read = await request('/api/medicines', { headers: alice })
  const latest = parseMedicineRecord(((await read.json()) as { medicines: unknown[] }).medicines[0])
  assert.equal(latest.strength, '400 mg')
  assert.equal(latest.strengthRevisions[0].strength, '250 mg')
  const today = await request('/api/schedules', { headers: alice })
  const snapshot = await today.json()
  assert.equal(snapshot.unscheduledDoses[0].strength, '250 mg')
  assert.equal(snapshot.unscheduledDoses[0].strengthRevisionId, initial.currentStrengthRevisionId)
})

test('medicine HTTP boundary confirms saves, rejects cross-user access and unsafe requests', async () => {
  const alice = { cookie: await cookie(valid()) }
  const bob = { cookie: await cookie({ ...valid(), sub: 'google:bob' }) }
  const medicine: Medicine = {
    id: '4ce08b21-58da-4e81-adb1-c156356a2c1a',
    label: 'Vitamin D3',
    strength: '1000 IU',
    unit: 'tablet',
  }
  const save = (input: unknown, headers: Record<string, string> = alice) =>
    request('/api/medicines', {
      method: 'POST',
      headers: { ...headers, origin: base, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    })
  assert.equal((await request('/api/medicines')).status, 401)
  assert.equal((await save(medicine, {})).status, 401)
  const unsafe = await request('/api/medicines', {
    method: 'POST',
    headers: { ...alice, origin: 'https://other.example', 'content-type': 'application/json' },
    body: JSON.stringify(medicine),
  })
  assert.equal(unsafe.status, 403)
  assert.equal((await save({ ...medicine, label: ' ' })).status, 400)
  const saved = await save({ ...medicine, ownerId: 'google:bob' })
  assert.equal(saved.status, 200)
  assert.deepEqual(
    ((await saved.json()) as { medicines: unknown[] }).medicines.map(parseMedicine),
    [medicine],
  )
  assert.equal((await save({ ...medicine, strength: '5 mg' })).status, 409)
  const reload = await request('/api/medicines', { headers: alice })
  assert.match(reload.headers.get('cache-control')!, /no-store/)
  assert.deepEqual(
    ((await reload.json()) as { medicines: unknown[] }).medicines.map(parseMedicine),
    [medicine],
  )
  assert.deepEqual(await (await request('/api/medicines', { headers: bob })).json(), {
    medicines: [],
  })
  const schedule: DailyScheduleInput = {
    id: 'ad29d745-7ef1-4b26-91c2-ae9926d6b659',
    medicineId: medicine.id,
    startDate: '2099-12-31',
    times: [{ time: '09:00', quantity: 0.5 }],
  }
  const scheduleSave = (headers: Record<string, string>, origin = base) =>
    request('/api/schedules', {
      method: 'POST',
      headers: { ...headers, origin, 'content-type': 'application/json' },
      body: JSON.stringify({ ...schedule, ownerId: 'google:bob' }),
    })
  assert.equal((await request('/api/schedules')).status, 401)
  assert.equal((await scheduleSave({})).status, 401)
  assert.equal((await scheduleSave(alice, 'https://other.example')).status, 403)
  assert.equal((await scheduleSave(bob)).status, 400)
  const confirmed = await scheduleSave(alice)
  assert.equal(confirmed.status, 200)
  const scheduled = await confirmed.json()
  assert.equal(scheduled.schedules[0].id, schedule.id)
  const routine = await request('/api/schedules', { headers: alice })
  assert.match(routine.headers.get('cache-control')!, /no-store/)
  const routineBody = await routine.json()
  assert.deepEqual(routineBody.schedules, scheduled.schedules)
  assert.deepEqual((await (await request('/api/schedules', { headers: bob })).json()).schedules, [])
  const intakeMedicine: Medicine = {
    ...medicine,
    id: '3b57b05e-6d43-4c7a-9da8-16d9f1d36c11',
    label: 'Intake fixture',
    unit: 'capsule',
  }
  assert.equal((await save(intakeMedicine)).status, 200)
  const todayDate = istanbulDate(new Date())
  const intakeSchedule: DailyScheduleInput = {
    ...schedule,
    id: '6cc12abe-66bc-486b-8ed5-7264979c926f',
    medicineId: intakeMedicine.id,
    startDate: todayDate,
    times: [
      { time: '00:00', quantity: 1 },
      { time: '00:01', quantity: 1 },
    ],
  }
  const dueAt = new Date(`${todayDate}T00:00+03:00`).toISOString()
  const seed = await createWorker(() => new Date(Date.parse(dueAt) - 1)).fetch(
    new Request('http://worker/schedules', {
      method: 'POST',
      headers: { authorization: `Bearer ${workerSecret}` },
      body: JSON.stringify({
        operation: 'save',
        ownerId: valid().sub,
        schedule: { ...intakeSchedule, startDate: istanbulDate(new Date(Date.parse(dueAt) - 1)) },
      }),
    }),
    { DB: await worker.getD1Database('DB'), MEDICINES_WORKER_SECRET: workerSecret },
  )
  assert.equal(seed.status, 200)
  const intake = {
    scheduleId: intakeSchedule.id,
    dueAt,
    takenAt: new Date().toISOString(),
    quantity: 1,
    ownerId: 'google:bob',
  }
  const markTaken = (headers: Record<string, string>, origin = base, body: unknown = intake) =>
    request('/api/schedules', {
      method: 'PUT',
      headers: { ...headers, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  assert.equal((await markTaken({})).status, 401)
  assert.equal((await markTaken(alice, 'https://other.example')).status, 403)
  assert.equal((await markTaken(bob)).status, 400)
  const taken = await markTaken(alice)
  assert.equal(taken.status, 200)
  assert.match(taken.headers.get('cache-control')!, /no-store/)
  const correction: DoseCorrectionInput = {
    actionId: 'cb7169e8-6e81-4f61-b981-ff7448ae01aa',
    scheduleId: intake.scheduleId,
    dueAt: intake.dueAt,
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Skipped',
  }
  const correct = (headers: Record<string, string>, origin = base, body: unknown = correction) =>
    request('/api/schedules', {
      method: 'PATCH',
      headers: { ...headers, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  assert.equal((await correct({})).status, 401)
  assert.equal((await correct(alice, 'https://other.example')).status, 403)
  const amendment: DoseCorrectionInput = {
    ...correction,
    actionId: 'f8f3755e-4e37-492f-80e9-9c6e036da98b',
    takenAt: new Date(Date.parse(dueAt) - 15 * 60_000).toISOString(),
    quantity: 1,
    outcome: 'Taken',
  }
  const amendedResponse = await correct(alice, base, amendment)
  assert.equal(amendedResponse.status, 200)
  const amended = await amendedResponse.json()
  assert.equal(amended.record.takenAt, amendment.takenAt)
  assert.equal((await correct(alice, base, { ...amendment, quantity: 2 })).status, 409)
  assert.equal(
    (
      await correct(alice, base, {
        ...amendment,
        actionId: '7b00f7aa-8249-4fd2-bdae-96ec8081a0ce',
        expectedRevision: 0,
      })
    ).status,
    409,
  )
  assert.equal((await correct(bob, base, amendment)).status, 400)
  assert.equal(
    (
      await correct(alice, base, {
        ...amendment,
        actionId: '009aaa6c-7e64-47a6-9e1f-431218960248',
        takenAt: new Date(Date.now() + 60_000).toISOString(),
        expectedRevision: 1,
      })
    ).status,
    400,
  )
  assert.equal(
    (
      await correct(alice, base, {
        ...amendment,
        actionId: '0e9aace9-8c24-4fd0-b401-4258806b4357',
        quantity: 0.5,
        expectedRevision: 1,
      })
    ).status,
    400,
  )
  const flipToSkipped = { ...correction, expectedRevision: 1 }
  const correctedResponse = await correct(alice, base, flipToSkipped)
  assert.equal(correctedResponse.status, 200)
  const corrected = await correctedResponse.json()
  assert.equal(corrected.record.outcome, 'Skipped')
  const skipDueAt = new Date(`${todayDate}T00:01+03:00`).toISOString()
  const skipInput = {
    outcome: 'Skipped',
    scheduleId: intakeSchedule.id,
    dueAt: skipDueAt,
    ownerId: 'google:bob',
  }
  const markSkipped = (headers: Record<string, string>, body: unknown = skipInput, origin = base) =>
    request('/api/schedules', {
      method: 'PUT',
      headers: { ...headers, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  assert.equal((await markSkipped({})).status, 401)
  assert.equal((await markSkipped(alice, skipInput, 'https://other.example')).status, 403)
  assert.equal(
    (await markSkipped(alice, { ...skipInput, takenAt: new Date().toISOString() })).status,
    400,
  )
  assert.equal((await markSkipped(bob)).status, 400)
  const skippedResponse = await markSkipped(alice)
  assert.equal(skippedResponse.status, 200)
  const skipped = await skippedResponse.json()
  assert.equal(skipped.record.outcome, 'Skipped')
  assert.equal(skipped.record.scheduleId, intakeSchedule.id)
  assert.equal(
    (
      await markSkipped(alice, {
        outcome: 'Skipped',
        scheduleId: intake.scheduleId,
        dueAt: intake.dueAt,
        ownerId: 'google:bob',
      })
    ).status,
    409,
  )
  assert.equal((await markSkipped(alice, { ...intake, outcome: 'Maybe' })).status, 400)
  const takenOnSkip = await markTaken(alice, base, {
    scheduleId: intakeSchedule.id,
    dueAt: skipDueAt,
    takenAt: new Date().toISOString(),
    quantity: 1,
  })
  assert.equal(takenOnSkip.status, 409)
  const current = await (await request('/api/schedules', { headers: alice })).json()
  const doses: DoseOccurrence[] = current.today.doses
  const currentIntake = doses.find(
    (dose) => dose.scheduleId === intake.scheduleId && dose.dueAt === dueAt,
  )
  assert.equal(currentIntake?.status, 'Skipped')
  assert.equal(currentIntake.record.revision, 2)
  assert.equal(
    doses.find((dose) => dose.scheduleId === intakeSchedule.id && dose.dueAt === skipDueAt)?.status,
    'Skipped',
  )
  const oversized = await save({ ...medicine, label: 'x'.repeat(5000) })
  assert.equal(oversized.status, 413)
  await worker.dispose()
  const unavailable = await save({ ...medicine, id: '8c4ea91b-c9df-4d47-8cd0-54c1892c4e52' })
  assert.equal(unavailable.status, 503)
  assert.deepEqual(await unavailable.json(), { error: 'unavailable' })
  assert.equal((await scheduleSave(alice)).status, 503)
  assert.equal((await markTaken(alice)).status, 503)
  assert.equal((await markSkipped(alice)).status, 503)
})
