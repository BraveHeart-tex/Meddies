import { expect, test } from './fixtures'
import { dragHandle, pressBackdrop, touchSwipeFrom } from './drawers'
import { doseDiscard, doseRow, doseStatus, doseTrigger, drawer, takenDays } from './locators'
import { insertScheduledMedicine } from './seed'
import { firstTimeControl, openAnotherTime } from './taken-at'

const initialScheduleTime = '2035-06-15T09:00:00+03:00'
const today = initialScheduleTime.slice(0, 10)
const dueAt = new Date(`${today}T08:30:00+03:00`).toISOString()

// Real pointer gestures: mouse drags on the handle, touch swipes on a form control.
test.use({
  hasTouch: true,
  journey: {
    auth: true,
    storage: true,
    initialScheduleTime,
    seed: ({ db, ownerId }) =>
      insertScheduledMedicine(db, ownerId, {
        label: 'Swipe Medicine',
        startDate: today,
        times: [{ time: '08:30', quantity: 1 }],
      }),
  },
})

test('swipe and backdrop ask before discarding drafts, and never dismiss while saving', async ({
  page,
}) => {
  const row = doseRow(page, dueAt)
  const trigger = doseTrigger(row, 'Swipe Medicine')
  const status = doseStatus(row)
  const dialog = drawer(page)
  const amount = dialog.getByLabel(/^Amount/)
  const save = dialog.getByRole('button', { name: 'Save as taken' })
  const close = dialog.getByRole('button', { name: 'Close dose details' })
  const { alert, prompt: keep, button: discard } = doseDiscard(dialog)
  const expectAsked = async () => {
    await expect(keep).toBeFocused()
    await expect(alert).toHaveAccessibleDescription('Nothing has been saved for this dose.')
    await expect(page.getByRole('dialog', { includeHidden: true })).toBeVisible()
  }

  const startTakenDraft = async () => {
    await trigger.click()
    await dialog.getByRole('button', { name: 'I took it' }).click()
    await amount.fill('2')
  }

  await test.step('a short swipe snaps back and keeps the draft', async () => {
    await page.goto('/')
    await expect(status).toHaveAccessibleDescription(/Not logged/)
    await startTakenDraft()
    await dragHandle(page, 24)
    await expect(dialog).toBeVisible()
    await expect(amount).toHaveValue('2')
  })

  await test.step('a swipe that starts on the closed Taken at row keeps the drawer open', async () => {
    await touchSwipeFrom(page, firstTimeControl(dialog), 400)
    await expect(dialog).toBeVisible()
    await expect(dialog).not.toHaveAttribute('data-ending-style')
    await expect(dialog.getByRole('button', { name: 'I took it' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(amount).toHaveValue('2')
  })

  await test.step('a swipe that starts on the date choice keeps the drawer open', async () => {
    await openAnotherTime(dialog)
    await touchSwipeFrom(page, takenDays(dialog), 400)
    await expect(dialog).toBeVisible()
    await expect(dialog).not.toHaveAttribute('data-ending-style')
    await expect(amount).toHaveValue('2')
  })

  await test.step('Close and Escape ask, cancelling either preserves the draft', async () => {
    await close.click()
    await expectAsked()
    await page.keyboard.press('Tab')
    await expect(discard).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(amount).toHaveValue('2')
    await page.keyboard.press('Escape')
    await expectAsked()
    await keep.click()
    await expect(amount).toHaveValue('2')
  })

  await test.step('a full swipe asks, then Discard dismisses without saving and restores focus', async () => {
    await dragHandle(page, 400)
    await expectAsked()
    await discard.click()
    await expect(dialog).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(status).toHaveAccessibleDescription(/Not logged/)
  })

  await test.step('reopening starts from a fresh choice', async () => {
    await trigger.click()
    await expect(dialog.getByText('What happened?')).toBeVisible()
    await expect(save).toHaveCount(0)
  })

  await test.step('a backdrop press asks, then Discard dismisses without saving', async () => {
    await dialog.getByRole('button', { name: 'I took it' }).click()
    await amount.fill('2')
    await pressBackdrop(page)
    await expectAsked()
    await discard.click()
    await expect(dialog).toHaveCount(0)
    await expect(status).toHaveAccessibleDescription(/Not logged/)
  })

  await test.step('no dismissal path closes the drawer while a save is pending', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(
      (url) => url.pathname === '/api/schedules',
      async (route) => {
        if (route.request().method() !== 'PUT') return route.fallback()
        await held
        await route.fallback()
      },
    )
    await startTakenDraft()
    await save.click()
    await expect(dialog.getByRole('button', { name: 'Saving...' })).toBeDisabled()
    await expect(close).toBeDisabled()

    // Each attempt must leave the drawer open, not merely still mid-exit-transition.
    const expectStillOpen = async () => {
      await expect(alert).toHaveCount(0)
      await expect(status).toHaveAttribute('aria-expanded', 'true')
      await expect(dialog).not.toHaveAttribute('data-ending-style')
      await expect(amount).toHaveValue('2')
    }
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expectStillOpen()
    await pressBackdrop(page)
    await expectStillOpen()
    await dragHandle(page, 400)
    await expectStillOpen()

    release()
    await expect(dialog).toHaveCount(0)
    await expect(status).toHaveAccessibleDescription(/Taken/)
    await expect(row).toContainText('2 tablets')
  })

  const dismissals = {
    Close: () => close.click(),
    Escape: () => page.keyboard.press('Escape'),
    backdrop: () => pressBackdrop(page),
    swipe: () => dragHandle(page, 400),
  }
  for (const [method, dismiss] of Object.entries(dismissals)) {
    await test.step(method + ' closes an unchanged review at once', async () => {
      await trigger.click()
      await expect(dialog).toBeVisible()
      await dismiss()
      await expect(dialog).toHaveCount(0)
      await expect(trigger).toBeFocused()
    })
  }
})
