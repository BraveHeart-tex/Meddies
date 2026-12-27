// Runtime-neutral Sentry options and the one data filter every Sentry event passes through.
// Sentry never receives identity, IP addresses, bodies, headers, cookies, query strings or
// medication details: docs/product/platform.md#approved-operations-privacy-and-recovery-requirements.
import type { Breadcrumb, Event, EventHint } from '@sentry/nextjs'

const handoffPrefix = 'Private query needs an explicit handoff policy'
// An absolute URL or a path, then its query string. The barcode travels in a query string.
const urlQuery = /((?:[a-z][a-z\d+.-]*:\/\/[^\s?#"'<>]*)|(?:\/[^\s?#"'<>]*))\?[^\s#"'<>]*/gi
// Keys that hold private request, response or identity data in contexts, tags and span data.
const privateKey = /query|header|cookie|body|client\.address|ip_address|^ip$|user|email/i
// Click and input breadcrumbs carry element labels, which name medicines; console text is
// free-form. Only request and navigation breadcrumbs are kept.
const keptBreadcrumbs = new Set(['navigation', 'fetch', 'xhr', 'http'])

// Match the Device registration contract, including opaque tokens without a colon.
// Decode only candidate segments for comparison so safe URLs retain their spelling.
const privateSegment = /^[c-f][A-Za-z0-9_-]{21}$|[A-Za-z0-9_:-]{32,}/
const pathSegment = /\/((?:[A-Za-z0-9_:-]|%[a-fA-F0-9]{2})+)/g

function scrubUrls(text: string) {
  return text.replace(urlQuery, '$1').replace(pathSegment, (match, segment: string) => {
    const decoded = segment.replace(/%([a-fA-F0-9]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    return privateSegment.test(decoded) ? '/[Filtered]' : match
  })
}

function scrubText(text: string) {
  // JSON parse errors quote the response body they could not read.
  if (/JSON/.test(text)) return 'Unreadable JSON'
  // The handoff error names the query key, which can carry private identifiers.
  if (text.startsWith(handoffPrefix)) return handoffPrefix
  return scrubUrls(text)
}

function scrubValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value)
  if (!value || typeof value !== 'object') return value
  if (depth > 6) return '[Filtered]'
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1))
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !privateKey.test(key))
      .map(([key, item]) => [key, scrubValue(item, depth + 1)]),
  )
}

function scrubRecord<T>(value: T): T {
  return (value === undefined ? value : scrubValue(value)) as T
}

/** Auth.js errors carry provider responses, which can contain credentials. */
function isAuthError(error: unknown) {
  return (
    error instanceof Error &&
    typeof (error as { type?: unknown }).type === 'string' &&
    ['error', 'signIn'].includes((error as { kind?: unknown }).kind as string)
  )
}

export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (!breadcrumb.category || !keptBreadcrumbs.has(breadcrumb.category)) return null
  return {
    ...breadcrumb,
    message: breadcrumb.message && scrubText(breadcrumb.message),
    data: scrubRecord(breadcrumb.data),
  }
}

export function scrubEvent<T extends Event>(event: T, hint?: EventHint): T {
  delete event.user
  delete event.extra
  if (event.request)
    event.request = {
      method: event.request.method,
      url: event.request.url && scrubUrls(event.request.url),
    }
  if (event.message) event.message = scrubText(event.message)
  if (event.logentry)
    event.logentry = { message: event.logentry.message && scrubText(event.logentry.message) }
  if (event.transaction) event.transaction = scrubUrls(event.transaction)
  event.tags = scrubRecord(event.tags)
  event.contexts = scrubRecord(event.contexts)
  event.breadcrumbs = event.breadcrumbs?.flatMap((breadcrumb) => scrubBreadcrumb(breadcrumb) ?? [])
  if (event.exception?.values) {
    // Never report the original sign-in error, nor any error it caused or wraps.
    if (isAuthError(hint?.originalException))
      event.exception.values = [{ type: 'AuthError', value: 'auth_failure' }]
    for (const exception of event.exception.values) {
      if (exception.value) exception.value = scrubText(exception.value)
      exception.stacktrace?.frames?.forEach((frame) => delete frame.vars)
    }
  }
  event.spans = event.spans?.map((span) => ({
    ...span,
    description: span.description && scrubUrls(span.description),
    data: scrubRecord(span.data),
  }))
  return event
}

/** Options shared by the browser, Node.js and Edge SDKs; `undefined` turns sending off. */
export function sentryOptions(dsn: string | undefined) {
  if (!dsn) return undefined
  return {
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT,
    tracesSampleRate: 1,
    // Transaction events, so `beforeSendTransaction` filters every span before it is sent.
    traceLifecycle: 'static' as const,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  }
}

/** Match the scheduler's opt-in marker locally, before Sentry discards request headers. */
export function isWarmupRequest(request: NonNullable<Event['request']>) {
  return (
    request.method === 'GET' &&
    request.headers?.['x-meddies-warmup'] === 'cron-job-org' &&
    !!request.url &&
    URL.parse(request.url)?.pathname === '/'
  )
}
