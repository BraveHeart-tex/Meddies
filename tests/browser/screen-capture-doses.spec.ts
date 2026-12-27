import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { hydrated, scrollsHorizontally, stylesheetsLoaded } from './actions'
import { historyCardJourney } from './history-card-fixtures'
import { drawerAtRest } from './drawers'
import { captureCases } from './capture'
import { captureSettled } from './settled-capture'
import { expect, test } from './fixtures'
import { doseDiscard, drawer, loadingStatus, toastMessage } from './locators'
import { pickTime } from './pickers'
import { initialScheduleTime, medicineId, out, screenJourney, today } from './screen-capture'
import { addDays, insertScheduledMedicine } from './seed'

// Opt-in schedule and dose evidence.
test.use({ journey: screenJourney })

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
  const dialog = drawer(page)
  const alertReady = () => expect(doseDiscard(dialog).prompt).toBeFocused()
  const capture = async (name: string, ready = () => drawerAtRest(page)) => {
    await ready()
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, `dose-${name}-402.png`) })
  }

  // The Taken form's place while its chunk is held, then the form in it, unshifted (#716).
  let releaseForm = () => {}
  const formHeld = new Promise<void>((resolve) => (releaseForm = resolve))
  const chunks = /\/_next\/static\/chunks\/.*\.js/
  await page.route(chunks, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (body.includes('Choose when you took it')) await formHeld
    await route.fulfill({ response, body })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
  await dialog.getByRole('button', { name: 'I took it', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Save as taken' })).toBeDisabled()
  // eslint-disable-next-line playwright/no-raw-locators -- measure the role-less rows card
  const card = dialog.locator('[data-slot="card"]')
  // eslint-disable-next-line playwright/no-raw-locators -- measure the role-less pinned footer
  const footer = dialog.locator('[data-slot="drawer-footer"]')
  const placeholder = { card: await card.boundingBox(), footer: await footer.boundingBox() }
  await capture('taken-loading')
  releaseForm()
  await expect(dialog.getByRole('group', { name: /^What you took/ })).toBeAttached()
  await expect(dialog.getByRole('button', { name: 'Save as taken' })).toBeEnabled()
  expect({ card: await card.boundingBox(), footer: await footer.boundingBox() }).toEqual(
    placeholder,
  )
  await capture('taken-loaded')
  await page.unroute(chunks)
  await page.keyboard.press('Escape')
  await capture('taken-discard', alertReady)
  await doseDiscard(dialog).button.click()

  await app.setScheduleTime(`${addDays(today, 3)}T10:00:00+03:00`)

  await page.goto(`/history?date=${today}`)
  await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
  await dialog.getByRole('button', { name: 'I took it', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Choose when you took it' })).toBeDisabled()
  await capture('older')
  await dialog.getByRole('button', { name: 'At 08:00' }).click()
  await expect(dialog.getByRole('button', { name: 'Save as taken' })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: /^Taken at 08:00/ })).toBeFocused()
  await capture('older-chosen')
  // An older Taken review: Now is outside its days, so the row offers At 08:00, Day and Time.
  await dialog.getByRole('button', { name: 'Save as taken' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: /^Review dose for Capture Fixture Medicine/ }).click()
  await dialog.getByRole('button', { name: /^Taken at 08:00/ }).click()
  await expect(dialog.getByRole('group', { name: 'Day' })).toBeVisible()
  await capture('older-review-times')

  await page.goto(`/medications?medicine=${id}`)
  await page.getByRole('button', { name: 'Log a dose', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Taken at Now (10:00)' })).toBeVisible()
  await capture('unscheduled')
  await dialog.getByRole('button', { name: 'Taken at Now (10:00)' }).click()
  await capture('unscheduled-times')
  await dialog.getByRole('button', { name: '30 min ago' }).click()
  await dialog.getByRole('button', { name: 'Save as taken' }).click()
  await expect(toastMessage(page, 'Vitamin D: Taken at 09:30, 1 tablet')).toBeVisible()

  await page.goto('/')
  await page.getByRole('button', { name: /^Review dose for Vitamin D/ }).click()
  await expect(
    dialog.getByRole('button', { name: 'Taken at 09:30 today, 30 min ago' }),
  ).toBeVisible()
  await capture('unscheduled-change')
  await dialog.getByRole('button', { name: /^Taken at 09:30 today/ }).click()
  await expect(dialog.getByRole('button', { name: '30 min ago', exact: true })).toBeVisible()
  await capture('unscheduled-review-times')
  // 715·A15: a changed amount keeps the saved one under it, with Save changes and Cancel only,
  // and closing asks first.
  await dialog.getByRole('button', { name: /^Taken at 09:30 today/ }).click()
  await dialog.getByRole('button', { name: 'More: Amount' }).click()
  await expect(dialog.getByText(/^Saved 1\stablet$/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Remove dose' })).toHaveCount(0)
  await capture('unscheduled-changed')
  await dialog.getByRole('button', { name: 'Close dose details' }).click()
  await capture('unscheduled-discard', alertReady)
  await doseDiscard(dialog).button.click()
  await expect(dialog).toBeHidden()

  // Logging today's dose opens the same row with its quick picks.
  await page.getByRole('button', { name: /^Record dose for Capture Fixture Medicine/ }).click()
  await dialog.getByRole('button', { name: 'I took it', exact: true }).click()
  await dialog.getByRole('button', { name: 'Taken at Now (10:00)' }).click()
  await expect(dialog.getByRole('button', { name: 'At 08:00' })).toBeVisible()
  await capture('today-times')
})

// Opt-in History card reference comparison: the retained Thursday model, top and end (#704).
test.describe('History cards', () => {
  test.use({ journey: historyCardJourney })

  test('capture the selected past day cards', { tag: '@visual' }, async ({ page }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
    test.skip(
      !out || process.env.MEDDIES_HISTORY_CARDS_CAPTURE !== '1',
      'Set MEDDIES_HISTORY_CARDS_CAPTURE=1',
    )
    await mkdir(resolve(out!), { recursive: true })
    await page.setViewportSize(captureCases.phone.viewport)
    await page.goto('/history')
    await expect.poll(() => hydrated(page)).toBe(true)
    await page.getByRole('button', { name: 'Previous day' }).click()
    await expect(page.getByRole('heading', { name: 'Thursday, 14 June, 10 doses' })).toBeFocused()
    await expect(
      page
        .getByRole('listitem')
        .filter({ has: page.getByRole('heading', { name: '10:00: Magnesium' }) }),
    ).toContainText('Skipped 10:15')
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, 'history-cards-top-402x874.png') })
    const last = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: '23:30: Prednisolone' }) })
    await last.scrollIntoViewIfNeeded()
    await expect(last).toContainText('Taken 00:40')
    await expect(last).toContainText('Fri 15 Jun')
    await captureSettled(page, { path: resolve(out!, 'history-cards-end-402x874.png') })

    // Saving uses the plain card; an unresolved unconfirmed save regains attention.
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/schedules', async (route) => {
      if (route.request().method() !== 'PUT') return route.fallback()
      await held
      await route.fulfill({ status: 503, json: {} })
    })
    const iron = page.getByRole('button', { name: /^Record dose for Iron bisglycinate/ })
    await iron.click()
    const review = page.getByRole('dialog', { name: 'Iron bisglycinate', exact: true })
    await review.getByRole('button', { name: 'I skipped it', exact: true }).click()
    await review.getByRole('button', { name: 'Save as skipped' }).click()
    const saving = page.getByRole('listitem', { includeHidden: true }).filter({
      has: page.getByRole('heading', { name: '12:00: Iron bisglycinate', includeHidden: true }),
    })
    await expect(saving).toContainText('Saving: Skipped')
    await expect(saving).toHaveAttribute('data-variant', 'card')
    release()
    await review.getByRole('button', { name: 'Close dose details' }).click()
    await expect(saving).toContainText('Might not have saved')
    await expect(saving).toHaveAttribute('data-variant', 'attention')
    await captureSettled(page, { path: resolve(out!, 'history-cards-unconfirmed-402x874.png') })
  })
})

