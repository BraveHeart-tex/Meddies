import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  archiveMedicine,
  openConfirmationWithMotion,
  focusWindow,
  hydrated,
  scrollsHorizontally,
  stylesheetsLoaded,
  toastTransitionProperties,
  waitForClientLink,
} from './actions'
import { dragHandle, drawerAtRest, drawerBottom } from './drawers'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { drawer, loadingStatus, toastMessage } from './locators'
import { pickTime } from './pickers'
import { addDays, insertScheduledMedicine } from './seed'

// Opt-in screenshots of signed-in Today and Medications screens for visual verification,
// never a CI assertion. Seeds one medicine with a daily schedule, opens each path at 402x874
// and fails on horizontal overflow. Run with
// MEDDIES_VISUAL_OUT=<dir> MEDDIES_SCREENS=/,/medications pnpm test:browser:visual screen-capture
const initialScheduleTime = '2035-06-15T09:00:00+03:00'
const today = initialScheduleTime.slice(0, 10)
/** Seeded IDs, for paths such as `/medications?medicine=<medicineId>`. */
const medicineId = '00000000-0000-4000-8000-0000000d0001'
const scheduleId = '00000000-0000-4000-8000-0000000d0002'
const out = process.env.MEDDIES_VISUAL_OUT
const screens = process.env.MEDDIES_SCREENS

// Opt-in #348 cold Add recording on the local Next.js and Worker/D1 fixture stack.
test.describe('cold Add recording', () => {
  test('capture one Add tap while the list streams', { tag: '@visual' }, async ({ page, app }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in interaction evidence
    test.skip(!out || process.env.MEDDIES_ADD_CAPTURE !== '1', 'Set MEDDIES_ADD_CAPTURE=1')
    await mkdir(resolve(out!), { recursive: true })
    const reads = [
      { method: 'POST', path: '/medicines', operation: 'list' },
      { method: 'POST', path: '/schedules', operation: 'listOutcomes' },
    ]
    for (const read of reads) app.worker.hold(read)
    await page.goto('/medications', { waitUntil: 'commit' })
    await waitForClientLink(page.getByRole('link', { name: 'Add a medication' }))
    await expect(page.getByRole('status')).toContainText('Loading medications')
    const add = page.getByRole('link', { name: 'Add a medication' })
    await add.click()
    await expect(drawer(page)).toBeVisible()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Draft stays open')
    app.worker.release()
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(drawer(page)).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
      'Draft stays open',
    )
    await drawerAtRest(page)
    await captureSettled(page, { path: resolve(out!, 'cold-add.png'), fullPage: true })
    await page.keyboard.press('Escape')
    await expect(drawer(page)).toBeHidden()
    await expect(
      page.getByRole('link', { name: 'View details for Capture Fixture Medicine' }),
    ).toBeVisible()
    await expect(add).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(drawer(page)).toBeVisible()
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('')
    await drawerAtRest(page)
    await captureSettled(page, { path: resolve(out!, 'loaded-add.png'), fullPage: true })
  })
})

function parseScreens(selection: string) {
  const paths = [...new Set(selection.split(',').map((path) => path.trim()))]
  for (const path of paths)
    if (!/^\/(\?|$)|^\/medications(\?|$)/.test(path))
      throw new Error(`Not a Today or Medications path: ${JSON.stringify(path)}`)
  return paths
}

/** `/medications?medicine=…` → `medications-medicine-…`; `/` → `today`. */
function fileName(path: string) {
  const slug = path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')
  return `${slug.startsWith('medications') ? slug : `today${slug ? `-${slug}` : ''}`}.png`
}

test.use({
  video: process.env.MEDDIES_ADD_CAPTURE === '1' ? 'on' : 'off',
  journey: {
    auth: true,
    givenName: 'AlexandriaЖанайым',
    storage: true,
    initialScheduleTime,
    seed: ({ db, ownerId }) =>
      insertScheduledMedicine(db, ownerId, {
        label: 'Capture Fixture Medicine',
        startDate: addDays(today, -1),
        times: [{ time: '08:00', quantity: 1 }],
        medicineId,
        scheduleId,
      }),
  },
})

test('capture signed-in screens for review', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in capture, never a CI assertion
  test.skip(!out || !screens, 'Set MEDDIES_VISUAL_OUT and MEDDIES_SCREENS to capture screens')
  test.setTimeout(120_000)
  const paths = parseScreens(screens!)
  const { viewport, reducedMotion } = captureCases.phone
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion })

  const captures: { path: string; horizontalOverflow: boolean }[] = []
  for (const path of paths) {
    await page.goto(path)
    await expect.poll(() => hydrated(page), { message: `${path} should hydrate` }).toBe(true)
    await expect
      .poll(() => stylesheetsLoaded(page), { message: 'stylesheets should load' })
      .toBe(true)
    await expect(loadingStatus(page)).toHaveCount(0)
    // Screen-size, not full-page: what the phone shows without scrolling.
    await page.screenshot({ path: resolve(out!, fileName(path)), animations: 'disabled' })
    captures.push({ path, horizontalOverflow: await scrollsHorizontally(page) })
  }
  const overflowing = captures.filter((capture) => capture.horizontalOverflow)
  expect(
    overflowing.map((capture) => capture.path),
    `Horizontal overflow at 402x874; captures in ${out}`,
  ).toEqual([])
})

