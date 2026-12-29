'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { reminderLinkParam } from './reminder-link'

/**
 * What one server render of Today or History found in its URL. Each render sends a new object,
 * so two links to the same Occurrence stay distinct (#817).
 */
export type RenderedLink = { occurrence: string | null }
type ReminderLinkState = {
  link: RenderedLink
  /** The Occurrence still waiting for its drawer. */
  pending: string | null
  consume: () => void
}

const noLink: RenderedLink = { occurrence: null }
const ReminderLink = createContext<ReminderLinkState>({
  link: noLink,
  pending: null,
  consume: () => {},
})

let mountedLink: RenderedLink | null = null

/**
 * Whether following `href` needs `router.refresh()` after the push. Consuming a link leaves its
 * parameter in the router's rendered page, so pushing the same link on that screen again reuses
 * the page without asking the server. A link that redirects renders its screen anew by itself.
 */
export function reusesRenderedLink(href: string) {
  const { pathname, searchParams } = new URL(href, window.location.origin)
  const occurrence = searchParams.get(reminderLinkParam)
  return (
    occurrence !== null &&
    occurrence === mountedLink?.occurrence &&
    pathname === window.location.pathname
  )
}

/**
 * Holds the Occurrence a server-verified Reminder link names until its row's dose drawer opens.
 * Consuming clears the parameter with `history.replaceState`, not a router navigation, so Back
 * and reload never reopen the drawer and no server request runs (#367).
 */
export function ReminderLinkProvider({
  link,
  children,
}: {
  link: RenderedLink
  children: ReactNode
}) {
  const [pending, setPending] = useState(link.occurrence)
  // A later link on the same mounted screen opens its own dose, or the same one again.
  const [current, setCurrent] = useState(link)
  if (current !== link) {
    setCurrent(link)
    setPending(link.occurrence)
  }
  useEffect(() => {
    mountedLink = link
    return () => {
      mountedLink = null
    }
  }, [link])
  const consume = useCallback(() => {
    setPending(null)
    const url = new URL(window.location.href)
    url.searchParams.delete(reminderLinkParam)
    window.history.replaceState(null, '', `${url.pathname}${url.search}`)
  }, [])
  return (
    <ReminderLink.Provider value={{ link, pending, consume }}>{children}</ReminderLink.Provider>
  )
}

/**
 * Runs `open` once, after the dose's row has mounted with its data, when the Reminder link names
 * this dose. Runs `leave` when a link names another dose, or a later one names none, so a link
 * never shows its screen under this dose's drawer. `leave` keeps drafts, as navigation does.
 */
export function useReminderLinkOpen(doseId: string, open: () => void, leave: () => void) {
  useRenderedLink(doseId, open, leave)
}

/** Runs `leave` when a Reminder link arrives, for a drawer no Reminder link opens. */
export function useReminderLinkLeave(leave: () => void) {
  useRenderedLink(null, leave, leave)
}

function useRenderedLink(doseId: string | null, open: () => void, leave: () => void) {
  const { link, pending, consume } = useContext(ReminderLink)
  const seen = useRef(link)
  const follow = useEffectEvent((later: boolean) => {
    if (pending !== null && pending === doseId) {
      consume()
      open()
    } else if (pending !== null || later) leave()
  })
  useEffect(() => {
    const later = seen.current !== link
    seen.current = link
    follow(later)
  }, [link, pending])
}
