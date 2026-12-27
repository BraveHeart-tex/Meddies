import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { hydrated, scrollsHorizontally, stylesheetsLoaded } from './actions'
import type { Browser, Locator, Page, Route } from '@playwright/test'
import { captureCases, hideDevOverlay } from './capture'
import { expect, test } from './fixtures'
import { correctionDay, openTimeCorrection } from './dose-review'
import { doseDiscard } from './locators'
import { pickTime } from './pickers'
import { captureSettled } from './settled-capture'

// Design-review captures for `pnpm lab:capture <slug-prefix>`, outside CI. Lab frames are
// persistent synthetic screens, so they need no storage, auth or held reads.
test.use({ journey: { auth: false, storage: false } })
const frameTags = { tag: ['@visual', '@lab-frame'] }
const reviewTags = { tag: ['@visual', '@lab-review'] }

async function openLabFrame(page: Page, slug: string) {
  await page.goto(`/lab/${slug}`)
  await page.addStyleTag({ content: hideDevOverlay })
  await expect
    .poll(() => stylesheetsLoaded(page), { message: 'stylesheets should load' })
    .toBe(true)
  // Hydration errors arrive once the client chunks have loaded and run.
  await expect.poll(() => hydrated(page), { message: 'the frame should hydrate' }).toBe(true)
}

async function captureHighDpi(
  browser: Browser,
  baseURL: string | undefined,
  out: string,
  slugs: string[],
) {
  const scale = process.env.MEDDIES_LAB_SCALE
  if (!scale) return

  const { viewport, reducedMotion } = captureCases.phone
  const size = `${viewport.width}x${viewport.height}`
  const page = await browser.newPage({
    baseURL,
    viewport,
    reducedMotion,
    deviceScaleFactor: Number(scale),
  })
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))

  try {
    for (const slug of slugs) {
      errors.length = 0
      await openLabFrame(page, slug)
      await page.screenshot({
        path: resolve(out, `${slug}-${size}@${scale}x.png`),
        animations: 'disabled',
        scale: 'device',
      })
      expect(await scrollsHorizontally(page), `${slug} at ${scale}×: horizontal overflow`).toBe(
        false,
      )
      expect(errors, `${slug} at ${scale}×: console errors`).toEqual([])
    }
  } finally {
    await page.close()
  }
}

test('capture lab frames by prefix', frameTags, async ({ page, browser, baseURL }) => {
  const out = process.env.MEDDIES_VISUAL_OUT
  const prefix = process.env.MEDDIES_LAB_PREFIX
  // eslint-disable-next-line playwright/no-skipped-test -- local dev-only design review opt-in
  test.skip(
    !out || !prefix || process.env.MEDDIES_BROWSER_DEV !== '1',
    'Run pnpm lab:capture <slug-prefix>',
  )
  // Each frame compiles on first request under next dev.
  test.setTimeout(15 * 60_000)
  await mkdir(out!, { recursive: true })

  // The index links every registered frame (design-lab-http.test.ts asserts it).
  await page.goto('/lab')
  const hrefs = await Promise.all(
    (await page.getByRole('link').all()).map((link) => link.getAttribute('href')),
  )
  const slugs = hrefs
    .filter((href) => href?.startsWith(`/lab/${prefix}`))
    .map((href) => href!.slice('/lab/'.length))
  expect(slugs, `No lab frame slug starts with "${prefix}"`).not.toHaveLength(0)

  let errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))

  const summaries = []
  for (const slug of slugs) {
    const captures = []
    const { viewport, reducedMotion } = captureCases.phone
    const size = `${viewport.width}x${viewport.height}`
    errors = []
    await page.setViewportSize(viewport)
    await page.emulateMedia({ reducedMotion })
    await openLabFrame(page, slug)
    const screenshot = `${slug}-${size}.png`
    // Screen-size, not full-page: what the phone shows without scrolling.
    await page.screenshot({ path: resolve(out!, screenshot), animations: 'disabled' })
    captures.push({
      viewport: size,
      screenshot,
      horizontalOverflow: await scrollsHorizontally(page),
      consoleErrors: [...errors],
    })
    const summary = { slug, path: `/lab/${slug}`, captures }
    summaries.push(summary)
    await writeFile(resolve(out!, `${slug}.json`), `${JSON.stringify(summary, null, 2)}\n`)
  }
  const problems = summaries.flatMap(({ slug, captures }) =>
    captures.flatMap(({ viewport, horizontalOverflow, consoleErrors }) => [
      ...(horizontalOverflow ? [`${slug} at ${viewport}: horizontal overflow`] : []),
      ...consoleErrors.map((error) => `${slug} at ${viewport}: ${error}`),
    ]),
  )
  expect(problems, `Frames captured to ${out}`).toEqual([])
  await captureHighDpi(browser, baseURL, out!, slugs)
})