// Opt-in production form evidence at 402x874 with normal text.
// The four approved #347 states, using the production form and real record reads.
test.describe('Edit details groups', () => {
  const records = [
    ['00000000-0000-4000-8000-000000350001', 'Vitamin D', '1000 IU', 'tablet', false],
    ['00000000-0000-4000-8000-000000350002', 'Magnesium', '200 mg', 'tablet', true],
    ['00000000-0000-4000-8000-000000350003', 'Ibuprofen syrup', '100 mg/5 ml', 'liquid', false],
    ['00000000-0000-4000-8000-000000350004', 'Amoxicillin', '250 mg/5 ml', 'liquid', true],
  ] as const
  const untrackedId = '00000000-0000-4000-8000-000000451001'
  test.use({
    journey: {
      auth: true,
      storage: true,
      initialScheduleTime: '2026-11-09T09:00:00+03:00',
      seed: async ({ db, ownerId }) => {
        for (const [id, label, strength, unit, locked] of records) {
          await db
            .prepare(
              'INSERT INTO user_medications(owner_id,id,label,strength,unit,ever_had_schedule) VALUES(?,?,?,?,?,?)',
            )
            .bind(ownerId, id, label, strength, unit, Number(locked))
            .run()
        }
        const magnesiumId = records[1][0]
        await db
          .prepare(
            'UPDATE user_medications SET stock_count=18,low_stock_threshold=5 WHERE owner_id=? AND id=?',
          )
          .bind(ownerId, magnesiumId)
          .run()
        await db
          .prepare(
            'INSERT INTO user_medications(owner_id,id,label,strength,unit,ever_had_schedule) VALUES(?,?,?,?,?,1)',
          )
          .bind(ownerId, untrackedId, 'Magnesium', '400 mg', 'tablet')
          .run()
        await db
          .prepare(
            'UPDATE medicine_strength_revisions SET id=?, effective_at=? WHERE owner_id=? AND medicine_id=?',
          )
          .bind(
            '00000000-0000-4000-8000-000000442001',
            '2026-10-01T05:00:00.000Z',
            ownerId,
            magnesiumId,
          )
          .run()
        await db
          .prepare('UPDATE user_medications SET strength=? WHERE owner_id=? AND id=?')
          .bind('400 mg', ownerId, magnesiumId)
          .run()
        await db
          .prepare(
            'INSERT INTO medicine_strength_revisions(owner_id,medicine_id,id,strength,label,unit,effective_at,sequence) VALUES(?,?,?,?,?,?,?,?)',
          )
          .bind(
            ownerId,
            magnesiumId,
            '00000000-0000-4000-8000-000000442003',
            '400 mg',
            'Magnesium',
            'tablet',
            '2026-11-01T05:00:00.000Z',
            1,
          )
          .run()
        const id = records[3][0]
        await db
          .prepare(
            'UPDATE medicine_strength_revisions SET strength=? WHERE owner_id=? AND medicine_id=?',
          )
          .bind('125 mg/5 ml', ownerId, id)
          .run()
        await db
          .prepare(
            'INSERT INTO medicine_strength_revisions(owner_id,medicine_id,id,strength,label,unit,effective_at,sequence) VALUES(?,?,?,?,?,?,?,?)',
          )
          .bind(
            ownerId,
            id,
            '00000000-0000-4000-8000-000000350005',
            '250 mg/5 ml',
            'Amoxicillin',
            'liquid',
            '2026-11-04T06:00:00.000Z',
            1,
          )
          .run()
      },
    },
  })

  test('capture Edit details groups', { tag: '@visual' }, async ({ page }) => {
    test.setTimeout(120_000)
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
    test.skip(!out || process.env.MEDDIES_RECORD_CAPTURE !== '1', 'Set MEDDIES_RECORD_CAPTURE=1')
    await mkdir(resolve(out!), { recursive: true })
    for (const [index, [id]] of records.entries()) {
      await page.goto(`/medications?medicine=${id}&record=fix`)
      await expect(page.getByRole('heading', { name: 'Edit details', exact: true })).toBeVisible()
      await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
      expect(await scrollsHorizontally(page)).toBe(false)
      await captureSettled(page, {
        path: resolve(out!, `record-347-c${index + 1}-402.png`),
        style: 'nextjs-portal { display: none !important; }',
      })
    }
    await page.goto(`/medications?medicine=${records[0][0]}&record=fix`)
    const name = page.getByRole('textbox', { name: 'Name', exact: true })
    await name.fill('')
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect(name).toBeFocused()
    await expect(page.getByText('Enter the medication name.')).toBeVisible()
    await captureSettled(page, {
      style: 'nextjs-portal { display: none !important; }',
      path: resolve(out!, 'record-groups-validation-402.png'),
    })
    const type = page.getByRole('combobox', { name: 'Type' })
    await type.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('option', { name: 'Liquid', exact: true })).toBeVisible()
    await captureSettled(page, {
      style: 'nextjs-portal { display: none !important; }',
      path: resolve(out!, 'record-groups-type-menu-402.png'),
    })
    await page.keyboard.press('Escape')
    await expect(type).toBeFocused()
    // #442: additional production states in the existing opt-in capture path.
    const id = records[1][0]
    const earlierPeriod = '00000000-0000-4000-8000-000000442001'
    const reviewPath = '/api/medicines/type-correction'
    await page.goto(`/medications?medicine=${id}&record=history`)
    // Strength history links to the earlier period seeded above.
    await expect(
      page.getByRole('link', { name: 'Edit details for this period' }).last(),
    ).toHaveAttribute('href', expect.stringContaining(earlierPeriod))
    await page.getByRole('link', { name: 'Edit details for this period' }).last().click()
    await expect(page.getByRole('heading', { name: 'Edit details for this period' })).toBeVisible()
    await page.getByRole('combobox', { name: 'Type' }).click()
    await page.getByRole('option', { name: 'Capsule', exact: true }).click()
    const captureCorrection = async (name: string) => {
      expect(await scrollsHorizontally(page)).toBe(false)
      await page.getByRole('button').first().scrollIntoViewIfNeeded()
      await page.mouse.move(0, 0)
      await captureSettled(page, {
        path: resolve(out!, `${name}-402.png`),
        style: 'nextjs-portal { display: none !important; }',
      })
    }
    await captureCorrection('type-entry-earlier')
    let releaseSave!: () => void
    const heldSave = new Promise<void>((resolve) => (releaseSave = resolve))
    let saveCount = 0
    let reviewVersion = 0
    await page.route(`**${reviewPath}`, async (route) => {
      if (route.request().method() === 'PATCH') {
        saveCount += 1
        if (saveCount === 1) {
          await heldSave
          await route.abort('failed')
        } else if (route.request().postDataJSON().reviewVersion !== reviewVersion) {
          await route.fulfill({ status: 409, json: { error: 'conflict' } })
        } else {
          await route.fulfill({ status: 400, json: { error: 'validation' } })
        }
        return
      }
      await route.fulfill({
        json: {
          review: {
            medicineId: id,
            fromUnit: 'tablet',
            unit: 'capsule',
            revision: 0,
            reviewVersion,
            stockTracked: true,
            compatibleAmounts: 7,
            conflicts: Array.from({ length: 26 }, (_, index) =>
              index < 24
                ? {
                    key: `dose:${index}`,
                    kind: index === 1 ? 'unscheduled' : 'scheduled',
                    quantity: 0.5,
                    time: new Date(Date.UTC(2026, 10, 8 - index, 5, 10)).toISOString(),
                  }
                : {
                    key: `schedule:${index}`,
                    kind: 'schedule',
                    quantity: index === 24 ? 0.5 : 1.5,
                    time: '08:00',
                    version: {
                      id: '00000000-0000-4000-8000-000000442002',
                      startDate: index === 24 ? '2026-11-01' : '2026-10-01',
                      confirmedAt: '2026-10-01T05:00:00.000Z',
                      replacedAt: index === 24 ? null : '2026-10-31T05:00:00.000Z',
                    },
                  },
            ),
          },
        },
      })
    })
    await page.getByRole('button', { name: 'Review Type change' }).click()
    await expect(page.getByRole('heading', { name: 'Change to Capsule?' })).toBeFocused()
    await captureCorrection('type-consequences')
    // #450: production repair, validation and discard with the complete large-history queue.
    await page.getByRole('button', { name: 'Check first amount' }).click()
    await expect(
      page.getByRole('heading', { name: 'How many capsules was this dose?' }),
    ).toBeFocused()
    await expect(page.getByText('Amount 1 of 26')).toBeVisible()
    await captureCorrection('type-dose-repair')
    const amount = page.getByRole('textbox', { name: 'Amount', exact: true })
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(amount).toBeFocused()
    await expect(page.getByText('Enter a quantity.')).toBeVisible()
    await captureCorrection('type-repair-invalid')
    await amount.fill('1.5')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByText('Use whole capsules.')).toBeVisible()
    await expect(page.getByText('Amount 1 of 26')).toBeVisible()
    await expect(amount).toBeFocused()
    await amount.fill('2')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByRole('button', { name: 'Cancel change' }).click()
    await expect(page.getByRole('dialog', { name: 'Discard these changes?' })).toBeVisible()
    await captureCorrection('type-repair-discard')
    await page.getByRole('button', { name: 'Keep editing' }).click()
    for (let index = 1; index < 24; index++) {
      await expect(page.getByText(`Amount ${index + 1} of 26`)).toBeVisible()
      await amount.fill('1')
      await page.getByRole('button', { name: 'Continue', exact: true }).click()
    }
    await expect(page.getByText('Current schedule · 08:00')).toBeVisible()
    await captureCorrection('type-current-schedule-repair')
    await amount.fill('1')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByText('Earlier schedule · 08:00')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'How many capsules per dose?' })).toBeFocused()
    await captureCorrection('type-earlier-schedule-repair')
    await amount.fill('2')
    await page.getByRole('button', { name: 'Continue to Stock' }).click()
    await expect(
      page.getByRole('heading', { name: 'How many capsules do you have?' }),
    ).toBeFocused()
    await expect(page.getByRole('note')).toContainText('Your Low-stock alert will turn off')
    await captureCorrection('type-fresh-stock')
    await page.getByRole('textbox', { name: 'Current count' }).fill('16')
    await page.getByRole('button', { name: 'Review changes' }).click()
    await expect(page.getByRole('heading', { name: 'Review your changes' })).toBeFocused()
    await expect(page.getByText('24 doses · 2 schedules')).toBeVisible()
    await captureCorrection('type-final-review-tracked')
    await page.context().setOffline(true)
    try {
      await expect(page.getByRole('button', { name: 'Connect to save' })).toBeDisabled()
      await expect(
        page.getByText(
          'Keep Meddies open to retain these details. Reconnect to save. Nothing saves on its own.',
          { exact: true },
        ),
      ).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Review your changes' })).toBeFocused()
      await captureCorrection('type-final-review-offline')
    } finally {
      await page.context().setOffline(false)
    }
    await page.getByRole('button', { name: 'Save details' }).click()
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    await captureCorrection('type-save-pending')
    releaseSave()
    await expect(page.getByText('That might not have saved.')).toBeVisible()
    await captureCorrection('type-save-unconfirmed')
    await page.getByRole('button', { name: 'Retry save' }).click()
    await expect(page.getByText('Your changes weren’t saved.')).toBeVisible()
    await captureCorrection('type-save-rejected')
    reviewVersion += 1
    await page.getByRole('button', { name: 'Try saving again' }).click()
    await expect(page.getByRole('button', { name: 'Review saved medication' })).toBeVisible()
    await captureCorrection('type-save-stale')

    await page.unroute(`**${reviewPath}`)
    await page.route(`**${reviewPath}`, (route) =>
      route.fulfill({
        json: {
          review: {
            medicineId: untrackedId,
            fromUnit: 'tablet',
            unit: 'capsule',
            revision: 0,
            reviewVersion: 0,
            stockTracked: false,
            compatibleAmounts: 7,
            conflicts: [],
          },
        },
      }),
    )
    await page.goto(`/medications?medicine=${untrackedId}&record=fix`)
    await page.getByRole('combobox', { name: 'Type' }).click()
    await page.getByRole('option', { name: 'Capsule', exact: true }).click()
    await page.getByRole('button', { name: 'Review Type change' }).click()
    await page.getByRole('button', { name: 'Review changes' }).click()
    await expect(page.getByRole('heading', { name: 'Review your changes' })).toBeFocused()
    await expect(page.getByText('Stays off', { exact: true })).toBeVisible()
    await page.mouse.move(0, 0)
    await captureCorrection('type-final-review-untracked')
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.getByRole('button', { name: 'Edit details', exact: true }).click()
    await page.unroute(`**${reviewPath}`)
    await page.route(`**${reviewPath}`, (route) =>
      route.fulfill({ status: 503, json: { error: 'unavailable' } }),
    )
    await page.getByRole('button', { name: 'Review Type change' }).click()
    await expect(page.getByText('Couldn’t load the review.')).toBeVisible()
    await captureCorrection('type-read-failure')
  })
})

