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
      const { url } = await owner({ action: 'invite', email: invitee, role: 'viewer' }, 200, directory)
      const invite = new URL(url).searchParams.get('invite')
      return { invite, confirmation: await request(guest, { email: invitee, invite }) }
    }
    const cancelled = await invite()
    await owner({ action: 'cancel', email: invitee }, 200, directory)
    await guest(cancelled.confirmation, 403)
    const next = await invite()
    await guest(next.confirmation)
    await guest({ action: 'accept', token: next.invite }, 200, directory)
    const joined = await guest(undefined, 200, directory)
    assert.equal(joined.tenant, primary.tenant)
    assert.equal(joined.role, 'viewer')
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
