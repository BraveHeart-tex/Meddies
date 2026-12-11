import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { threeDue } from '../helpers/group-dose-fixture'
import { hydrated, scrollsHorizontally, stylesheetsLoaded } from './actions'
import { captureCases } from './capture'
import { drawerAtRest } from './drawers'
import { expect, test } from './fixtures'
import { drawer, toastMessage } from './locators'
import { out } from './screen-capture'
import { captureSettled } from './settled-capture'

const now = '2026-11-09T10:00:00+03:00'
const cetirizine = threeDue.fixtures.medicines.find(({ label }) => label === 'Cetirizine')!
const conflictDose = threeDue.group.find(({ medicineId }) => medicineId === cetirizine.id)!

test.use({
  journey: {
    auth: true,
    storage: true,
    initialScheduleTime: now,
    seed: async ({ db, ownerId }) => {
      for (const dose of threeDue.group) {
        const medicine = threeDue.fixtures.medicines.find(({ id }) => id === dose.medicineId)!
        await db
          .prepare(
            'INSERT INTO user_medications(owner_id,id,label,strength,unit) VALUES(?,?,?,?,?)',
          )
          .bind(ownerId, medicine.id, medicine.label, medicine.strength, medicine.unit)
          .run()
        await db
          .prepare(
            'INSERT INTO daily_schedules(owner_id,id,medicine_id,start_date,times,confirmed_at) VALUES(?,?,?,?,?,?)',
          )
          .bind(
            ownerId,
            dose.scheduleId,
            medicine.id,
            '2026-11-09',
            JSON.stringify([{ time: '09:55', quantity: dose.quantity }]),
            '2026-11-09T00:00:00.000Z',
          )
          .run()
      }
    },
  },
})

