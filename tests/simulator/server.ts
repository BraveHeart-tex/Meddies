// Serves the production build signed in, against an empty journey Worker, for the installed
// Home Screen app on the iPhone simulator. Safari and the Home Screen app keep separate
// cookie jars, and a test hook in product code is not allowed, so a local proxy on a fixed
// port adds the synthetic session cookie to every request: cookies ignore the port, and the
// proxy's origin is the one the Home Screen icon keeps across runs. `next start` gets the
// journey environment (journey-session.ts), so `.env.local` cannot narrow sign-in to the
// maintainer's email and `AUTH_URL` names the proxy.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import { createServer, type AddressInfo } from 'node:net'
import { productionBuild } from '../../scripts/production-build.mjs'
import { cleanupJourney, JourneyService } from '../browser/journey-server'
import { journeyEnv, ownerId, sessionCookieName, sessionToken } from '../browser/journey-session'
import { startJourneyWorker } from '../browser/journey-worker'

/** The Home Screen icon opens this port; another port needs the icon added again. */
export const DEFAULT_PORT = 4310

export type SimulatorServer = { origin: string; stop(): Promise<void> }

const runCommand = async (command: string, args: string[]) => {
  const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'] })
  const [code] = await once(child, 'close')
  if (code !== 0) throw new Error(`${command} ${args.join(' ')} exited ${code}`)
}

async function freePort() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address() as AddressInfo
  await new Promise((done) => probe.close(done))
  return port
}

/** Replace any session cookie in a request's Cookie header with `token`. */
export function withSessionCookie(header: string | undefined, token: string) {
  const kept = (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith(`${sessionCookieName}=`))
  return [...kept, `${sessionCookieName}=${token}`].join('; ')
}

/** A session token re-encoded before it expires, so a long `serve` stays signed in. */
function sessionSource(secret: string) {
  let current: { value: string; expires: number } | undefined
  return async () => {
    const now = Math.floor(Date.now() / 1000)
    if (!current || current.expires - now < 60) {
      const expires = now + 900
      current = { value: await sessionToken(secret, expires), expires }
    }
    return current.value
  }
}

function startCookieProxy(port: number, target: string, token: () => Promise<string>) {
  const upstream = new URL(target)
  const handler: http.RequestListener = async (request, response) => {
    const headers = {
      ...request.headers,
      cookie: withSessionCookie(request.headers.cookie, await token()),
    }
    const forward = http.request(
      {
        host: upstream.hostname,
        port: upstream.port,
        path: request.url,
        method: request.method,
        headers,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(response)
      },
    )
    forward.on('error', () => {
      if (!response.headersSent) response.writeHead(502)
      response.end()
    })
    request.pipe(forward)
  }
  // Safari may resolve localhost to either loopback address.
  const servers = ['127.0.0.1', '::1'].map((host) => http.createServer(handler).listen(port, host))
  return {
    ready: Promise.all(servers.map((server) => once(server, 'listening'))),
    close: () =>
      Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((done) => {
              server.closeAllConnections()
              server.close(() => done())
            }),
        ),
      ),
  }
}

/** Build when stale, then serve the signed-in app at `http://localhost:<port>`. */
export async function startSimulatorServer(port = DEFAULT_PORT): Promise<SimulatorServer> {
  console.log(await productionBuild({ run: runCommand }))
  await runCommand('pnpm', ['worker:build'])
  const secret = randomBytes(32).toString('base64url')
  const origin = `http://localhost:${port}`
  const worker = await startJourneyWorker()
  const service = new JourneyService([secret, worker.secret])
  let proxy: ReturnType<typeof startCookieProxy> | undefined
  const stop = () =>
    cleanupJourney([async () => proxy?.close(), () => service.stop(), () => worker.dispose()])
  try {
    await worker.startJourney(undefined)
    const nextPort = await freePort()
    service.start(() =>
      spawn(
        process.execPath,
        ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(nextPort)],
        {
          env: {
            ...journeyEnv({
              origin,
              secret,
              workerUrl: worker.url.toString(),
              workerSecret: worker.secret,
            }),
            NODE_ENV: 'production',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      ),
    )
    const token = sessionSource(secret)
    const nextOrigin = `http://127.0.0.1:${nextPort}`
    await service.waitUntilReady(
      nextOrigin,
      { cookie: `${sessionCookieName}=${await token()}`, ownerId },
      15_000,
    )
    proxy = startCookieProxy(port, nextOrigin, token)
    await proxy.ready
    return { origin, stop }
  } catch (error) {
    await stop().catch(() => {})
    throw error
  }
}
