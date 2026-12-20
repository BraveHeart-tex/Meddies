// Reports unexpected failures to Sentry, each error at most once. The data filter in
// sentry-config.ts removes private data; Sentry sends nothing without a DSN.
import { captureException } from '@sentry/nextjs'
import { ApplicationError } from './application-error'

// Shared across bundles, so instrumentation and route code agree an error was reported.
const reportedMark = Symbol.for('meddies.failureReported')
type Context = Record<string, string | number | null>

export function reportFailure(error: unknown, failure: string, context: Context = {}) {
  if (error && typeof error === 'object') {
    if (reportedMark in error) return
    Object.defineProperty(error, reportedMark, { value: true })
  }
  captureException(error, { tags: { failure, ...context } })
}

/** The 503 `unavailable` failure, reported with the error that caused it. */
export function reportUnavailable(failure: string, cause?: unknown, context?: Context) {
  const error = new ApplicationError('unavailable', 503, { cause })
  reportFailure(error, failure, context)
  return error
}
