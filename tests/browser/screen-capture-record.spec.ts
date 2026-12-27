import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { scrollsHorizontally, stylesheetsLoaded } from './actions'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { medicineId, out, screenJourney } from './screen-capture'

// Opt-in medication record evidence: Edit details, Type change, Strength and recovery.
test.use({ journey: screenJourney })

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
    await expect(page.getByText('Current schedule at 08:00')).toBeVisible()
    await captureCorrection('type-current-schedule-repair')
    await amount.fill('1')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(page.getByText('Earlier schedule at 08:00')).toBeVisible()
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
    await expect(page.getByText('24 doses, 2 schedules')).toBeVisible()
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
