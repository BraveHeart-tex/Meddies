'use client'

/**
 * Follows a tapped notification inside the running app (#817). The service worker (public/sw.js)
 * posts the link with a reply port; the reply tells it the app took the link, so it does not load
 * the document. An unanswered link is loaded by the worker, so ignoring one never loses a tap.
 */
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { reusesRenderedLink } from '@/features/schedules/reminder-link-provider'

/** The same-origin path a worker message asks to open, or null when there is none to follow. */
function tappedPath(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null
  const { type, link, expiresAt } = data as Record<string, unknown>
  if (type !== 'open-link' || typeof link !== 'string' || !link.startsWith('/')) return null
  // Past the limit the worker is already loading the link.
  if (typeof expiresAt !== 'number' || Date.now() >= expiresAt) return null
  const url = URL.parse(link, window.location.origin)
  return url?.origin === window.location.origin ? `${url.pathname}${url.search}` : null
}

/** Mounted inside every signed-in page. */
export function TappedLinks() {
  const router = useRouter()
  useEffect(() => {
    const worker = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined
    if (!worker) return
    function follow({ data, ports }: MessageEvent) {
      const path = tappedPath(data)
      if (!path || !ports[0]) return
      ports[0].postMessage('followed')
      const reuses = reusesRenderedLink(path)
      router.push(path)
      if (reuses) router.refresh()
    }
    worker.addEventListener('message', follow)
    return () => worker.removeEventListener('message', follow)
  }, [router])
  return null
}
