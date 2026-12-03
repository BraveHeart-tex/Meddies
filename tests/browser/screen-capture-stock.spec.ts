import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { scrollsHorizontally } from './actions'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { out, screenJourney } from './screen-capture'

// Opt-in stock and low-stock alert evidence.
test.use({ journey: screenJourney })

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
