import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import {
  startWorkerRuntime,
  runtime,
  stockBackfill,
  readLowStockEpisode,
} from './helpers/medicine-storage-runtime'
import { due, fixture } from './helpers/intake-stock'

// Real-D1 proofs for #47: dose saves change Stock once, atomically with the dose write.
startWorkerRuntime({ history: ['0025_stock_tracking.sql'] })

test('Taken first logs lower Stock by their quantity, including Unscheduled and Archived; Skipped changes nothing', async () => {
  const f = await fixture()
  await f.taken(11)
  assert.deepEqual(await f.stock(), { tracked: true, count: 29 })
  await f.taken(12, 0.5)
  await f.operations.recordSkipped(f.occurrence(13))
  assert.deepEqual(await f.stock(), { tracked: true, count: 28.5 })
  await f.unscheduled('2026-11-19T14:10:00.000Z', 2)
  assert.deepEqual(await f.stock(), { tracked: true, count: 26.5 })
  const { revision } = await f.medicines()
  const archived = await f.post('medicines', {
    operation: 'archive',
    archive: { actionId: randomUUID(), medicineId: f.medicineId, expectedRevision: revision },
  })
  assert.equal(archived.status, 200)
  await f.taken(14)
  const medicine = await f.medicines()
  assert.ok(medicine.archivedAt)
  assert.deepEqual(medicine.stock, { tracked: true, count: 25.5 })
  assert.deepEqual(await f.movements(), [-1, -0.5, -2, -1])
})

test('liquid intake stays exact to 0.1 ml', async () => {
  const f = await fixture('liquid', 0.3)
  for (const minute of ['10', '20', '30'])
    await f.unscheduled(`2026-11-19T14:${minute}:00.000Z`, 0.1)
  assert.equal(await f.stored(), 0)
  assert.deepEqual(await f.stock(), { tracked: true, count: 0 })
  await f.unscheduled('2026-11-19T14:40:00.000Z', 0.1)
  assert.equal(await f.stored(), -0.1)
})

test('a Taken time in a minute before the reconciliation point changes nothing; the same minute counts', async () => {
  const f = await fixture()
  await f.taken(8)
  await f.unscheduled('2026-11-19T09:59:00.000Z')
  assert.deepEqual(await f.stock(), { tracked: true, count: 30 })
  await f.taken(10, 1, '2026-11-19T10:00:00.000Z')
  assert.deepEqual(await f.stock(), { tracked: true, count: 29 })
  assert.deepEqual(await f.movements(), [-1])
})

test('corrections, Unscheduled changes and removals change Stock by the version difference', async () => {
  const f = await fixture()
  const correct = (hourUtc: number, expectedRevision: number, change: object) =>
    f.operations.correctOutcome({
      ...f.occurrence(hourUtc),
      actionId: randomUUID(),
      expectedRevision,
      ...change,
    })
  await f.taken(12)
  await correct(12, 0, { expectedOutcome: 'Taken', outcome: 'Skipped' })
  assert.deepEqual(await f.stock(), { tracked: true, count: 30 })
  await correct(12, 1, {
    expectedOutcome: 'Skipped',
    outcome: 'Taken',
    takenAt: due(12),
    quantity: 1,
  })
  await correct(12, 2, {
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    takenAt: due(12),
    quantity: 2,
  })
  assert.deepEqual(await f.stock(), { tracked: true, count: 28 })
  await correct(12, 3, {
    expectedOutcome: 'Taken',
    outcome: 'Taken',
    takenAt: '2026-11-19T09:00:00.000Z',
    quantity: 2,
  })
  assert.deepEqual(await f.stock(), { tracked: true, count: 30 })
  await f.operations.recordSkipped(f.occurrence(13))
  await correct(13, 0, {
    expectedOutcome: 'Skipped',
    outcome: 'Taken',
    takenAt: due(13),
    quantity: 0.5,
  })
  assert.deepEqual(await f.stock(), { tracked: true, count: 29.5 })

  const dose = await f.unscheduled('2026-11-19T14:10:00.000Z')
  const change = (expectedRevision: number, value: object) =>
    f.operations.changeUnscheduled({
      actionId: randomUUID(),
      doseId: dose.id,
      expectedRevision,
      ...value,
    })
  await change(0, { removed: false, takenAt: dose.takenAt, quantity: 3 })
  assert.deepEqual(await f.stock(), { tracked: true, count: 26.5 })
  await change(1, { removed: false, takenAt: '2026-11-19T09:30:00.000Z', quantity: 3 })
  assert.deepEqual(await f.stock(), { tracked: true, count: 29.5 })
  await change(2, { removed: false, takenAt: dose.takenAt, quantity: 1 })
  await change(3, { removed: true })
  assert.deepEqual(await f.stock(), { tracked: true, count: 29.5 })
})