test('capture medication record forms and recovery', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_RECORD_CAPTURE !== '1', 'Set MEDDIES_RECORD_CAPTURE=1')
  test.setTimeout(120_000)
  await mkdir(resolve(out!), { recursive: true })
  const detail = `/medications?medicine=${medicineId}`
  await page.setViewportSize(captureCases.phone.viewport)
  for (const record of ['fix', 'strength', 'history']) {
    await page.goto(`${detail}&record=${record}`)
    await expect(
      page.getByRole('heading', {
        name:
          record === 'fix'
            ? 'Edit details'
            : record === 'strength'
              ? 'Change strength'
              : 'Strength history',
        exact: true,
      }),
    ).toBeVisible()
    await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
    expect(await scrollsHorizontally(page)).toBe(false)
    await page.screenshot({
      path: resolve(out!, `record-${record}-402.png`),
      fullPage: true,
    })
  }
  await page.goto(`${detail}&record=strength`)
  await page.getByRole('button', { name: 'Save strength change' }).click()
  await page.getByRole('textbox', { name: 'New strength' }).press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('textbox', { name: 'New strength' })).toBeFocused()
  expect(await scrollsHorizontally(page)).toBe(false)
  await page.screenshot({
    path: resolve(out!, 'record-strength-402-focus.png'),
  })
  await page.goto(`${detail}&record=fix`)
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: 'Connect to save' })).toBeDisabled()
  await page.screenshot({ path: resolve(out!, 'record-offline.png'), fullPage: true })
  await page.context().setOffline(false)
  await page.route('**/api/medicines', async (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: '{"error":"conflict"}',
        })
      : route.fallback(),
  )
  await page.getByRole('button', { name: 'Save details' }).click()
  await expect(page.getByRole('button', { name: 'Review saved medication' })).toBeVisible()
  await page.screenshot({ path: resolve(out!, 'record-conflict.png'), fullPage: true })
})

// Opt-in Archived medications evidence at 402x874: empty state, list, detail and keyboard focus.
// The seeded medicine is archived through the API until archive confirmation ships (#327).
test('capture archived medications', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_ARCHIVED_CAPTURE !== '1', 'Set MEDDIES_ARCHIVED_CAPTURE=1')
  test.setTimeout(120_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  const shot = async (name: string) => {
    await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
    await expect(loadingStatus(page)).toHaveCount(0)
    expect(await scrollsHorizontally(page)).toBe(false)
    await page.screenshot({ path: resolve(out!, `archived-${name}-402.png`) })
  }
  await page.goto('/medications?archived')
  await expect(page.getByRole('heading', { name: 'No archived medications' })).toBeVisible()
  await shot('empty')

  const archived = await archiveMedicine(page, medicineId)
  expect(archived).toMatch(/^200 /)
  await page.goto('/medications')
  await expect(page.getByRole('heading', { name: 'No medications yet' })).toBeVisible()
  await page.getByRole('link', { name: 'Archived medications' }).focus()
  await shot('entry')
  await page.keyboard.press('Enter')
  const row = page.getByRole('link', { name: /^Capture Fixture Medicine/ })
  await expect(row).toBeVisible()
  // Keyboard order: Back, then the row.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('main').getByRole('link', { name: 'Medications' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(row).toBeFocused()
  await shot('list')
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Capture Fixture Medicine' }),
  ).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Archived medications' }),
  ).toBeFocused()
  await shot('detail')
})

