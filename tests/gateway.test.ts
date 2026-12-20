import type { MedicineCommand } from '../src/features/medicines/contract'
import type { DoseRecord } from '../src/features/schedules/contract'
import assert from 'node:assert/strict'
import { captureException } from '@sentry/nextjs'
import { afterEach, describe, test, vi } from 'vitest'
import { ApplicationError } from '../src/lib/application-error'
import { failure } from '../src/lib/http'
import { send as medicineSend } from '../src/features/medicines/server'
import { send as scheduleSend } from '../src/features/schedules/server'
import { installSyntheticWorker } from './helpers/synthetic-worker'

// Gateway transport and decoding. Request bodies and invalid input: gateway-routes.test.ts.
// Replace server-only wiring, leaving the feature gateways and transport intact.
vi.mock('server-only', () => ({}))
vi.mock('@/features/auth/server', () => import('./helpers/server-wiring'))
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))
installSyntheticWorker()
const list: Extract<MedicineCommand, { operation: 'list' }> = {
  operation: 'list',
  ownerId: 'google:test',
}
test('gateway preserves Worker status mapping and hides network, redirect and JSON failures', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    for (const [upstream, status, code] of [
      [400, 400, 'validation'],
      [409, 409, 'conflict'],
      [401, 503, 'unavailable'],
      [500, 503, 'unavailable'],
    ] as const) {
      globalThis.fetch = async () => new Response('{}', { status: upstream })
      await assert.rejects(() => medicineSend(list), { status, code })
      if (upstream === 401 || upstream === 500)
        assert.deepEqual(logged.mock.calls.at(-1), [
          { kind: 'medicine_gateway_failure', cause: 'http', status: upstream },
        ])
      else assert.equal(logged.mock.calls.length, 0)
    }
    for (const [error, cause] of [
      [new DOMException('private timeout detail', 'TimeoutError'), 'timeout'],
      [new TypeError('private network detail'), 'network'],
    ] as const) {
      globalThis.fetch = async () => {
        throw error
      }
      await assert.rejects(() => medicineSend(list), { status: 503 })
      assert.deepEqual(logged.mock.calls.at(-1), [
        { kind: 'medicine_gateway_failure', cause, status: null },
      ])
    }
    globalThis.fetch = async () => new Response('{')
    await assert.rejects(() => medicineSend(list), { status: 503 })
    assert.deepEqual(logged.mock.calls.at(-1), [
      { kind: 'medicine_gateway_failure', cause: 'response', status: null },
    ])
    globalThis.fetch = async () =>
      Object.assign(new Response('{}'), {
        json: async () => {
          throw new DOMException('private body timeout', 'TimeoutError')
        },
      })
    await assert.rejects(() => medicineSend(list), { status: 503 })
    assert.deepEqual(logged.mock.calls.at(-1), [
      { kind: 'medicine_gateway_failure', cause: 'timeout', status: null },
    ])
    assert.equal(logged.mock.calls.length, 6)
  } finally {
    logged.mockRestore()
  }
})
test('unexpected 503 failures are reported once with their cause; expected responses never are', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const reported = vi.mocked(captureException)
  reported.mockClear()
  const route = async () => {
    const error = await medicineSend(list).catch((caught: unknown) => caught)
    return { error, response: failure(error, 'medicine_request_failure') }
  }
  try {
    for (const upstream of [400, 404, 409]) {
      globalThis.fetch = async () => new Response('{}', { status: upstream })
      assert.equal((await route()).response.status, upstream)
    }
    assert.equal(reported.mock.calls.length, 0)

    // Reported by the gateway with its cause, then not again by the route that maps it.
    globalThis.fetch = async () => new Response('{}', { status: 500 })
    const storage = await route()
    assert.equal(storage.response.status, 503)
    assert.deepEqual(reported.mock.calls, [
      [
        storage.error,
        { tags: { failure: 'medicine_gateway_failure', cause: 'http', status: 500 } },
      ],
    ])
    assert.equal(((storage.error as Error).cause as Error).message, 'storage')

    globalThis.fetch = async () => Response.json({ medicines: 'not a list' })
    const decoding = await route()
    assert.equal(decoding.response.status, 503)
    assert.deepEqual(reported.mock.calls.at(-1), [
      decoding.error,
      { tags: { failure: 'medicine_gateway_failure' } },
    ])

    // A 503 nothing reported yet, and an unexpected error, are reported by the route.
    for (const error of [new ApplicationError('unavailable', 503), new Error('route failure')]) {
      assert.equal(failure(error, 'medicine_request_failure').status, 503)
      assert.deepEqual(reported.mock.calls.at(-1), [
        error,
        { tags: { failure: 'medicine_request_failure' } },
      ])
    }
    assert.equal(reported.mock.calls.length, 4)
  } finally {
    logged.mockRestore()
  }
})
test('gateway applies private capability, no-store, timeout and redirect rejection', async () => {
  globalThis.fetch = async (url, options) => {
    assert.equal((url as URL).href, 'https://worker.test/medicines')
    assert.equal(options!.method, 'POST')
    assert.equal(
      (options!.headers as Record<string, string>).Authorization,
      'Bearer synthetic-capability',
    )
    assert.equal(options!.cache, 'no-store')
    assert.equal(options!.redirect, 'error')
    assert.ok(options!.signal instanceof AbortSignal)
    assert.deepEqual(JSON.parse(options!.body as string), list)
    return Response.json({ medicines: [] })
  }
  assert.deepEqual(await medicineSend(list), [])
})
test('feature decoders answer unavailable for malformed medicine lists, actions and delete receipts', async () => {
  const action = {
    actionId: '10000000-0000-4000-8000-000000000001',
    medicineId: '10000000-0000-4000-8000-000000000002',
    expectedRevision: 0,
  }
  const commands: MedicineCommand[] = [
    list,
    { ...list, operation: 'archive', archive: action },
    { ...list, operation: 'restore', restore: action },
    { ...list, operation: 'stockOff', stock: action },
  ]
  for (const command of commands) {
    for (const payload of [null, [], {}, { medicines: null }, { medicines: [{ stock: {} }] }]) {
      globalThis.fetch = async () => Response.json(payload)
      await assert.rejects(() => medicineSend(command), { status: 503, code: 'unavailable' })
    }
  }
  for (const deletion of [null, {}, { ...action, deletedAt: 'invalid' }]) {
    globalThis.fetch = async () => Response.json({ deletion })
    await assert.rejects(() => medicineSend({ ...list, operation: 'delete', deletion: action }), {
      status: 503,
      code: 'unavailable',
    })
  }
  for (const payload of [
    null,
    {},
    { schedules: [{}], records: [] },
    { schedules: [], records: [{}] },
  ] as const) {
    globalThis.fetch = async () => Response.json(payload)
    await assert.rejects(
      () => scheduleSend({ ...list, operation: 'listOutcomes', date: '2026-11-06' }),
      { status: 503 },
    )
  }
})

