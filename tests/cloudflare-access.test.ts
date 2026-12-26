import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, SignJWT, UnsecuredJWT } from 'jose'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { accessVerifier, carriesOwnCredential, trustedEmail } from '../apps/api/access'
import { runtimeConfig } from '../packages/db/runtime'
import { Lifebase, gatewayLogin } from '../packages/sdk'

const tag = '32eafc7626e974616deaf0dc3ce63d7bcbed58a2731e84d06bc3cdf1b53c4228'

describe('Cloudflare Access settings', () => {
  const read = (team?: string, aud?: string, url = 'https://life.example.org') =>
    runtimeConfig({
      ...(url ? { LIFEBASE_URL: url } : {}),
      ...(team === undefined ? {} : { LIFEBASE_CLOUDFLARE_ACCESS_TEAM: team }),
      ...(aud === undefined ? {} : { LIFEBASE_CLOUDFLARE_ACCESS_AUD: aud }),
    }).access
  it('is off unless both settings are present', () => {
    expect(read()).toBeUndefined()
    expect(read('', '')).toBeUndefined()
    expect(() => read('acme')).toThrow(/LIFEBASE_CLOUDFLARE_ACCESS_AUD/)
    expect(() => read(undefined, tag)).toThrow(/LIFEBASE_CLOUDFLARE_ACCESS_TEAM/)
    expect(() => read('acme', ' , ')).toThrow(/LIFEBASE_CLOUDFLARE_ACCESS_AUD/)
  })
  it.each(['acme', ' acme ', 'acme.cloudflareaccess.com', 'https://acme.cloudflareaccess.com/'])(
    'accepts the team as %s',
    (team) =>
      expect(read(team, `${tag}, second`)).toEqual({
        issuer: 'https://acme.cloudflareaccess.com',
        audience: [tag, 'second'],
      }),
  )
  it.each([
    'https://acme.example.org',
    'https://acme.cloudflareaccess.com.example.org',
    'http://acme.cloudflareaccess.com',
    'https://acme.cloudflareaccess.com/cdn-cgi',
    'https://user@acme.cloudflareaccess.com',
    'acme/other',
    'two words',
  ])('refuses %s as a team', (team) => expect(() => read(team, tag)).toThrow())
  it('needs the public address', () => expect(() => read('acme', tag, '')).toThrow(/LIFEBASE_URL/))
})

describe('Access tokens', () => {
  let server: Server
  let issuer = ''
  let online = true
  let fetched = 0
  let keys: Awaited<ReturnType<typeof generateKeyPair>>
  let stranger: typeof keys
  beforeAll(async () => {
    keys = await generateKeyPair('RS256')
    stranger = await generateKeyPair('RS256')
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'current', alg: 'RS256', use: 'sig' }
    server = createServer((req, res) => {
      fetched++
      res.statusCode = online && req.url === '/cdn-cgi/access/certs' ? 200 : 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ keys: [jwk] }))
    })
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => void server.close())
  const now = () => Math.floor(Date.now() / 1000)
  const sign = (claims: Record<string, unknown> = {}, key = keys.privateKey, kid = 'current') =>
    new SignJWT({
      iss: issuer,
      aud: [tag],
      email: 'owner@example.org',
      type: 'app',
      iat: now(),
      nbf: now(),
      exp: now() + 300,
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid })
      .sign(key)
  it('accepts people and service tokens for this application', async () => {
    const verify = accessVerifier({ issuer, audience: ['older', tag] })
    expect(await verify(await sign())).toBe('valid')
    expect(await verify(await sign({ email: undefined, sub: '', common_name: 'x.access' }))).toBe(
      'valid',
    )
    expect(fetched).toBe(1)
  })
  it('refuses everything else', async () => {
    const verify = accessVerifier({ issuer, audience: [tag] })
    expect(await verify(undefined)).toBe('denied')
    expect(await verify('')).toBe('denied')
    expect(await verify('oauth:opaque')).toBe('denied')
    expect(await verify(await sign({ aud: ['another-application'] }))).toBe('denied')
    expect(await verify(await sign({ iss: 'https://other.cloudflareaccess.com' }))).toBe('denied')
    expect(await verify(await sign({ exp: now() - 300 }))).toBe('denied')
    expect(await verify(await sign({ exp: undefined }))).toBe('denied')
    expect(await verify(await sign({ nbf: now() + 300 }))).toBe('denied')
    expect(await verify(await sign({}, stranger.privateKey))).toBe('denied')
    expect(await verify(await sign({}, stranger.privateKey, 'unknown'))).toBe('denied')
    expect(await verify(new UnsecuredJWT({ aud: tag, iss: issuer }).encode())).toBe('denied')
    const shared = await new SignJWT({ aud: tag, iss: issuer, exp: now() + 300 })
      .setProtectedHeader({ alg: 'HS256', kid: 'current' })
      .sign(new TextEncoder().encode('a shared secret that is long enough'))
    expect(await verify(shared)).toBe('denied')
  })
  it('stays closed when the signing keys cannot be read', async () => {
    const verify = accessVerifier({ issuer, audience: [tag] })
    online = false
    try {
      expect(await verify(await sign())).toBe('unavailable')
    } finally {
      online = true
    }
    expect(await verify(await sign())).toBe('valid')
  })
})

