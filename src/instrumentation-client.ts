import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from '@/lib/sentry-config'

// The browser sends to Sentry directly: no tunnel route. Default integrations only; Session
// Replay, the feedback widget and Logs stay off.
const options = sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN)
if (options) Sentry.init(options)

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
