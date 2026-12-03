import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { db, medicine, now, request, startLiquidRuntime } from './helpers/liquid'

startLiquidRuntime()

async function fixture() {
  const ownerId = `google:${randomUUID()}`
  const m = medicine()
  const send = (path: string, command: object, owner = ownerId) => request(path, command, owner)
  const saved = await send('medicines', { operation: 'save', medicine: m })
  return { m, ownerId, send, saved }
}

function clock(medicineId: string, quantity = 0.1) {
  return {
    id: randomUUID(),
    medicineId,
    startDate: '2026-11-16',
    times: [{ time: '16:00', quantity }],
  }
}

test('Liquid Medicine creation retries retain the receipt and first use permanently locks the Quantity unit', async () => {
  for (const firstUse of ['schedule', 'dose']) {
    const f = await fixture()
    assert.equal(f.saved.medicines[0].unit, 'liquid')
    assert.equal(f.saved.medicines[0].strengthRevisions instanceof Array, true)
    const correction = {
      actionId: randomUUID(),
      medicineId: f.m.id,
      expectedRevision: 0,
      strengthRevisionId: f.m.id,
      label: 'Corrected Liquid',
      strength: '500 mg/5 ml',
      unit: 'liquid',
    }
    await f.send('medicines', { operation: 'correctDetails', correction })
    assert.deepEqual(await f.send('medicines', { operation: 'save', medicine: f.m }), f.saved)
    await assert.rejects(
      () => f.send('medicines', { operation: 'save', medicine: { ...f.m, strength: null } }),
      /409/,
    )
    if (firstUse === 'schedule')
      await f.send('schedules', { operation: 'save', schedule: clock(f.m.id) })
    else
      await f.send('schedules', {
        operation: 'saveUnscheduled',
        dose: {
          actionId: randomUUID(),
          medicineId: f.m.id,
          takenAt: now.toISOString(),
          quantity: 0.1,
        },
      })
    await assert.rejects(
      () =>
        f.send('medicines', {
          operation: 'correctDetails',
          correction: {
            ...correction,
            actionId: randomUUID(),
            expectedRevision: 1,
            unit: 'tablet',
          },
        }),
      /400/,
    )
    await assert.rejects(
      () =>
        db
          .prepare('UPDATE user_medications SET unit=? WHERE owner_id=? AND id=?')
          .bind('tablet', f.ownerId, f.m.id)
          .run(),
      /medicine_unit_locked/,
    )
    assert.deepEqual(await f.send('medicines', { operation: 'save', medicine: f.m }), f.saved)
    await assert.rejects(
      () =>
        f.send(
          'schedules',
          { operation: 'save', schedule: clock(f.m.id) },
          'google:other-liquid-owner',
        ),
      /400/,
    )
  }
})

test('Liquid Clock and Interval Schedule versions keep tenths and reject off-grid, zero and unsafe amounts', async () => {
  for (const intervalHours of [undefined, 6]) {
    const f = await fixture()
    const initial = { ...clock(f.m.id, 0.3), intervalHours }
    for (const quantity of [0.05, 1.25, 0, -0.1, 900719925474100]) {
      await assert.rejects(
        () =>
          f.send('schedules', {
            operation: 'save',
            schedule: { ...initial, times: [{ time: '16:00', quantity }] },
          }),
        /400/,
      )
    }
    const saved = await f.send('schedules', { operation: 'save', schedule: initial })
    assert.deepEqual(saved.schedules[0].times, [{ time: '16:00', quantity: 0.3 }])
    assert.deepEqual(await f.send('schedules', { operation: 'save', schedule: initial }), saved)
    const edit = {
      id: randomUUID(),
      basedOnId: initial.id,
      endDate: null,
      intervalHours,
      ...(intervalHours ? { anchorDate: '2026-11-16' } : {}),
      times: [{ time: '17:00', quantity: 0.1 }],
    }
    for (const quantity of [0.05, 1.25, 0, 900719925474100]) {
      await assert.rejects(
        () =>
          f.send('schedules', {
            operation: 'edit',
            edit: { ...edit, times: [{ time: '17:00', quantity }] },
          }),
        /400/,
      )
    }
    const changed = await f.send('schedules', { operation: 'edit', edit })
    assert.deepEqual(changed.schedules[0].times, [{ time: '17:00', quantity: 0.1 }])
    assert.deepEqual(await f.send('schedules', { operation: 'edit', edit }), changed)
    const read = await f.send('schedules', { operation: 'listOutcomes', date: '2026-11-16' })
    assert.deepEqual(read.schedules.find((s) => s.id === initial.id)?.times, [
      { time: '16:00', quantity: 0.3 },
    ])
    assert.deepEqual(read.schedules.find((s) => s.id === edit.id)?.times, [
      { time: '17:00', quantity: 0.1 },
    ])
  }
})

