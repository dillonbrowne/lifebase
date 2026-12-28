import assert from 'node:assert/strict'
import { identityProvider } from './identity-provider.ts'

export async function oidcFixture(alice, origin) {
  let groups = ['writers']
  let email = 'verified@example.net'
  let previousCookie
  let discoveryAvailable = true
  const provider = await identityProvider({
    client: 'test-app',
    handle(url, { json }) {
      if (discoveryAvailable || !url.pathname.endsWith('/openid-configuration')) return false
      json({ issuer: 'https://incorrect.example.org' })
      return true
    },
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
      assert.equal(
        new URL(start.url).searchParams.get('redirect_uri'),
        origin + '/api/auth/callback/' + (alice ? 'fixture' : 'oidc'),
      )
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
      previousCookie = cookies(response)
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
    const path = 'account/auth-settings'
    const first = await alice(path)
    assert(!JSON.stringify(first).includes('fixture-secret'))
    const suspended = await alice(path, {
      action: 'save',
      id: 'fixture',
      revision: first.revision,
      values: { enabled: false },
    })
    assert(!(await alice('account/options')).providers.some((p) => p.id === 'fixture'))
    assert(
      !(await alice('collaboration')).groups
        .find((g) => g.name === 'OIDC writers')
        .users.includes(directory.id),
    )
    await alice(
      path,
      { action: 'save', id: 'fixture', revision: first.revision, values: { enabled: true } },
      409,
    )
    await alice(path, { action: 'policy', revision: suspended.revision, values: { ssoOnly: true } }, 409)
    await alice(path, {
      action: 'save',
      id: 'fixture',
      revision: suspended.revision,
      values: { enabled: true, clientSecret: 'replacement' },
    })
    const retained = await fetch(origin + '/api/v1/collaboration', {
      headers: { cookie: previousCookie },
    })
    assert.equal((await retained.json()).workspaces.length, 1)
    console.log(
      'Provider suspension, stale revision, lockout refusal, secret rotation and reauthentication passed',
    )
    assert((await authenticate()).workspaces.some((w) => w.role === 'editor'))
    groups = []
    const removed = await authenticate()
    assert(
      !(await alice('collaboration')).groups
        .find((x) => x.name === 'OIDC writers')
        .users.includes(directory.id),
    )
    assert.equal(removed.workspaces.length, 1)
    groups = ['writers']
    email = 'owner@example.com'
    await authenticate(true)
    const linked = await alice.call('/api/auth/list-accounts')
    assert(linked.some((account) => account.providerId === 'fixture' && account.accountId === email))
    const revision = (await alice(path)).revision
    const requireSSO = { action: 'policy', revision, values: { ssoOnly: true } }
    discoveryAvailable = false
    await alice(path, requireSSO, 409)
    discoveryAvailable = true
    await alice(path, { action: 'test', revision, id: 'fixture' })
    const only = await alice(path, requireSSO)
    assert.equal((await alice('account/options')).passkeys, false)
    await alice('collaboration', { action: 'deleteProvider', id: 'fixture' }, 409)
    await alice(path, { action: 'policy', revision: only.revision, values: { ssoOnly: false } })
    console.log(
      'Failed discovery refused, linked owner SSO transition and last-provider protection passed',
    )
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