test('scheduled dose decoding preserves re-log revisions, snapshots and Clear dose receipts', async () => {
  const record: DoseRecord = {
    scheduleId: '10000000-0000-4000-8000-000000000001',
    dueAt: '2026-11-06T06:00:00.000Z',
    takenAt: '2026-11-06T06:05:00.000Z',
    quantity: 1,
    outcome: 'Taken',
    revision: 2,
    actionId: '10000000-0000-4000-8000-000000000002',
    strengthRevisionId: '10000000-0000-4000-8000-000000000003',
    strength: '250 mg',
    medicineLabel: 'Earlier',
    unit: 'tablet',
  }
  globalThis.fetch = async () => Response.json({ schedules: [], records: [record] })
  const { revision, actionId, ...legacy } = record
  assert.deepEqual(
    await scheduleSend({ operation: 'recordTaken', ownerId: list.ownerId, record: legacy }),
    { records: [record] },
  )
  assert.deepEqual(await scheduleSend({ ...list, operation: 'listOutcomes', date: '2026-11-06' }), {
    schedules: [],
    records: [record],
    unscheduledDoses: [],
  })
  assert.equal(revision, 2)
  const cleared = {
    scheduleId: record.scheduleId,
    dueAt: record.dueAt,
    actionId: actionId!,
    revision: 3,
    clearedAt: '2026-11-06T06:20:00.000Z',
  }
  globalThis.fetch = async () => Response.json({ cleared })
  assert.deepEqual(
    await scheduleSend({
      operation: 'clearDose',
      ownerId: list.ownerId,
      clear: {
        scheduleId: record.scheduleId,
        dueAt: record.dueAt,
        actionId: actionId!,
        expectedRevision: 2,
        expectedOutcome: 'Taken',
      },
    }),
    { cleared },
  )
})

test('transport uses a ten-second deadline and rejects missing or insecure configuration', async () => {
  const timeout = AbortSignal.timeout
  AbortSignal.timeout = (milliseconds) => {
    assert.equal(milliseconds, 10000)
    return new AbortController().signal
  }
  try {
    globalThis.fetch = async () => Response.json({ medicines: [] })
    assert.deepEqual(await medicineSend(list), [])
    globalThis.fetch = async () => assert.fail('invalid configuration must not reach fetch')
    for (const url of ['', 'http://worker.test', 'not a url']) {
      process.env.MEDICINES_WORKER_URL = url
      await assert.rejects(() => medicineSend(list), { status: 503 })
    }
  } finally {
    AbortSignal.timeout = timeout
    process.env.MEDICINES_WORKER_URL = 'https://worker.test'
  }
})

