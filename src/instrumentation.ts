import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from '@/lib/sentry-config'

// Node.js and Edge server SDKs. Only Vercel Production sets the DSN; without it nothing starts.
export function register() {
  const options = sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN)
  if (options) Sentry.init(options)
}

// Server Component, route handler and proxy errors.
export const onRequestError = Sentry.captureRequestError
