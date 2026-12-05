import { expect, type Locator, type Page } from '@playwright/test'

// Escape hatches for behavior Playwright cannot drive through user-facing APIs.
// page.evaluate is allowed only in this file; give each helper a reason.

/**
 * Next.js 16.4.4 sets __NA when its App Router commits the history entry. This proves router
 * initialization, not hydration of a particular link (use waitForClientLink for that). An
 * upgrade could rename this internal marker, causing this helper to time out instead of
 * silently allowing a full document navigation.
 */
export async function waitForClientRouter(page: Page) {
  await page.waitForFunction(() => window.history.state?.__NA === true)
}

/**
 * The router can commit history before a streamed Link hydrates (#261). Wait for the actual
 * anchor's React click handler, not just the router marker. React 19 stores hydrated DOM props
 * under __reactProps$; a renamed internal key fails closed by timing out. No visible state
 * distinguishes the server-rendered anchor from its client-owned version.
 */
export async function waitForClientLink(link: Locator) {
  await expect
    .poll(() =>
      link.evaluate((element) => {
        const key = Object.keys(element).find((name) => name.startsWith('__reactProps$'))
        const props = key ? (element as unknown as Record<string, unknown>)[key] : undefined
        return typeof (props as { onClick?: unknown } | undefined)?.onClick === 'function'
      }),
    )
    .toBe(true)
}

/**
 * Today, the session boundary and stale Query reads refresh on window focus. A headless
 * page never gains or loses OS focus, so dispatch the event the app listens for. A FocusEvent,
 * like the browser's, carries the `relatedTarget` the Toast viewport reads.
 */
export async function focusWindow(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new FocusEvent('focus')))
}

/** Reflow check: no locator exposes document scroll width. */
export async function scrollsHorizontally(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
}

/** One `layout-shift` performance entry, as the Layout Instability API reports it. */
export type LayoutShiftEntry = { value: number; startTime: number; hadRecentInput: boolean }

/**
 * Layout shift has no Playwright API, so record the browser's `layout-shift` entries from the
 * start of every document the page loads. Chromium only (the Layout Instability API).
 */
export async function observeLayoutShifts(page: Page) {
  await page.addInitScript(() => {
    const target = window as unknown as { __meddiesLayoutShifts?: LayoutShiftEntry[] }
    // Each call adds an init script; only the first observes, so entries are not doubled.
    if (target.__meddiesLayoutShifts) return
    const entries: LayoutShiftEntry[] = (target.__meddiesLayoutShifts = [])
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as LayoutShiftEntry[])
        entries.push({
          value: entry.value,
          startTime: entry.startTime,
          hadRecentInput: entry.hadRecentInput,
        })
    }).observe({ type: 'layout-shift', buffered: true })
  })
}

/**
 * The current document's layout-shift entries and clock, recorded by `observeLayoutShifts`.
 * They live in page memory, which no Playwright API reads.
 */
export async function layoutShifts(page: Page) {
  return page.evaluate(() => ({
    now: performance.now(),
    entries: [
      ...((window as unknown as { __meddiesLayoutShifts?: LayoutShiftEntry[] })
        .__meddiesLayoutShifts ?? []),
    ],
  }))
}

/**
 * Whether every stylesheet and web font has loaded. A held stream never fires `load`, and under
 * `next dev` the first paint after `commit` can come before the CSS, so measuring then is wrong.
 */
export async function stylesheetsLoaded(page: Page) {
  return page.evaluate(
    () =>
      document.fonts.status === 'loaded' &&
      [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].every(
        (link) => link.sheet !== null,
      ),
  )
}

/** Layout reflow and inner scrolling have no accessible API; inspect the rendered boxes. */
export async function todayReflow(list: Locator) {
  return list.evaluate((element) => {
    const rows = Array.from(element.querySelectorAll('li[data-dose-id]'))
    return (
      rows.every((row) => {
        const name = row.querySelector('h4')!
        const time = row.querySelector('time')!
        const box = name.getBoundingClientRect()
        return (
          name.scrollWidth <= name.clientWidth &&
          row.scrollHeight <= row.clientHeight &&
          box.left > time.getBoundingClientRect().left
        )
      }) && element.scrollHeight <= element.clientHeight
    )
  })
}