test('malformed Worker save fields are unavailable while genuine rejections remain validation errors', async () => {
  const command: MedicineCommand = {
    operation: 'save',
    ownerId: list.ownerId,
    medicine: {
      id: '10000000-0000-4000-8000-000000000001',
      label: 'Iron',
      strength: null,
      unit: 'tablet',
    },
  }
  for (const medicines of [[{}], [{ ...command.medicine, unit: 'invalid' }]]) {
    globalThis.fetch = async () => Response.json({ medicines })
    await assert.rejects(() => medicineSend(command), { status: 503, code: 'unavailable' })
  }
  globalThis.fetch = async () => new Response('{}', { status: 400 })
  await assert.rejects(() => medicineSend(command), { status: 400, code: 'validation' })
})

test('schedule gateway preserves Interval hours and normalizes legacy Clock schedules', async () => {
  const schedule = {
    id: '10000000-0000-4000-8000-000000000001',
    medicineId: '10000000-0000-4000-8000-000000000002',
    startDate: '2026-11-03',
    times: [{ time: '22:17', quantity: 1 }],
    confirmedAt: '2026-11-03T18:00:00.000Z',
  }
  for (const intervalHours of [null, 7]) {
    globalThis.fetch = async () =>
      Response.json({ schedules: [{ ...schedule, intervalHours }], records: [] })
    const decoded = await scheduleSend({
      operation: 'listOutcomes',
      ownerId: list.ownerId,
      date: '2026-11-03',
    })
    assert.equal(decoded.schedules[0].intervalHours, intervalHours)
  }
  globalThis.fetch = async () => Response.json({ schedules: [schedule], records: [] })
  assert.equal(
    (await scheduleSend({ operation: 'listOutcomes', ownerId: list.ownerId, date: '2026-11-03' }))
      .schedules[0].intervalHours,
    null,
  )
})

describe('Access service credentials', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  function configure() {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('MEDICINES_WORKER_URL', 'https://api.meddies.borakaraca.dev')
    vi.stubEnv('MEDICINES_WORKER_SECRET', 'synthetic-worker-bearer')
    vi.stubEnv('WORKER_ACCESS_CLIENT_ID', 'synthetic-access-id')
    vi.stubEnv('WORKER_ACCESS_CLIENT_SECRET', 'synthetic-access-secret')
  }

  test('the gateway sends server Access credentials alongside the existing bearer without redirects', async () => {
    configure()
    const command = { operation: 'list' as const, ownerId: 'google:synthetic' }
    const fetch = vi.fn(async (url: URL | RequestInfo, options?: RequestInit) => {
      const headers = new Headers(options?.headers)
      assert.equal(new URL(String(url)).origin, 'https://api.meddies.borakaraca.dev')
      assert.equal(headers.get('CF-Access-Client-Id'), 'synthetic-access-id')
      assert.equal(headers.get('CF-Access-Client-Secret'), 'synthetic-access-secret')
      assert.equal(headers.get('Authorization'), 'Bearer synthetic-worker-bearer')
      assert.equal(options?.redirect, 'error')
      assert.equal(options?.cache, 'no-store')
      assert.deepEqual(JSON.parse(options?.body as string), command)
      return Response.json({ medicines: [] })
    })
    vi.stubGlobal('fetch', fetch)
    assert.deepEqual(await medicineSend(command), [])
    assert.equal(fetch.mock.calls.length, 1)
  })

  test('missing or partial production Access credentials stop before any network call and stay out of logs', async () => {
    configure()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const [id, secret] of [
      ['', ''],
      ['synthetic-access-id', ''],
      ['', 'synthetic-access-secret'],
    ]) {
      vi.stubEnv('WORKER_ACCESS_CLIENT_ID', id)
      vi.stubEnv('WORKER_ACCESS_CLIENT_SECRET', secret)
      await assert.rejects(medicineSend({ operation: 'list', ownerId: 'google:synthetic' }), {
        code: 'unavailable',
        status: 503,
      })
    }
    assert.equal(fetch.mock.calls.length, 0)
    assert.doesNotMatch(JSON.stringify(log.mock.calls), /synthetic-access/)
  })

  test('local Worker development omits Access credentials even when inherited from the shell', async () => {
    configure()
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('WORKER_ACCESS_CLIENT_SECRET', '')
    const fetch = vi.fn(async (_url: URL | RequestInfo, options?: RequestInit) => {
      const headers = new Headers(options?.headers)
      assert.equal(headers.get('CF-Access-Client-Id'), null)
      assert.equal(headers.get('CF-Access-Client-Secret'), null)
      assert.equal(headers.get('Authorization'), 'Bearer synthetic-worker-bearer')
      return Response.json({ medicines: [] })
    })
    vi.stubGlobal('fetch', fetch)
    for (const url of ['http://localhost:8787', 'http://127.0.0.1:8787']) {
      vi.stubEnv('MEDICINES_WORKER_URL', url)
      assert.deepEqual(await medicineSend({ operation: 'list', ownerId: 'google:synthetic' }), [])
    }
    assert.equal(fetch.mock.calls.length, 2)
  })
})