test('intake past the count shows 0 with the flag, and a correction restores the true remainder', async () => {
  const f = await fixture('tablet', 0.5)
  await f.taken(12)
  assert.equal(await f.stored(), -0.5)
  assert.deepEqual(await f.stock(), { tracked: true, count: 0, intakePastCount: true })
  await f.operations.correctOutcome({
    ...f.occurrence(12),
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Skipped',
  })
  assert.deepEqual(await f.stock(), { tracked: true, count: 0.5 })
  await f.unscheduled('2026-11-19T14:10:00.000Z', 0.5)
  assert.deepEqual(await f.stock(), { tracked: true, count: 0 })
})

test('dose saves with stock off change no Stock, and a fresh count stands', async () => {
  const f = await fixture()
  await f.stockAt(null, '2026-11-19T11:00:00.000Z')
  await f.taken(9, 1, '2026-11-19T11:00:00.000Z')
  const dose = await f.unscheduled('2026-11-19T11:00:00.000Z')
  await f.operations.changeUnscheduled({
    actionId: randomUUID(),
    doseId: dose.id,
    expectedRevision: 0,
    removed: true,
  })
  assert.deepEqual(await f.stock(), { tracked: false })
  assert.deepEqual(await f.movements(), [])
  await f.stockAt(10, '2026-11-19T12:00:00.000Z')
  await f.operations.correctOutcome({
    ...f.occurrence(9),
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken',
    outcome: 'Skipped',
  })
  assert.deepEqual(await f.stock(), { tracked: true, count: 10 })
})

test('retries, concurrent identical saves and rejected writes apply each stock change at most once', async () => {
  const f = await fixture()
  const { revision } = await f.medicines()
  const threshold = await f.post('medicines', {
    operation: 'stockThreshold',
    stock: {
      actionId: randomUUID(),
      medicineId: f.medicineId,
      expectedRevision: revision,
      unit: 'tablet',
      threshold: 30,
    },
  })
  assert.equal(threshold.status, 200)
  const episode = () => readLowStockEpisode(f.ownerId, f.medicineId)
  const taken = { ...f.occurrence(12), takenAt: due(12), quantity: 1 }
  await Promise.all([f.operations.recordTaken(taken), f.operations.recordTaken(taken)])
  await f.operations.recordTaken(taken)
  await assert.rejects(() => f.operations.recordTaken({ ...taken, quantity: 2 }), /conflict/)
  await f.operations.recordSkipped(f.occurrence(13))
  await assert.rejects(
    () => f.operations.recordTaken({ ...f.occurrence(13), takenAt: due(13), quantity: 1 }),
    /conflict/,
  )
  assert.deepEqual(await f.stock(), { tracked: true, count: 29, threshold: 30, low: true })

  const opened = await episode()
  assert.equal(opened?.pushEligible, 1)
  const correction = {
    ...f.occurrence(12),
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken' as const,
    outcome: 'Taken' as const,
    takenAt: due(12),
    quantity: 3,
  }
  await Promise.all([
    f.operations.correctOutcome(correction),
    f.operations.correctOutcome(correction),
  ])
  await f.operations.correctOutcome(correction)
  assert.deepEqual(await episode(), opened)
  const stale = {
    ...f.occurrence(12),
    actionId: randomUUID(),
    expectedRevision: 0,
    expectedOutcome: 'Taken' as const,
    outcome: 'Skipped' as const,
  }
  await assert.rejects(() => f.operations.correctOutcome(stale), { status: 409 })
  await assert.rejects(() => f.operations.correctOutcome(stale), { status: 409 })
  assert.deepEqual(await episode(), opened)
  assert.deepEqual(await f.stock(), { tracked: true, count: 27, threshold: 30, low: true })

  const dose = { actionId: randomUUID(), medicineId: f.medicineId, takenAt: due(14), quantity: 2 }
  await Promise.all([f.operations.saveUnscheduled(dose), f.operations.saveUnscheduled(dose)])
  await f.operations.saveUnscheduled(dose)
  const removal = {
    actionId: randomUUID(),
    doseId: dose.actionId,
    expectedRevision: 0,
    removed: true,
  }
  await f.operations.changeUnscheduled(removal)
  await f.operations.changeUnscheduled(removal)
  await assert.rejects(
    () =>
      f.operations.changeUnscheduled({
        actionId: randomUUID(),
        doseId: dose.actionId,
        expectedRevision: 0,
        removed: false,
        takenAt: due(14),
        quantity: 1,
      }),
    /conflict/,
  )
  assert.deepEqual(await f.stock(), { tracked: true, count: 27, threshold: 30, low: true })
  assert.deepEqual(await f.movements(), [-1, -2, -2, 2])
})

test('migration counts doses saved after a starting count once, at their latest version', async () => {
  const db = await runtime.getD1Database('DB')
  const row = await db
    .prepare('SELECT stock_count AS count FROM user_medications WHERE owner_id=? AND id=?')
    .bind(stockBackfill.ownerId, stockBackfill.medicineId)
    .first<{ count: number }>()
  assert.equal(row?.count, 8.5)
  const changes = await db
    .prepare(
      'SELECT count_change AS change FROM intake_stock_movements WHERE owner_id=? ORDER BY dose_key',
    )
    .bind(stockBackfill.ownerId)
    .all<{ change: number }>()
  assert.deepEqual(
    changes.results.map((item) => item.change),
    [-1, -0.5],
  )
})
