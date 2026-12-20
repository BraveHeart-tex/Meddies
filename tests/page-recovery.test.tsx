import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { captureException } from '@sentry/nextjs'
import { expect, test, vi } from 'vitest'
import ErrorPage from '@/app/error'

import { http, HttpResponse } from 'msw'
import { server } from './helpers/msw-server'

vi.mock('next/navigation', () => ({ usePathname: () => '/unknown-address' }))

test('unexpected errors are reported once, keep navigation and offer retry and Today without sign-in advice', async () => {
  const retry = vi.fn()
  const error = new Error('render failure')
  const { rerender } = render(<ErrorPage error={error} retry={retry} />)
  rerender(<ErrorPage error={error} retry={retry} />)
  expect(captureException).toHaveBeenCalledOnce()
  expect(captureException).toHaveBeenCalledWith(error, { tags: { failure: 'error_page' } })
  expect(screen.getByRole('alert')).toHaveTextContent("This page couldn't open.")
  expect(screen.getByRole('alert')).toHaveTextContent("Your records haven't changed.")
  expect(screen.getByRole('heading', { name: 'Meddies' })).toBeVisible()
  expect(
    within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole('link'),
  ).toHaveLength(4)
  expect(screen.getAllByRole('link', { name: 'Settings' })).toHaveLength(1)
  expect(screen.getByRole('link', { name: 'Open Today' })).toHaveAttribute('href', '/')
  expect(screen.queryByText(/sign.in/i)).not.toBeInTheDocument()
  await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
  expect(retry).toHaveBeenCalledOnce()
})

test.each([false, true])(
  'unknown addresses retain recovery and show tabs only signed in (%s)',
  async (signedIn) => {
    server.use(
      http.get('/api/session', () =>
        signedIn
          ? HttpResponse.json({ id: 'google:test', expires: '2099-01-01T00:00:00Z' })
          : new HttpResponse(null, { status: 401 }),
      ),
    )
    const { default: NotFound } = await import('@/app/not-found')
    render(<NotFound />)
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    expect(screen.getAllByRole('heading')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    if (signedIn) {
      await screen.findByRole('navigation', { name: 'Primary' })
      for (const link of within(screen.getByRole('navigation', { name: 'Primary' })).getAllByRole(
        'link',
      )) {
        expect(link).not.toHaveAttribute('aria-current')
      }
    } else {
      expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Settings' })).not.toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'Open Today' })).toHaveAttribute('href', '/')
  },
)
