import { chromium } from 'playwright'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { createOTP } from '@better-auth/utils/otp'
import { base32 } from '@better-auth/utils/base32'

export async function checkAccounts(
  origin,
  owner,
  oauth,
  invitation,
  changeAccess,
  { prepareSharedNote, enableConversion, mail },
) {
  const browser = await chromium.launch({ channel: 'chrome' })
  const errors = []
  try {
    await mkdir('test-results', { recursive: true })
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(9000)
    page.on('pageerror', (e) => errors.push(e.message))
    const { button, choose } = studioControls(page)
    const inspect = async (name) => {
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page
        .locator('main,.modal,.settingsWorkspace>section')
        .evaluateAll((nodes) => nodes.some((x) => x.scrollWidth > x.clientWidth + 1))
      if (overflow)
        errors.push([
          name + ': overflow',
          await page.locator('main,.modal,.settingsWorkspace>section').evaluateAll((nodes) =>
            nodes
              .filter((n) => n.scrollWidth > n.clientWidth + 1)
              .map((n) => [
                n.className,
                n.scrollWidth,
                n.clientWidth,
                Array.from(n.querySelectorAll('*'))
                  .filter((x) => x.getBoundingClientRect().right > n.getBoundingClientRect().right + 1)
                  .slice(0, 8)
                  .map((x) => [x.tagName, x.className, x.getBoundingClientRect().right]),
              ]),
          ),
        ])
      await page.screenshot({ path: `test-results/account-${name}.png`, animations: 'disabled' })
      const report = await auditPage(page, 'all')
      for (const v of report.violations) errors.push([name, v.id, v.nodes[0].target])
      console.log(
        name,
        report.passes.length,
        'axe checks passed;',
        report.violations.length,
        'violations',
      )
    }
    await page.goto(oauth.endpoint + '?' + new URLSearchParams(oauth.params), {
      waitUntil: 'networkidle',
    })
    assert.equal(new URL(page.url()).pathname, '/sign-in')
    await inspect('login')
    assert.equal(await page.getByLabel('Password', { exact: true }).count(), 0)
    await button('Use a password').click()
    await page.getByLabel('Email', { exact: true }).fill(owner.email)
    await page.getByLabel('Password', { exact: true }).fill(owner.password)
    await button('Sign in').click()
    await button('Allow access').waitFor()
    assert(await button('Allow access').isDisabled())
    const check = (name) => page.getByRole('checkbox', { name, exact: true })
    assert(!(await check('Stay connected').isChecked()))
    await check('Stay connected').check()
    assert(await button('Allow access').isDisabled())
    await check('Stay connected').uncheck()
    await page.getByRole('button', { name: /^All current record types/ }).click()
    assert(await button('Allow access').isEnabled())
    await button('Choose specific types').press('Enter')
    await check('Notes').uncheck()
    assert(await button('Allow access').isEnabled())
    await button('Clear all').click()
    assert(await button('Allow access').isDisabled())
    await page.getByText('Advanced', { exact: true }).click()
    await choose('Permission profile', 'Shared project reviewer · v1')
    assert(await button('Allow access').isDisabled())
    await button('Select all').click()
    assert.match(
      await page.locator('.consentSummary').innerText(),
      /read Notes\.\s+Limits: Shared project reviewer · limited fields/,
    )
    await choose('Permission profile', 'Custom permissions')
    await page.getByText('Advanced', { exact: true }).click()
    await check('Notes').uncheck()
    await page.getByText('Advanced', { exact: true }).click()
    await button('Notes').click()
    await check('Limit readable properties').uncheck()
    await page.getByText('Advanced', { exact: true }).click()
    await button('Select all').click()
    assert(await check('Notes').isChecked())
    await button('Clear all').click()
    await page.getByLabel('Find record types').fill('note')
    await check('Notes').press('Space')
    await page.getByLabel('Find record types').clear()
    await check('Tasks').check()
    for (const name of ['Create', 'Edit', 'Move to Trash']) {
      assert(!(await check(name).isChecked()))
      await check(name).check()
    }
    const summary = page.locator('.consentSummary')
    assert.match(await summary.innerText(), /read .*create .*edit .*move .* to Trash/)
    await page.getByText('Advanced', { exact: true }).click()
    await check('Tasks: Records update').uncheck()
    assert.match(await summary.innerText(), /edit Notes,/)
    await inspect('advanced')
    await page.getByText('Advanced', { exact: true }).click()
    for (const name of ['Create', 'Edit', 'Move to Trash']) await check(name).uncheck()
    await check('Search').check()
    assert.match(await page.locator('.consentSummary').innerText(), /search/)
    await check('Search').uncheck()
    assert.match(
      await page.locator('.consentSummary').innerText(),
      /^This app can read (Notes and Tasks|Tasks and Notes)\.$/,
    )
    await button('Show selected').click()
    assert.equal(await page.locator('.consentTypes input').count(), 2)
    await inspect('consent')
    await page.setViewportSize({ width: 320, height: 670 })
    await button('Show all types').click()
    await page.getByLabel('Find record types').fill('note')
    await check('Notes').press('Space')
    assert.equal(await summary.innerText(), 'This app can read Tasks.')
    await check('Notes').press('Space')
    assert((await check('Notes').boundingBox()).height >= 16)
    await inspect('phone-consent')
    await page.setViewportSize({ width: 1360, height: 900 })
    await page.route(oauth.params.redirect_uri + '**', (route) =>
      route.fulfill({ body: 'Connected', contentType: 'text/plain' }),
    )
    await button('Allow access').click()
    await page.waitForURL(oauth.params.redirect_uri + '**')
    const callback = new URL(page.url())
    assert.equal(callback.searchParams.get('state'), oauth.params.state)
    assert(callback.searchParams.get('code'))
    await page.goto(origin)
    await page.locator('.landscape').waitFor()
    const mode = (value) => page.locator(`.app[data-mode="${value}"]`).waitFor()
    await mode('studio')
    await button('Settings').first().click()
    await button('Switch to User mode').click()
    await mode('user')
    assert.equal(await button('Permissions').count(), 0)
    await button('Security').click()
    await button('Sign out').waitFor()
    assert.equal(await page.getByText('Sign-in methods', { exact: true }).count(), 0)
    await page.keyboard.press('Escape')
    await button('Connected apps').click()
    await button('Claude').click()
    await page.getByText(/Add custom connector/).waitFor()
    await inspect('user-apps')
    await page.keyboard.press('Escape')
    await page.reload()
    await mode('user')
    assert.equal(await button('New object').count(), 0)
    await button('Settings').first().click()
    await button('Switch to Studio mode').click()
    await mode('studio')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await mode('user')
    await button('Menu').click()
    await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
    await button('General').click()
    await button('Switch to Studio mode').click()
    await mode('studio')
    await page.reload()
    await mode('user')
    await page.setViewportSize({ width: 1360, height: 900 })
    await page.reload()
    await mode('studio')
    await button('Settings').first().click()
    await button('Permissions').click()
    await button('Assignments').click()
    await choose('Permission profile', 'Shared project reviewer · v1')
    for (const subject of ['Group · Finance', 'Bob']) {
      await choose('Member or group', subject)
      const response = page.waitForResponse((r) => r.url().endsWith('/permissions/assign'))
      await button('Assign profile').click()
      assert.equal((await response).status(), 200)
    }
    await button('Restore role access').waitFor()
    await inspect('assignments')
    const finance = page
      .locator('strong')
      .filter({ hasText: /^Finance$/ })
      .locator('..')
    await finance.getByRole('button', { name: 'Remove' }).click()
    await finance.waitFor({ state: 'hidden' })
    await button('Restore role access').click()
    await button('Restore').click()
    await button('Restore role access').waitFor({ state: 'hidden' })
    for (const tab of ['Members', 'Connected apps', 'Security']) {
      await button(tab).click()
      await page.locator('.settingsWorkspace section h3').first().waitFor()
      if (tab === 'Members') {
        await check('Personal workspace for Alice').click()
        assert.equal(await page.getByLabel('Shared workspace name').inputValue(), 'Household')
        await inspect('owner-shared-only')
        await button('Cancel').click()
        await page.setViewportSize({ width: 320, height: 670 })
        await inspect('phone-members')
        await page.setViewportSize({ width: 1360, height: 900 })
        const personal = check('Personal workspace for Bob')
        await personal.click()
        await button('Use shared only').click()
        await page
          .locator('.memberRow')
          .filter({ hasText: 'Bob' })
          .locator('input:not(:checked)')
          .waitFor()
        await personal.click()
        await button('Allow personal').click()
        await page.locator('.memberRow').filter({ hasText: 'Bob' }).locator('input:checked').waitFor()
      }
      await inspect(tab.replace(' ', ''))
    }
    await page.getByText('Sign-in methods', { exact: true }).click()
    assert(await page.getByRole('checkbox', { name: 'Password sign-in' }).isDisabled())
    await page.getByText('Single sign-on · OpenID Connect', { exact: true }).click()
    await page.getByText('Company · Disabled · Managed', { exact: true }).click()
    assert(await page.getByLabel('Company: Client secret').isDisabled())
    assert.equal(await page.getByLabel('Company: Client secret').inputValue(), '')
    assert(await page.getByLabel('Company: Additional scopes').isEnabled())
    await inspect('managed-provider')
    await page.getByText('Single sign-on · OpenID Connect', { exact: true }).click()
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
    await button('Add passkey').click()
    await button('Remove')
      .first()
      .waitFor()
      .catch(async (err) => {
        console.error(await page.locator('[data-sonner-toast]').allTextContents())
        throw err
      })
    await page.keyboard.press('Escape')
    await page.locator('aside').getByText('Weekly review', { exact: true }).click()
    await page.locator('.tiptap[contenteditable=true]').waitFor()
    await button('Share and discuss').click()
    await page.getByText('Discussion', { exact: true }).waitFor()
    await inspect('share')
    await button('Add people or groups').click()
    await page.getByRole('option', { name: 'Bob' }).click()
    await button('Grant access').click()
    await button('Revoke').waitFor()
    await page.setViewportSize({ width: 320, height: 670 })
    await inspect('mobile')
    await page.setViewportSize({ width: 1360, height: 900 })
    await page.keyboard.press('Escape')
    await button('Settings').first().click()
    await button('Switch to User mode').click()
    await mode('user')
    await context.clearCookies()
    const readOnlyLogin = () =>
      page.goto(
        oauth.endpoint +
          '?' +
          new URLSearchParams({
            ...oauth.params,
            state: crypto.randomUUID(),
            scope: 'records:read offline_access',
          }),
      )
    await readOnlyLogin()
    await button('Sign in with a passkey').click()
    await page.getByRole('heading', { name: 'What can this app read?' }).waitFor()
    await button('Deny').click()
    await page.waitForURL(oauth.params.redirect_uri + '**')
    assert.equal(new URL(page.url()).searchParams.get('error'), 'access_denied')
    await context.clearCookies()
    await readOnlyLogin()
    await button('Sign in by email').click()
    await page.getByLabel('Email', { exact: true }).fill(owner.email)
    const delivery = mail.link()
    await button('Email me a sign-in link').click()
    await page.goto((await delivery).href)
    await button('Confirm sign-in').click()
    await page.getByRole('heading', { name: 'What can this app read?' }).waitFor()
    await button('Deny').click()
    await page.waitForURL(oauth.params.redirect_uri + '**')
    console.log('Passkey and email sign-in returned to read-only consent; Deny returned to the client')
    await page.goto(origin)
    await page.locator('.landscape').waitFor()
    await mode('user')
    await button('Settings').first().click()
    await button('Security').click()
    await page.getByLabel('Confirm password').fill(owner.password)
    const enabled = page.waitForResponse((r) => r.url().endsWith('/two-factor/enable'))
    await button('Set up authenticator').click()
    const { totpURI, backupCodes } = await (await enabled).json()
    const otp = createOTP(base32.decode(new URL(totpURI).searchParams.get('secret')))
    await page.getByLabel('Authenticator code').fill(await otp.totp())
    await button('Verify code').click()
    await button('Disable authenticator').waitFor()
    await context.clearCookies()
    await page.goto(origin)
    await button('Use a password').click()
    await page.getByLabel('Email', { exact: true }).fill(owner.email)
    await page.getByLabel('Password', { exact: true }).fill(owner.password)
    await button('Sign in').click()
    await button('Use recovery code').click()
    await page.getByLabel('Recovery code').fill(backupCodes[0])
    await button('Use recovery code').click()
    await page.locator('.landscape').waitFor()
    await context.clearCookies()
    await page.goto(invitation.url)
    await page.getByLabel('Full name').fill('Casey')
    await page.getByLabel('Email', { exact: true }).fill(invitation.email)
    await page.getByLabel('Password · 12 characters minimum').fill('new-account-password')
    await button('Create account').click()
    await button('Join workspace').waitFor()
    await inspect('join')
    await button('Join workspace').click()
    await page.locator('.landscape').waitFor()
    const directory = await (await context.request.get(origin + '/api/v1/collaboration')).json()
    assert.equal(directory.role, 'viewer')
    assert.equal(directory.email, invitation.email)
    await mode('user')
    await button('Settings').first().click()
    await page.getByText('Need a new collection?').waitFor()
    await button('Switch to Studio mode').click()
    await mode('studio')
    assert.equal(await button('Permissions').count(), 0)
    assert.equal(await button('New object').count(), 0)
    await button('Switch to User mode').click()
    await mode('user')
    await page.keyboard.press('Escape')
    assert.equal(await button('New task').count(), 0)
    await page.locator('aside').getByRole('button', { name: 'Shared with me' }).click()
    await button('Mapped update').first().click()
    await page.getByText('Can comment', { exact: true }).waitFor()
    assert.equal(await page.locator('[contenteditable=true]').count(), 0)
    await button('Share and discuss').click()
    await page.getByLabel('Comment', { exact: true }).fill('Read-only review complete')
    await button('Post').click()
    await page.locator('.collaboration p').filter({ hasText: 'Read-only review complete' }).waitFor()
    assert.equal(await button('Grant access').count(), 0)
    await inspect('commenter')
    await page.keyboard.press('Escape')
    await changeAccess(directory.id, true)
    await page.reload()
    await page.locator('.tiptap[contenteditable=true]').waitFor()
    assert.equal(await button('Edit properties').count(), 0)
    assert.equal(await button('Note').count(), 0)
    assert.equal(await page.getByRole('button', { name: /^Parent page(:|$)/ }).count(), 0)
    await inspect('shared-editor')
    await changeAccess(directory.id, false)
    await page.getByText('This page is missing or in Trash.').waitFor({ timeout: 15000 })
    assert.equal(await page.locator('[contenteditable=true]').count(), 0)
    assert.equal(await page.getByText('Mapped update', { exact: true }).count(), 0)
    const note = await prepareSharedNote(directory.id)
    await page.goto(origin)
    await page.locator('aside').getByRole('button', { name: 'Shared with me' }).click()
    await button(note.title).first().click()
    const article = page.locator('main article')
    await article.getByText(note.body, { exact: true }).waitFor()
    assert.equal(
      await article.getByLabel('Page title').count(),
      0,
      'Sharing alone cannot edit the title',
    )
    assert.equal(await article.locator('[contenteditable=true]').count(), 0)
    await article.getByText('Read only', { exact: true }).waitFor()
    await button('Share and discuss').click()
    await button('Add people or groups').click()
    await page.getByRole('option', { name: 'Bob', exact: true }).click()
    const granted = page.waitForResponse(
      (r) => r.url().endsWith('/collaboration/' + note.id) && r.request().method() === 'POST',
    )
    await button('Grant access').click()
    assert.equal((await granted).status(), 200)
    await page.locator('.collaboration .growText').filter({ hasText: 'Bob' }).waitFor()
    await inspect('sharing-only-manager')
    await page.keyboard.press('Escape')
    await article.getByText('Read only', { exact: true }).waitFor()
    console.log('Studio kept the shared page read-only while the manager granted access')
    await enableConversion(directory.id)
    await page.reload()
    await button('Note').waitFor()
    assert.equal(await page.getByRole('button', { name: /^Parent page(:|$)/ }).count(), 0)
    await button('Share and discuss').click()
    const panel = page.locator('.collaboration')
    await panel.waitFor()
    assert.equal(await panel.getByRole('button', { name: 'Grant access' }).count(), 0)
    assert.equal(await panel.getByText('Guest links', { exact: true }).count(), 0)
    assert.equal(await panel.getByText('Spaces and inheritance', { exact: true }).count(), 0)
    await page.keyboard.press('Escape')
    await button('Note').click()
    const convert = page.getByRole('menuitem', { name: 'Convert to Task', exact: true })
    await convert.waitFor()
    assert.deepEqual(await page.getByRole('menuitem').allTextContents(), ['Convert to Task'])
    await inspect('shared-converter')
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/records/' + note.id) && r.request().method() === 'PATCH',
    )
    await convert.click()
    const response = await saved
    assert.equal(response.status(), 200)
    assert.equal((await response.json()).kind, 'tasks')
    await page.getByText('Read only', { exact: true }).waitFor()
    assert.equal(await page.locator('article h1').innerText(), note.title)
    assert.equal(await page.locator('[contenteditable=true]').count(), 0)
    console.log('Studio converted a shared note to a task and respected read-only destination access')
    await button('Collapse sidebar').click()
    await button('Expand sidebar').waitFor()
    await page.locator('.workspaceSwitch').click()
    await page.getByRole('menuitem', { name: 'Personal · owner' }).waitFor()
    await inspect('rail-workspaces')
    await page.getByRole('menuitem', { name: 'Personal · owner' }).click()
    await page.locator('.landscape').waitFor()
    const personal = await (await context.request.get(origin + '/api/v1/collaboration')).json()
    assert.equal(personal.role, 'owner')
    assert.notEqual(personal.tenant, directory.tenant)
    assert.deepEqual(errors, [])
    console.log(
      'Browser OAuth login and consent, settings, virtual passkey, TOTP enrollment, recovery code, grant, mobile layout, invitation, commenter, editor, live revocation and workspace switch passed',
    )
  } finally {
    await browser.close()
  }
}
