// node scripts/profile-instrumentation.mjs [--off] builds with a loopback DSN or none.
// Each fresh Next server receives one first and five warm PATCHes, then an SDK error probe.
import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import Module, { createRequire } from 'node:module'
import { gunzipSync } from 'node:zlib'

const hostname = '127.0.0.1'
const port = 49782
const path = '/api/device-registration'
const marker = 'instrumentation profile probe'
const off = process.argv.includes('--off')

async function serve() {
  const require = createRequire(import.meta.url)
  const timing = { hook: 0 }
  const register = Module.register
  Module.register = function (...args) {
    const start = performance.now()
    const result = register(...args)
    timing.hook += performance.now() - start
    return result
  }
  // Time the built entry and register separately, including work before tracing starts.
  const load = Module.prototype.require
  Module.prototype.require = function (id) {
    if (timing.load !== undefined || !id.endsWith('/server/instrumentation.js'))
      return load.call(this, id)
    const start = performance.now()
    const entry = load.call(this, id)
    timing.load = performance.now() - start
    const wrapped = {
      ...entry,
      async register() {
        const begin = performance.now()
        await entry.register()
        timing.register = performance.now() - begin
      },
    }
    // Next can preload this module before reading it again for registration.
    require.cache[id].exports = wrapped
    return wrapped
  }
  await require('next/dist/cli/next-start').nextStart({ hostname, port })
  process.once('message', async () => {
    const sdk = require('@sentry/nextjs')
    assert.equal(Boolean(sdk.getClient()), !off)
    sdk.captureException(new Error(marker))
    if (!off) assert(await sdk.flush(5000))
    process.send(timing)
  })
  process.send('ready')
}

async function sample(events) {
  const child = fork(import.meta.filename, ['serve', ...process.argv.slice(2)], {
    env: { ...process.env, NEXT_RUNTIME: 'nodejs', NODE_ENV: 'production' },
  })
  const signal = AbortSignal.timeout(30000)
  try {
    const [ready] = await once(child, 'message', { signal })
    assert.equal(ready, 'ready')
    // Next uses localhost for the request URL. Omit Content-Type to stop at the
    // mutation guard (415), without credentials, storage or a filtered 403.
    const requests = []
    for (let i = 0; i < 6; i++) {
      const start = performance.now()
      const response = await fetch(`http://${hostname}:${port}${path}`, {
        method: 'PATCH',
        headers: { origin: `http://localhost:${port}` },
      })
      await response.text()
      requests.push(performance.now() - start)
      assert.equal(response.status, 415)
    }
    child.send('probe')
    const [timing] = await once(child, 'message', { signal })
    assert(Number.isFinite(timing.load + timing.register))
    const traces = events.filter(
      (e) => e.type === 'transaction' && e.transaction === 'PATCH ' + path,
    )
    if (off) assert.equal(events.length, 0)
    else {
      assert.equal(traces.length, requests.length)
      assert.equal(new Set(traces.map((e) => e.contexts.trace.trace_id)).size, requests.length)
      assert(events.some((e) => e.exception?.values.some((v) => v.value === marker)))
    }
    return {
      ...timing,
      startup: timing.load + timing.register,
      first: requests.shift(),
      warm: requests,
    }
  } finally {
    if (child.kill()) await once(child, 'exit')
  }
}

async function profile() {
  process.env.NEXT_PUBLIC_SENTRY_DSN = off ? '' : 'http://public@127.0.0.1:49781/1'
  process.env.SENTRY_AUTH_TOKEN = ''
  process.env.NEXT_TELEMETRY_DISABLED = '1'
  execFileSync('pnpm', ['build'], { stdio: 'inherit' })
  const events = []
  const receiver = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const data = Buffer.concat(chunks)
    const body = req.headers['content-encoding'] === 'gzip' ? gunzipSync(data) : data
    const lines = body.toString().trim().split('\n')
    for (let i = 1; i < lines.length; i += 2) events.push(JSON.parse(lines[i + 1]))
    res.end('{}')
  })
  receiver.listen(49781, hostname)
  await once(receiver, 'listening')
  try {
    const rows = []
    for (let i = 0; i < (off ? 1 : 15); i++) {
      events.length = 0
      rows.push(await sample(events))
    }
    console.log('metric count p50_ms p95_ms')
    for (const key of Object.keys(rows[0])) {
      const values = rows.flatMap((r) => r[key]).sort((a, b) => a - b)
      console.log(
        key,
        values.length,
        ...[0.5, 0.95].map((p) => values[Math.ceil(p * values.length) - 1].toFixed(1)),
      )
    }
  } finally {
    receiver.close()
  }
}

if (process.argv[2] === 'serve') await serve()
else await profile()