// #696: production Clear dose controls, confirm focus, pending/retry and glyph-free receipt.
test('capture Clear dose confirmation and recovery', { tag: '@visual' }, async ({ page, app }) => {
  // eslint-disable-next-line playwright/no-skipped-test -- opt-in visual evidence
  test.skip(!out || process.env.MEDDIES_CLEAR_CAPTURE !== '1', 'Set MEDDIES_CLEAR_CAPTURE=1')
  await mkdir(resolve(out!), { recursive: true })
  await app.api('PUT', '/api/schedules', {
    scheduleId: '00000000-0000-4000-8000-0000000d0002',
    dueAt: `${today}T05:00:00.000Z`,
    outcome: 'Taken',
    takenAt: `${today}T05:05:00.000Z`,
    quantity: 1,
    actionId: '00000000-0000-4000-8000-0000000d0696',
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Review dose for Capture Fixture Medicine/ }).click()
  const dialog = drawer(page)
  const capture = async (name: string) => {
    expect(await scrollsHorizontally(page)).toBe(false)
    await captureSettled(page, { path: resolve(out!, `clear-${name}-402.png`) })
  }
  await capture('review')
  await dialog.getByRole('button', { name: 'Clear dose', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(dialog.getByText('Clear this dose?')).toBeFocused()
  await capture('confirm')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Clear dose', exact: true })).toBeFocused()
  await dialog.getByRole('button', { name: 'Clear dose', exact: true }).click()
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/schedules', async (route) => {
    if (route.request().method() !== 'DELETE') return route.continue()
    await held
    await route.fulfill({ status: 503, json: {} })
  })
  await dialog.getByRole('button', { name: 'Clear dose', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Clearing...' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled()
  await capture('saving')
  release()
  await expect(dialog.getByRole('button', { name: 'Try clearing again' })).toBeEnabled()
  await capture('retry')
  await page.unroute('**/api/schedules')
  await dialog.getByRole('button', { name: 'Try clearing again' }).click()
  await expect(toastMessage(page, 'Capture Fixture Medicine 08:00: Cleared')).toBeVisible()
  await expect(dialog).toHaveCount(0)
  await capture('receipt')
})
