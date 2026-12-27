import type { Event } from '@sentry/nextjs'
import { expect, test } from 'vitest'
import {
  isWarmupRequest,
  scrubBreadcrumb,
  scrubEvent,
  sentryOptions,
} from '../src/lib/sentry-config'

// Every value here is private: none may survive the filter anywhere in the event.
const barcode = '8690000000017'
const medicine = 'Aspirin 100 mg'
const privateValues = [
  barcode,
  medicine,
  'google:1234',
  'owner@example.com',
  '203.0.113.7',
  'session-cookie',
  'Bearer secret',
  'returnTo',
  'provider-token',
  'stock-key',
]

const catalogPath = `/api/catalog-products?barcode=${barcode}`

function privateEvent(): Event {
  return {
    user: { id: 'google:1234', email: 'owner@example.com', ip_address: '203.0.113.7' },
    request: {
      method: 'GET',
      url: `https://meddies.test${catalogPath}`,
      query_string: `barcode=${barcode}`,
      headers: { Cookie: 'session-cookie', Authorization: 'Bearer secret' },
      cookies: { session: 'session-cookie' },
      data: { label: medicine },
      env: { REMOTE_ADDR: '203.0.113.7' },
    },
    transaction: `/medications?returnTo=${barcode}`,
    extra: { body: medicine },
    tags: { failure: 'medicine_gateway_failure', url: `https://meddies.test${catalogPath}` },
    contexts: {
      response: { status_code: 503, headers: { 'set-cookie': 'session-cookie' }, body: medicine },
      nextjs: { request_path: catalogPath, route_type: 'route' },
      trace: {
        trace_id: 'a'.repeat(32),
        span_id: 'b'.repeat(16),
        data: { 'url.query': `?barcode=${barcode}`, 'client.address': '203.0.113.7' },
      },
    },
    breadcrumbs: [
      { category: 'ui.click', message: `button[aria-label="Take ${medicine}"]` },
      { category: 'console', message: `Saved ${medicine}` },
      { category: 'fetch', data: { method: 'GET', url: catalogPath, status_code: 200 } },
      { category: 'navigation', data: { from: '/?returnTo=%2Fhistory', to: '/medications' } },
    ],
    exception: {
      values: [
        {
          type: 'SyntaxError',
          value: `Unexpected token 'A', "${medicine}" is not valid JSON`,
          stacktrace: { frames: [{ filename: 'app:///page.js', vars: { label: medicine } }] },
        },
        {
          type: 'Error',
          value: 'Private query needs an explicit handoff policy: ["stock-key","google:1234"]',
        },
        { type: 'TypeError', value: `Failed to fetch https://meddies.test${catalogPath}` },
      ],
    },
    spans: [
      {
        span_id: 'c'.repeat(16),
        trace_id: 'a'.repeat(32),
        start_timestamp: 0,
        status: 'ok',
        description: `GET ${catalogPath}`,
        data: {
          'url.full': `https://meddies.test${catalogPath}`,
          'http.query': `barcode=${barcode}`,
          'http.request.header.cookie': 'session-cookie',
          'user_agent.original': 'Safari',
        },
      },
    ],
  }
}

test('errors, traces and breadcrumbs keep only data free of private details', () => {
  const event = scrubEvent(privateEvent())
  const sent = JSON.stringify(event)
  for (const value of privateValues) expect(sent, value).not.toContain(value)
  expect(event.user).toBeUndefined()
  expect(event.request).toEqual({ method: 'GET', url: 'https://meddies.test/api/catalog-products' })
  expect(event.transaction).toBe('/medications')
  expect(event.breadcrumbs?.map((breadcrumb) => breadcrumb.category)).toEqual([
    'fetch',
    'navigation',
  ])
  expect(event.exception?.values?.map((exception) => exception.value)).toEqual([
    'Unreadable JSON',
    'Private query needs an explicit handoff policy',
    'Failed to fetch https://meddies.test/api/catalog-products',
  ])
  // Diagnostic fields stay.
  expect(event.breadcrumbs?.[0].data).toEqual({
    method: 'GET',
    url: '/api/catalog-products',
    status_code: 200,
  })
  expect(event.spans?.[0].data).toEqual({ 'url.full': 'https://meddies.test/api/catalog-products' })
  expect(event.tags?.failure).toBe('medicine_gateway_failure')
  expect(event.contexts?.response).toEqual({ status_code: 503 })
  expect(event.spans?.[0].description).toBe('GET /api/catalog-products')
})