// The former A2 frame is now an interaction in the built A1 frame.
test('capture the changed Amount in Dose review', reviewTags, async ({ page }) => {
  const out = process.env.MEDDIES_VISUAL_OUT
  const prefix = process.env.MEDDIES_LAB_PREFIX
  // eslint-disable-next-line playwright/no-skipped-test -- local design review opt-in
  test.skip(!out || !prefix || !'515-a1'.startsWith(prefix), 'Run pnpm lab:capture 515-')
  test.setTimeout(90_000)
  await mkdir(out!, { recursive: true })
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  const { viewport, reducedMotion } = captureCases.phone
  await page.setViewportSize(viewport)
  await page.emulateMedia({ reducedMotion })
  await openLabFrame(page, '515-a1')
  const review = page.getByRole('dialog', { name: 'Magnesium' })
  // a changed amount keeps the saved one under it, with Save changes and Cancel.
  await review.getByRole('button', { name: 'More: Amount' }).click()
  await expect(review.getByText(/^Saved 1\stablet$/)).toBeVisible()
  await expect(review.getByRole('button', { name: 'Save changes' })).toBeVisible()
  await expect(review.getByRole('button', { name: 'Cancel' })).toBeVisible()

  const screenshot = `515-a2-${viewport.width}x${viewport.height}.png`
  await captureSettled(page, { path: resolve(out!, screenshot) })
  const horizontalOverflow = await scrollsHorizontally(page)
  const summary = {
    slug: '515-a2',
    path: '/lab/515-a1',
    captures: [
      {
        viewport: `${viewport.width}x${viewport.height}`,
        screenshot,
        horizontalOverflow,
        consoleErrors: errors,
      },
    ],
  }
  await writeFile(resolve(out!, '515-a2.json'), `${JSON.stringify(summary, null, 2)}\n`)
  expect(horizontalOverflow).toBe(false)
  expect(errors).toEqual([])
})

const takenAtCaptures = [
  {
    slug: '515-a3',
    title: 'scheduled shortcut',
    // A changed time keeps the saved one under it.
    text: 'Saved 09:10',
    async prepare(_page: Page, review: Locator) {
      await review.getByRole('button', { name: 'At 08:00' }).click()
    },
  },
  {
    slug: '515-a4',
    title: 'both rows and earlier strength',
    text: '250 mg',
    async prepare(page: Page, review: Locator) {
      await correctionDay(review, '2026-11-08').click()
      await pickTime(page, 'Taken time in Istanbul', '23:30')
    },
  },
  {
    slug: '515-a8',
    title: 'rejected time',
    text: 'Not saved.',
    async prepare(page: Page, review: Locator) {
      await correctionDay(review, '2026-11-08').click()
      await pickTime(page, 'Taken time in Istanbul', '07:30')
      await page.route('**/api/schedules', async (route) => {
        await route.fulfill({ status: 400, json: { error: 'validation' } })
      })
      await review.getByRole('button', { name: 'Save changes' }).click()
    },
  },
]

/** Amount at 0.5, then Save changes with `answer` deciding the PATCH. */
const saveAmount =
  (answer: (route: Route) => Promise<void> | void) => async (page: Page, review: Locator) => {
    await review.getByRole('button', { name: 'Fewer: Amount' }).click()
    await page.route('**/api/schedules', (route) =>
      route.request().method() === 'PATCH' ? answer(route) : route.fallback(),
    )
    await review.getByRole('button', { name: 'Save changes' }).click()
  }

