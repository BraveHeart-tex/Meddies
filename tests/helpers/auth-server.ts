import type { ChildProcess } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import type { JWT } from 'next-auth/jwt'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll } from 'vitest'
import { encode } from 'next-auth/jwt'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { applyD1Migrations } from './d1-migrations.mjs'

// The production server and a local Worker/D1, one pair per test file.
// Synthetic signed cookies prove session authorization, never Google identity verification.
const secret = randomBytes(32).toString('base64url')
export const salt = 'authjs.session-token'
export const workerSecret = randomBytes(32).toString('base64url')
let child: ChildProcess | undefined
export let worker: Miniflare
export let base: string

export const valid = () => ({
  sub: 'google:synthetic-subject',
  email: 'approved@example.test',
  version: '1',
  deadline: Math.floor(Date.now() / 1000) + 60,
})
export const cookie = async (claims: JWT, maxAge = 120) =>
  `${salt}=${await encode({ secret, salt, token: claims, maxAge })}`
export const request = (path: string, options: RequestInit = {}) =>
  fetch(`${base}${path}`, { redirect: 'manual', ...options })

async function stopServer() {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await once(child, 'exit')
  }
}

/** Starts the server, replacing a running one, and waits until `path` answers `status`. */
export async function startServer(
  settings: Record<string, string>,
  ready: { path: string; status: number },
) {
  await stopServer()
  // Do not inherit any real auth configuration from the invoking environment.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('AUTH_')),
  ) as NodeJS.ProcessEnv
  child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', new URL(base).port],
    { env: { ...env, AUTH_URL: base, ...settings }, stdio: 'ignore' },
  )
  for (let i = 0; i < 100; i++) {
    assert.equal(child.exitCode, null, 'production server must remain running')
    try {
      if ((await request(ready.path)).status === ready.status) return
    } catch {
      /* Server is still starting. */
    }
    await delay(100)
  }
  assert.fail('production server did not become ready')
}

/** Runs the configured server and its Worker for the test file that calls this. */
export function installAuthServer() {
  beforeAll(async () => {
    worker = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        scriptPath: '.worker-build/index.js',
        compatibilityDate: '2026-11-03',
        d1Databases: ['DB'],
        bindings: { MEDICINES_WORKER_SECRET: workerSecret },
      }),
    )
    await applyD1Migrations(await worker.getD1Database('DB'))
    const workerUrl = await worker.ready
    const listener = createServer()
    listener.listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const port = (listener.address() as AddressInfo).port
    await new Promise((resolve) => listener.close(resolve))
    base = `http://localhost:${port}`
    await startServer(
      {
        MEDICINES_WORKER_URL: workerUrl.toString(),
        MEDICINES_WORKER_SECRET: workerSecret,
        AUTH_SECRET: secret,
        AUTH_GOOGLE_ID: 'synthetic-client',
        AUTH_GOOGLE_SECRET: 'synthetic-secret',
        AUTH_ALLOWED_EMAILS: ' approved@example.test, , Second@Example.test ',
        AUTH_SESSION_VERSION: '1',
      },
      { path: '/api/session', status: 401 },
    )
  })

  afterAll(async () => {
    await worker?.dispose()
    await stopServer()
  })
}
