import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { request as forward } from 'node:http'
import { chromium } from 'playwright'
import { auditPage } from './accessibility.ts'
import { identityProvider, listen, seconds, signer } from './identity-provider.ts'
import { studioControls } from './studio-controls.ts'
import { isolated } from './isolated.mjs'

// A stand-in for Cloudflare: the team's login and signing keys, and the edge in front of
// the public address. It follows Cloudflare's documentation, not a recorded session.
const aud = '32eafc7626e974616deaf0dc3ce63d7bcbed58a2731e84d06bc3cdf1b53c4228'
const email = 'owner@example.org'
let verified
let logins = 0
const teamServer = await identityProvider({
  client: 'c0ffee',
  path: '/cdn-cgi/access/sso/oidc/c0ffee',
  claims: () => ({
    sub: 'person',
    email,
    name: 'Alice',
    ...(verified === undefined ? {} : { email_verified: verified }),
  }),
  handle(url, { json, go }) {
    if (url.pathname === '/cdn-cgi/access/certs') json({ keys: [teamServer.jwk] })
    else if (url.pathname === '/cdn-cgi/access/login') {
      logins++
      const back = new URL('/cdn-cgi/access/authorized', edge)
      back.searchParams.set('to', url.searchParams.get('to'))
      go(back)
    } else return false
    return true
  },
})
const team = teamServer.origin
const person = { iss: team, aud, email, type: 'app' }

// The paths docs/CLOUDFLARE-ACCESS.md says to make public.
const unprotected = [
  /^\/api\/v1\/mcp$/,
  /^\/\.well-known\//,
  /^\/api\/auth\/oauth2\/(token|register|revoke)$/,
  /^\/dav\//,
  /^\/calendar\//,
]
let inside
const waiting = new Set()
let refusal = 401
let ended = false
const edgeServer = await listen(async (req, res) => {
  const url = new URL(req.url, edge)
  if (url.pathname === '/cdn-cgi/access/authorized') {
    // Only return to a page this edge sent to the login.
    const location = url.searchParams.get('to')
    if (!waiting.has(location)) return res.writeHead(400).end()
    const cookie = `CF_Authorization=${await teamServer.sign(person)}; HttpOnly; Path=/`
    return res.writeHead(302, { location, 'set-cookie': cookie }).end()
  }
  const headers = { ...req.headers }
  // Cloudflare does not let a visitor choose this header.
  delete headers['cf-access-jwt-assertion']
  // It adds the visitor's address after anything the visitor sent.
  headers['x-forwarded-for'] = [headers['x-forwarded-for'], headers['x-test-visitor'] ?? '203.0.113.9']
    .filter(Boolean)
    .join(', ')
  if (!unprotected.some((path) => path.test(url.pathname))) {
    const token =
      !(ended && url.pathname.startsWith('/api/')) &&
      /CF_Authorization=([^;]+)/.exec(req.headers.cookie ?? '')?.[1]
    if (!token) {
      if (refusal === 401 && req.headers['x-requested-with'] === 'XMLHttpRequest')
        return res.writeHead(401, { 'content-type': 'text/html' }).end('<h1>Unauthorized</h1>')
      const login = new URL('/cdn-cgi/access/login', team)
      login.searchParams.set('to', url.href)
      waiting.add(url.href)
      return res.writeHead(302, { location: login.href }).end()
    }
    headers['cf-access-jwt-assertion'] = token
  }
  const target = { ...inside, path: url.pathname + url.search, method: req.method, headers }
  const next = forward(target, (reply) => {
    res.writeHead(reply.statusCode, reply.headers)
    reply.pipe(res)
  })
  next.on('error', () => res.destroy())
  req.pipe(next)
})
const edge = `http://localhost:${edgeServer.port}`

