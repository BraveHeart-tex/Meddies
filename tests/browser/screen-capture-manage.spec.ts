import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  archiveMedicine,
  openConfirmationWithMotion,
  scrollsHorizontally,
  stylesheetsLoaded,
} from './actions'
import { dragHandle } from './drawers'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { loadingStatus, toastMessage } from './locators'
import { medicineId, out, screenJourney, today } from './screen-capture'

// Opt-in archive, restore and delete evidence, with their confirmation Toasts.
test.use({ journey: screenJourney })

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
