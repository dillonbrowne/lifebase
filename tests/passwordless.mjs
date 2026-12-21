import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import { isolated } from './isolated.mjs'

await isolated(
  async ({ origin, mail, sql }) => {
    const browser = await chromium.launch({ channel: 'chrome' })
    const context = await browser.newContext({ baseURL: origin })
    const page = await context.newPage()
    page.setDefaultTimeout(9000)
    const email = 'owner@example.org'
    const button = (name) => page.getByRole('button', { name, exact: true })
    const label = (name) => page.getByLabel(name, { exact: true })
    const home = () => page.locator('.landscape').waitFor()
    const post = async (data, status = 200) => {
      const result = await page.request.post('/api/auth/lifebase/passwordless', {
        headers: { origin },
        data,
      })
      assert.equal(result.status(), status)
      return result.json()
    }
    const inspect = async (name) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      assert.deepEqual(
        violations.map((x) => x.id),
        [],
      )
      await page.screenshot({ path: `test-results/passwordless-${name}.png` })
    }
    try {
      const cdp = await context.newCDPSession(page)
      await cdp.send('WebAuthn.enable')
      await cdp.send('WebAuthn.addVirtualAuthenticator', {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      })
      await page.goto('/setup')
      await label('Full name').waitFor()
      assert.equal(await label('Password · 12 characters minimum').count(), 0)
      await inspect('setup')
      await label('Full name').fill('Alice')
      await label('Email').fill(email)
      await label('Current workspace password').fill('initial-secret')
      await button('Create a passkey').click()
      await home()
      assert.equal(
        (await sql`select count(*)::int n from account where "providerId"='credential'`)[0].n,
        0,
      )
      assert.equal(
        (
          await sql`select count(*)::int n from passkey k join principals p on p.account_id=k."userId" where p.id='local'`
        )[0].n,
        1,
      )
      await context.clearCookies()
      await page.goto('/sign-in')
      await button('Sign in with a passkey').waitFor()
      await inspect('login')
      await button('Sign in with a passkey').click()
      await home()
      const [only] = await sql`select id from passkey`
      assert.equal(
        (
          await page.request.post('/api/auth/passkey/delete-passkey', {
            headers: { origin },
            data: { id: only.id },
          })
        ).status(),
        409,
      )
      console.log('Passkey-only owner enrollment, fresh WebAuthn sign-in and accessibility passed')
      const appPassword = async () => {
        const reply = await page.request.post('/api/v1/sync', {
          headers: { origin },
          data: { kind: 'tasks', label: 'iPhone', protocol: 'reminders' },
        })
        assert.equal(reply.status(), 200)
        return reply.json()
      }
      const check = async (device, status) => {
        const response = await fetch(origin + '/dav/', {
          method: 'PROPFIND',
          headers: {
            authorization: 'Basic ' + Buffer.from(device.id + ':' + device.password).toString('base64'),
          },
        })
        assert.equal(response.status, status)
      }
      const passkeyDevice = await appPassword()
      await check(passkeyDevice, 207)
      await button('Settings').first().click()
      await button('Security').click()
      await button('Generate recovery codes').click()
      await button('Generate').click()
      const codes = (await page.locator('.settingsWorkspace pre').innerText()).split('\n')
      assert.equal(codes.length, 8)
      assert.equal(
        (await sql`select count(*)::int n from account_recovery where digest=${codes[0]}`)[0].n,
        0,
      )
      await context.clearCookies()
      await page.goto('/sign-in')
      await button('Sign in by email').click()
      await label('Email').fill(email)
      const delivery = mail.link()
      await button('Email me a sign-in link').click()
      await page.getByText('Check your email', { exact: true }).waitFor()
      const link = await delivery
      assert.equal(link.origin, origin)
      await page.goto(link.href)
      await button('Confirm sign-in').waitFor()
      assert.equal(new URL(page.url()).hash, '')
      assert.equal((await page.request.get('/api/v1/workspace')).status(), 401)
      await button('Confirm sign-in').click()
      await home()
      await post({ action: 'confirm', token: link.hash.slice(9) }, 403)
      const emailDevice = await appPassword()
      await check(emailDevice, 207)
      const previous = await context.cookies()
      await context.clearCookies()
      await page.goto('/sign-in')
      await button('Use an account recovery code').click()
      await label('Recovery code').fill(codes[0])
      await button('Use an account recovery code').click()
      await home()
      await post({ action: 'recover', code: codes[0] }, 403)
      await check(emailDevice, 401)
      await check(passkeyDevice, 401)
      console.log('Passwordless passkey and email DAV setup, recovery suspension passed')
      await context.clearCookies()
      await context.addCookies(previous)
      assert.equal((await page.request.get('/api/v1/workspace')).status(), 401)
      assert.deepEqual(await post({ action: 'email', email: 'unknown@example.org' }), { ok: true })
      await post(
        { action: 'enroll', email: 'other@example.org', name: 'Other', bootstrap: 'initial-secret' },
        403,
      )
      console.log(
        'SMTP confirmation, replay rejection, recovery code rotation of sessions and owner re-claim denial passed',
      )
    } catch (error) {
      console.error(await page.locator('[role=alert],[data-sonner-toast]').allTextContents())
      throw error
    } finally {
      await browser.close()
    }
  },
  { LIFEBASE_PASSWORD_LOGIN: 'false' },
)