await mkdir('test-results', { recursive: true })
try {
  await isolated(
    async ({ origin }) => {
      const { hostname, port } = new URL(origin)
      inside = { hostname, port }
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
      const pass = async (claims = {}, keys = teamServer) => ({
        'cf-access-jwt-assertion': await keys.sign({ ...person, ...claims }),
      })

      // Reaching the server without going through Cloudflare.
      for (const path of ['/', '/sign-in', '/api/v1/workspace', '/api/v1/account/options'])
        assert.equal((await direct(path, 403)).response.headers.get('cache-control'), 'no-store')
      await direct('/api/login', 403, {}, { password: 'initial-secret' })
      await direct('/api/auth/get-session', 403)
      for (const bad of [
        await pass({ aud: 'another-application' }),
        await pass({ iss: 'https://other.cloudflareaccess.com' }),
        await pass({ exp: seconds() - 300 }),
        await pass({}, await signer()),
        { 'cf-access-authenticated-user-email': email },
        { cookie: `CF_Authorization=${await teamServer.sign(person)}` },
      ])
        await direct('/api/v1/account/options', 403, bad)
      await direct('/', 200, await pass())
      await direct('/api/v1/account/options', 200, await pass())
      await direct(
        '/api/v1/account/options',
        200,
        await pass({ email: undefined, sub: '', common_name: 'job.access' }),
      )
      await direct('/api/v1/workspace', 401, await pass())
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
        await label('Issuer URL').fill(teamServer.issuer)
        await label('Client ID').fill('c0ffee')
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
        await direct('/api/v1/workspace', 200, { ...signedIn, ...(await pass()) })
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
        const scope = 'records:read offline_access'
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
        await button('Use a password').click()
        await label('Email').fill(email)
        await label('Password').fill(password)
        await button('Sign in').click()
        await button('Choose specific types').click()
        await page.getByRole('heading', { name: 'What can this app read?' }).waitFor()
        assert.equal(await page.getByRole('checkbox', { name: 'Search' }).count(), 0)
        await page.getByRole('checkbox', { name: 'Notes', exact: true }).check()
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
        assert.deepEqual(data.result.tools.map((tool) => tool.name).sort(), [
          'get_record',
          'query_records',
        ])
        assert(!issued.refresh_token)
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
        const sync = async (password, headers = {}) => {
          const reply = await fetch(edge + '/dav/', {
            method: 'PROPFIND',
            headers: {
              ...headers,
              authorization: 'Basic ' + Buffer.from(device.id + ':' + password).toString('base64'),
            },
          })
          await reply.arrayBuffer()
          return reply.status
        }
        assert.equal(await sync(device.password), 207)
        // Someone guessing passwords is stopped, even if they claim to be the phone. The phone isn't.
        const stranger = { 'x-test-visitor': '198.51.100.7', 'x-forwarded-for': '203.0.113.9' }
        for (let i = 0; i < 6; i++)
          await Promise.all(Array.from({ length: 10 }, () => sync('wrong', stranger)))
        assert.equal(await sync(device.password, stranger), 429)
        assert.equal(await sync(device.password), 207)
        const { secret } = await post('/api/v1/keys', { label: 'Script', scope: 'read' })
        const key = { authorization: 'Bearer ' + secret }
        await direct('/api/v1/workspace', 200, key)
        await direct('/api/v1/workspace', 401, { authorization: 'Bearer lb_wrong', ...signedIn })
        await direct('/api/v1/account/options', 403, key)
        await direct('/api/auth/get-session', 403, key)
        console.log('Phone sync and local API keys passed without an Access session')

        // The outer login ends in the middle of a form. Nothing typed is lost.
        await page.goto('/')
        await home()
        const expired = page.getByText('Your login has expired.', { exact: false })
        const signInAgain = async (control) => {
          const before = logins
          const [tab] = await Promise.all([context.waitForEvent('page'), control.click()])
          await tab.locator('.landscape').waitFor()
          await tab.close()
          assert.equal(logins, before + 1)
          await expired.waitFor({ state: 'detached' })
        }
        await button('New').click()
        await page.getByRole('menuitem', { name: 'Note', exact: true }).click()
        await label('Title').fill('Packing list')
        await context.clearCookies({ name: 'CF_Authorization' })
        await button('Create note').click()
        await page.getByText('Sign in again to continue').waitFor()
        await expired.waitFor()
        await inspect('expired-form')
        await signInAgain(button('Sign in'))
        assert.equal(await label('Title').inputValue(), 'Packing list')
        await button('Create note').click()

        // It ends while a page is being edited. The edit is sent after signing in.
        refusal = 302
        const editor = page.locator('.tiptap[contenteditable=true]').first()
        await editor.waitFor()
        await context.clearCookies({ name: 'CF_Authorization' })
        await editor.click()
        await page.keyboard.type('Passport and charger')
        await page.getByText('Saved on this device', { exact: true }).waitFor()
        await expired.waitFor()
        await inspect('expired-page')
        await signInAgain(page.getByRole('link', { name: 'Sign in again' }))
        await button('Saved').waitFor()
        const id = /page\/([\w-]+)/.exec(page.url())[1]
        const saved = await (await page.request.get('/api/v1/records/' + id)).json()
        assert.equal(saved.title, 'Packing list')
        assert.match(saved.body, /Passport and charger/)

        // It ends before Studio has loaded anything.
        for (const mode of [401, 302]) {
          refusal = mode
          ended = true
          await page.reload()
          await page.getByRole('heading', { name: 'Sign in again' }).waitFor()
          if (mode === 401) await inspect('expired')
          ended = false
          await button('Continue').click()
          await editor.waitFor()
        }
        console.log('Expired Access login: typed text survived, and Studio came back after signing in')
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
      LIFEBASE_TRUSTED_PROXIES: '127.0.0.1',
    },
  )
} finally {
  edgeServer.close()
  teamServer.close()
}
