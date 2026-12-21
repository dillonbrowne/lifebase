import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { AxeBuilder } from '@axe-core/playwright'
const url = process.env.LIFEBASE_TEST_URL
if (!url) throw Error('Set LIFEBASE_TEST_URL to a disposable seeded instance')
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 1360, height: 900 },
  reducedMotion: 'reduce',
})
const page = await context.newPage()
page.setDefaultTimeout(9000)
const button = (name) => page.getByRole('button', { name, exact: true })
const choose = async (name, choice) => {
  await page.getByRole('combobox', { name, exact: true }).click()
  await page.getByRole('option', { name: choice, exact: true }).click()
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function inspect(name) {
  await page.screenshot({ path: `test-results/grants-${name}.png` })
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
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
  assert.deepEqual(errors, [])
  console.log(
    'Profile, title-only key, inspector, audit, agent, blueprint approval and immediate suspension passed',
  )
} finally {
  await browser.close()
}
