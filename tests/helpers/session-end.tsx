import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { SessionBoundary } from '../../src/features/auth/session-boundary'
import { activeSessionQueryClient, endSessionQueryClient } from '../../src/lib/session-query-client'
import { server } from './msw-server'

export const later = () => new Date(Date.now() + 3_600_000).toISOString()
export const replace = vi.fn()
const realLocation = window.location

export function at(path: string) {
  const url = new URL(path, realLocation.origin)
  vi.stubGlobal('location', {
    href: url.href,
    origin: url.origin,
    pathname: url.pathname,
    search: url.search,
    replace,
  })
}

export let checks = 0
export function sessionAnswers(answer: () => Response | Promise<Response>) {
  server.use(
    http.get('/api/session', () => {
      checks++
      return answer()
    }),
  )
}
export const signedOut = () => new HttpResponse(null, { status: 401 })
export const active = () => HttpResponse.json({ id: 'google:owner', expires: later() })

function Private() {
  return <p>Private Omega-3</p>
}

export function mount(expires = later()) {
  return render(
    <SessionBoundary ownerId="google:owner" expires={expires}>
      <Private />
    </SessionBoundary>,
  )
}

export const clientOf = () => activeSessionQueryClient()!

export const signInShown = () =>
  expect(screen.getByRole('heading', { name: 'Sign in to Meddies' })).toBeVisible()

/** Starts every test from a clean state. */
export function setUpSessionEnd() {
  beforeEach(() => {
    checks = 0
    replace.mockClear()
    at('/history?date=2026-11-04')
  })
  afterEach(() => {
    endSessionQueryClient()
    vi.unstubAllGlobals()
  })
}