/** Browser Back scroll restoration has no accessible locator API. */
export async function scrollPosition(page: Page) {
  return page.evaluate(() => window.scrollY)
}

/**
 * Force a real client render error without a product hook. Today's heading formats an
 * Istanbul weekday during rendering; only that platform call throws until restored.
 */
export async function forceTodayRenderError(page: Page) {
  await page.addInitScript(() => {
    const original = Intl.DateTimeFormat
    Object.defineProperty(window, '__restoreDateFormatter', {
      value: () => {
        Intl.DateTimeFormat = original
      },
      configurable: true,
    })
    Intl.DateTimeFormat = new Proxy(original, {
      construct(target, args) {
        const options = args[1] as Intl.DateTimeFormatOptions | undefined
        if (options?.timeZone === 'Europe/Istanbul' && options.weekday === 'long') {
          throw new Error('Synthetic render failure')
        }
        return Reflect.construct(target, args)
      },
    })
  })
}

/** Restore the browser fixture before retrying the failed boundary. */
export async function restoreTodayRendering(page: Page) {
  await page.evaluate(() => {
    const fixtureWindow = window as Window & { __restoreDateFormatter?: () => void }
    fixtureWindow.__restoreDateFormatter?.()
    delete fixtureWindow.__restoreDateFormatter
  })
}

/** Whether focus draws a ring. Computed outlines and `:focus-visible` have no user-facing API. */
export function focusRing(target: Locator) {
  return target.evaluate((element) => ({
    focusVisible: element.matches(':focus-visible'),
    outline: getComputedStyle(element).outlineStyle,
  }))
}

/**
 * Record the ring of the next Today row heading to take focus, read at the focus event: the
 * closing drawer moves focus on to the row's button straight after.
 */
export async function trackRowHeadingFocus(page: Page) {
  await page.evaluate(() => {
    document.addEventListener('focusin', ({ target }) => {
      if (!(target instanceof HTMLElement) || !target.matches('h4[id^="dose-"]')) return
      ;(window as unknown as { rowHeadingFocus: unknown }).rowHeadingFocus = {
        focusVisible: target.matches(':focus-visible'),
        outline: getComputedStyle(target).outlineStyle,
      }
    })
  })
}

export function rowHeadingFocus(page: Page) {
  return page.evaluate(() => (window as unknown as { rowHeadingFocus: unknown }).rowHeadingFocus)
}

/** Leave nothing focused, as when a focused control is removed; no user action does this alone. */
export async function clearFocus(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
}

/**
 * React hydration has no accessible signal: it attaches its fiber to the server-rendered DOM.
 * Hydration and mount-time console errors are logged by the time this holds.
 */
export async function hydrated(page: Page) {
  return page.evaluate(() => {
    const element = document.body.querySelector('*')
    return !!element && Object.keys(element).some((key) => key.startsWith('__reactFiber'))
  })
}

/**
 * Seeds an archive without the confirmation screen: the command runs in the page, carrying its
 * origin like the app's own saves. Returns "status body".
 */
export async function archiveMedicine(page: Page, medicineId: string) {
  return page.evaluate(async (id) => {
    const list = await fetch('/api/medicines').then((response) => response.json())
    const seeded = list.medicines.find((medicine: { id: string }) => medicine.id === id)
    const response = await fetch('/api/medicines', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        operation: 'archive',
        archive: {
          actionId: '00000000-0000-4000-8000-0000000d0003',
          medicineId: id,
          expectedRevision: seeded.revision,
        },
      }),
    })
    return `${response.status} ${await response.text()}`
  }, medicineId)
}

/**
 * Jump finite CSS transitions and animations to their end state, so a screenshot never shows
 * a frame mid-motion. Playwright's `animations: 'disabled'` does the same for the capture
 * itself; finishing first lets the page settle on the final layout before it is checked.
 * Infinite animations (spinners) keep running. The Web Animations API has no locator.
 */