// Opt-in copy review for empty, grouped and scheduled states at 402x874 with normal text.
for (const state of ['empty', 'no-schedule', 'future-schedule'] as const) {
  test.describe(state, () => {
    test.use({
      journey: {
        auth: true,
        storage: true,
        initialScheduleTime,
        seed: async ({ db, ownerId }) => {
          if (state === 'future-schedule') {
            await insertScheduledMedicine(db, ownerId, {
              label: 'Capture Fixture Medicine',
              startDate: addDays(today, 1),
              times: [{ time: '08:00', quantity: 1 }],
            })
          } else if (state === 'no-schedule') {
            await db
              .prepare(
                'INSERT INTO user_medications(owner_id,id,label,strength,unit) VALUES(?,?,?,?,?)',
              )
              .bind(ownerId, medicineId, 'Capture Fixture Medicine', '10 mg', 'tablet')
              .run()
          }
        },
      },
    })

    /* eslint-disable playwright/no-conditional-in-test, playwright/no-conditional-expect -- opt-in checks vary by captured state. */
    test('capture schedule copy at normal text', { tag: '@visual' }, async ({ page, app }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
      test.skip(!out || process.env.MEDDIES_COPY_CAPTURE !== '1', 'Set MEDDIES_COPY_CAPTURE=1')
      test.setTimeout(120_000)
      await mkdir(resolve(out!), { recursive: true })
      const cases: { path: string; heading: string | RegExp; action?: string }[] = {
        empty: [
          { path: '/', heading: 'No medications yet', action: 'Add medication' },
          { path: '/medications', heading: 'No medications yet', action: 'Add medication' },
          { path: '/history', heading: 'No dose history yet', action: 'Add medication' },
        ],
        'no-schedule': [
          { path: '/', heading: 'No scheduled doses', action: 'Set schedule' },
          {
            path: '/medications',
            heading: 'No schedule',
            action: 'View details for Capture Fixture Medicine',
          },
          { path: '/history', heading: 'Nothing due yet today' },
          { path: '/history?date=2035-06-14', heading: /^Nothing was scheduled on/ },
        ],
        'future-schedule': [{ path: '/', heading: 'No doses scheduled today' }],
      }[state]
      for (const { path, heading, action } of cases) {
        await page.setViewportSize(captureCases.phone.viewport)
        await page.goto(path)
        await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
        await expect.poll(() => hydrated(page)).toBe(true)
        await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
        await expect(loadingStatus(page)).toHaveCount(0)
        expect(await scrollsHorizontally(page)).toBe(false)
        if (action)
          await page.getByRole('link', { name: action, exact: true }).click({ trial: true })
        if (path.startsWith('/history')) {
          await page.getByRole('button', { name: /Choose a date/ }).click({ trial: true })
        } else if (path === '/') {
          await page.getByRole('button', { name: 'Refresh Today' }).click({ trial: true })
        }
        const screen = path === '/' ? 'today' : path.slice(1).replace('?date=', '-')
        await page.screenshot({
          path: resolve(out!, `copy-${state}-${screen}-402.png`),
          fullPage: true,
        })
      }
      if (state === 'future-schedule') {
        await app.setScheduleTime('2035-06-16T09:00:00+03:00')
        await page.setViewportSize(captureCases.phone.viewport)
        await page.goto('/history')
        await expect(page.getByText('0 of 1 scheduled doses logged')).toBeVisible()
        await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
        expect(await scrollsHorizontally(page)).toBe(false)
        await page.screenshot({
          path: resolve(out!, `copy-history-summary-402.png`),
          fullPage: true,
        })
      }
    })
    /* eslint-enable playwright/no-conditional-in-test, playwright/no-conditional-expect */
  })
}

// Opt-in Amount input review (#265): Clock time rows with singular and plural units, then the
// Interval Amount sheet, on the seeded tablet's Change schedule.
test('capture schedule amount inputs', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_AMOUNT_CAPTURE !== '1', 'Set MEDDIES_AMOUNT_CAPTURE=1')
  test.setTimeout(120_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  await page.emulateMedia({ reducedMotion: captureCases.phone.reducedMotion })
  await page.goto(`/medications?schedule=${medicineId}`)
  await expect.poll(() => hydrated(page)).toBe(true)
  await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
  await page.getByRole('button', { name: 'Add another time' }).click()
  await pickTime(page, 'Time 2', '20:00')
  await page.getByLabel('Amount for time 2').fill('2')
  const [first, second] = await Promise.all(
    [1, 2].map((row) => page.getByLabel(`Amount for time ${row}`).boundingBox()),
  )
  expect(second?.width, 'singular and plural rows share one input width').toBe(first?.width)
  expect(await scrollsHorizontally(page)).toBe(false)
  await page.getByLabel('Amount for time 2').blur()
  await captureSettled(page, { path: resolve(out!, 'amount-clock-rows-402.png'), fullPage: true })

  await page.getByRole('button', { name: 'Every few hours' }).click()
  await page.getByRole('button', { name: /^Amount:/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Amount' })
  const amount = sheet.getByRole('textbox', { name: 'Amount' })
  await amount.fill('2')
  await amount.blur()
  await expect(sheet).toBeVisible()
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'amount-interval-sheet-402.png') })
})

// Opt-in dose drawer review (#599): an older dose from History, Log a dose, then a saved
// Unscheduled dose. Seeded on a Friday, viewed the following Monday at 10:00.
test('capture older and Unscheduled dose drawers', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_DOSE_CAPTURE !== '1', 'Set MEDDIES_DOSE_CAPTURE=1')
  test.setTimeout(120_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  await page.emulateMedia({ reducedMotion: captureCases.phone.reducedMotion })
  const id = '00000000-0000-4000-8000-0000000d0599'
  await app.api('POST', '/api/medicines', {
    id,
    label: 'Vitamin D',
    strength: null,
    unit: 'tablet',
  })
  await app.setScheduleTime(`${addDays(today, 3)}T10:00:00+03:00`)
  const dialog = drawer(page)
  const capture = async (name: string) => {
    await drawerAtRest(page)
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, `dose-${name}-402.png`) })
  }

  await page.goto(`/history?date=${today}`)
  await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
  await dialog.getByRole('button', { name: 'I took it', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Choose when you took it' })).toBeDisabled()
  await capture('older')
  await dialog.getByRole('button', { name: 'At 08:00' }).click()
  await expect(dialog.getByRole('button', { name: 'Save as taken' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: /^Taken at 08:00/ })).toBeFocused()
  await capture('older-chosen')

  await page.goto(`/medications?medicine=${id}`)
  await page.getByRole('button', { name: 'Log a dose', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Taken at Now · 10:00' })).toBeVisible()
  await capture('unscheduled')
  await dialog.getByRole('button', { name: 'Taken at Now · 10:00' }).click()
  await capture('unscheduled-times')
  await dialog.getByRole('button', { name: '30 min ago' }).click()
  await dialog.getByRole('button', { name: 'Save as taken' }).click()
  await expect(toastMessage(page, 'Vitamin D · Taken at 09:30, 1 tablet')).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: /^Review dose for Vitamin D/ }).click()
  await expect(dialog.getByRole('button', { name: 'Taken at 09:30 today' })).toBeVisible()
  await capture('unscheduled-change')
})

