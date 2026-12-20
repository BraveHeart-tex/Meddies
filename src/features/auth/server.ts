import 'server-only'

import NextAuth from 'next-auth'
import { reportFailure } from '@/lib/failure-report'
import Google from 'next-auth/providers/google'
import { acceptsGoogleProfile, allowedEmails, isAllowedEmail } from './allowlist'
import { callbackReturnTo } from './return-to'

const lifetimeSeconds = 7 * 24 * 60 * 60
const sessionVersion = () => process.env.AUTH_SESSION_VERSION || '1'

export function authConfigured() {
  try {
    const url = new URL(process.env.AUTH_URL || '')
    return Boolean(
      (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost')) &&
      url.pathname === '/' &&
      !url.username &&
      !url.password &&
      process.env.AUTH_SECRET &&
      process.env.AUTH_GOOGLE_ID &&
      process.env.AUTH_GOOGLE_SECRET &&
      allowedEmails().length > 0,
    )
  } catch {
    return false
  }
}

export const { handlers, auth } = NextAuth({
  providers: [
    Google({
      authorization: { params: { scope: 'openid email profile', prompt: 'select_account' } },
      checks: ['pkce', 'state'],
    }),
  ],
  session: { strategy: 'jwt', maxAge: lifetimeSeconds },
  pages: { signIn: '/', error: '/sign-in/error' },
  // Provider errors can contain credentials or personal information. Log and report only a
  // generic event, named by Auth.js's fixed error type. A refused account is expected.
  logger: {
    error(error) {
      console.error('auth_failure')
      const type = 'type' in error && typeof error.type === 'string' ? error.type : 'unknown'
      if (type !== 'AccessDenied')
        reportFailure(new Error('auth_failure'), 'auth_failure', { type })
    },
    warn() {
      console.warn('auth_warning')
    },
    debug() {},
  },
  callbacks: {
    redirect({ url, baseUrl }) {
      return new URL(callbackReturnTo(url, baseUrl), baseUrl).href
    },
    signIn({ account, profile }) {
      return Boolean(
        authConfigured() && account?.provider === 'google' && acceptsGoogleProfile(profile),
      )
    },
    jwt({ token, account, profile }) {
      // Session lifetime is real time by design, never the scheduling clock journeys freeze.
      if (account) {
        if (account.provider !== 'google' || !profile?.sub) return null
        return {
          sub: `google:${profile.sub}`,
          email: profile.email?.toLowerCase(),
          givenName:
            typeof profile.given_name === 'string' && profile.given_name.trim()
              ? profile.given_name.trim()
              : undefined,
          deadline: Math.floor(Date.now() / 1000) + lifetimeSeconds,
          version: sessionVersion(),
        }
      }
      // Ignore client session updates. Authorization comes exclusively from signed claims.
      if (
        !authConfigured() ||
        !isAllowedEmail(token.email) ||
        token.version !== sessionVersion() ||
        typeof token.sub !== 'string' ||
        !/^google:.+/.test(token.sub) ||
        typeof token.deadline !== 'number' ||
        !Number.isFinite(token.deadline) ||
        Date.now() >= token.deadline * 1000
      )
        return null
      return token
    },
    session({ token }) {
      // Expose only the optional first name needed for Today; identity stays the stable subject.
      return {
        user: {
          id: token.sub!,
          ...(typeof token.givenName === 'string' && token.givenName.trim()
            ? { givenName: token.givenName }
            : {}),
        },
        expires: new Date(Number(token.deadline) * 1000).toISOString(),
      }
    },
  },
})

/** Authenticate inside each operation, then scope queries/writes to this ID. */
export async function requireUser(ownerId?: string) {
  const session = authConfigured() ? await auth() : null
  if (!session?.user?.id) throw new Error('Unauthorized')
  if (ownerId !== undefined && ownerId !== session.user.id) throw new Error('Forbidden')
  return { id: session.user.id, expires: session.expires }
}
