import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { hydrated, scrollsHorizontally, stylesheetsLoaded } from './actions'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { initialScheduleTime, medicineId, out, today } from './screen-capture'
import { addDays, insertScheduledMedicine } from './seed'

// Opt-in #593 evidence, using the production dose drawer at normal text and 402x874.
test.use({
  journey: {
    auth: true,
    storage: true,
    initialScheduleTime,
    seed: ({ db, ownerId }) =>
      insertScheduledMedicine(db, ownerId, {
        label: 'Omega 3',
        startDate: addDays(today, -1),
        times: ['08:00', '08:55', '14:00', '20:00'].map((time) => ({ time, quantity: 1 })),
        medicineId,
      }).then(() => undefined),
  },
})

test('capture Log a dose choice and its Taken form', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_LOG_DOSE_CAPTURE !== '1', 'Set MEDDIES_LOG_DOSE_CAPTURE=1')
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  await page.goto(`/medications?medicine=${medicineId}`)
  await stylesheetsLoaded(page)
  await hydrated(page)
  const log = page.getByRole('button', { name: 'Log a dose', exact: true })
  await log.focus()
  await page.keyboard.press('Enter')
  const drawer = page.getByRole('dialog', { name: 'Omega 3', exact: true })
  await expect(drawer.getByRole('heading', { name: 'Omega 3', exact: true })).toBeFocused()
  await expect(drawer.getByRole('group', { name: 'Which dose did you take?' })).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'The 20:00 dose' })).toHaveCount(0)
  await expect(drawer.getByRole('button', { name: 'Choose a dose' })).toBeDisabled()
  await expect.poll(() => scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'log-dose-choice-402.png') })

  await drawer.getByRole('button', { name: 'The 08:00 dose' }).focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(drawer.getByRole('button', { name: 'The 14:00 dose' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(drawer.getByRole('heading', { name: 'Omega 3', exact: true })).toBeFocused()
  await expect(drawer.getByRole('button', { name: /skip/i })).toHaveCount(0)
  await expect(drawer.getByRole('button', { name: 'Save as taken', exact: true })).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'log-dose-taken-402.png') })
  const save = { method: 'POST', path: '/schedules', operation: 'recordTaken' }
  app.worker.hold(save)
  await drawer.getByRole('button', { name: 'Save as taken', exact: true }).click()
  await expect(drawer.getByRole('button', { name: 'Saving...' })).toBeDisabled()
  await captureSettled(page, { path: resolve(out!, 'log-dose-saving-402.png') })
  app.worker.release(save)
  await expect(drawer).toBeHidden()
  await expect(log).toBeFocused()

  await log.click()
  await drawer.getByRole('button', { name: 'Not on a schedule', exact: true }).click()
  await expect(drawer.getByRole('heading', { name: 'Omega 3', exact: true })).toBeFocused()
  await captureSettled(page, { path: resolve(out!, 'log-dose-unscheduled-402.png') })
  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(log).toBeFocused()
})