// Copy-only recovery review, opt-in rather than a new CI browser journey.
test('capture save recovery copy', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_SAVE_CAPTURE !== '1', 'Set MEDDIES_SAVE_CAPTURE=1')
  test.setTimeout(120_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  await page.emulateMedia({ reducedMotion: captureCases.phone.reducedMotion })
  await page.goto(`/medications?medicine=${medicineId}&record=fix`)
  await expect(page.getByRole('heading', { name: 'Edit details' })).toBeVisible()
  await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
  await page.context().setOffline(true)
  await expect(
    page.getByText('Keep Meddies open to retain these details. Reconnect to save.'),
  ).toBeVisible()
  await page
    .getByRole('alert')
    .filter({ hasText: /Reconnect to save/ })
    .scrollIntoViewIfNeeded()
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, {
    path: resolve(out!, `save-offline-402.png`),
  })
  await page.context().setOffline(false)
  await page.goto(`/medications?medicine=${medicineId}&record=fix`)
  await expect(page.getByRole('heading', { name: 'Edit details' })).toBeVisible()
  await page.route('**/api/medicines', async (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: '{"error":"conflict"}',
        })
      : route.fallback(),
  )
  await page.getByRole('button', { name: 'Save details' }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: /changed elsewhere|might not have saved/ }),
  ).toContainText('This medication changed elsewhere.')
  await page.getByRole('button', { name: 'Review saved medication' }).click({ trial: true })
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, {
    path: resolve(out!, `save-conflict-402.png`),
  })
  await page.unroute('**/api/medicines')

  await page.route('**/api/medicines', async (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: '{"error":"conflict"}',
        })
      : route.fallback(),
  )
  await page.goto('/medications?add')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Conflicting medicine')
  await page.getByRole('textbox', { name: /^Strength/ }).fill('5 mg')
  await page.getByRole('combobox', { name: 'Type' }).click()
  await page.getByRole('option', { name: 'Capsule' }).click()
  await page.getByRole('button', { name: 'Save medication' }).click()
  await expect(page.getByRole('alert')).toContainText('A different version of this medication')
  await expect(page.getByRole('link', { name: "See what's saved" })).toBeVisible()
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, {
    path: resolve(out!, 'add-conflict-402.png'),
  })
  await page.unroute('**/api/medicines')

  await page.goto('/')
  await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
  await page.getByRole('button', { name: 'I took it', exact: true }).click()
  await page.route('**/api/schedules', async (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
      : route.fallback(),
  )
  await page.getByRole('button', { name: 'Save as taken', exact: true }).click()
  await expect(
    page.getByRole('alert').filter({ hasText: /changed elsewhere|might not have saved/ }),
  ).toContainText("Check your connection, then retry. Retrying won't save it twice.")
  await page.getByRole('button', { name: 'Try saving as taken again' }).click({ trial: true })
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, {
    path: resolve(out!, `save-uncertain-402.png`),
  })
  await page.getByLabel(/^Amount/).fill('2')
  await expect(
    page.getByRole('alert').filter({ hasText: /changed elsewhere|might not have saved/ }),
  ).toContainText('Changing details starts a new save.')
  await page.getByRole('button', { name: 'Save as taken', exact: true }).click({ trial: true })
  await captureSettled(page, {
    path: resolve(out!, `save-changed-402.png`),
  })
  await page.unroute('**/api/schedules')
  await page.goto('/')
  await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
  await page.getByRole('button', { name: 'I skipped it', exact: true }).click()
  await page.context().setOffline(true)
  await expect(page.getByText("You're offline. Reconnect to save.")).toBeVisible()
  await page
    .getByRole('alert')
    .filter({ hasText: /Reconnect to save/ })
    .scrollIntoViewIfNeeded()
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, `save-skipped-402.png`) })
  await page.context().setOffline(false)

  async function captureDoseReceipt({
    name,
    path,
    open,
    save,
    receipt,
    motion = captureCases.phone.reducedMotion,
  }: {
    name: string
    path: string
    open: () => Promise<void>
    save: string
    receipt: string
    motion?: 'reduce' | 'no-preference'
  }) {
    await page.goto(path)
    await open()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Capture Fixture Medicine' })).toBeVisible()
    await expect(dialog.getByLabel(/^Amount/)).toBeVisible()
    // Real motion, asserted before captureSettled finishes anything: the drawer opens to the
    // viewport bottom, and a short swipe springs back there keeping the draft.
    const popup = drawer(page)
    const viewportBottom = page.viewportSize()!.height
    const popupBottom = () => drawerBottom(page)
    await expect(popup).not.toHaveAttribute('data-starting-style')
    await expect.poll(popupBottom, { message: 'drawer opens fully' }).toBe(viewportBottom)
    const amount = await dialog.getByLabel(/^Amount/).inputValue()
    await dragHandle(page, 24)
    await expect(popup).toBeVisible()
    await expect(popup).not.toHaveAttribute('data-swiping')
    await expect(popup).not.toHaveAttribute('data-ending-style')
    await expect.poll(popupBottom, { message: 'short swipe springs back' }).toBe(viewportBottom)
    await expect(dialog.getByLabel(/^Amount/)).toHaveValue(amount)
    await dialog.getByRole('button', { name: save }).scrollIntoViewIfNeeded()
    await expect(dialog.getByRole('button', { name: save })).toBeVisible()
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, `receipt-${name}-form-402.png`) })
    await page.emulateMedia({ reducedMotion: motion })
    await dialog.getByRole('button', { name: save }).click()
    await expect(drawer(page)).toHaveCount(0)
    await expect(toastMessage(page, receipt)).toBeVisible()
    // The Toast entry slides and fades, or only fades under reduced motion (#376).
    const transition = await toastTransitionProperties(toastMessage(page, receipt))
    expect(transition).toContain('opacity')
    expect(transition.includes('transform')).toBe(motion === 'no-preference')
    await expect(page.getByRole('region', { name: 'Notifications' })).toHaveAttribute(
      'aria-live',
      'polite',
    )
    await expect(toastMessage(page, receipt)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Notifications' })).toHaveAttribute(
      'aria-live',
      'polite',
    )
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, `receipt-${name}-402.png`) })
    await page.emulateMedia({ reducedMotion: captureCases.phone.reducedMotion })
  }

  await captureDoseReceipt({
    name: 'scheduled',
    path: '/',
    open: async () => {
      await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
      await page.getByRole('button', { name: 'I took it', exact: true }).click()
    },
    save: 'Save as taken',
    receipt: 'Capture Fixture Medicine 08:00 · Taken at 09:00, 1 tablet',
  })
  await captureDoseReceipt({
    name: 'unscheduled',
    path: `/medications?medicine=${medicineId}`,
    open: async () => {
      await page.getByRole('button', { name: 'Log a dose', exact: true }).click()
    },
    save: 'Save as taken',
    receipt: 'Capture Fixture Medicine · Taken at 09:00, 1 tablet',
    motion: 'reduce',
  })
})

