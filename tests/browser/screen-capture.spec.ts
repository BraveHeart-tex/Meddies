import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { hydrated, scrollsHorizontally, stylesheetsLoaded, waitForClientLink } from './actions'
import { drawerAtRest } from './drawers'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { drawer, loadingStatus } from './locators'
import { out, screenJourney } from './screen-capture'

// Opt-in screenshots of signed-in Today and Medications screens for visual verification,
// never a CI assertion. Seeds one medicine with a daily schedule, opens each path at 402x874
// and fails on horizontal overflow. Run with
// MEDDIES_VISUAL_OUT=<dir> MEDDIES_SCREENS=/,/medications pnpm test:browser:visual screen-capture
const screens = process.env.MEDDIES_SCREENS

test.use({
  video: process.env.MEDDIES_ADD_CAPTURE === '1' ? 'on' : 'off',
  journey: screenJourney,
})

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