// #519 save states, production-backed: the lab's seeded read returns the original record.
const saveStateCaptures = [
  {
    slug: '515-a6',
    title: 'saving',
    text: 'Saving · Taken',
    // Held unanswered for the capture.
    prepare: saveAmount(() => new Promise<void>(() => {})),
  },
  {
    slug: '515-a7',
    title: 'unconfirmed',
    text: 'That might not have saved.',
    allow: 'net::ERR_FAILED',
    prepare: saveAmount((route) => route.abort()),
  },
  {
    slug: '515-a9',
    title: 'offline',
    text: "You're offline. Keep Meddies open to retain these details. Reconnect to save.",
    async prepare(page: Page, review: Locator) {
      await review.getByRole('button', { name: 'Fewer: Amount' }).click()
      await page.context().setOffline(true)
    },
  },
  {
    slug: '515-a10',
    title: 'conflict',
    text: "This dose has changed. Check what's saved now.",
    allow: '409 (Conflict)',
    prepare: saveAmount((route) => route.fulfill({ status: 409, json: { error: 'conflict' } })),
  },
]

function reviewTarget(review: Locator, text: string | ((review: Locator) => Locator)) {
  return typeof text === 'string' ? review.getByText(text, { exact: true }) : text(review)
}

const reviewCaptures = [
  ...takenAtCaptures.map((entry) => ({
    ...entry,
    title: `Taken at - ${entry.title}`,
    open: openTimeCorrection,
    allow: entry.slug === '515-a8' ? '400 (Bad Request)' : undefined,
  })),
  ...saveStateCaptures.map((entry) => ({
    allow: undefined,
    ...entry,
    // The review's Amount stepper is always open.
    open: async () => {},
  })),
  // #724: the dismissal and Clear steps (715·A9, A13), from the same production review.
  {
    slug: '515-a12',
    title: 'closing with unsaved changes',
    text: (review: Locator) => doseDiscard(review).message,
    allow: undefined,
    open: async () => {},
    async prepare(_page: Page, review: Locator) {
      await review.getByRole('button', { name: 'More: Amount' }).click()
      await review.getByRole('button', { name: 'Close dose details' }).click()
    },
  },
  {
    slug: '515-a13',
    title: 'Clear dose confirm',
    text: 'Clear this dose?',
    allow: undefined,
    open: async () => {},
    async prepare(_page: Page, review: Locator) {
      await review.getByRole('button', { name: 'Clear dose', exact: true }).click()
    },
  },
  {
    slug: '515-a11',
    title: 'switched to Skipped',
    text: 'Save as skipped',
    allow: undefined,
    open: async () => {},
    // one tap on the other answer.
    async prepare(_page: Page, review: Locator) {
      await review.getByRole('button', { name: 'I skipped it', exact: true }).click()
    },
  },
]

for (const { slug, title, text, prepare, open, allow } of reviewCaptures) {
  test(`capture Dose review - ${title}`, reviewTags, async ({ page }) => {
    const out = process.env.MEDDIES_VISUAL_OUT
    const prefix = process.env.MEDDIES_LAB_PREFIX
    // eslint-disable-next-line playwright/no-skipped-test -- local design review opt-in
    test.skip(!out || !prefix || !'515-a1'.startsWith(prefix), 'Run pnpm lab:capture 515-')
    test.setTimeout(90_000)
    const { viewport, reducedMotion } = captureCases.phone
    await page.setViewportSize(viewport)
    await page.emulateMedia({ reducedMotion })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() !== 'error') return
      if (allow && message.text().includes(allow)) return
      errors.push(message.text())
    })
    await openLabFrame(page, '515-a1')
    const review = page.getByRole('dialog', { name: 'Magnesium' })
    await open(review)
    await prepare(page, review)
    await expect(reviewTarget(review, text)).toBeVisible()
    const screenshot = `${slug}-${viewport.width}x${viewport.height}.png`
    await mkdir(out!, { recursive: true })
    await captureSettled(page, { path: resolve(out!, screenshot) })
    const horizontalOverflow = await scrollsHorizontally(page)
    const summary = {
      slug,
      path: '/lab/515-a1',
      captures: [
        {
          viewport: `${viewport.width}x${viewport.height}`,
          screenshot,
          horizontalOverflow,
          consoleErrors: errors,
        },
      ],
    }
    await writeFile(resolve(out!, `${slug}.json`), `${JSON.stringify(summary, null, 2)}\n`)
    expect(horizontalOverflow).toBe(false)
    expect(errors).toEqual([])
  })
}