test('Liquid scheduled Taken and correction revisions retain decimal amounts and exact retry receipts', async () => {
  const f = await fixture()
  const schedule = clock(f.m.id)
  await f.send('schedules', { operation: 'save', schedule })
  const record = {
    scheduleId: schedule.id,
    dueAt: '2026-11-16T13:00:00.000Z',
    takenAt: now.toISOString(),
    quantity: 0.3,
  }
  for (const quantity of [0.05, 1.25, 0, 900719925474100]) {
    await assert.rejects(
      () => f.send('schedules', { operation: 'recordTaken', record: { ...record, quantity } }),
      /400/,
    )
  }
  const saved = await f.send('schedules', { operation: 'recordTaken', record })
  assert.equal(saved.records[0].quantity, 0.3)
  assert.equal(saved.records[0].unit, 'liquid')
  assert.deepEqual(await f.send('schedules', { operation: 'recordTaken', record }), saved)
  const correction = {
    ...record,
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    quantity: 1.5,
  }
  for (const quantity of [0.05, 1.25, 0, 900719925474100]) {
    await assert.rejects(
      () =>
        f.send('schedules', {
          operation: 'correctOutcome',
          correction: { ...correction, quantity },
        }),
      /400/,
    )
  }
  const changed = await f.send('schedules', { operation: 'correctOutcome', correction })
  assert.equal(changed.records[0].quantity, 1.5)
  assert.equal(changed.records[0].revision, 1)
  await f.send('schedules', {
    operation: 'correctOutcome',
    correction: { ...correction, actionId: randomUUID(), expectedRevision: 1, quantity: 0.1 },
  })
  assert.equal(
    (await f.send('schedules', { operation: 'listOutcomes', date: '2026-11-16' })).records[0]
      .quantity,
    0.1,
  )
  assert.deepEqual(await f.send('schedules', { operation: 'correctOutcome', correction }), changed)
  await assert.rejects(
    () =>
      f.send('schedules', {
        operation: 'correctOutcome',
        correction: { ...correction, actionId: randomUUID() },
      }),
    /409/,
  )
  await assert.rejects(
    () =>
      f.send('schedules', { operation: 'correctOutcome', correction }, 'google:other-liquid-owner'),
    /400/,
  )
  const read = await f.send('schedules', { operation: 'listOutcomes', date: '2026-11-16' })
  assert.equal(read.records[0].quantity, 0.1)
  assert.equal(read.records[0].revision, 2)
})

test('Liquid Unscheduled doses and changes preserve tenths, strength snapshots, revisions and exact action retries', async () => {
  const f = await fixture()
  const dose = {
    actionId: randomUUID(),
    medicineId: f.m.id,
    takenAt: now.toISOString(),
    quantity: 0.3,
  }
  for (const quantity of [0.05, 1.25, 0, 900719925474100]) {
    await assert.rejects(
      () => f.send('schedules', { operation: 'saveUnscheduled', dose: { ...dose, quantity } }),
      /400/,
    )
  }
  const saved = await f.send('schedules', { operation: 'saveUnscheduled', dose })
  assert.equal(saved.unscheduledDoses[0].quantity, 0.3)
  assert.equal(saved.unscheduledDoses[0].strengthRevisionId, f.m.id)
  assert.equal(saved.unscheduledDoses[0].strength, '250 mg/5 ml')
  assert.equal(saved.unscheduledDoses[0].unit, 'liquid')
  const change = {
    actionId: randomUUID(),
    doseId: saved.unscheduledDoses[0].id,
    expectedRevision: 0,
    removed: false,
    takenAt: dose.takenAt,
    quantity: 1.5,
  }
  for (const quantity of [0.05, 1.25, 0, 900719925474100]) {
    await assert.rejects(
      () =>
        f.send('schedules', { operation: 'changeUnscheduled', change: { ...change, quantity } }),
      /400/,
    )
  }
  const changed = await f.send('schedules', { operation: 'changeUnscheduled', change })
  assert.equal(changed.unscheduledDoses[0].quantity, 1.5)
  assert.equal(changed.unscheduledDoses[0].revision, 1)
  await f.send('schedules', {
    operation: 'changeUnscheduled',
    change: { ...change, actionId: randomUUID(), expectedRevision: 1, quantity: 0.1 },
  })
  assert.deepEqual(await f.send('schedules', { operation: 'saveUnscheduled', dose }), saved)
  assert.deepEqual(await f.send('schedules', { operation: 'changeUnscheduled', change }), changed)
  await assert.rejects(
    () =>
      f.send('schedules', {
        operation: 'changeUnscheduled',
        change: { ...change, actionId: randomUUID() },
      }),
    /409/,
  )
  await assert.rejects(
    () =>
      f.send('schedules', { operation: 'changeUnscheduled', change }, 'google:other-liquid-owner'),
    /400/,
  )
  const read = await f.send('schedules', { operation: 'listOutcomes', date: '2026-11-16' })
  assert.equal(read.unscheduledDoses[0].quantity, 0.1)
  assert.equal(read.unscheduledDoses[0].revision, 2)
})
