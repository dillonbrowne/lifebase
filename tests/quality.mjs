import { chromium } from 'playwright'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
const url = process.env.LIFEBASE_TEST_URL
if (!url) throw Error('Set LIFEBASE_TEST_URL to a disposable seeded instance')
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  reducedMotion: 'reduce',
})
const page = await context.newPage()
const errors = []
const findings = {}
let theme = 'Light'
await page.route('**/api/v1/workspace', async (route) => {
  const response = await route.fetch()
  if (response.status() !== 200) return route.fulfill({ response })
  const data = await response.json()
  data.prefs.theme = theme
  data.prefs.accent = 'Forest'
  delete data.prefs.accentColor
  return route.fulfill({ response, json: data })
})
page.setDefaultTimeout(8000)
page.on('pageerror', (err) => errors.push(err.message))
page.on('dialog', (dialog) => {
  errors.push('Native ' + dialog.type())
  void dialog.dismiss()
})
page.on('request', (request) => {
  if (request.url().startsWith('http') && new URL(request.url()).origin !== new URL(url).origin)
    errors.push('Unexpected external request: ' + request.url())
})
const { nav, button, choose, pick } = studioControls(page)
async function inspect(name) {
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
  const clipped = await page
    .locator(
      'main,.modal,.settingsWorkspace>section,.dateMenu,.pickerMenu,.viewOptions,.viewActions,.filterRow,.filter,.viewColumns',
    )
    .evaluateAll((nodes) =>
      nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className || n.tagName),
    )
  if (clipped.length) errors.push(name + ': overflow in ' + clipped.join(', '))
  await page.screenshot({ path: `test-results/${name}.png`, animations: 'disabled' })
  const report = await auditPage(page, 'all')
  findings[name] = report.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => [n.target, n.failureSummary]),
  }))
  const failures = findings[name]
  if (failures.length)
    errors.push(name + ': ' + failures.map((f) => `${f.id} (${f.nodes.length})`).join(', '))
  console.log(name, report.passes.length, 'axe checks passed;', failures.length, 'violations')
}
try {
  await mkdir('test-results', { recursive: true })
  await page.goto(url, { waitUntil: 'networkidle' })
  if (await button('Sign in').isVisible()) {
    await page.getByLabel('Workspace password').fill(process.env.LIFEBASE_PASSWORD ?? '')
    await button('Sign in').click()
  }
  await page.locator('.landscape').waitFor()
  for (theme of ['Light', 'Dark']) {
    if (theme === 'Dark') await page.reload({ waitUntil: 'networkidle' })
    await nav('Home')
    assert(
      await page.locator('.landscape').evaluate((el) => {
        const cover = getComputedStyle(el, '::before')
        return cover.backgroundImage.includes('valley.webp') && cover.filter === 'none'
      }),
    )
    await inspect('studio-' + theme)
    const sidebar = page.locator('aside')
    const logo = sidebar.locator('.wordmark img[src="/mark.svg"]')
    assert(
      await logo.evaluate(async (img) => {
        await img.decode()
        return img.naturalWidth > 0
      }),
    )
    const expanded = await sidebar.boundingBox()
    await button('Collapse sidebar').click()
    await button('Expand sidebar').waitFor()
    assert(await logo.isVisible())
    assert((await sidebar.boundingBox()).width < expanded.width / 2)
    await inspect('rail-' + theme)
    await sidebar.getByRole('button', { name: 'Tasks', exact: true }).hover()
    await page.getByRole('tooltip', { name: 'Tasks' }).waitFor()
    await nav('Tasks')
    await page.locator('main table').waitFor()
    assert.equal(await sidebar.locator('[aria-current=page]').getAttribute('aria-label'), 'Tasks')
    await page.reload({ waitUntil: 'networkidle' })
    await button('Expand sidebar').waitFor()
    await page.setViewportSize({ width: 1280, height: 720 })
    const favorites = sidebar.getByRole('button', { name: 'Favorites', exact: true })
    assert(
      await favorites.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <= el.closest('.navScroll').getBoundingClientRect().bottom,
      ),
    )
    await favorites.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('menuitem', { name: 'Weekly review' }).click()
    await page.locator('.tiptap').first().waitFor()
    await nav('Home')
    await page.setViewportSize({ width: 390, height: 844 })
    await button('Menu').click()
    await button('Close sidebar').waitFor()
    assert(await sidebar.getByText('Weekly review', { exact: true }).isVisible())
    await inspect('drawer-' + theme)
    await page.keyboard.press('Escape')
    await page.locator('.app.mobile').waitFor({ state: 'detached' })
    assert(await button('Menu').evaluate((el) => document.activeElement === el))
    await page.setViewportSize({ width: 1440, height: 900 })
    await button('Expand sidebar').waitFor()
    await page.keyboard.press('Control+\\')
    await button('Collapse sidebar').waitFor()
    assert.equal((await sidebar.boundingBox()).width, expanded.width)
    await button('Customize home').click()
    await button('Save home').waitFor()
    await inspect('layout-' + theme)
    await page.keyboard.press('Escape')
    await nav('Weekly review')
    await page.locator('.tiptap').first().waitFor()
    await inspect('editor-' + theme)
    await button('Insert view or page').click()
    await page.getByRole('combobox', { name: 'Search Insert view or page' }).waitFor()
    await inspect('picker-' + theme)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 320, height: 640 })
    await inspect('phone-editor-' + theme)
    // On a phone the tools appear with the keyboard.
    await page.locator('.tiptap h2').first().click()
    await button('Insert view or page').click()
    await page.getByRole('listbox').waitFor()
    await inspect('phone-picker-' + theme)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1440, height: 900 })
    await nav('Tasks')
    await page.locator('main table').waitFor()
    await inspect('tasks-' + theme)
    await button('Filter & sort').click()
    await button('Filter').click()
    await choose('Filter property', 'Project')
    await pick('Project filter', 'Japan trip')
    await choose('Sort', 'Due time')
    await inspect('filters-' + theme)
    await page.setViewportSize({ width: 390, height: 844 })
    await inspect('phone-filters-' + theme)
    await choose('Layout', 'Board')
    await choose('Group by', 'Project')
    await page.setViewportSize({ width: 320, height: 800 })
    await inspect('phone-groups-' + theme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await nav('Home')
    await nav('Tasks')
    const date = page.locator('.dateTrigger').first()
    await date.click()
    await page.locator('.rdp-root').waitFor()
    assert(await page.locator('.dateMenu').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await inspect('calendar-' + theme)
    await page.keyboard.press('Escape')
    for (const layout of ['Timeline', 'Calendar', 'Board']) {
      await choose('Layout', layout)
      await page.locator('main .' + layout.toLowerCase()).waitFor()
      await inspect('view-' + layout + '-' + theme)
    }
    await button('New task').click()
    await page.getByLabel('Title', { exact: true }).waitFor()
    await inspect('create-' + theme)
    await page.keyboard.press('Escape')
    await nav('Graph view')
    await page.locator('.map circle').first().waitFor()
    await inspect('graph-' + theme)
    await nav('Settings')
    await button('Save preferences').waitFor()
    await inspect('settings-' + theme)
    await button('Appearance').click()
    await inspect('appearance-' + theme)
    await page.setViewportSize({ width: 320, height: 800 })
    await button('Amber').click()
    await inspect('phone-appearance-' + theme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await button('Monochrome').click()
    await inspect('monochrome-' + theme)
    await button('API').click()
    await page.getByText('Developer access').waitFor()
    await inspect('access-' + theme)
    for (const tab of [
      'Permissions',
      'Agents & review',
      'Rollback',
      'Modules',
      'Automations',
      'Import & export',
      'AI & search',
      'Activity',
      'Attachments',
      'Security',
    ]) {
      await page
        .locator('.settingsWorkspace nav')
        .getByRole('button', { name: tab, exact: true })
        .click()
      if (tab === 'AI & search')
        await page.getByRole('combobox', { name: 'Embedding provider' }).waitFor()
      if (tab === 'Automations') {
        await choose('Object type', 'Tasks')
        await page.getByRole('checkbox', { name: 'Only if' }).check()
        await choose('Filter property', 'Project')
        assert(await button('Create automation').isDisabled())
        await pick('Project filter', 'Japan trip')
        assert(await button('Create automation').isEnabled())
        await page.setViewportSize({ width: 320, height: 810 })
        const condition = page.getByRole('group', { name: 'Filter condition' })
        await condition.scrollIntoViewIfNeeded()
        const [property, operator, value] = await condition
          .locator('.selectTrigger')
          .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()))
        assert.equal(property.y, operator.y)
        assert.equal(property.x, value.x)
        assert.equal(operator.right, value.right)
        await inspect('phone-automation-' + theme)
        await page.setViewportSize({ width: 1440, height: 900 })
      }
      if (tab === 'Permissions') {
        await page.getByPlaceholder('Profile name').waitFor()
        await page.getByRole('checkbox', { name: 'Notes: Records read' }).check()
        await page.getByRole('checkbox', { name: 'Tasks: Records update' }).check()
        await button('Structure').click()
        await page.getByRole('checkbox', { name: 'Tasks: Schema fields create' }).check()
        await page.setViewportSize({ width: 320, height: 640 })
        await inspect('phone-permissions-' + theme)
        await page.setViewportSize({ width: 1440, height: 900 })
      }
      await inspect(tab.toLowerCase().replaceAll(/[^a-z]+/g, '-') + '-' + theme)
      if (tab === 'AI & search') {
        await page.route('**/api/v1/ai/providers/models', (route) =>
          route.fulfill({
            json: [
              { id: 'openai/text-embedding-3-large', title: 'OpenAI · openai/text-embedding-3-large' },
            ],
          }),
        )
        await choose('Embedding provider', 'OpenRouter')
        await button('Browse embedding models').click()
        await page.getByRole('option', { name: /text-embedding-3-large/ }).click()
        assert.equal(
          await page.getByLabel('Embedding model ID').inputValue(),
          'openai/text-embedding-3-large',
        )
        await inspect('openrouter-' + theme)
        await page.setViewportSize({ width: 320, height: 640 })
        await inspect('phone-openrouter-' + theme)
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.unroute('**/api/v1/ai/providers/models')
      }
    }
    await page.locator('.settingsWorkspace nav').getByRole('button', { name: 'Modules' }).click()
    await page.setViewportSize({ width: 320, height: 640 })
    await inspect('phone-modules-' + theme)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.keyboard.press('Escape')
  }
  await nav('Home')
  await page.setViewportSize({ width: 390, height: 844 })
  await inspect('phone-dark')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url + '/api/docs', { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.getByText('Download OpenAPI Document', { exact: true }).first().waitFor({ timeout: 30000 })
  await page.screenshot({ path: 'test-results/scalar.png' })
  assert.deepEqual(errors, [])
} finally {
  await writeFile('test-results/axe.json', JSON.stringify(findings, null, 2))
  await browser.close()
}
