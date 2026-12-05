import { waitForClientLink } from './actions'
import { expect, test } from './fixtures'

test.use({
  journey: {
    auth: true,
    storage: true,
    initialScheduleTime: '2035-06-15T09:00:00+03:00',
    seed: ({ db, ownerId }) =>
      db
        .prepare('INSERT INTO user_medications(owner_id,id,label,strength,unit) VALUES(?,?,?,?,?)')
        .bind(
          ownerId,
          '00000000-0000-4000-8000-000000000581',
          'Routine Medicine',
          '10 mg',
          'tablet',
        )
        .run(),
  },
})

// Allowed reason: Back behavior after returning to the existing Today entry (#581).
test('Cancel and Discard from Set schedule return to the existing Today entry', async ({
  page,
  app,
}) => {
  await page.goto('/medications')
  await page.goto('/')
  const emptyState = page.getByRole('heading', { name: 'No scheduled doses' })
  const setSchedule = page.getByRole('link', { name: 'Set schedule', exact: true })
  const cancel = page.getByRole('button', { name: 'Cancel', exact: true })
  const amount = page.getByLabel(/^Amount/).first()

  await expect(emptyState).toBeVisible()
  await waitForClientLink(setSchedule)
  await setSchedule.click()
  await expect(amount).toBeVisible()
  await cancel.click()
  await expect(page).toHaveURL(app.origin + '/')
  await expect(emptyState).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(app.origin + '/medications')

  await page.goForward()
  await waitForClientLink(setSchedule)
  await setSchedule.click()
  await amount.fill('2')
  await cancel.click()
  await page
    .getByRole('dialog', { name: 'Discard this schedule?' })
    .getByRole('button', { name: 'Discard', exact: true })
    .click()
  await expect(page).toHaveURL(app.origin + '/')
  await expect(emptyState).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(app.origin + '/medications')
})