describe('Requests that bring their own credential', () => {
  const key = 'Bearer lb_example'
  it.each([
    '/health',
    '/ready',
    '/api/v1/mcp',
    '/.well-known/oauth-protected-resource/api/v1/mcp',
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-authorization-server/api/auth',
    '/.well-known/openid-configuration/api/auth',
    '/.well-known/caldav',
    '/.well-known/carddav',
    '/api/auth/oauth2/token',
    '/api/auth/oauth2/register',
    '/api/auth/oauth2/revoke',
    '/dav/',
    '/dav/id/tasks/',
    '/calendar/token.ics',
    '/Microsoft-Server-ActiveSync',
    '/microsoft-server-activesync',
    '/Autodiscover/Autodiscover.xml',
  ])('lets %s authenticate itself', (path) => expect(carriesOwnCredential(path)).toBe(true))
  it.each([
    '/',
    '/index.html',
    '/sign-in',
    '/consent',
    '/assets/index.js',
    '/dav',
    '/davenport',
    '/calendar/a/b',
    '/api/login',
    '/api/docs',
    '/api/v1/workspace',
    '/api/v1/mcp/other',
    '/api/v1/shared',
    '/api/v1/account/options',
    '/api/v1/account/setup',
    '/api/auth/get-session',
    '/api/auth/sign-in/email',
    '/api/auth/oauth2/authorize',
    '/api/auth/oauth2/consent',
    '/api/auth/oauth2/token/extra',
    '/.well-known/other',
  ])('keeps %s behind Access', (path) => expect(carriesOwnCredential(path)).toBe(false))
  it('lets an API key through only where it is checked', () => {
    expect(carriesOwnCredential('/api/v1/workspace', key)).toBe(true)
    expect(carriesOwnCredential('/api/v1/records/1', key)).toBe(true)
    for (const path of [
      '/',
      '/api/login',
      '/api/v1/shared',
      '/api/v1/account/options',
      '/api/v1/account/setup',
      '/api/auth/get-session',
      '/api/auth/oauth2/authorize',
    ])
      expect(carriesOwnCredential(path, key), path).toBe(false)
  })
})

describe('Email addresses from a sign-in provider', () => {
  const access = 'https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/0123abcd'
  it('accepts a missing claim from Cloudflare Access only', () => {
    expect(trustedEmail(access, {})).toBe(true)
    expect(trustedEmail(access + '/', {})).toBe(true)
    expect(trustedEmail(access, { email_verified: true })).toBe(true)
    for (const value of [false, 'false', 'true', null, 0])
      expect(trustedEmail(access, { email_verified: value })).toBe(false)
  })
  it.each([
    'https://id.example.org',
    'https://acme.cloudflareaccess.com',
    'https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/',
    'https://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/a/b',
    'https://acme.cloudflareaccess.com.example.org/cdn-cgi/access/sso/oidc/a',
    'https://example.org/cdn-cgi/access/sso/oidc/a',
    'http://acme.cloudflareaccess.com/cdn-cgi/access/sso/oidc/a',
    'not a url',
  ])('still needs a verified address from %s', (issuer) => {
    expect(trustedEmail(issuer, {})).toBe(false)
    expect(trustedEmail(issuer, { email_verified: true })).toBe(true)
  })
})

describe('An expired login in front of Lifebase', () => {
  afterEach(() => vi.unstubAllGlobals())
  const client = () => new Lifebase('https://life.example.org/api/v1')
  it('is reported as a sign-in problem, not a lost connection', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response('', { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    const error = await client()
      .health()
      .catch((err: unknown) => err)
    expect(gatewayLogin(error)).toBe(true)
    expect(error).toMatchObject({ status: 401 })
    const sent = new Headers(fetch.mock.calls[0]?.[1].headers)
    expect(sent.get('X-Requested-With')).toBe('XMLHttpRequest')
  })
  it('recognizes a redirect to a login page in the browser', async () => {
    vi.stubGlobal('document', {})
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => ({
      type: 'opaqueredirect',
      status: 0,
      headers: new Headers(),
    }))
    vi.stubGlobal('fetch', fetch)
    const error = await client()
      .health()
      .catch((err: unknown) => err)
    expect(gatewayLogin(error)).toBe(true)
    expect(fetch.mock.calls[0]?.[1].redirect).toBe('manual')
  })
  it('leaves Lifebase’s own replies alone', async () => {
    const reply = { error: { code: 'UNAUTHORIZED', message: 'Sign in to continue' } }
    vi.stubGlobal('fetch', async () => Response.json(reply, { status: 401 }))
    const error = await client()
      .health()
      .catch((err: unknown) => err)
    expect(gatewayLogin(error)).toBe(false)
    expect(error).toMatchObject({ status: 401, message: 'Sign in to continue' })
  })
})
