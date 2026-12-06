// A populated migration boundary proves the leaf rebuild preserves rows, stock and retry data.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { applyD1Migrations } from './d1-migrations.mjs'

export async function verifyClearDoseMigration() {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default { fetch() { return new Response("migration") } }',
      compatibilityDate: '2026-11-03',
      d1Databases: ['DB'],
    }),
  )
  try {
    const db = await runtime.getD1Database('DB')
    const ownerId = 'google:clear-migration'
    const medicineId = randomUUID()
    const scheduleId = randomUUID()
    let before: unknown
    const rows = () =>
      Promise.all(
        [
          'dose_corrections',
          'dose_records',
          'medicine_strength_revisions',
          'user_medications',
          'stock_movements',
          'medicine_stock_actions',
          'intake_stock_movements',
        ].map(
          async (table) =>
            (
              await db
                .prepare(`SELECT rowid,* FROM ${table} WHERE owner_id=? ORDER BY rowid`)
                .bind(ownerId)
                .all()
            ).results,
        ),
      )
    await applyD1Migrations(db, {
      async afterMigration(file) {
        if (file === '0041_spray.sql') {
          const run = (query: string, ...values: unknown[]) =>
            db
              .prepare(query)
              .bind(...values)
              .run()
          await run(
            'INSERT INTO user_medications(owner_id,id,label,unit) VALUES(?,?,?,?)',
            ownerId,
            medicineId,
            'Migration',
            'tablet',
          )
          await run(
            `INSERT INTO medicine_stock_actions(owner_id,action_id,medicine_id,expected_revision,kind,count,unit,confirmed_at,request)
          VALUES(?,?,?,0,'stockOn',30,'tablet','2026-11-19T05:00:00.000Z','{}')`,
            ownerId,
            randomUUID(),
            medicineId,
          )
          await run(
            `INSERT INTO daily_schedules(owner_id,id,medicine_id,start_date,times,confirmed_at)
          VALUES(?,?,?,'2026-11-19','[{"time":"09:00","quantity":1}]','2026-11-19T04:00:00.000Z')`,
            ownerId,
            scheduleId,
            medicineId,
          )
          await run(
            `INSERT INTO dose_records(owner_id,schedule_id,due_at,taken_at,quantity,outcome)
          VALUES(?,?,'2026-11-19T06:00:00.000Z','2026-11-19T06:00:00.000Z',1,'Taken')`,
            ownerId,
            scheduleId,
          )
          await run(
            `INSERT INTO dose_corrections(owner_id,schedule_id,due_at,revision,action_id,expected_outcome,outcome,taken_at,quantity,recorded_at)
          VALUES(?,?,'2026-11-19T06:00:00.000Z',1,?,'Taken','Taken','2026-11-19T06:00:00.000Z',0.5,'2026-11-19T06:10:00.000Z')`,
            ownerId,
            scheduleId,
            randomUUID(),
          )
          before = await rows()
        }
        if (file === '0043_clear_dose.sql') {
          // Originals gain a NULL save action ID; every other value is unchanged.
          const [corrections, originals, ...rest] = before as Record<string, unknown>[][]
          assert.deepEqual(await rows(), [
            corrections,
            originals.map((row) => ({ ...row, action_id: null })),
            ...rest,
          ])
          assert.equal(
            await db
              .prepare('SELECT stock_count FROM user_medications WHERE owner_id=?')
              .bind(ownerId)
              .first('stock_count'),
            29.5,
          )
          // An old Worker can still append its ordinary correction after the new schema lands.
          await db
            .prepare(
              `INSERT INTO dose_corrections(owner_id,schedule_id,due_at,revision,action_id,expected_outcome,outcome,recorded_at)
          VALUES(?,?,'2026-11-19T06:00:00.000Z',2,?,'Taken','Skipped','2026-11-19T06:20:00.000Z')`,
            )
            .bind(ownerId, scheduleId, randomUUID())
            .run()
          assert.equal(
            await db
              .prepare('SELECT stock_count FROM user_medications WHERE owner_id=?')
              .bind(ownerId)
              .first('stock_count'),
            30,
          )
          assert.equal(
            await db
              .prepare(
                'SELECT medicine_label FROM dose_corrections WHERE owner_id=? AND revision=2',
              )
              .bind(ownerId)
              .first('medicine_label'),
            'Migration',
          )
          assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, [])
        }
      },
    })
  } finally {
    await runtime.dispose()
  }
}
