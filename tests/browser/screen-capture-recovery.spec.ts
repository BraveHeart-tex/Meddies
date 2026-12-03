import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  focusWindow,
  scrollsHorizontally,
  stylesheetsLoaded,
  toastTransitionProperties,
} from './actions'
import { dragHandle, drawerBottom } from './drawers'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { drawer, toastMessage } from './locators'
import { medicineId, out, screenJourney } from './screen-capture'

// Opt-in save and read recovery evidence.
test.use({ journey: screenJourney })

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