// Opt-in read-recovery review, using the existing seeded screen-capture infrastructure.
test('capture read recovery copy', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_READ_CAPTURE !== '1', 'Set MEDDIES_READ_CAPTURE=1')
  test.setTimeout(180_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  const reads = [
    { method: 'POST', path: '/medicines', operation: 'list' },
    { method: 'POST', path: '/schedules', operation: 'listOutcomes' },
  ]
  const results: unknown[] = []
  async function capture(name: string) {
    await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    for (const action of await page.getByRole('button', { name: 'Try again', exact: true }).all()) {
      await action.scrollIntoViewIfNeeded()
      await expect(action).toBeVisible()
      await action.focus()
      await expect(action).toBeFocused()
    }
    await page.screenshot({
      path: resolve(out!, `read-${name}-402.png`),
      fullPage: true,
    })
    results.push({
      name,
      viewport: '402x874',
      outline: await page.getByRole('main').ariaSnapshot(),
    })
  }
  for (const read of reads) app.worker.fail(read, 503)
  await page.goto('/')
  await expect(page.getByText('Couldn’t load Today. Check your connection.')).toBeVisible()
  await capture('today-unavailable')
  app.worker.clear()
  await page
    .getByRole('alert')
    .filter({ hasText: 'Couldn’t load medications.' })
    .getByRole('button')
    .press('Enter')
  await page
    .getByRole('alert')
    .filter({ hasText: 'Couldn’t load Today.' })
    .getByRole('button')
    .press('Enter')
  await expect(page.getByText('Capture Fixture Medicine').first()).toBeVisible()
  for (const read of reads) app.worker.fail(read, 503)
  await focusWindow(page)
  await expect(
    page.getByText('Couldn’t update Today. Showing previously loaded details.'),
  ).toBeVisible()
  await capture('today-cached')
  app.worker.clear()
  await page.goto('/medications')
  await expect(page.getByText('Capture Fixture Medicine')).toBeVisible()
  for (const read of reads) app.worker.fail(read, 503)
  await page.clock.install()
  await page.clock.fastForward('00:31')
  await focusWindow(page)
  await expect(
    page.getByText(/Couldn’t update medications. Showing details loaded at/),
  ).toBeVisible()
  await capture('medications-cached')
  await page.getByRole('link', { name: /Capture Fixture Medicine/ }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Capture Fixture Medicine' })).toBeVisible()
  await capture('detail-cached')
  await page.goto(`/medications?medicine=${medicineId}`)
  await expect(page.getByText('Couldn’t load medication.')).toBeVisible()
  await capture('detail-unavailable')
  app.worker.clear()
  await page.route('**/api/schedules', (route) => route.fulfill({ status: 503, body: '{}' }))
  // A failed server schedule read is separate from medication absence.
  app.worker.fail(reads[1], 503)
  await page.goto(`/medications?medicine=${medicineId}`)
  await expect(
    page.getByText("Capture Fixture Medicine's schedule couldn't be checked.", { exact: false }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Set schedule', exact: true })).toHaveCount(0)
  await capture('schedule-unknown')
  await page.goto('/history?date=2035-06-14')
  await expect(page.getByText('Couldn’t load History for Thu 14 Jun.')).toBeVisible()
  await capture('history-unavailable')
  app.worker.clear()
  await page.goto('/missing-copy-review')
  await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(1)
  await expect(page.getByRole('heading')).toHaveCount(1)
  const openToday = page.getByRole('link', { name: 'Open Today' })
  await capture('404')
  await openToday.scrollIntoViewIfNeeded()
  await openToday.focus()
  await expect(openToday).toBeFocused()
  await openToday.press('Enter')
  await expect(page).toHaveURL(app.origin + '/')
  await writeFile(resolve(out!, 'read-review.json'), JSON.stringify(results, null, 2))
})

// Opt-in #329 deletion evidence, including real pointer dismissal and keyboard focus.
test(
  'capture medication deletion confirmation and result',
  { tag: '@visual' },
  async ({ page, app }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
    test.skip(!out || process.env.MEDDIES_DELETE_CAPTURE !== '1', 'Set MEDDIES_DELETE_CAPTURE=1')
    await mkdir(resolve(out!), { recursive: true })
    await page.setViewportSize(captureCases.phone.viewport)
    const id = '00000000-0000-4000-8000-0000000d0329'
    await app.api('POST', '/api/medicines', {
      id,
      label: 'Vitamin D',
      strength: '',
      unit: 'tablet',
    })
    await page.goto(`/medications?medicine=${id}&manage`)
    const action = page.getByRole('button', { name: 'Delete medication' })
    const confirmation = page.getByRole('dialog', { name: 'Delete Vitamin D?' })
    await openConfirmationWithMotion(page, action)
    await expect(page.getByRole('heading', { name: 'Delete Vitamin D?' })).toBeFocused()
    await dragHandle(page, 260)
    await expect(confirmation).toBeHidden()
    await expect(action).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirmation).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(action).toBeFocused()
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    await page.screenshot({
      path: resolve(out!, 'delete-confirmation-402.png'),
      fullPage: true,
      animations: 'disabled',
    })
    const deletion = { method: 'POST', path: '/medicines', operation: 'delete' }
    app.worker.hold(deletion)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Deleting...' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await dragHandle(page, 260)
    await expect(confirmation).toBeVisible()
    app.worker.release(deletion)
    await expect(page).toHaveURL(`${app.origin}/medications`)
    await expect(toastMessage(page, 'Vitamin D deleted')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Medications', exact: true })).toBeFocused()
    await expect(page.getByRole('link', { name: 'View details for Vitamin D' })).toHaveCount(0)
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    await page.screenshot({ path: resolve(out!, 'delete-result-402.png'), fullPage: true })
  },
)

// Opt-in #377 evidence: at 320px a long label's confirmation Toast wraps and keeps its
// 44px Dismiss, with no horizontal overflow.
test(
  'capture a long label confirmation Toast at 320px',
  { tag: '@visual' },
  async ({ page, app }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
    test.skip(!out || process.env.MEDDIES_TOAST_CAPTURE !== '1', 'Set MEDDIES_TOAST_CAPTURE=1')
    await mkdir(resolve(out!), { recursive: true })
    await page.setViewportSize({ width: 320, height: 693 })
    const id = '00000000-0000-4000-8000-0000000d0377'
    const label = 'Amoxicillin with clavulanic acid oral suspension'
    await app.api('POST', '/api/medicines', { id, label, strength: '', unit: 'tablet' })
    await page.goto(`/medications?medicine=${id}&manage`)
    await page.getByRole('button', { name: 'Delete medication' }).click()
    await page
      .getByRole('dialog', { name: `Delete ${label}?` })
      .getByRole('button', { name: 'Delete medication' })
      .click()
    await expect(page).toHaveURL(`${app.origin}/medications`)
    const title = toastMessage(page, `${label} deleted`)
    await expect(title).toBeVisible()
    // Base UI shows Dismiss once pointer or focus expands the stack.
    await title.hover()
    const dismiss = page
      .getByRole('region', { name: 'Notifications' })
      .getByRole('button', { name: 'Dismiss' })
    await expect(dismiss).toBeVisible()
    const target = (await dismiss.boundingBox())!
    expect([target.width, target.height]).toEqual([44, 44])
    // The label wraps: one line of the title is about 20px tall.
    expect((await title.boundingBox())!.height).toBeGreaterThan(30)
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, 'toast-long-label-320.png') })
  },
)

// Opt-in #378 evidence: two confirmations collapse with the older peeking behind, scaled
// (371·A8), and hovering fans them out, each with its own Dismiss (371·A9).
test('capture two stacked confirmation Toasts', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_TOAST_CAPTURE !== '1', 'Set MEDDIES_TOAST_CAPTURE=1')
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize({ width: 402, height: 874 })
  const medicines = [
    { id: '00000000-0000-4000-8000-0000000d0378', label: 'Vitamin D' },
    { id: '00000000-0000-4000-8000-0000000e0378', label: 'Magnesium' },
  ]
  for (const { id, label } of medicines) {
    await app.api('POST', '/api/medicines', { id, label, strength: '', unit: 'tablet' })
  }
  const remove = async ({ id, label }: (typeof medicines)[number]) => {
    // By id: the closing confirmation drawer still holds its own Delete medication. Enter, as
    // the first Toast covers the button.
    await page.locator(`#delete-medicine-${id}`).press('Enter')
    await page
      .getByRole('dialog', { name: `Delete ${label}?` })
      .getByRole('button', { name: 'Delete medication' })
      .click()
    await expect(toastMessage(page, `${label} deleted`)).toBeVisible()
  }
  await page.goto(`/medications?medicine=${medicines[0]!.id}`)
  await remove(medicines[0]!)
  // In-app navigation keeps the first Toast; a page load would drop it.
  await page.getByRole('link', { name: /Magnesium/ }).click()
  await remove(medicines[1]!)
  const region = page.getByRole('region', { name: 'Notifications' })
  await captureSettled(page, { path: resolve(out!, 'toast-stack-collapsed-402.png') })
  await toastMessage(page, 'Magnesium deleted').hover()
  await expect(region.getByRole('button', { name: 'Dismiss' })).toHaveCount(2)
  await captureSettled(page, { path: resolve(out!, 'toast-stack-expanded-402.png') })
})

