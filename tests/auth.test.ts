import assert from 'node:assert/strict'
import { test } from 'vitest'
import {
  base,
  cookie,
  installAuthServer,
  request,
  salt,
  startServer,
  valid,
} from './helpers/auth-server'

// Sign-in and sessions over HTTP. Signed-in saves and reads: auth-medicines.test.ts.
installAuthServer()

async function csrfSession() {
  const response = await request('/api/auth/csrf')
  const { csrfToken } = await response.json()
  const cookies = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ')
  return { csrfToken, cookies }
}

test('anonymous requests cannot read the account; entry offers private Google sign-in', async () => {
  const response = await request('/api/session')
  assert.equal(response.status, 401)
  assert.match(response.headers.get('cache-control')!, /no-store/)
  const page = await request('/')
  assert.equal(page.status, 200)
  assert.match(await page.text(), /Continue with Google/)
})

test('sign-in alias redirects without swallowing the sign-in error route', async () => {
  const response = await request('/sign-in')
  assert.equal(response.status, 307)
  assert.equal(new URL(response.headers.get('location')!, base).pathname, '/')
  const error = await request('/sign-in/error?error=AccessDenied')
  assert.equal(error.status, 200)
  assert.match(await error.text(), /Choose another Google account/)
})

test('sign-in explains why the account is back on the entry screen', async () => {
  const messages = [
    ['/?error=AccessDenied', "This Google account can't open Meddies."],
    ['/?error=OAuthCallbackError', "Sign-in didn't finish."],
    ['/?reason=expired', 'Your session ended.'],
  ]
  for (const [path, message] of messages) {
    const html = await (await request(path)).text()
    assert(html.replaceAll('&#x27;', "'").includes(message), path)
  }
})

test('private deep links offer sign-in while retaining the requested destination', async () => {
  for (const path of ['/medications', '/history?date=2026-10-30', '/settings']) {
    const page = await request(path)
    const html = await page.text()
    const location = page.headers.get('location')!
    const signInTarget = location || html
    assert.ok(signInTarget.includes(`returnTo=${encodeURIComponent(path)}`), path)
    assert.ok(location || html.includes('http-equiv="refresh"'), 'must redirect, not link')
    assert.doesNotMatch(html, /Save medication|I skipped it instead|Sign out/)
  }
})

test('session reads preserve provider identity and absolute expiry without disclosing email', async () => {
  const claims = {
    ...valid(),
    givenName: 'Ayşe',
    deadline: Date.parse('2099-11-13T11:02:00Z') / 1000,
  }
  const headers = { cookie: await cookie(claims) }
  for (const path of ['/api/session', '/api/session?ownerId=google:someone-else']) {
    const response = await request(path, { headers })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control')!, /no-store/)
    assert.deepEqual(await response.json(), {
      id: 'google:synthetic-subject',
      expires: new Date(claims.deadline * 1000).toISOString(),
    })
  }
  const response = await request('/api/auth/session', { headers })
  const session = await response.json()
  assert.deepEqual(session.user, { id: 'google:synthetic-subject', givenName: 'Ayşe' })
  assert.equal(session.expires, new Date(claims.deadline * 1000).toISOString())
  assert(!JSON.stringify(session).includes('approved@example.test'))
  const page = await request('/', { headers })
  const html = await page.text()
  assert.match(html, /<a\b(?=[^>]*\baria-current="page")(?=[^>]*\bhref="\/")[^>]*>/)
  assert.match(html, /href="\/medications"/)
  assert.match(html, /href="\/history"/)
  assert.match(html, /href="\/settings"/)
  const settings = await request('/settings', { headers })
  assert.equal(settings.status, 200)
  const settingsHtml = await settings.text()
  assert.match(settingsHtml, /Notifications/)
  assert.match(settingsHtml, /Sign out/)
  assert.doesNotMatch(settingsHtml, /<(?:h2|h3)[^>]*>(?:Account|Time)<\//)
  assert.doesNotMatch(settingsHtml, /Signs out this browser only/)
  assert(!settingsHtml.includes('approved@example.test'))
  assert(!settingsHtml.includes('Back to Today'))
  assert(!html.includes('approved@example.test'))
  assert.match(html, /Good (morning|afternoon|evening), Ayşe/)
})

test('sessions without a usable first name keep the unnamed Today greeting', async () => {
  for (const givenName of [undefined, '', '   ']) {
    const claims = { ...valid(), givenName }
    const headers = { cookie: await cookie(claims) }
    const session = await (await request('/api/auth/session', { headers })).json()
    assert.deepEqual(session.user, { id: 'google:synthetic-subject' })
    const html = await (await request('/', { headers })).text()
    assert.match(html, /<h1[^>]*>Good (morning|afternoon|evening)<\/h1>/)
  }
})

test('wrong identity, revoked, expired and malformed sessions are rejected', async () => {
  const claims = valid()
  for (const patch of [
    { email: 'someone-else@example.test' },
    { sub: undefined },
    { sub: 'google:' },
    { sub: 'other:synthetic-subject' },
    { version: 'revoked' },
    { deadline: Math.floor(Date.now() / 1000) },
    { deadline: Math.floor(Date.now() / 1000) - 1 },
    { deadline: 'tomorrow' },
    { deadline: undefined },
  ]) {
    const headers = { cookie: await cookie({ ...claims, ...patch }) }
    assert.equal((await request('/api/session', { headers })).status, 401)
  }
  // Auth.js permits 15 seconds of JWT clock skew; the absolute deadline above permits none.
  const expiredJwt = await cookie(claims, -60)
  for (const value of [
    expiredJwt,
    `${salt}=corrupt`,
    await cookie({ ...claims, email: 'other@example.test' }),
  ]) {
    assert.equal((await request('/api/session', { headers: { cookie: value } })).status, 401)
  }
})

test('a second approved account reads its own session', async () => {
  const claims = { ...valid(), sub: 'google:second-subject', email: 'second@example.test' }
  const response = await request('/api/session', { headers: { cookie: await cookie(claims) } })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).id, 'google:second-subject')
})

