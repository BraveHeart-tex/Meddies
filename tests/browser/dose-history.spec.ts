import { correctionDay, openAmountCorrection, openTimeCorrection } from './dose-review'
import { expect, test } from './fixtures'
import { datePicker, expectTime, pickDate, pickTime } from './pickers'
import { doseTrigger, historyRows, intakeTime, drawer, toastMessage } from './locators'
import { addDays, insertScheduledMedicine, insertSkippedRecord, insertTakenRecord } from './seed'

// History shows the day before the frozen scheduling clock, in Europe/Istanbul.
const initialScheduleTime = '2035-06-15T09:00:00+03:00'
const now = new Date(initialScheduleTime)
const historyDate = () => addDays(initialScheduleTime.slice(0, 10), -1)

test.use({
  journey: {
    auth: true,
    storage: true,
    initialScheduleTime,
    seed: async ({ db, ownerId }) => {
      const date = historyDate()
      const { scheduleId } = await insertScheduledMedicine(db, ownerId, {
        label: 'History Fixture Medicine',
        startDate: date,
        times: [
          { time: '08:00', quantity: 1 },
          { time: '09:00', quantity: 2 },
          { time: '10:00', quantity: 1.5 },
        ],
      })
      const dueAt = (time: string) => new Date(`${date}T${time}:00+03:00`).toISOString()
      await insertTakenRecord(db, ownerId, {
        scheduleId,
        dueAt: dueAt('08:00'),
        takenAt: now.toISOString(),
        quantity: 0.5,
      })
      await insertSkippedRecord(db, ownerId, {
        scheduleId,
        dueAt: dueAt('09:00'),
        recordedAt: now.toISOString(),
      })
    },
  },
})

test('review, edit and correct past doses in History', async ({
  page,
  request,
  browser,
  app,
}, testInfo) => {
  const date = historyDate()
  const rows = historyRows(page, date)
  const first = rows.first()
  const dialog = drawer(page)
  const reviewFirst = () => doseTrigger(first).click()

  await test.step('deny anonymous history access', async () => {
    const anonymous = await request.get(`/history?date=${date}`)
    expect(anonymous.status()).toBe(200)
    const body = await anonymous.text()
    expect(body).not.toMatch(/History Fixture Medicine/)

    // The route's loading state starts the stream, so the redirect to sign-in runs in the browser.
    const signedOut = await browser.newContext({ baseURL: app.origin })
    const visitor = await signedOut.newPage()
    await visitor.goto(`/history?date=${date}`)
    await expect(
      visitor.getByRole('heading', { name: 'Sign in to Meddies', exact: true }),
    ).toBeVisible()
    await expect(visitor).toHaveURL(
      `${app.origin}/?returnTo=${encodeURIComponent(`/history?date=${date}`)}`,
    )
    await expect(visitor.getByText('History Fixture Medicine')).toHaveCount(0)
    await signedOut.close()
  })

  await test.step('open history from the signed-in home page', async () => {
    await page.goto('/')
    await page
      .getByRole('navigation', { name: 'Primary' })
      .getByRole('link', { name: 'History' })
      .click()
    await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible()
  })

  await test.step('pick a historical date', async () => {
    await pickDate(page, 'Choose a date', date)
    await expect(datePicker(page, 'Choose a date')).toHaveText('Thu 14 Jun')
    await expect(page).toHaveURL(new RegExp(`date=${date}`))
    await expect(rows).toHaveCount(3)
    await expect(doseTrigger(first)).toHaveAccessibleDescription(/^Taken\b/)
    await expect(doseTrigger(rows.nth(1))).toHaveAccessibleDescription(/^Skipped\b/)
    await expect(doseTrigger(rows.nth(2))).toHaveAccessibleDescription(/^Not logged\b/)
    await expect(first, 'Taken outcome should show its actual date').toContainText('Fri 15 Jun')
    await expect(intakeTime(first)).toHaveAttribute('datetime', now.toISOString())
    await expect(intakeTime(first)).toHaveText('09:00')
    // Match the actual amount in either the old dosage sentence or the approved card fact.
    await expect(first.getByText(/(?:^|\s)½\s+tablet/)).toBeVisible()
    await expect(rows.nth(1).getByText(/(?:^|\s)2\s+tablets/)).toBeVisible()
    await expect(rows.nth(2).getByText(/(?:^|\s)1½\s+tablets/)).toBeVisible()
    // A past Not logged row offers Record, like every History row (#278).
    await expect(rows.nth(2).getByRole('button', { name: /^Record dose for / })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('dose-history.png') })
  })

  await test.step('edit actual intake details without changing the schedule', async () => {
    await reviewFirst()
    await openAmountCorrection(dialog)
    await expect(dialog.getByLabel(/^Amount/)).toHaveValue('½')
    await dialog.getByLabel(/^Amount/).fill('1.5')
    await dialog.getByRole('button', { name: 'Save changes' }).click()
    await expect(first.getByText(/(?:^|\s)1½\s+tablets/)).toBeVisible()
    await expect(
      toastMessage(
        page,
        /^History Fixture Medicine \d\d:\d\d on \w{3} \d+ \w{3} · now 1½\u00a0tablets$/,
      ),
    ).toBeVisible()
    await expect(intakeTime(first)).toHaveAttribute('datetime', now.toISOString())
  })

  await test.step('edit actual time while preserving quantity', async () => {
    await reviewFirst()
    await openTimeCorrection(dialog)
    await expect(correctionDay(dialog, '2035-06-15')).toHaveAttribute('aria-pressed', 'true')
    await expectTime(dialog, 'Taken time in Istanbul', '09:00')
    await correctionDay(dialog, date).click()
    await pickTime(page, 'Taken time in Istanbul', '12:00')
    await dialog.getByRole('button', { name: 'Save changes' }).click()
    await expect(intakeTime(first)).toHaveAttribute('datetime', `${date}T09:00:00.000Z`)
    await expect(intakeTime(first)).toHaveText('12:00')
    await expect(first.getByText(/(?:^|\s)1½\s+tablets/)).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('dose-history-edited.png') })
    await page.reload()
    await expect(first.getByText(/(?:^|\s)1½\s+tablets/)).toBeVisible()
    await expect(intakeTime(first)).toHaveAttribute('datetime', `${date}T09:00:00.000Z`)
  })

  await test.step('correct a Taken history outcome to Skipped', async () => {
    await reviewFirst()
    await dialog.getByRole('button', { name: /^I skipped it instead, / }).click()
    await dialog.getByRole('button', { name: 'I skipped it' }).click()
    await dialog.getByRole('button', { name: 'Save as skipped' }).click()
    await expect(doseTrigger(first)).toHaveAccessibleDescription(/^Skipped\b/)
    await expect(intakeTime(first)).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('dose-history-corrected.png') })
  })

  await test.step('reload and preserve persisted history', async () => {
    await page.reload()
    await expect(doseTrigger(first)).toHaveAccessibleDescription(/^Skipped\b/)
    await expect(intakeTime(first)).toHaveCount(0)
    await expect(doseTrigger(rows.nth(2))).toHaveAccessibleDescription(/^Not logged\b/)
  })
})
