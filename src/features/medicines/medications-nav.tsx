'use client'

import {
  createContext,
  useContext,
  useLayoutEffect,
  useSyncExternalStore,
  type ComponentProps,
} from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import { medicationManageHref, medicationsHref, parseMedicationsView } from './routes'

const viewChanged = 'medications:viewchange'
function subscribeView(listener: () => void) {
  window.addEventListener('popstate', listener)
  window.addEventListener(viewChanged, listener)
  return () => {
    window.removeEventListener('popstate', listener)
    window.removeEventListener(viewChanged, listener)
  }
}
const browserView = () =>
  window.location.pathname === '/medications' ? window.location.search.slice(1) : null

/** Read native entries directly, including after restoring an entry whose Next.js tree came
 * from a reload of another view. The server search params remain the hydration snapshot.
 */
export function useMedicationsView() {
  const params = useSearchParams()
  const search = useSyncExternalStore(subscribeView, browserView, () => null)
  return parseMedicationsView(new URLSearchParams(search ?? params.toString()))
}

// Set by a view change here and consumed once the new view renders, so Back and Forward keep the
// browser's own scroll restoration.
let scrollRequested = false

/**
 * Changes the `/medications` view with the native History API, as History does for dates: the
 * view reads the Query cache and the panel, its handoffs and its session drafts stay mounted.
 */
export function showMedicationsView(
  href: string,
  method: 'push' | 'replace' = 'push',
  { keepScroll = false }: { keepScroll?: boolean } = {},
) {
  const { pathname, search, hash } = window.location
  const from = `${pathname}${search}${hash}`
  if (from === href) {
    window.scrollTo(0, 0)
    return
  }
  const before = parseMedicationsView(new URL(from, window.location.origin).searchParams)
  const after = parseMedicationsView(new URL(href, window.location.origin).searchParams)
  if (
    before.mode === 'detail' &&
    after.mode === 'detail' &&
    before.record &&
    after.record &&
    before.medicineId === after.medicineId
  ) {
    scrollRequested = !keepScroll
    const { [fromKey]: entryFrom, [fromBeforeKey]: entryFromBefore } = window.history.state ?? {}
    window.history.replaceState(
      { [fromKey]: entryFrom, [fromBeforeKey]: entryFromBefore },
      '',
      href,
    )
    window.dispatchEvent(new Event(viewChanged))
    return
  }
  // The Add drawer opens and closes over the list without moving it.
  scrollRequested = !keepScroll
  // A pushed entry remembers the view it came from, and where that one came from; history.state
  // survives reload, and Next.js copies its own state in beside it.
  if (method === 'push')
    window.history.pushState(
      { [fromKey]: from, [fromBeforeKey]: window.history.state?.[fromKey] },
      '',
      href,
    )
  else window.history.replaceState(null, '', href)
  window.dispatchEvent(new Event(viewChanged))
}

const fromKey = 'medicationsFrom'
const fromBeforeKey = 'medicationsFromBefore'

/** Record the actual Today-to-Set schedule push and keep an entry's origin across rewrites. */
function trackMedicationsOrigin() {
  if (typeof window === 'undefined') return
  const pushState = window.history.pushState.bind(window.history)
  window.history.pushState = function (data: unknown, unused: string, url?: string | URL | null) {
    if (
      window.location.pathname === '/' &&
      url &&
      data &&
      typeof data === 'object' &&
      '__NA' in data
    ) {
      const target = new URL(url, window.location.href)
      if (
        target.pathname === '/medications' &&
        parseMedicationsView(target.searchParams).mode === 'setup'
      ) {
        data = { ...data, [fromKey]: '/' }
      }
    }
    return pushState(data, unused, url)
  }

  // Next.js can replace the entry's custom state after Back or Forward (#471).
  // Keep its origin on a same-URL rewrite.
  const replaceState = window.history.replaceState.bind(window.history)
  window.history.replaceState = function (
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ) {
    const current: unknown = window.history.state
    if (
      data &&
      typeof data === 'object' &&
      '__NA' in data &&
      !(fromKey in data) &&
      current &&
      typeof current === 'object' &&
      fromKey in current &&
      new URL(url ?? window.location.href, window.location.href).href === window.location.href
    ) {
      const { [fromKey]: from, [fromBeforeKey]: fromBefore } = current as Record<string, unknown>
      data = { ...data, [fromKey]: from, [fromBeforeKey]: fromBefore }
    }
    return replaceState(data, unused, url)
  }
}
trackMedicationsOrigin()

/**
 * Returns from a schedule form after saving or an explicit unsaved exit (DESIGN.md "Components").
 * A form pushed from its medication's page, or from the Manage view pushed from that page, goes
 * back to the page's entry, so one Back then leaves it; any other form (a direct link, a router
 * navigation) replaces its own URL with the page.
 */
export function returnToMedicationPage(medicineId: string) {
  const href = medicationsHref({ mode: 'detail', medicineId })
  const state: unknown = window.history.state
  const read = (key: string) =>
    state && typeof state === 'object' && key in state
      ? (state as Record<string, unknown>)[key]
      : null
  const from = read(fromKey)
  if (from === href) window.history.back()
  else if (from === medicationManageHref(medicineId) && read(fromBeforeKey) === href)
    window.history.go(-2)
  else showMedicationsView(href, 'replace')
}

/** Cancel and Discard from Today's Set schedule return to Today's own history entry. */
export function returnFromScheduleSetup(medicineId: string) {
  if (window.history.state?.[fromKey] === '/') window.history.back()
  else returnToMedicationPage(medicineId)
}

/** After a view change, does what a link would: scroll to its fragment, else to the top. */
export function useMedicationsViewScroll(viewKey: string) {
  useLayoutEffect(() => {
    if (!scrollRequested) return
    scrollRequested = false
    const target = window.location.hash && document.getElementById(window.location.hash.slice(1))
    if (target) target.scrollIntoView()
    else window.scrollTo(0, 0)
  }, [viewKey])
}

/**
 * True inside a fallback shown while a router navigation is still arriving. A native URL change
 * there could be overwritten when the page lands, so links navigate through the router instead.
 */
export const PendingRouteContext = createContext(false)

/** A real link to a Medications view. Plain clicks change the view without a server round trip. */
export function MedicationsLink({
  href,
  onShow,
  routerNavigation = false,
  keepScroll = false,
  className,
  ...props
}: Omit<ComponentProps<typeof Link>, 'href' | 'prefetch' | 'onNavigate'> & {
  href: string
  /** Runs before the view changes, so state the new view reads is already set. */
  onShow?: () => void
  /** Navigate through the router instead, while the section it leaves may still be streaming. */
  routerNavigation?: boolean
  /** Leave the page where it is, for a view that opens over this one. */
  keepScroll?: boolean
}) {
  const pendingRoute = useContext(PendingRouteContext)
  return (
    <Link
      {...props}
      className={cn('control-link', className)}
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        if (routerNavigation || pendingRoute) return
        event.preventDefault()
        onShow?.()
        showMedicationsView(href, 'push', { keepScroll })
      }}
    />
  )
}