// Opt-in #327 archive evidence, including real pointer dismissal and keyboard focus.
test(
  'capture medication archive confirmation and result',
  { tag: '@visual' },
  async ({ page, app }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
    test.skip(!out || process.env.MEDDIES_ARCHIVE_CAPTURE !== '1', 'Set MEDDIES_ARCHIVE_CAPTURE=1')
    await mkdir(resolve(out!), { recursive: true })
    await page.setViewportSize(captureCases.phone.viewport)
    const id = '00000000-0000-4000-8000-0000000a0327'
    await app.api('POST', '/api/medicines', {
      id,
      label: 'Magnesium',
      strength: '400 mg',
      unit: 'tablet',
    })
    await app.api('POST', '/api/schedules', {
      id: '00000000-0000-4000-8000-0000000b0327',
      medicineId: id,
      startDate: today,
      times: [{ time: '20:00', quantity: 1 }],
    })
    await page.goto(`/medications?medicine=${id}&manage`)
    const action = page.getByRole('button', { name: 'Archive medication' })
    const confirmation = page.getByRole('dialog', { name: 'Archive Magnesium?' })
    await openConfirmationWithMotion(page, action)
    await expect(page.getByRole('heading', { name: 'Archive Magnesium?' })).toBeFocused()
    await dragHandle(page, 260)
    await expect(confirmation).toBeHidden()
    await expect(action).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirmation).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Tab')
    const submit = confirmation.getByRole('button', { name: 'Archive medication' })
    await expect(submit).toBeFocused()
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    await page.screenshot({
      path: resolve(out!, 'archive-confirmation-402.png'),
      fullPage: true,
      animations: 'disabled',
    })
    const archive = { method: 'POST', path: '/medicines', operation: 'archive' }
    app.worker.hold(archive)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Archiving...' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await dragHandle(page, 260)
    await expect(confirmation).toBeVisible()
    app.worker.release(archive)
    await expect(confirmation).toBeHidden()
    // Archive is on Manage (#405); the confirmed record turns this same page Archived.
    await expect(page).toHaveURL(`${app.origin}/medications?medicine=${id}&manage`)
    await expect(page.getByText('Kept in History')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Magnesium', exact: true })).toBeFocused()
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    await page.screenshot({ path: resolve(out!, 'archive-result-402.png'), fullPage: true })
  },
)

// Opt-in #328 restore evidence (292·S8, 292·S9), including real pointer dismissal and keyboard focus.
test(
  'capture medication restore confirmation and result',
  { tag: '@visual' },
  async ({ page, app }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
    test.skip(!out || process.env.MEDDIES_RESTORE_CAPTURE !== '1', 'Set MEDDIES_RESTORE_CAPTURE=1')
    await mkdir(resolve(out!), { recursive: true })
    await page.setViewportSize(captureCases.phone.viewport)
    const id = '00000000-0000-4000-8000-0000000a0328'
    await app.api('POST', '/api/medicines', {
      id,
      label: 'Magnesium',
      strength: '400 mg',
      unit: 'tablet',
    })
    await app.api('POST', '/api/schedules', {
      id: '00000000-0000-4000-8000-0000000b0328',
      medicineId: id,
      startDate: today,
      times: [{ time: '20:00', quantity: 1 }],
    })
    await page.goto('/medications')
    expect(await archiveMedicine(page, id)).toMatch(/^200 /)
    await page.goto(`/medications?medicine=${id}`)
    const action = page.getByRole('button', { name: 'Restore medication' })
    const confirmation = page.getByRole('dialog', { name: 'Restore Magnesium?' })
    await openConfirmationWithMotion(page, action)
    await expect(page.getByRole('heading', { name: 'Restore Magnesium?' })).toBeFocused()
    await dragHandle(page, 260)
    await expect(confirmation).toBeHidden()
    await expect(action).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirmation).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Close' })).toBeFocused()
    await page.keyboard.press('Tab')
    const submit = confirmation.getByRole('button', { name: 'Restore medication' })
    await expect(submit).toBeFocused()
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    await page.screenshot({
      path: resolve(out!, 'restore-confirmation-402.png'),
      fullPage: true,
      animations: 'disabled',
    })
    const restore = { method: 'POST', path: '/medicines', operation: 'restore' }
    app.worker.hold(restore)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Restoring...' })).toBeDisabled()
    await page.keyboard.press('Escape')
    await dragHandle(page, 260)
    await expect(confirmation).toBeVisible()
    app.worker.release(restore)
    await expect(confirmation).toBeHidden()
    await expect(page).toHaveURL(`${app.origin}/medications?medicine=${id}`)
    await expect(page.getByText('Magnesium restored', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Magnesium', exact: true })).toBeFocused()
    // Keyboard order on the restored detail: Log a dose leads, Set schedule follows.
    const logDose = page.getByRole('button', { name: 'Log a dose' })
    await logDose.focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Set schedule' })).toBeFocused()
    await page.getByRole('heading', { name: 'Magnesium', exact: true }).focus()
    await expect.poll(() => scrollsHorizontally(page)).toBe(false)
    await page.screenshot({ path: resolve(out!, 'restore-result-402.png'), fullPage: true })
  },
)

// Opt-in #402 visual evidence, never a CI journey.
test('capture Add medicine row focus', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(
    process.env.MEDDIES_FOCUS_CAPTURE !== '1' || !out,
    'Set MEDDIES_FOCUS_CAPTURE and MEDDIES_VISUAL_OUT',
  )
  test.setTimeout(120_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.goto('/medications?add')
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  const strength = page.getByRole('textbox', { name: 'Strength', exact: true })
  const stock = page.getByRole('textbox', { name: 'Stock', exact: true })
  await expect(name).toBeVisible()
  await expect(loadingStatus(page)).toHaveCount(0)
  await page.addStyleTag({ content: 'nextjs-portal { display: none; }' })
  await page.getByRole('combobox', { name: 'Type', exact: true }).click()
  await page.getByRole('option', { name: 'Tablet', exact: true }).click()
  const captureRows = async (state: string) => {
    for (const [label, control] of [
      ['name', name],
      ['strength', strength],
      ['stock', stock],
    ] as const) {
      await control.press('Tab')
      await page.keyboard.press('Shift+Tab')
      await expect(control).toBeFocused()
      await captureSettled(page, { path: resolve(out!, `add-focus-${state}-${label}-402.png`) })
      expect(await scrollsHorizontally(page)).toBe(false)
    }
  }
  await captureRows('help')
  await strength.fill('x'.repeat(121))
  await stock.fill('-1')
  await page.getByRole('button', { name: 'Save medication', exact: true }).click()
  await expect(name).toBeFocused()
  await expect(page.getByText('Enter the medication name.', { exact: true })).toBeVisible()
  await expect(page.getByText('Use 120 characters or fewer.', { exact: true })).toBeVisible()
  await expect(stock).toHaveAttribute('aria-invalid', 'true')
  await captureRows('error')
})

// Opt-in #409 evidence: the Stock row with a count, the stock Drawer it opens, its Stop tracking
// confirm, and focus back on the row reading "Not tracking" after the confirmed stop.
test('capture the Stock row and stock Drawer', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_STOCK_CAPTURE !== '1', 'Set MEDDIES_STOCK_CAPTURE=1')
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  const id = '00000000-0000-4000-8000-0000000d0409'
  await app.api('POST', '/api/medicines', {
    id,
    label: 'Amoxicillin',
    strength: '250 mg/5 ml',
    unit: 'liquid',
    startingCount: 120,
  })
  await page.goto(`/medications?medicine=${id}`)
  const row = page.getByRole('button', { name: 'Stock' })
  await expect(row).toHaveAccessibleDescription('120 ml left')
  await expect.poll(() => scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'stock-row-402.png') })

  await row.click()
  const options = page.getByRole('dialog', { name: 'Amoxicillin stock', exact: true })
  await expect(options).toHaveAccessibleDescription('120 ml left')
  await captureSettled(page, { path: resolve(out!, 'stock-drawer-402.png') })

  await options.getByRole('button', { name: 'Add a refill' }).focus()
  await page.keyboard.press('Enter')
  const refill = page.getByRole('dialog', { name: 'Add Amoxicillin refill' })
  await expect(refill.getByRole('heading')).toBeFocused()
  const amount = refill.getByRole('textbox', { name: 'Refill amount' })
  await expect(amount).toHaveValue('')
  await captureSettled(page, { path: resolve(out!, 'stock-refill-402.png') })
  await refill.getByRole('button', { name: 'Add refill', exact: true }).click()
  await expect(amount).toBeFocused()
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  await captureSettled(page, { path: resolve(out!, 'stock-refill-invalid-402.png') })
  await amount.fill('100')
  await page.route('**/api/medicines', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    return route.fulfill({ status: 503, json: {} })
  })
  await refill.getByRole('button', { name: 'Add refill', exact: true }).click()
  await expect(refill.getByText('That might not have saved.')).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'stock-refill-recovery-402.png') })
  await page.unroute('**/api/medicines')
  const refillCommand = { method: 'POST', path: '/medicines', operation: 'stockRefill' }
  app.worker.hold(refillCommand)
  await refill.getByRole('button', { name: 'Try adding refill again' }).click()
  await expect(refill.getByRole('button', { name: 'Adding refill...' })).toBeDisabled()
  await expect(amount).toBeDisabled()
  await captureSettled(page, { path: resolve(out!, 'stock-refill-saving-402.png') })
  app.worker.release(refillCommand)
  await expect(refill).toBeHidden()
  await expect(row).toHaveAccessibleDescription('220 ml left')
  await expect(row).toBeFocused()
  await expect.poll(() => scrollsHorizontally(page)).toBe(false)
  await row.click()

  await options.getByRole('button', { name: 'Stop tracking' }).click()
  const confirm = page.getByRole('dialog', { name: 'Stop tracking Amoxicillin stock?' })
  await expect(
    page.getByRole('heading', { name: 'Stop tracking Amoxicillin stock?' }),
  ).toBeFocused()
  await expect(options).toBeHidden()
  await captureSettled(page, { path: resolve(out!, 'stock-stop-confirm-402.png') })

  await confirm.getByRole('button', { name: 'Stop tracking' }).click()
  await expect(confirm).toBeHidden()
  await expect(row).toHaveAccessibleDescription('Not tracking')
  await expect(row).toBeFocused()
  await captureSettled(page, { path: resolve(out!, 'stock-stopped-402.png') })

  await row.click()
  await expect(page.getByRole('dialog', { name: 'Track Amoxicillin stock' })).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'stock-start-shell-402.png') })

  const tabletId = '00000000-0000-4000-8000-0000000d0413'
  await app.api('POST', '/api/medicines', {
    id: tabletId,
    label: 'Magnesium',
    strength: '400 mg',
    unit: 'tablet',
    startingCount: 0,
  })
  await page.goto(`/medications?medicine=${tabletId}`)
  await page.getByRole('button', { name: 'Log a dose', exact: true }).click()
  await page.getByRole('button', { name: 'Save as taken', exact: true }).click()
  await expect(row).toHaveAccessibleDescription(/More was taken than counted.*0 tablets left/)
  await expect.poll(() => scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'stock-past-count-402.png') })

  await row.focus()
  await page.keyboard.press('Enter')
  const tabletOptions = page.getByRole('dialog', { name: 'Magnesium stock', exact: true })
  await tabletOptions.getByRole('button', { name: 'Change the count' }).focus()
  await page.keyboard.press('Enter')
  const correction = page.getByRole('dialog', { name: 'Change Magnesium count' })
  await expect(correction.getByRole('heading')).toBeFocused()
  const currentCount = correction.getByRole('textbox', { name: 'Current count' })
  await expect(currentCount).toHaveValue('')
  await captureSettled(page, { path: resolve(out!, 'stock-correction-402.png') })

  const submit = correction.getByRole('button', { name: 'Save count' })
  await submit.click()
  await expect(correction.getByText('Enter a count.')).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'stock-correction-invalid-402.png') })
  await currentCount.fill('10')
  await page.route('**/api/medicines', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    return route.fulfill({ status: 503, json: {} })
  })
  await submit.click()
  await expect(correction.getByText('That might not have saved.')).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'stock-correction-recovery-402.png') })
  await page.unroute('**/api/medicines')

  const command = { method: 'POST', path: '/medicines', operation: 'stockCorrection' }
  app.worker.hold(command)
  await correction.getByRole('button', { name: 'Try saving count again' }).click()
  await expect(correction.getByRole('button', { name: 'Saving count...' })).toBeDisabled()
  await captureSettled(page, { path: resolve(out!, 'stock-correction-saving-402.png') })
  app.worker.release(command)
  await expect(correction).toBeHidden()
  await expect(row).toHaveAccessibleDescription('10 tablets left')
  await expect(row).toBeFocused()
})

