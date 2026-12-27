import * as Sentry from '@sentry/nextjs'
import { isWarmupRequest, sentryOptions } from '@/lib/sentry-config'

// Node.js and Edge server SDKs. Only Vercel Production sets the DSN; without it nothing starts.
export function register() {
  const options = sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN)
  if (!options) return
  const client = Sentry.init({
    ...options,
    // Next.js emits request spans directly. No external server library here needs
    // Sentry's runtime module transforms, which start a loader thread during register.
    enableRuntimeChannelInjection: false,
  })
  client?.on('httpServerRequest', (_req, _res, request) => {
    if (isWarmupRequest(request)) Sentry.getIsolationScope().setTag('traffic', 'warmup')
  })
}

// Server Component, route handler and proxy errors.
export const onRequestError = Sentry.captureRequestError
