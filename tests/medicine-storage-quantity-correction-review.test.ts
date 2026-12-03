import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import { startWorkerRuntime } from './helpers/medicine-storage-runtime'
import { date, dueAt, earlier, fixture, reviewedCorrection } from './helpers/quantity-correction'

// The review before a correction, and corrections that no longer match it or repeat.
startWorkerRuntime()

test('read-only preflight finds incompatible current doses and earlier Schedule versions, and Stock stays off', async () => {
  const f = await fixture(undefined, 'ovule')
  const next = randomUUID()
  await f.schedules({
    operation: 'edit',
    edit: {
      id: next,
      basedOnId: f.scheduleId,
      times: [{ time: '10:00', quantity: 1 }],
      endDate: null,
    },
  })
  const actionId = randomUUID()
  await f.schedules({
    operation: 'saveUnscheduled',
    dose: { actionId, medicineId: f.medicineId, takenAt: earlier, quantity: 1.5 },
  })
  const before = { medicine: await f.list(), snapshot: await f.read() }
  const review = await f.preflight()
  assert.deepEqual(review.conflicts, [
    { key: 'unscheduled:' + actionId, kind: 'unscheduled', quantity: 1.5, time: earlier },
    {
      key: 'schedule:' + f.scheduleId + ':0',
      kind: 'schedule',
      quantity: 0.5,
      time: '09:00',
      version: {
        id: f.scheduleId,
        startDate: date,
        confirmedAt: date + 'T04:00:00.000Z',
        replacedAt: date + 'T12:00:00.000Z',
      },
    },
  ])
  assert.equal(review.compatibleAmounts, 1)
  assert.equal(review.stockTracked, false)
  assert.deepEqual({ medicine: await f.list(), snapshot: await f.read() }, before)
  const result = await f.medicines({
    operation: 'correctType',
    correction: {
      medicineId: f.medicineId,
      unit: f.target,
      actionId: randomUUID(),
      expectedRevision: review.revision,
      reviewVersion: review.reviewVersion,
      repairs: review.conflicts.map(({ key }: { key: string }) => ({ key, quantity: 2 })),
      stockCount: null,
    },
  })
  assert.deepEqual(result.medicines[0].stock, { tracked: false })
  const snapshot = await f.read()
  assert.equal(snapshot.unscheduledDoses[0].quantity, 2)
  assert.equal(
    snapshot.schedules.find((s: { id: string }) => s.id === f.scheduleId).times[0].quantity,
    2,
  )
  assert.equal(snapshot.schedules.find((s: { id: string }) => s.id === next).times[0].quantity, 1)
})

test('missing, invalid or unsolicited repairs and a missing fresh count leave the entire correction unapplied', async () => {
  const f = await fixture(10, 'ovule')
  const correction = await reviewedCorrection(f, 5)
  const before = { medicine: await f.list(), snapshot: await f.read() }
  const [repair] = correction.repairs
  for (const patch of [
    { repairs: [] },
    { repairs: [{ ...repair, quantity: 0.5 }] },
    { repairs: [{ ...repair, key: 'unscheduled:' + randomUUID() }] },
    { repairs: [repair, repair] },
    { stockCount: null },
  ]) {
    await assert.rejects(
      () => f.medicines({ operation: 'correctType', correction: { ...correction, ...patch } }),
      { status: 400 },
    )
  }
  assert.deepEqual({ medicine: await f.list(), snapshot: await f.read() }, before)
  const receipt = await f.medicines({ operation: 'correctType', correction })
  assert.equal(receipt.medicines[0].stock.count, 5)
})

test('a concurrent dose or Schedule version forces a fresh review even when the Medicine revision is unchanged', async () => {
  const f = await fixture(10)
  const first = await reviewedCorrection(f, 5)
  await f.schedules({
    operation: 'saveUnscheduled',
    dose: { actionId: randomUUID(), medicineId: f.medicineId, takenAt: earlier, quantity: 1 },
  })
  assert.equal((await f.list()).revision, first.expectedRevision)
  await assert.rejects(() => f.medicines({ operation: 'correctType', correction: first }), {
    status: 409,
  })
  const second = await reviewedCorrection(f, 5)
  await f.schedules({
    operation: 'edit',
    edit: {
      id: randomUUID(),
      basedOnId: f.scheduleId,
      times: [{ time: '10:00', quantity: 0.5 }],
      endDate: null,
    },
  })
  assert.equal((await f.list()).revision, second.expectedRevision)
  await assert.rejects(() => f.medicines({ operation: 'correctType', correction: second }), {
    status: 409,
  })
  assert.equal((await f.list()).unit, 'tablet')
  assert.equal((await f.list()).stock.count, 9)
  const correction = await reviewedCorrection(f, 5)
  // Land a real dose write after the command has validated the snapshot, but before its insert.
  const database = new Proxy(f.db, {
    get(target, property, receiver) {
      if (property !== 'prepare') return Reflect.get(target, property, receiver)
      return (query: string) => {
        const statement = target.prepare(query)
        if (!query.includes('INSERT INTO medicine_type_corrections')) return statement
        return {
          bind: (...params: unknown[]) => ({
            run: async () => {
              await f.schedules({
                operation: 'saveUnscheduled',
                dose: {
                  actionId: randomUUID(),
                  medicineId: f.medicineId,
                  takenAt: dueAt,
                  quantity: 1,
                },
              })
              return statement.bind(...params).run()
            },
          }),
        }
      }
    },
  })
  await assert.rejects(
    () =>
      f.request(
        'medicine-type-correction',
        { operation: 'correctType', correction },
        f.ownerId,
        database,
      ),
    { status: 409 },
  )
  assert.equal((await f.list()).revision, correction.expectedRevision)
  assert.equal((await f.list()).stock.count, 8)
  const fresh = await reviewedCorrection(f, 5)
  const result = await f.medicines({ operation: 'correctType', correction: fresh })
  assert.equal(result.medicines[0].unit, 'capsule')
})

test('the correction is owner-scoped and identical concurrent and lost-response retries replay once', async () => {
  const f = await fixture(10)
  const other = 'google:' + randomUUID()
  const correction = await reviewedCorrection(f, 5)
  await assert.rejects(
    () => f.medicines({ operation: 'reviewTypeCorrection', review: correction }, other),
    { status: 400 },
  )
  await assert.rejects(() => f.medicines({ operation: 'correctType', correction }, other), {
    status: 400,
  })
  const save = () => f.medicines({ operation: 'correctType', correction })
  const [receipt, replay] = await Promise.all([save(), save()])
  assert.deepEqual(replay, receipt)
  await f.medicines({
    operation: 'stockCorrection',
    stock: {
      actionId: randomUUID(),
      medicineId: f.medicineId,
      expectedRevision: 1,
      unit: 'capsule',
      count: 9,
    },
  })
  assert.deepEqual(await save(), receipt)
  await assert.rejects(
    () => f.medicines({ operation: 'correctType', correction: { ...correction, stockCount: 3 } }),
    { status: 409 },
  )
  assert.equal((await f.list()).stock.count, 9)
  const { results } = await f.db
    .prepare('SELECT count FROM stock_movements WHERE owner_id=? AND medicine_id=? AND id=?')
    .bind(f.ownerId, f.medicineId, correction.actionId)
    .all()
  assert.deepEqual(results, [{ count: 5 }])
})