test('client session updates cannot replace the authenticated identity, name or expiry', async () => {
  const claims = { ...valid(), givenName: 'Ayşe' }
  const { csrfToken, cookies } = await csrfSession()
  const response = await request('/api/auth/session', {
    method: 'POST',
    headers: { cookie: `${await cookie(claims)}; ${cookies}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      csrfToken,
      data: {
        sub: 'google:attacker',
        deadline: 9999999999,
        user: { id: 'google:attacker', givenName: 'Attacker' },
      },
    }),
  })
  const session = await response.json()
  assert.equal(session.user.id, 'google:synthetic-subject')
  assert.equal(session.user.givenName, 'Ayşe')
  assert.equal(session.expires, new Date(claims.deadline * 1000).toISOString())
})

test('Google initiation uses state and PKCE; invalid callbacks do not create sessions', async () => {
  const { csrfToken, cookies } = await csrfSession()
  const response = await request('/api/auth/signin/google', {
    method: 'POST',
    headers: { cookie: cookies, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrfToken, callbackUrl: base }),
  })
  assert.equal(response.status, 302)
  const target = new URL(response.headers.get('location')!)
  assert.equal(target.origin, 'https://accounts.google.com')
  assert.equal(target.searchParams.get('redirect_uri'), `${base}/api/auth/callback/google`)
  assert.equal(target.searchParams.get('code_challenge_method'), 'S256')
  assert.deepEqual(
    new Set(target.searchParams.get('scope')?.split(' ')),
    new Set(['openid', 'email', 'profile']),
  )
  assert(target.searchParams.get('state'))
  assert(target.searchParams.get('code_challenge'))
  const invalid = await request('/api/auth/callback/google?code=invalid&state=invalid')
  assert.equal(invalid.status, 302)
  assert.match(invalid.headers.get('location')!, /error=/)
  assert(
    !invalid.headers
      .getSetCookie()
      .some((value) => value.startsWith(`${salt}=`) && !value.startsWith(`${salt}=;`)),
  )
})

test('Auth.js failures retain the initiated destination through the real error route', async () => {
  for (const destination of ['/history?date=2026-10-30', '/medications?add']) {
    const { csrfToken, cookies } = await csrfSession()
    const start = await request('/api/auth/signin/google', {
      method: 'POST',
      headers: { cookie: cookies, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrfToken, callbackUrl: `${base}${destination}` }),
    })
    assert.equal(
      new URL(start.headers.get('location')!).searchParams.get('prompt'),
      'select_account',
    )
    const continuation = start.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ')
    assert.match(continuation, /authjs.callback-url=/)
    for (const path of [
      '/api/auth/error?error=AccessDenied',
      '/api/auth/callback/google?code=invalid&state=invalid',
    ]) {
      const failure = await request(path, { headers: { cookie: continuation } })
      const location = new URL(failure.headers.get('location')!, base)
      assert.equal(location.pathname, '/sign-in/error')
      const page = await request(`${location.pathname}${location.search}`, {
        headers: { cookie: continuation },
      })
      const html = await page.text()
      assert.ok(html.includes(destination), 'error screen retains the callback destination')
      assert.match(
        html,
        path.includes('AccessDenied') ? /Choose another Google account/ : /Try again/,
      )
    }
  }
})

test('sign-out requires CSRF, clears the browser session and prevents subsequent account reads', async () => {
  const signedInCookie = await cookie(valid())
  const rejected = await request('/api/auth/signout', {
    method: 'POST',
    headers: { cookie: signedInCookie },
  })
  assert(!rejected.headers.getSetCookie().some((value) => value.startsWith(`${salt}=`)))
  const { csrfToken, cookies } = await csrfSession()
  const response = await request('/api/auth/signout', {
    method: 'POST',
    headers: {
      cookie: `${signedInCookie}; ${cookies}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ csrfToken, callbackUrl: base }),
  })
  assert.equal(response.status, 302)
  assert(
    response.headers
      .getSetCookie()
      .some((value) => value.startsWith(`${salt}=;`) && /Max-Age=0/i.test(value)),
  )
  const cleared = response.headers
    .getSetCookie()
    .filter((value) => value.startsWith(`${salt}=`))
    .map((value) => value.split(';')[0])
    .join('; ')
  assert.equal((await request('/api/session', { headers: { cookie: cleared } })).status, 401)
})

test('missing private configuration disables sign-in and preserves accessible recovery', async () => {
  await startServer(
    {
      AUTH_SECRET: '',
      AUTH_GOOGLE_ID: '',
      AUTH_GOOGLE_SECRET: '',
      AUTH_ALLOWED_EMAILS: ' , ',
    },
    { path: '/api/auth/providers', status: 503 },
  )
  for (const method of ['GET', 'POST']) {
    const response = await request('/api/auth/signin/google', { method })
    assert.equal(response.status, 503)
    assert.match(response.headers.get('cache-control')!, /no-store/)
  }
  assert.equal(
    (await request('/api/session', { headers: { cookie: await cookie(valid()) } })).status,
    401,
  )
  const page = await request('/')
  const html = await page.text()
  assert.match(html, /Sign-in is unavailable right now/)
  assert(!html.includes('Continue with Google'))
})
