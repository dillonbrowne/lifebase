import { createServer } from 'node:http'
import { once } from 'node:events'
import { generateKeyPair, exportJWK, SignJWT } from 'jose'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

export async function oidcFixture(alice, origin) {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(publicKey)), kid: 'fixture', alg: 'RS256', use: 'sig' }
  let authorization
  let challengeVerified = false
  let groups = ['writers']
  let email = 'verified@example.net'
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    const send = (data) => res.end(JSON.stringify(data))
    if (req.url === '/.well-known/openid-configuration')
      return send({
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/keys',
        id_token_signing_alg_values_supported: ['RS256'],
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
      })
    if (req.url === '/keys') return send({ keys: [jwk] })
    if (req.url === '/token') {
      const data = new URLSearchParams(await new Response(req).text())
      challengeVerified =
        data.get('code') === 'fixture-code' &&
        createHash('sha256')
          .update(data.get('code_verifier') ?? '')
          .digest('base64url') === authorization.get('code_challenge')
      const claims = {
        name: 'Fixture editor',
        email,
        email_verified: true,
        groups,
      }
      if (authorization.has('nonce')) claims.nonce = authorization.get('nonce')
      const id_token = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'fixture' })
        .setIssuer(issuer)
        .setSubject(email)
        .setAudience('test-app')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(privateKey)
      return send({ access_token: 'fixture', token_type: 'Bearer', expires_in: 300, id_token })
    }
    res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const issuer = 'http://127.0.0.1:' + server.address().port
  try {
    if (!alice)
      Object.assign(process.env, {
        LIFEBASE_OIDC_ISSUER: issuer,
        LIFEBASE_OIDC_CLIENT_ID: 'test-app',
        LIFEBASE_OIDC_CLIENT_SECRET: 'fixture-secret',
        LIFEBASE_OIDC_DOMAINS: 'example.net',
      })
    else
      await alice('collaboration', {
        action: 'oidc',
        provider: {
          id: 'fixture',
          issuer,
          name: 'Local OIDC',
          client: 'test-app',
          secret: 'fixture-secret',
          domains: ['example.net', 'example.com'],
          mapping: { writers: 'editor' },
        },
      })
    if (!alice) (await import('../apps/api/identity.ts')).resetIdentity()
    if (alice) {
      await alice('collaboration', { action: 'directory', kind: 'group', name: 'OIDC writers' })
      const team = (await alice('collaboration')).groups.find((x) => x.name === 'OIDC writers').id
      await alice('permissions/oidc', { provider: 'fixture', claim: 'writers', team }, 200, {}, 'PUT')
    }
    async function authenticate(link = false) {
      const session = link ? alice.cookie() : ''
      const signIn = await fetch(
        origin + (link ? '/api/auth/link-social' : '/api/auth/sign-in/social'),
        {
          method: 'POST',
          headers: { origin, cookie: session, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: alice ? 'fixture' : 'oidc',
            callbackURL: origin + '/',
            disableRedirect: true,
          }),
        },
      )
      const start = await signIn.json()
      assert.equal(signIn.status, 200, JSON.stringify(start))
      authorization = new URL(start.url).searchParams
      assert.equal(authorization.get('code_challenge_method'), 'S256')
      const callback = new URL(authorization.get('redirect_uri'))
      callback.searchParams.set('state', authorization.get('state'))
      callback.searchParams.set('code', 'fixture-code')
      const cookies = (res) =>
        res.headers
          .getSetCookie()
          .map((x) => x.split(';')[0])
          .join('; ')
      const response = await fetch(callback, {
        headers: { cookie: [session, cookies(signIn)].filter(Boolean).join('; ') },
        redirect: 'manual',
      })
      assert.equal(response.status, 302)
      assert.equal(response.headers.get('location'), origin + '/')
      assert(challengeVerified)
      if (link) return
      if (!alice) {
        const setup = await fetch(origin + '/api/v1/sync', {
          method: 'POST',
          headers: { origin, cookie: cookies(response), 'content-type': 'application/json' },
          body: JSON.stringify({ label: 'SSO phone', protocol: 'reminders', kind: 'tasks' }),
        })
        assert.equal(setup.status, 200)
        assert((await setup.json()).password)
      }
      return (
        await fetch(origin + '/api/v1/collaboration', { headers: { cookie: cookies(response) } })
      ).json()
    }
    const directory = await authenticate()
    assert.equal(directory.email, 'verified@example.net')
    if (!alice) {
      assert.equal(directory.id, 'local')
      assert.equal(directory.role, 'owner')
      assert.equal(directory.workspaces.length, 1)
      const options = await (await fetch(origin + '/api/v1/account/options')).json()
      assert(!options.setup && !options.legacy && !options.password)
      return
    }
    assert(directory.workspaces.some((w) => w.role === 'editor'))
    assert(
      (await alice('collaboration')).groups
        .find((x) => x.name === 'OIDC writers')
        .users.includes(directory.id),
    )
    assert.equal(directory.role, 'owner')
    groups = []
    const removed = await authenticate()
    assert(
      !(await alice('collaboration')).groups
        .find((x) => x.name === 'OIDC writers')
        .users.includes(directory.id),
    )
    assert.equal(removed.workspaces.length, 1)
    groups = ['writers']
    assert((await authenticate()).workspaces.some((w) => w.role === 'editor'))
    email = 'owner@example.com'
    await authenticate(true)
    const linked = await alice.call('/api/auth/list-accounts')
    assert(linked.some((account) => account.providerId === 'fixture' && account.accountId === email))
    await alice('collaboration', { action: 'deleteProvider', id: 'fixture' })
    const remaining = (await alice('collaboration')).members
    assert(!remaining.some((m) => m.id === directory.id))
    assert(remaining.some((m) => m.id === 'local'))
    assert(remaining.some((m) => m.email === 'bob@example.com'))
    await alice(
      'collaboration',
      {
        action: 'oidc',
        provider: {
          id: 'fixture',
          issuer: 'https://other.example.net',
          name: 'Different issuer',
          client: 'test-app',
          secret: 'fixture-secret',
          domains: [],
          mapping: {},
        },
      },
      409,
    )
    console.log(
      'Local OIDC discovery, signed ID token, PKCE, domain, group removal and rejoin, explicit owner linking and private workspace passed',
    )
  } finally {
    server.close()
  }
}
