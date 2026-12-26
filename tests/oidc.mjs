import assert from 'node:assert/strict'
import { identityProvider } from './identity-provider.ts'

export async function oidcFixture(alice, origin) {
  let groups = ['writers']
  let email = 'verified@example.net'
  const provider = await identityProvider({
    client: 'test-app',
    claims: () => ({ sub: email, name: 'Fixture editor', email, email_verified: true, groups }),
  })
  const { issuer } = provider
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
      const callback = (await fetch(start.url, { redirect: 'manual' })).headers.get('location')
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
    provider.close()
  }
}
