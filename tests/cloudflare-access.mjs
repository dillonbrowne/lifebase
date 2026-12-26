import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createServer, request as forward } from 'node:http'
import { chromium } from 'playwright'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import { isolated } from './isolated.mjs'

// A stand-in for Cloudflare: the team's login and signing keys, and the edge in front of
// the public address. It follows Cloudflare's documentation, not a recorded session.
const aud = '32eafc7626e974616deaf0dc3ce63d7bcbed58a2731e84d06bc3cdf1b53c4228'
const client = 'c0ffee'
const email = 'owner@example.org'
const { publicKey, privateKey } = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(publicKey)), kid: 'team', alg: 'RS256', use: 'sig' }
const listen = async (handler) => {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server
}
const sign = (claims, audience = aud, issuer = team, expires = '10m', key = privateKey) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'team' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key)
let verified
let logins = 0
let grant
const oidc = '/cdn-cgi/access/sso/oidc/' + client
const teamServer = await listen(async (req, res) => {
  const url = new URL(req.url, team)
  const json = (data) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(data))
  }
  const go = (location) => res.writeHead(302, { location: String(location) }).end()
  if (url.pathname === '/cdn-cgi/access/certs') return json({ keys: [jwk] })
  if (url.pathname === '/cdn-cgi/access/login') {
    logins++
    const back = new URL('/cdn-cgi/access/authorized', edge)
    back.searchParams.set('to', url.searchParams.get('to'))
    return go(back)
  }
  if (url.pathname === oidc + '/.well-known/openid-configuration')
    return json({
      issuer: team + oidc,
      authorization_endpoint: team + oidc + '/authorization',
      token_endpoint: team + oidc + '/token',
      jwks_uri: team + oidc + '/jwks',
      userinfo_endpoint: team + oidc + '/userinfo',
      id_token_signing_alg_values_supported: ['RS256'],
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
    })
  if (url.pathname === oidc + '/jwks') return json({ keys: [jwk] })
  if (url.pathname === oidc + '/authorization') {
    grant = url.searchParams
    const back = new URL(grant.get('redirect_uri'))
    back.searchParams.set('state', grant.get('state'))
    back.searchParams.set('code', 'one-time')
    return go(back)
  }
  if (url.pathname === oidc + '/token') {
    const data = new URLSearchParams(await new Response(req).text())
    const challenge = createHash('sha256')
      .update(data.get('code_verifier') ?? '')
      .digest('base64url')
    assert.equal(challenge, grant.get('code_challenge'))
    const id_token = await sign(
      {
        sub: 'person',
        email,
        name: 'Alice',
        ...(verified === undefined ? {} : { email_verified: verified }),
        ...(grant.has('nonce') ? { nonce: grant.get('nonce') } : {}),
      },
      client,
      team + oidc,
    )
    return json({ access_token: 'opaque', token_type: 'Bearer', expires_in: 300, id_token })
  }
  res.writeHead(404).end()
})
const team = `http://127.0.0.1:${teamServer.address().port}`

// The paths docs/CLOUDFLARE-ACCESS.md says to make public.
const unprotected = [
  /^\/api\/v1\/mcp$/,
  /^\/\.well-known\//,
  /^\/api\/auth\/oauth2\/(token|register|revoke)$/,
  /^\/dav\//,
  /^\/calendar\//,
]
let inside = ''
let refusal = 401
const edgeServer = await listen(async (req, res) => {
  const url = new URL(req.url, edge)
  if (url.pathname === '/cdn-cgi/access/authorized')
    return res
      .writeHead(302, {
        location: url.searchParams.get('to'),
        'set-cookie': `CF_Authorization=${await sign({ email, type: 'app' })}; HttpOnly; Path=/`,
      })
      .end()
  const headers = { ...req.headers }
  // Cloudflare does not let a visitor choose this header.
  delete headers['cf-access-jwt-assertion']
  if (!unprotected.some((path) => path.test(url.pathname))) {
    const token = /CF_Authorization=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
    if (!token) {
      if (refusal === 401 && req.headers['x-requested-with'] === 'XMLHttpRequest')
        return res.writeHead(401, { 'content-type': 'text/html' }).end('<h1>Unauthorized</h1>')
      const login = new URL('/cdn-cgi/access/login', team)
      login.searchParams.set('to', url.href)
      return res.writeHead(302, { location: login.href }).end()
    }
    headers['cf-access-jwt-assertion'] = token
  }
  const target = new URL(req.url, inside)
  const next = forward(target, { method: req.method, headers }, (reply) => {
    res.writeHead(reply.statusCode, reply.headers)
    reply.pipe(res)
  })
  next.on('error', () => res.destroy())
  req.pipe(next)
})
const edge = `http://localhost:${edgeServer.address().port}`