const installation = 'c' + 'x'.repeat(21)
const token = installation + ':APA91b' + 'y'.repeat(64)

test.each([
  installation,
  installation.replace('c', '%63'),
  token,
  encodeURIComponent(token),
  'z'.repeat(32),
])('Sentry removes private path segments across all hooks (case %#)', (segment) => {
  const options = sentryOptions('https://key@sentry.test/1')!
  const path = `/projects/demo/installations/${segment}/status`
  const url = `https://service.test${path}?barcode=${barcode}`
  const breadcrumb = { category: 'http', message: `GET ${url}`, data: { url } }
  const event: Event = {
    request: { url },
    transaction: path,
    message: `Failed: ${url}`,
    logentry: { message: path },
    exception: { values: [{ value: `Request failed (${path})` }] },
    tags: { url },
    contexts: { service: { data: { path, nested: [[[[[url]]]]] } } },
    breadcrumbs: [breadcrumb],
    spans: [
      {
        ...privateEvent().spans![0],
        description: `GET ${path}`,
        data: { 'url.full': url, 'http.target': path },
      },
    ],
  }
  for (const sent of [
    options.beforeBreadcrumb(breadcrumb),
    options.beforeSend(structuredClone(event)),
    options.beforeSendTransaction(structuredClone(event)),
  ]) {
    const serialized = JSON.stringify(sent)
    expect(serialized).not.toContain(segment)
    expect(serialized).not.toContain(barcode)
    expect(serialized).toContain('/projects/demo/installations/[Filtered]/status')
  }
})

test('sign-in provider errors are replaced by one generic error', () => {
  const providerError = Object.assign(new Error('provider-token rejected'), {
    type: 'CallbackRouteError',
    kind: 'error',
  })
  const event = scrubEvent(
    {
      exception: {
        values: [
          { type: 'OAuthCallbackError', value: 'provider-token for owner@example.com' },
          { type: 'CallbackRouteError', value: 'provider-token rejected' },
        ],
      },
    },
    { originalException: providerError },
  )
  expect(event.exception?.values).toEqual([{ type: 'AuthError', value: 'auth_failure' }])
})

test('breadcrumbs outside requests and navigation are dropped as they are recorded', () => {
  expect(scrubBreadcrumb({ category: 'ui.input', message: medicine })).toBeNull()
  expect(scrubBreadcrumb({ category: 'fetch', data: { url: catalogPath } })).toEqual({
    category: 'fetch',
    message: undefined,
    data: { url: '/api/catalog-products' },
  })
})

test('Sentry is off without a DSN, traces every request and collects no private data', () => {
  expect(sentryOptions(undefined)).toBeUndefined()
  expect(sentryOptions('')).toBeUndefined()
  const options = sentryOptions('https://key@o1.ingest.de.sentry.io/1')!
  expect(options.tracesSampleRate).toBe(1)
  expect(options).not.toHaveProperty('tunnel')
  expect(options).not.toHaveProperty('integrations')
  expect(options).not.toHaveProperty('enableLogs')
  expect(options.dataCollection).toMatchObject({
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
  })
  expect(options.beforeSend).toBe(scrubEvent)
  expect(options.beforeSendTransaction).toBe(scrubEvent)
  expect(options.beforeBreadcrumb).toBe(scrubBreadcrumb)
})

test.each([
  ['GET', '/', 'cron-job-org', true],
  ['GET', '/', undefined, false],
  ['GET', '/', 'other', false],
  ['POST', '/', 'cron-job-org', false],
  ['GET', '/other', 'cron-job-org', false],
] as const)('warm-up classification for %s %s with marker %s', (method, path, marker, expected) => {
  const headers = marker ? { 'x-meddies-warmup': marker } : undefined
  const request = { method, url: 'https://meddies.test' + path, headers }
  expect(isWarmupRequest(request)).toBe(expected)
})