export async function finishFiniteAnimations(page: Page) {
  await page.evaluate(() => {
    for (const animation of document.getAnimations())
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity))
        animation.finish()
  })
}

/**
 * Headless Chromium reports notification permission as `denied`, which Settings shows as
 * Blocked. Report `default`, as a fresh browser does, so Settings shows Off. No browser API
 * resets the permission to `default`.
 */
export async function freshNotificationPermission(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'default' })
  })
}

type Sample = { bottom: number; opacity: number; properties: string[] }
declare global {
  interface Window {
    confirmationMotion: { samples: Sample[]; done: boolean }
  }
}

/** Opt-in visual evidence: sample real frames, before screenshot helpers finish animations. */
export async function openConfirmationWithMotion(page: Page, action: Locator) {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    await action.evaluate((button) => {
      window.confirmationMotion = { samples: [], done: false }
      button.addEventListener(
        'click',
        () => {
          const start = performance.now()
          function sample() {
            const popup = document.querySelector<HTMLElement>('[data-slot="drawer-popup"]')
            const overlay = document.querySelector<HTMLElement>('[data-slot="drawer-overlay"]')
            if (popup && overlay) {
              const scrim = getComputedStyle(overlay, '::before')
              window.confirmationMotion.samples.push({
                bottom: popup.getBoundingClientRect().bottom,
                opacity: Number(scrim.opacity),
                properties: [getComputedStyle(popup).transitionProperty, scrim.transitionProperty],
              })
            }
            if (performance.now() - start < 600) requestAnimationFrame(sample)
            else window.confirmationMotion.done = true
          }
          requestAnimationFrame(sample)
        },
        { once: true },
      )
    })
    await action.click()
    await expect.poll(() => page.evaluate(() => window.confirmationMotion.done)).toBe(true)
    const samples = await page.evaluate(() => window.confirmationMotion.samples)
    expect(samples.length).toBeGreaterThan(0)
    if (reducedMotion === 'no-preference') {
      expect(samples.some(({ bottom }) => bottom > page.viewportSize()!.height + 1)).toBe(true)
      expect(samples.some(({ opacity }) => opacity > 0 && opacity < 1)).toBe(true)
    } else {
      expect(samples.every(({ properties }) => properties.every((value) => value === 'none'))).toBe(
        true,
      )
    }
    expect(samples.at(-1)!.bottom).toBeCloseTo(page.viewportSize()!.height, 0)
    expect(samples.at(-1)!.opacity).toBe(1)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await action.click()
}

/** The transitioned properties of the Toast holding `message`; computed style has no user-facing API. */
export async function toastTransitionProperties(message: Locator) {
  const value = await message.evaluate(
    (node) => getComputedStyle(node.closest('[data-slot="toast"]')!).transitionProperty,
  )
  return value.split(', ')
}

/** Ids held by more than one element in the document, with their counts. Runs in the page. */
export function duplicateIds(): [id: string, count: number][] {
  const counts = new Map<string, number>()
  for (const element of document.querySelectorAll('[id]'))
    counts.set(element.id, (counts.get(element.id) ?? 0) + 1)
  return [...counts].filter(([, count]) => count > 1)
}

/**
 * A re-render that reaches a streamed Suspense boundary while it still hydrates can leave a
 * hidden second copy of its content (#685); repeated ids are its cheapest trace. Hidden
 * elements have no user-facing API, so the whole document is read in the page. The `page`
 * fixture runs this after every journey except `@visual`, whose design-lab pages render
 * several frames of one screen with the same ids.
 */
export async function expectNoDuplicateIds(page: Pick<Page, 'evaluate'>) {
  const duplicates = await page.evaluate(duplicateIds)
  if (duplicates.length)
    throw new Error(
      `Page holds duplicate element ids, often a streamed boundary rendered twice: ${duplicates
        .map(([id, count]) => `#${id} (${count})`)
        .join(', ')}`,
    )
}
