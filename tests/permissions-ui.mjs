import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
const url = process.env.LIFEBASE_TEST_URL
if (!url) throw Error('Set LIFEBASE_TEST_URL to a disposable seeded instance')
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 1360, height: 900 },
  reducedMotion: 'reduce',
})
const page = await context.newPage()
page.setDefaultTimeout(9000)
const { button, choose } = studioControls(page)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function inspect(name) {
  await page.screenshot({ path: `test-results/grants-${name}.png` })
  const { violations } = await auditPage(page)
  for (const v of violations) errors.push([name, v.id, v.nodes.map((x) => x.target)])
}
try {
  await page.goto(url, { waitUntil: 'networkidle' })
  if (await button('Sign in').isVisible()) {
    await page.getByLabel('Workspace password').fill(process.env.LIFEBASE_PASSWORD ?? '')
    await button('Sign in').click()
  }
  const suffix = crypto.randomUUID().slice(0, 8)
  const profile = 'Research ' + suffix
  const key = 'Reader ' + suffix
  const agent = 'Researcher ' + suffix
  await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
  await page
    .locator('.settingsWorkspace nav')
    .getByRole('button', { name: 'Permissions', exact: true })
    .click()
  await page.getByPlaceholder('Profile name').fill(profile)
  await page.getByLabel('Notes: Records read', { exact: true }).check()
  await page.locator('.permissionMatrix').getByRole('button', { name: 'Notes', exact: true }).click()
  await page.getByLabel('Notes: Search read', { exact: true }).check()
  await page.getByLabel('Limit readable properties').check()
  await page.getByLabel('Title', { exact: true }).check()
  await page.getByText('Spaces, records and workspace actions').click()
  await page.getByRole('checkbox', { name: 'Ask AI', exact: true }).check()
  await inspect('properties')
  await button('Save profile').click()
  await page.getByText('Version history', { exact: true }).waitFor()
  await button('API').click()
  await page.getByPlaceholder('Key name').fill(key)
  await choose('Permission profile', profile + ' · v1')
  await button('Create API key').click()
  const secret = await page.getByLabel(/Copy this bearer token/).inputValue()
  const read = () =>
    page.request.get(url + '/api/v1/workspace', { headers: { authorization: 'Bearer ' + secret } })
  const response = await read()
  assert.equal(response.status(), 200)
  const { records } = await response.json()
  assert(
    records.length && records.every((r) => r.kind === 'notes' && !r.body && !Object.keys(r.data).length),
  )
  await page.getByText(key, { exact: true }).waitFor()
  await page
    .locator('.settingsWorkspace nav')
    .getByRole('button', { name: 'Permissions', exact: true })
    .click()
  await button('Inspector').click()
  await choose('Inspect credential', key)
  await choose('Inspect object', 'Notes')
  await choose('Inspect operation', 'records.read')
  await page.getByPlaceholder('Optional property key').fill('$body')
  await button('Check access').click()
  await page.getByText('Denied · Property access').waitFor()
  await inspect('inspector')
  await choose('Inspect operation', 'records.convert')
  await choose('Destination object', 'Tasks')
  await button('Check access').click()
  await page.getByText('Denied · Source field access').waitFor()
  await page.getByText('Denied · Create destination records').waitFor()
  await inspect('conversion')
  await choose('Inspect credential', 'Member session')
  await page.getByText('Denied · Source field access').waitFor({ state: 'hidden' })
  await button('Check access').click()
  await page.getByText('Allowed · Destination field access').waitFor()
  await page.getByRole('status').getByText('Allowed', { exact: true }).waitFor()
  await choose('Inspect object', 'Tasks')
  await page.getByText('Allowed · Destination field access').waitFor({ state: 'hidden' })
  assert.match(
    await page.getByRole('combobox', { name: 'Destination object' }).innerText(),
    /Choose destination object/,
  )
  await choose('Inspect operation', 'records.read')
  assert.equal(await page.getByRole('combobox', { name: 'Destination object' }).count(), 0)
  await button('Audit').click()
  await page.locator('.activityLine').first().waitFor()
  await inspect('audit')
  await button('Agents & review').click()
  await page.getByText('New agent', { exact: true }).click()
  await page.getByPlaceholder('Agent name').fill(agent)
  await choose('Permission profile', profile + ' · v1')
  await page
    .getByPlaceholder('Instructions', { exact: true })
    .fill('Summarize the titles of related notes.')
  await button('Create agent').click()
  await page.getByText(agent, { exact: true }).waitFor()
  const agentRow = page.getByText(agent, { exact: true }).locator('..')
  await agentRow.getByRole('button', { name: 'Edit' }).click()
  await choose('Schedule', 'Weekly')
  await button('Save agent').click()
  await agentRow.getByText('weekly · Default model').waitFor()
  await agentRow.getByRole('button', { name: 'Pause' }).click()
  await agentRow.getByRole('button', { name: 'Enable' }).waitFor()
  await agentRow.getByRole('button', { name: 'Edit' }).click()
  assert.equal((await page.getByRole('combobox', { name: 'Schedule' }).innerText()).trim(), 'Weekly')
  await button('Cancel').click()
  await page.getByText('Submit blueprint', { exact: true }).click()
  const blueprint = {
    name: 'Install ' + suffix,
    objects: [
      {
        slug: 'spec_' + suffix,
        label: 'Specifications',
        singular: 'Specification',
        icon: 'Box',
        color: '#17684e',
        fields: [],
      },
    ],
  }
  await page.getByPlaceholder('Paste blueprint JSON').fill(JSON.stringify(blueprint))
  await button('Submit for review').click()
  await page.getByText(blueprint.name + ' · pending').click()
  await inspect('review')
  await button('Approve').click()
  await page.getByText(blueprint.name + ' · approved').waitFor()
  await button('API').click()
  const row = page.getByText(key, { exact: true }).locator('..')
  await row.getByRole('button', { name: 'Suspend' }).click()
  await row.getByRole('button', { name: 'Resume' }).waitFor()
  assert.equal((await read()).status(), 401)
  // An agent wrecks one page and adds another. Pause it, undo its work, then undo that.
  const rogue = 'Rogue ' + suffix
  const send = async (path, data, method = 'POST', token = '') => {
    const res = await page.request.fetch(url + '/api/v1/' + path, {
      method,
      data,
      headers: token ? { authorization: 'Bearer ' + token } : {},
    })
    return { status: res.status(), body: await res.json() }
  }
  const { secret: token } = (await send('keys', { label: rogue, scope: 'write' })).body
  const plan = (await send('records', { kind: 'notes', title: 'Plan ' + suffix, body: 'Original' })).body
  await send('records/' + plan.id, { title: 'Wrecked ' + suffix, body: '' }, 'PATCH', token)
  const extra = (await send('records', { kind: 'notes', title: 'Extra ' + suffix }, 'POST', token)).body
  const current = async (id) => (await send('records/' + id, undefined, 'GET')).body
  await button('Rollback').click()
  await page.getByText('This server has no scheduled backup').waitFor()
  await inspect('rollback')
  await page.getByRole('button', { name: 'Review Before changes by ' + rogue }).click()
  await page.getByText('1 page back to an earlier version').waitFor()
  await page.getByText('1 page into Trash').waitFor()
  await page.getByText('Show pages', { exact: true }).click()
  await page.getByText('Extra ' + suffix, { exact: true }).waitFor()
  await inspect('rollback-review')
  await page.setViewportSize({ width: 390, height: 844 })
  await inspect('phone-rollback-review')
  await page.setViewportSize({ width: 1360, height: 900 })
  await button('Pause ' + rogue).click()
  await button('Resume ' + rogue).waitFor()
  assert.equal((await send('records', { kind: 'notes', title: 'No' }, 'POST', token)).status, 401)
  const confirm = async () => {
    await button('Roll back').click()
    await page.getByText('Lifebase takes a snapshot of how things are now').waitFor()
    await button('Roll back').last().click()
    await page.getByText('Rolled back', { exact: true }).waitFor()
  }
  await confirm()
  assert.equal((await current(plan.id)).title, 'Plan ' + suffix)
  assert.equal((await current(plan.id)).body, 'Original')
  assert.equal((await current(extra.id)).trashed, true)
  await inspect('rollback-done')
  await button('Undo this rollback').click()
  await page.getByText('1 page out of Trash').waitFor()
  await confirm()
  assert.equal((await current(plan.id)).title, 'Wrecked ' + suffix)
  assert.equal((await current(extra.id)).trashed, false)
  assert.deepEqual(errors, [])
  console.log(
    'Profile, title-only key, inspector, audit, agent, blueprint approval, immediate suspension and rollback passed',
  )
} finally {
  await browser.close()
}
