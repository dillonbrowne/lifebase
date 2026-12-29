import assert from 'node:assert/strict'
import { isolated } from './isolated.mjs'

await isolated(
  async ({ origin, mail, sql }) => {
    const endpoint = '/api/auth/lifebase/passwordless'
    function client() {
      let cookie = ''
      return async (data, status = 200, path = endpoint) => {
        const response = await fetch(origin + path, {
          method: data ? 'POST' : 'GET',
          headers: { origin, cookie, 'content-type': 'application/json' },
          body: JSON.stringify(data),
        })
        const result = await response.json()
        assert.equal(
          response.status,
          status,
          `${path}: ${response.status} ${result.message ?? result.error?.message ?? ''}`,
        )
        if (response.ok && response.headers.has('set-cookie'))
          cookie = response.headers
            .getSetCookie()
            .map((x) => x.split(';')[0])
            .join('; ')
        return result
      }
    }
    const owner = client(),
      guest = client()
    async function request(user, options) {
      const delivery = mail.link()
      await user({ action: 'email', ...options })
      const url = await delivery
      return { action: 'confirm', token: url.hash.slice(9) }
    }
    const email = 'owner@example.com'
    const options = { email, owner: { name: 'Original', bootstrap: 'initial-secret' } }
    const expired = await request(owner, options)
    await sql`update verification set "expiresAt"=now()-interval '1 minute' where identifier like 'mail:%'`
    await owner(expired, 403)
    await owner(await request(owner, options))
    const directory = '/api/v1/collaboration'
    const primary = await owner(undefined, 200, directory)
    assert.equal(primary.id, 'local')
    const invitee = 'guest@example.com'
    async function invite() {
      const { url } = await owner(
        { action: 'invite', email: invitee, role: 'viewer', sharedOnly: true },
        200,
        directory,
      )
      const invite = new URL(url).searchParams.get('invite')
      return { invite, confirmation: await request(guest, { email: invitee, invite }) }
    }
    const cancelled = await invite()
    await owner({ action: 'cancel', email: invitee }, 200, directory)
    await guest(cancelled.confirmation, 403)
    const next = await invite()
    await guest(next.confirmation)
    const join = '/api/v1/account/join'
    await guest(undefined, 403, directory)
    await owner({ token: next.invite }, 400, join)
    await guest({ token: next.invite }, 200, join)
    await guest({ token: next.invite }, 400, join)
    const joined = await guest(undefined, 200, directory)
    assert.equal(joined.tenant, primary.tenant)
    assert.equal(joined.role, 'viewer')
    assert.equal(joined.personalEnabled, false)
    assert.equal(joined.workspaces.length, 1)
    assert.equal(
      (await sql`select from members where principal=${joined.id} and role='owner'`).length,
      0,
    )
    await guest({ action: 'create', name: 'Private' }, 403, directory)
    const restore = { action: 'personal', user: joined.id, enabled: true }
    await guest(restore, 403, directory)
    await owner({ action: 'member', user: joined.id, role: null }, 200, directory)
    await guest(undefined, 403, directory)
    const again = await owner({ action: 'invite', email: invitee, role: 'viewer' }, 200, directory)
    await guest({ token: new URL(again.url).searchParams.get('invite') }, 200, join)
    assert.equal((await guest(undefined, 200, directory)).personalEnabled, false)
    await owner(restore, 200, directory)
    assert.equal((await guest(undefined, 200, directory)).workspaces.length, 2)
    const self = { action: 'personal', user: primary.id, enabled: false, sharedName: 'Household' }
    await owner(self, 200, directory)
    await owner({ action: 'create', name: 'Private' }, 403, directory)
    const shared = await owner(undefined, 200, directory)
    assert(shared.instanceOwner && !shared.personalEnabled)
    assert.deepEqual(shared.workspaces, [{ id: primary.tenant, name: 'Household', role: 'owner' }])
    await owner({ action: 'personal', user: primary.id, enabled: true }, 200, directory)
    assert.equal((await owner(undefined, 200, directory)).workspaces.length, 2)
    assert.equal(
      (await sql`select count(*)::int n from account where "providerId"='credential'`)[0].n,
      0,
    )
    await guest({ email: invitee, password: 'not-a-password' }, 403, '/api/auth/sign-in/email')
    await guest({ action: 'enroll', email: invitee, name: 'Guest', invite: next.invite }, 403)
    console.log(
      'Email-only owner and invited viewer, expired and withdrawn links, disabled local methods passed',
    )
  },
  { LIFEBASE_PASSWORD_LOGIN: 'false', LIFEBASE_PASSKEY_LOGIN: 'false' },
)
