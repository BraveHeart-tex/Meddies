// The synthetic Auth.js session and Next.js environment shared by browser journeys
// (fixtures.ts) and the installed-app simulator check (tests/simulator). No Google provider
// is used: the session cookie is encoded with a per-run secret the server is started with.
import { encode } from 'next-auth/jwt'

export const ownerId = 'google:browser-journey'
export const sessionEmail = 'approved@example.test'
export const sessionCookieName = 'authjs.session-token'

export const sessionToken = (secret: string, deadline: number, givenName?: string) =>
  encode({
    secret,
    salt: sessionCookieName,
    token: {
      sub: ownerId,
      email: sessionEmail,
      version: '1',
      deadline,
      ...(givenName && { givenName }),
    },
    maxAge: 900,
  })

/**
 * Environment for `next start` or `next dev`: the caller's environment without its Auth.js
 * and Worker values, so `.env.local` cannot narrow sign-in to the maintainer's email.
 */
export function journeyEnv(options: {
  origin: string
  /** The session secret; without it nobody can sign in. */
  secret?: string
  workerUrl?: string
  workerSecret?: string
}) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !key.startsWith('AUTH_') &&
        !['MEDICINES_WORKER_URL', 'MEDICINES_WORKER_SECRET'].includes(key),
    ),
  )
  const { origin, secret, workerUrl, workerSecret } = options
  return {
    ...env,
    MEDICINES_WORKER_URL: workerUrl ?? '',
    MEDICINES_WORKER_SECRET: workerSecret ?? '',
    AUTH_URL: origin,
    AUTH_SECRET: secret ?? '',
    AUTH_GOOGLE_ID: secret ? 'synthetic-client' : '',
    AUTH_GOOGLE_SECRET: secret ? 'synthetic-secret' : '',
    AUTH_ALLOWED_EMAILS: secret ? sessionEmail : '',
    AUTH_SESSION_VERSION: secret ? '1' : '',
  }
}