// One opt-in visual case, with failures injected at HTTP. It adds no CI browser journey.
test('capture group dose form and recovery', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_GROUP_CAPTURE !== '1', 'Set MEDDIES_GROUP_CAPTURE=1')
  test.setTimeout(180_000)
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  // The group form's place while its chunk is held, then the form in it, unshifted (#762).
  let releaseForm = () => {}
  const formHeld = new Promise<void>((resolve) => (releaseForm = resolve))
  const chunks = /\/_next\/static\/chunks\/.*\.js/
  await page.route(chunks, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (body.includes('Dose save results')) await formHeld
    await route.fulfill({ response, body })
  })
  await page.goto('/')
  await expect.poll(() => hydrated(page)).toBe(true)
  await expect.poll(() => stylesheetsLoaded(page)).toBe(true)
  await expect(page.getByRole('button', { name: 'I took all 3' })).toBeVisible()
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'group-a1-402.png') })
  await page.getByRole('button', { name: 'I took all 3' }).click()
  await expect(drawer(page).getByRole('button', { name: 'Save all 3 as taken' })).toBeDisabled()
  // eslint-disable-next-line playwright/no-raw-locators -- measure the role-less rows card
  const card = drawer(page).locator('[data-slot="card"]')
  // eslint-disable-next-line playwright/no-raw-locators -- measure the role-less pinned footer
  const footer = drawer(page).locator('[data-slot="drawer-footer"]')
  await drawerAtRest(page)
  const placeholder = { card: await card.boundingBox(), footer: await footer.boundingBox() }
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'group-loading-402.png') })
  releaseForm()
  await expect(drawer(page).getByRole('button', { name: 'Save all 3 as taken' })).toBeEnabled()
  await expect(drawer(page).getByRole('button', { name: /^Taken at/ })).toBeFocused()
  expect({ card: await card.boundingBox(), footer: await footer.boundingBox() }).toEqual(
    placeholder,
  )
  await page.unroute(chunks)
  await captureSettled(page, { path: resolve(out!, 'group-a2-402.png') })
  await drawer(page)
    .getByRole('button', { name: /^Cetirizine/ })
    .click()
  await captureSettled(page, { path: resolve(out!, 'group-a3-402.png') })
  const amount = drawer(page).getByRole('textbox', { name: 'Amount of Cetirizine' })
  await amount.fill('0')
  await drawer(page).getByRole('button', { name: 'Save all 3 as taken' }).click()
  await expect(amount).toBeFocused()
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  await captureSettled(page, { path: resolve(out!, 'group-validation-402.png') })
  await amount.fill('1')
  await drawer(page)
    .getByRole('button', { name: /^Cetirizine/ })
    .click()
  await page.context().setOffline(true)
  await expect(drawer(page).getByRole('button', { name: 'Connect to save' })).toBeDisabled()
  await captureSettled(page, { path: resolve(out!, 'group-offline-402.png') })
  await page.context().setOffline(false)
  await drawer(page).getByRole('button', { name: 'I skipped all 3 instead' }).click()
  await expect(drawer(page).getByText('Skip all 3?')).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'group-skip-402.png') })
  await drawer(page).getByRole('button', { name: 'I took all 3 instead' }).click()

  await drawer(page).getByRole('button', { name: 'Close dose details' }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'I took all 3' }).click()
  await expect(drawer(page).getByRole('button', { name: /^Taken at/ })).toBeFocused()
  await drawer(page)
    .getByRole('button', { name: /^Cetirizine/ })
    .click()
  await expect(drawer(page).getByRole('textbox', { name: 'Amount of Cetirizine' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toBeHidden()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: 'I took all 3' }).click()

  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/schedules', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback()
    await gate
    if (route.request().postDataJSON().scheduleId === conflictDose.scheduleId)
      return route.abort('failed')
    return route.fallback()
  })
  await drawer(page).getByRole('button', { name: 'Save all 3 as taken' }).click()
  await expect(drawer(page).getByRole('button', { name: 'Saving...' })).toBeDisabled()
  await expect(drawer(page).getByRole('button', { name: 'Close dose details' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toBeVisible()
  await captureSettled(page, { path: resolve(out!, 'group-saving-402.png') })
  release()
  await expect(
    drawer(page).getByRole('button', { name: 'Try saving Cetirizine again' }),
  ).toBeVisible()
  await expect(toastMessage(page, '2 doses 09:55 · Taken at 10:00')).toBeVisible()
  await expect(toastMessage(page, '2 doses 09:55 · Taken at 10:00')).toBeHidden({ timeout: 10_000 })
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'group-s1-402.png') })
  await drawer(page).getByRole('button', { name: 'Close dose details' }).click()
  await page.unroute('**/api/schedules')
})

test('capture group dose conflict', { tag: '@visual' }, async ({ page }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_GROUP_CAPTURE !== '1', 'Set MEDDIES_GROUP_CAPTURE=1')
  await mkdir(resolve(out!), { recursive: true })
  await page.setViewportSize(captureCases.phone.viewport)
  await page.goto('/')
  await page.route('**/api/schedules', async (route) => {
    if (
      route.request().method() === 'PUT' &&
      route.request().postDataJSON().scheduleId === conflictDose.scheduleId
    )
      return route.fulfill({ status: 409, json: { error: 'conflict' } })
    return route.fallback()
  })
  await page.getByRole('button', { name: 'I took all 3' }).click()
  await drawer(page).getByRole('button', { name: 'Save all 3 as taken' }).click()
  await expect(drawer(page).getByRole('button', { name: "Check what's saved" })).toBeVisible()
  await expect(drawer(page).getByText("Cetirizine wasn't saved.")).toBeVisible()
  await expect(toastMessage(page, '2 doses 09:55 · Taken at 10:00')).toBeVisible()
  await expect(toastMessage(page, '2 doses 09:55 · Taken at 10:00')).toBeHidden({ timeout: 10_000 })
  expect(await scrollsHorizontally(page)).toBe(false)
  await captureSettled(page, { path: resolve(out!, 'group-s2-402.png') })
})
