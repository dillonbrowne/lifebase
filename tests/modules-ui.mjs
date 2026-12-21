import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
const url = process.env.LIFEBASE_TEST_URL
if (!url) throw Error('Set LIFEBASE_TEST_URL to a disposable seeded instance')
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  baseURL: url,
  viewport: { width: 1360, height: 900 },
  reducedMotion: 'reduce',
})
const page = await context.newPage()
page.setDefaultTimeout(9000)
const button = (name) => page.getByRole('button', { name, exact: true })
const label = (name) => page.getByLabel(name, { exact: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function inspect(name) {
  await page.screenshot({ path: `test-results/modules-${name}.png`, animations: 'disabled' })
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  errors.push(...violations.map((v) => [name, v.id, v.nodes.map((n) => n.target)]))
  console.log(name, violations.length, 'violations')
}
async function request(path, data, method = data ? 'POST' : 'GET') {
  const response = await page.request.fetch('/api/v1/' + path, {
    method,
    data,
    headers: { origin: url },
  })
  assert.equal(response.status(), 200, `${method} ${path}: ${response.status()}`)
  return response.json()
}
try {
  await page.goto('/', { waitUntil: 'networkidle' })
  if (await button('Sign in').isVisible()) {
    await label('Workspace password').fill(process.env.LIFEBASE_PASSWORD ?? '')
    await button('Sign in').click()
  }
  await page.locator('.landscape').waitFor()
  const before = await request('workspace')
  const suffix = crypto.randomUUID().slice(0, 7)
  const slug = 'directory_' + suffix
  await request('objects', {
    slug,
    label: 'Directory ' + suffix,
    singular: 'Entry',
    icon: 'Users',
    color: '#357565',
    fields: [],
    layout: 'List',
  })
  const saved = {
    id: crypto.randomUUID(),
    kind: slug,
    label: 'Saved calendar ' + suffix,
    layout: 'Calendar',
    columns: [],
    group: '',
    sort: 'title',
    filters: [],
    desc: false,
  }
  await request('views', saved, 'PUT')
  await page.goto('/#/object/' + slug)
  await page.reload()
  await button('Customize object').click()
  await page.getByText('Views & page layout', { exact: true }).click()
  const checkbox = (name) => page.getByRole('checkbox', { name, exact: true })
  assert(await checkbox('List').isDisabled())
  await checkbox('Calendar').uncheck()
  await checkbox('Board').uncheck()
  await button('Move List up').click()
  await inspect('enabled-layouts')
  await button('Save object').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await label('Layout').click()
  assert.deepEqual(await page.getByRole('option').allTextContents(), [
    'List',
    'Table',
    'Gallery',
    'Timeline',
    'Graph',
    'Canvas',
  ])
  await page.keyboard.press('Escape')
  await page.goto('/#/view/' + saved.id)
  await page.getByRole('combobox', { name: 'Layout', exact: true }).waitFor({ state: 'hidden' })
  assert(!(await request('views')).some((v) => v.id === saved.id))
  console.log('Per-object order, default lock, dormant views and direct URL restrictions passed')
  await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
  await button('Modules').click()
  for (const name of ['Contacts', 'Recipes', 'Checklists']) {
    if (
      before.objects.some(
        (d) =>
          d.module?.id === { Contacts: 'contacts', Recipes: 'kitchen', Checklists: 'checklists' }[name],
      )
    )
      continue
    await label('Search modules').fill(name)
    await button('Preview ' + name).click()
    const submit = button('Install ' + name)
    await submit.scrollIntoViewIfNeeded()
    if (name === 'Contacts') {
      await page.getByText('Map properties', { exact: true }).click()
      await label('Map People Email').scrollIntoViewIfNeeded()
      await inspect('contact-mapping')
    }
    await submit.click()
    await label('Search modules').waitFor()
  }
  const after = await request('workspace')
  assert.equal(after.objects.filter((d) => d.slug === 'people').length, 1)
  assert.deepEqual(
    after.records.filter((r) => r.kind === 'people'),
    before.records.filter((r) => r.kind === 'people'),
  )
  await page.keyboard.press('Escape')
  await page.goto('/#/object/recipes')
  await button('New recipe').click()
  await label('Title').fill('Sourdough ' + suffix)
  await label('Servings').fill('4')
  await button('Add ingredient to Ingredients').click()
  await label('Ingredient').fill('Flour')
  await label('Quantity').fill('1 1/2')
  await label('Unit').fill('cups')
  await button('Save ingredient').click()
  await button('Add step to Steps').click()
  await label('Instruction').fill('Fold the dough')
  await label('Minutes').fill('5')
  await button('Save step').click()
  await inspect('recipe-create')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Create/ })
    .click()
  await label('Page title').waitFor()
  const recipe = (await request('workspace')).records.find((r) => r.title === 'Sourdough ' + suffix)
  assert.equal(recipe.data.ingredients.rows[0].quantity, '1 1/2')
  assert.equal(recipe.data.steps.rows[0].minutes, 5)
  console.log('Mapped Contacts onto People and saved a structured recipe through Studio')
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: 'test-results/modules-failure.png' })
  throw e
} finally {
  await browser.close()
}