await mkdir('test-results', { recursive: true })
try {
  await isolated(
    async ({ origin }) => {
      inside = origin
      const direct = async (path, status, headers = {}, body) => {
        const response = await fetch(origin + path, {
          method: body ? 'POST' : 'GET',
          headers: { ...(body ? { origin: edge, 'content-type': 'application/json' } : {}), ...headers },
          body: body && JSON.stringify(body),
          redirect: 'manual',
        })
        const text = await response.text()
        assert.equal(response.status, status, `${path}: ${response.status} ${text.slice(0, 200)}`)
        return { response, text }
      }
      const pass = async (...args) => ({ 'cf-access-jwt-assertion': await sign(...args) })
      const person = { email, type: 'app' }

      // Reaching the server without going through Cloudflare.
      for (const path of ['/', '/sign-in', '/api/v1/workspace', '/api/v1/account/options'])
        await direct(path, 403)
      await direct('/api/login', 403, {}, { password: 'initial-secret' })
      await direct('/api/auth/get-session', 403)
      for (const bad of [
        await pass(person, 'another-application'),
        await pass(person, aud, 'https://other.cloudflareaccess.com'),
        await pass(person, aud, team, '-5m'),
        await pass(person, aud, team, '5m', (await generateKeyPair('RS256')).privateKey),
        { 'cf-access-authenticated-user-email': email },
        { cookie: `CF_Authorization=${await sign(person)}` },
      ])
        await direct('/api/v1/account/options', 403, bad)
      await direct('/', 200, await pass(person))
      await direct('/api/v1/account/options', 200, await pass(person))
      await direct(
        '/api/v1/account/options',
        200,
        await pass({ type: 'app', common_name: 'job.access' }),
      )
      await direct('/api/v1/workspace', 401, await pass(person))
      await direct('/health', 200)
      await direct('/ready', 200)
      console.log('Origin checks: missing, forged, expired, wrong team and wrong application refused')

      const browser = await chromium.launch({ channel: 'chrome' })
      const context = await browser.newContext({ baseURL: edge })
      const page = await context.newPage()
      page.setDefaultTimeout(9000)
      const { button } = studioControls(page)
      const label = (name) => page.getByLabel(name, { exact: true })
      const home = () => page.locator('.landscape').waitFor()
      const inspect = async (name) => {
        const { violations } = await auditPage(page)
        assert.deepEqual(
          violations.map((x) => x.id),
          [],
        )
        await page.screenshot({ path: `test-results/cloudflare-access-${name}.png` })
      }
      const post = async (path, data, status = 200) => {
        const reply = await page.request.post(path, { headers: { origin: edge }, data })
        assert.equal(reply.status(), status, `${path}: ${await reply.text()}`)
        return reply.json()
      }
      try {
        await page.goto('/setup')
        assert.equal(logins, 1)
        await label('Full name').waitFor()
        const password = randomBytes(12).toString('hex')
        await post('/api/v1/account/setup', {
          name: 'Alice',
          email,
          password,
          bootstrap: 'initial-secret',
        })
        await post('/api/auth/sign-in/email', { email, password })
        await page.goto('/')
        await home()

        // Add Access as the sign-in provider in Studio, link the owner and sign in with it.
        await button('Settings').first().click()
        await button('Security').click()
        await page.getByText('Single sign-on · OpenID Connect').click()
        await label('Provider preset').click()
        await page.getByRole('option', { name: 'Cloudflare Access' }).click()
        assert.equal(await label('Provider ID').inputValue(), 'cloudflare_access')
        await label('Issuer URL').fill(team + oidc)
        await label('Client ID').fill(client)
        await label('Client secret').fill('fixture')
        await inspect('provider')
        await button('Save provider').click()
        await Promise.all([
          page.waitForResponse((reply) => reply.url().includes('/api/auth/callback/cloudflare_access')),
          button('Link Cloudflare Access').click(),
        ])
        await home()
        const linked = await (await page.request.get('/api/auth/list-accounts')).json()
        assert(linked.some((x) => x.providerId === 'cloudflare_access'))
        const signOut = async () => {
          await post('/api/auth/sign-out', {})
          await page.goto('/')
          await button('Continue with Cloudflare Access').waitFor()
        }
        await signOut()
        await inspect('sign-in')
        verified = false
        const other = await context.newPage()
        await other.goto('/')
        const [refused] = await Promise.all([
          other.waitForResponse((reply) => reply.url().includes('/api/auth/callback/cloudflare_access')),
          studioControls(other).button('Continue with Cloudflare Access').click(),
        ])
        assert(refused.status() >= 400)
        assert(!(await context.cookies()).some((x) => x.name.endsWith('session_token')))
        await other.close()
        verified = undefined
        await button('Continue with Cloudflare Access').click()
        await home()
        console.log('Access sign-in without email_verified passed; an explicit false was refused')

        // An app connects over MCP. Only the approval in the browser goes through Access.
        const session = (await context.cookies()).find((x) => x.name.endsWith('session_token'))
        const signedIn = { cookie: `${session.name}=${session.value}` }
        await direct('/api/v1/workspace', 403, signedIn)
        await direct('/api/v1/workspace', 200, { ...signedIn, ...(await pass(person)) })
        const tools = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
        await direct('/api/v1/mcp', 401, signedIn, tools)
        const app = async (path, body, status = 200, headers = {}) => {
          const form = body instanceof URLSearchParams
          const reply = await fetch(path.startsWith('http') ? path : edge + path, {
            method: body ? 'POST' : 'GET',
            headers: { ...(body && !form ? { 'content-type': 'application/json' } : {}), ...headers },
            body: form ? body : body && JSON.stringify(body),
            redirect: 'manual',
          })
          const text = await reply.text()
          assert.equal(reply.status, status, `${path}: ${reply.status} ${text.slice(0, 200)}`)
          return { reply, data: text.startsWith('{') ? JSON.parse(text) : text }
        }
        const challenge = (await app('/api/v1/mcp', tools, 401)).reply.headers.get('www-authenticate')
        const metadata = (await app(/resource_metadata="([^"]+)"/.exec(challenge)[1])).data
        const spec = (await app('/.well-known/oauth-authorization-server/api/auth')).data
        assert.equal(metadata.authorization_servers[0], spec.issuer)
        const redirect_uri = 'http://127.0.0.1:35100/callback'
        const scope = 'records:read search:read offline_access'
        const { client_id } = (
          await app(
            spec.registration_endpoint,
            {
              client_name: 'Desktop assistant',
              redirect_uris: [redirect_uri],
              token_endpoint_auth_method: 'none',
              grant_types: ['authorization_code', 'refresh_token'],
              response_types: ['code'],
              scope,
            },
            201,
          )
        ).data
        const code_verifier = randomBytes(48).toString('base64url')
        await context.route('http://127.0.0.1:35100/**', (route) =>
          route.fulfill({ body: 'Connected', contentType: 'text/plain' }),
        )
        // Start signed out of both, as a new device would.
        await context.clearCookies()
        await page.goto(
          spec.authorization_endpoint +
            '?' +
            new URLSearchParams({
              client_id,
              redirect_uri,
              scope,
              resource: metadata.resource,
              response_type: 'code',
              state: 'example',
              code_challenge: createHash('sha256').update(code_verifier).digest('base64url'),
              code_challenge_method: 'S256',
            }),
        )
        await label('Email').fill(email)
        await label('Password').fill(password)
        await button('Sign in').click()
        await page.getByRole('checkbox', { name: 'Notes: Records read' }).check()
        await button('Allow access').click()
        await page.waitForURL(redirect_uri + '**')
        const code = new URL(page.url()).searchParams.get('code')
        const issued = (
          await app(
            spec.token_endpoint,
            new URLSearchParams({
              client_id,
              redirect_uri,
              grant_type: 'authorization_code',
              code_verifier,
              resource: metadata.resource,
              code,
            }),
          )
        ).data
        const { data } = await app('/api/v1/mcp', tools, 200, {
          authorization: 'Bearer ' + issued.access_token,
          accept: 'application/json, text/event-stream',
        })
        assert(data.result.tools.some((tool) => tool.name === 'get_record'))
        await app('/api/v1/mcp', tools, 401, { authorization: 'Bearer oauth:opaque' })
        console.log(
          'MCP discovery, registration, browser approval, token and tools passed behind Access',
        )

        // Phones and local scripts.
        const device = await post('/api/v1/sync', {
          kind: 'tasks',
          label: 'Phone',
          protocol: 'reminders',
        })
        const sync = await fetch(edge + '/dav/', {
          method: 'PROPFIND',
          headers: {
            authorization: 'Basic ' + Buffer.from(device.id + ':' + device.password).toString('base64'),
          },
        })
        assert.equal(sync.status, 207)
        const { secret } = await post('/api/v1/keys', { label: 'Script', scope: 'read' })
        const key = { authorization: 'Bearer ' + secret }
        await direct('/api/v1/workspace', 200, key)
        await direct('/api/v1/workspace', 401, { authorization: 'Bearer lb_wrong', ...signedIn })
        await direct('/api/v1/account/options', 403, key)
        await direct('/api/auth/get-session', 403, key)
        console.log('Phone sync and local API keys passed without an Access session')

        // The outer login ends while Studio is open and its files are stored on the device.
        await page.goto('/')
        await home()
        await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
        for (const mode of [401, 302]) {
          refusal = mode
          await context.clearCookies({ name: 'CF_Authorization' })
          await page.getByRole('heading', { name: 'Sign in again' }).waitFor()
          if (mode === 401) await inspect('expired')
          else {
            await page.setViewportSize({ width: 390, height: 844 })
            await inspect('expired-phone')
            await page.setViewportSize({ width: 1280, height: 720 })
          }
          const before = logins
          await button('Continue').click()
          await home()
          assert.equal(logins, before + 1)
        }
        console.log('Expired Access login: Studio asked to sign in again and came back')
      } catch (err) {
        await page.screenshot({ path: 'test-results/cloudflare-access-failure.png' }).catch(() => {})
        throw err
      } finally {
        await browser.close()
      }
    },
    {
      LIFEBASE_URL: edge,
      LIFEBASE_CLOUDFLARE_ACCESS_TEAM: team,
      LIFEBASE_CLOUDFLARE_ACCESS_AUD: aud,
    },
  )
} finally {
  edgeServer.closeAllConnections()
  edgeServer.close()
  teamServer.closeAllConnections()
  teamServer.close()
}