// Opt-in #420 evidence, reusing the stock fixtures and production drawer at 402x874.
test('capture low-stock alert states', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(
    !out || process.env.MEDDIES_LOW_STOCK_CAPTURE !== '1',
    'Set MEDDIES_LOW_STOCK_CAPTURE=1',
  )
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  const id = '00000000-0000-4000-8000-0000000d0420'
  await app.api('POST', '/api/medicines', {
    id,
    label: 'Magnesium',
    strength: '400 mg',
    unit: 'tablet',
    startingCount: 4,
  })
  await page.goto(`/medications?medicine=${id}`)
  const row = page.getByRole('button', { name: 'Stock' })
  await row.click()
  const options = page.getByRole('dialog', { name: 'Magnesium stock', exact: true })
  const alertRow = options.getByRole('button', { name: 'Low-stock alert' })
  await expect(alertRow).toHaveAccessibleDescription('Off')
  await captureSettled(page, { path: resolve(out!, 'low-stock-options-off-402.png') })
  await alertRow.focus()
  await page.keyboard.press('Enter')
  const alert = page.getByRole('dialog', { name: 'Magnesium low-stock alert' })
  await expect(alert.getByRole('heading')).toBeFocused()
  const amount = alert.getByRole('textbox', { name: 'Alert below' })
  await expect(amount).toHaveValue('')
  await expect(alert.getByRole('button', { name: 'Turn off alert' })).toHaveCount(0)
  await captureSettled(page, { path: resolve(out!, 'low-stock-empty-402.png') })
  await alert.getByRole('button', { name: 'Save alert', exact: true }).click()
  await expect(amount).toBeFocused()
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  await captureSettled(page, { path: resolve(out!, 'low-stock-invalid-402.png') })
  await amount.fill('5')
  await page.route('**/api/medicines', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    return route.fulfill({ status: 503, json: {} })
  })
  await alert.getByRole('button', { name: 'Save alert', exact: true }).click()
  await expect(alert.getByText('That might not have saved.')).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'low-stock-recovery-402.png') })
  await page.unroute('**/api/medicines')
  const command = { method: 'POST', path: '/medicines', operation: 'stockThreshold' }
  app.worker.hold(command)
  await alert.getByRole('button', { name: 'Try saving alert again' }).click()
  await expect(alert.getByRole('button', { name: 'Saving alert...' })).toBeDisabled()
  await expect(amount).toBeDisabled()
  await captureSettled(page, { path: resolve(out!, 'low-stock-saving-402.png') })
  app.worker.release(command)
  await expect(alert).toBeHidden()
  await expect(row).toBeFocused()
  await expect(row).toContainText('Running low: fewer than 5 tablets left.')
  await captureSettled(page, { path: resolve(out!, 'low-stock-detail-402.png') })
  await row.click()
  await expect(alertRow).toHaveAccessibleDescription('Below 5 tablets')
  await captureSettled(page, { path: resolve(out!, 'low-stock-options-set-402.png') })
  await alertRow.click()
  await expect(amount).toHaveValue('5')
  await captureSettled(page, { path: resolve(out!, 'low-stock-set-402.png') })
  await page.keyboard.press('Escape')
  await expect(alert).toBeHidden()
  await expect(row).toBeFocused()
  await page.getByRole('link', { name: 'Medications', exact: true }).first().click()
  await expect(page.getByText('Running low: fewer than 5 tablets left.')).toBeVisible()
  await expect.poll(() => scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'low-stock-list-402.png') })
})
