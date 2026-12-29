import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import sharp from 'sharp'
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
const { button, choose, switchToStudio } = studioControls(page)
const label = (name) => page.getByLabel(name, { exact: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
async function inspect(name) {
  await page.screenshot({ path: `test-results/modules-${name}.png`, animations: 'disabled' })
  const { violations } = await auditPage(page)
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
  await page.goto('/')
  // The isolated fixture requires sign-in. The login options request can
  // finish after networkidle, so wait for the actual form before proceeding.
  if (process.env.LIFEBASE_PASSWORD) {
    await label('Workspace password').fill(process.env.LIFEBASE_PASSWORD)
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
  assert(!(await checkbox('Enable hierarchy').isChecked()))
  await checkbox('Enable hierarchy').check()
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
  await button('Hierarchy').click()
  await button('New folder').click()
  await label('Folder path').fill('Books//Reference')
  assert(await button('Continue to new entry').isDisabled())
  await label('Folder path').fill('Books/Reference')
  await button('Continue to new entry').click()
  await label('Title').fill('Design')
  assert.equal(await label('Folder path').inputValue(), 'Books/Reference')
  await button('Create entry').click()
  await label('Page title').waitFor()
  await page.getByTitle('Browse hierarchy').click()
  await button('Add child to Design').click()
  assert.equal(await label('Folder path').inputValue(), 'Books/Reference')
  await label('Title').fill('Typography')
  await button('Create entry').click()
  await label('Page title').waitFor()
  await page.getByRole('navigation', { name: 'Record location' }).getByText('Design').waitFor()
  await page.getByTitle('Browse hierarchy').click()
  await button('Collapse Design').click()
  assert.equal(await button('Typography').count(), 0)
  await button('Expand Design').click()
  await button('Move Design').click()
  await button('Parent page: No parent').click()
  await label('Search Parent page').waitFor()
  assert.equal(await page.getByRole('option', { name: 'Typography' }).count(), 0)
  await page.keyboard.press('Escape')
  await button('Cancel').click()
  await button('Move Typography').click()
  await button('Parent page: Design').click()
  await page.getByRole('option', { name: 'No parent' }).click()
  await button('Choose folder').click()
  await page.getByRole('option', { name: 'Top level' }).click()
  await button('Move').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const entries = async () => (await request('workspace')).records.filter((r) => r.kind === slug)
  const moved = (await entries()).find((r) => r.title === 'Typography')
  assert.equal(moved.parent, null)
  assert.equal(moved.folderPath, '')
  await button('New folder').click()
  await label('Folder path').fill('Books/Arts')
  await button('Choose a record: New entry').click()
  await page.getByRole('option', { name: 'Typography' }).click()
  await button('Create folder').click()
  await button('Add to folder Arts').click()
  assert.equal(await label('Folder path').inputValue(), 'Books/Arts')
  await button('Cancel').click()
  await button('Save view').click()
  await label('View name').fill('Nested directory')
  await button('Save').click()
  await page.waitForURL(/#\/view\//)
  await page.reload()
  await button('Collapse Arts').waitFor()
  await inspect('hierarchy')
  await page.setViewportSize({ width: 320, height: 720 })
  await inspect('hierarchy-mobile')
  assert(await page.locator('main').evaluate((m) => m.scrollWidth <= m.clientWidth + 1))
  await page.setViewportSize({ width: 1360, height: 900 })
  const structured = await entries()
  for (const enabled of [false, true]) {
    await button('Customize object').click()
    await checkbox('Enable hierarchy').setChecked(enabled)
    await button('Save object').click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(await button('Hierarchy').count(), enabled ? 1 : 0)
    assert.deepEqual(await entries(), structured)
  }
  await button('Collapse Arts').waitFor()
  console.log(
    'Created and moved nested records, saved a hierarchy view and recovered folders after disabling',
  )
  await page.goto('/#/view/' + saved.id)
  await page.getByRole('combobox', { name: 'Layout', exact: true }).waitFor({ state: 'hidden' })
  assert(!(await request('views')).some((v) => v.id === saved.id))
  console.log('Per-object order, default lock, dormant views and direct URL restrictions passed')
  await page.goto('/#/home')
  await page.locator('.landscape').waitFor()
  const appearance = async () => {
    await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
    await button('Appearance').click()
  }
  const saveAppearance = async () => {
    await button('Save appearance').click()
    await page.getByText('Appearance saved', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.reload()
    await page.locator('.landscape').waitFor()
  }
  const accent = () => page.locator('.date svg').evaluate((el) => getComputedStyle(el).color)
  const green = await accent()
  await appearance()
  assert.equal(await button('Forest').getAttribute('aria-pressed'), 'true')
  await button('Blue').click()
  assert.notEqual(await accent(), green)
  await button('Dark').click()
  await page.keyboard.press('Escape')
  await page.locator('html[data-accent="Forest"][data-theme="Light"]').waitFor()
  assert.equal(await accent(), green)
  await appearance()
  await label('Custom accent color').fill('#aabbcc')
  assert.equal(await label('Accent HEX').inputValue(), '#AABBCC')
  await label('Accent HEX').fill('#ff')
  assert(await button('Save appearance').isDisabled())
  await label('Accent HEX').fill('ffcc00')
  await button('Dark').click()
  await saveAppearance()
  assert.equal(await accent(), 'rgb(255, 204, 0)')
  await inspect('custom-dark')
  await appearance()
  await button('Light').click()
  assert.notEqual(await accent(), 'rgb(255, 204, 0)')
  await inspect('custom-light')
  await checkbox('Use object colors for icons').check()
  await button('Monochrome').click()
  assert(await checkbox('Use object colors for icons').isDisabled())
  assert.equal(await label('Accent HEX').count(), 0)
  await button('System').click()
  await saveAppearance()
  await page.locator('html[data-accent="Mono"][data-theme="System"]').waitFor()
  assert.equal(
    await page.locator('.landscape').evaluate((el) => getComputedStyle(el, '::before').filter),
    'grayscale(1)',
  )
  for (const colorScheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme })
    const color = colorScheme === 'dark' ? 'rgb(245, 245, 245)' : 'rgb(22, 22, 22)'
    await page.waitForFunction(
      (expected) => getComputedStyle(document.querySelector('.date svg')).color === expected,
      color,
    )
    assert.equal(await page.locator('main').evaluate((m) => getComputedStyle(m).color), color)
    await inspect('mono-' + colorScheme)
  }
  await appearance()
  await button('Color').click()
  assert.equal(await label('Accent HEX').inputValue(), '#FFCC00')
  assert(await checkbox('Use object colors for icons').isChecked())
  await button('Reset to Forest').click()
  await saveAppearance()
  assert.equal(await accent(), green)
  assert.equal((await request('workspace')).prefs.accentColor, undefined)
  console.log('Live preview, cancel, custom HEX, System, monochrome memory and Forest reset passed')
  await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
  await button('Modules').click()
  await label('Search modules').fill('Home inventory')
  await button('Disable Home inventory').click()
  await button('Enable Home inventory').waitFor()
  const inventory = async () =>
    (await request('workspace')).objects.filter((d) => d.module?.id === 'inventory')
  const original = before.objects.filter((d) => d.module?.id === 'inventory')
  assert.equal(original.length, 2)
  assert.deepEqual(
    await inventory(),
    original.map((d) => ({ ...d, enabled: false })),
  )
  await inspect('disabled-inventory')
  await button('Enable Home inventory').click()
  await button('Disable Home inventory').waitFor()
  assert.deepEqual(await inventory(), original)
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
  await page.goto('/#/object/projects')
  await page.locator('.gallery strong').first().waitFor()
  assert.doesNotMatch(await page.locator('.gallery').innerText(), /##|\[\[|\{\{view:/)
  await inspect('project-cards')
  await page.goto('/#/object/recipes')
  await button('Hierarchy').waitFor()
  await button('New recipe').click()
  await label('Title').fill('Sourdough ' + suffix)
  const photo = {
    name: 'bread.png',
    mimeType: 'image/png',
    buffer: await sharp({ create: { width: 64, height: 48, channels: 3, background: '#ab6d33' } })
      .png()
      .toBuffer(),
  }
  await label('Upload Photo').setInputFiles(photo)
  await button('Replace').waitFor()
  await button('Remove').click()
  assert.equal(await page.locator('.mediaPicker img').count(), 0)
  await label('Upload Photo').setInputFiles({
    name: 'invalid.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('test'),
  })
  await page.getByText('Choose a JPEG, PNG or WebP image.').waitFor()
  const gate = Promise.withResolvers()
  await page.route(
    '**/api/v1/files',
    async (route) => {
      await gate.promise
      await route.continue()
    },
    { times: 1 },
  )
  await label('Upload Photo').setInputFiles(photo)
  await button('Uploading…').waitFor()
  assert(await button('Create recipe').isDisabled())
  await label('Servings').fill('4')
  gate.resolve()
  await button('Replace').waitFor()
  const initialPhoto = await page.locator('.mediaPicker img').getAttribute('src')
  await label('Upload Photo').setInputFiles({ ...photo, name: 'replacement.png' })
  await button('Replace').waitFor()
  assert.notEqual(await page.locator('.mediaPicker img').getAttribute('src'), initialPhoto)
  await inspect('recipe-photo')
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
  await page.setViewportSize({ width: 320, height: 720 })
  await inspect('recipe-mobile')
  assert(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Create/ })
    .click()
  await label('Page title').waitFor()
  const recipe = (await request('workspace')).records.find((r) => r.title === 'Sourdough ' + suffix)
  assert.equal(recipe.data.ingredients.rows[0].quantity, '1 1/2')
  assert.equal(recipe.data.steps.rows[0].minutes, 5)
  assert.match(recipe.data.photo, /^\/api\/v1\/files\//)
  assert.equal(recipe.data.servings, 4)
  await page.locator('.mediaPicker img').waitFor()
  assert.equal(await page.locator('article img[alt=Photo]').count(), 1)
  console.log('Mapped Contacts onto People and saved a structured recipe through Studio')
  await page.goto('/#/object/' + slug)
  await button('Customize object').click()
  const expand = (title) => page.getByText(title, { exact: true }).click()
  await expand('Features & components')
  await choose('Add feature', 'Guided steps with timers')
  await label('Feature label').fill('Run inspection')
  await button('Add feature').click()
  await expand('Save a component')
  await label('Component name').fill('Inspection')
  await checkbox('Run inspection').check()
  await button('Save component').click()
  await inspect('component-builder')
  await button('Save object').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const from = (await request('objects')).find((o) => o.slug === slug)
  assert.equal(from.recipe.components[0].name, 'Inspection')
  await page.goto('/#/object/vehicles')
  await button('Customize object').click()
  await expand('Features & components')
  await expand('Reuse a component')
  await choose('Workspace components', `${from.label} · Inspection v1`)
  await label('Instance name').fill('Annual')
  await button('Insert component').click()
  await button('Save object').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const car = await request('records', {
    kind: 'vehicles',
    title: 'Truck',
    data: { annual_steps: { rows: [{ instruction: 'Check tires', minutes: 3 }] } },
  })
  await page.goto('/#/page/' + car.id)
  await page.reload()
  await button('Run inspection').click()
  await button('Start 3 min timer').waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1360, height: 900 })
  await page.goto('/#/object/' + slug)
  // The mobile reload opened User mode. Resizing must not expose design tools.
  await page.locator('.app[data-mode="user"]').waitFor()
  assert.equal(await button('Customize object').count(), 0)
  await switchToStudio()
  await button('Customize object').click()
  await expand('Features & components')
  await choose('Add feature', 'Scan a barcode')
  await button('Add feature').click()
  await expand('Save a component')
  await choose('Component to revise', 'Revise Inspection v1')
  await checkbox('Scan a barcode').check()
  await button('Save next version').click()
  await button('Save object').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const pinned = (await request('objects')).find((o) => o.slug === 'vehicles')
  assert.equal(pinned.recipe.components[0].version, 1)
  await page.goto('/#/object/vehicles')
  await button('Customize object').click()
  await expand('Features & components')
  await expand('Reuse a component')
  await choose('Workspace components', `${from.label} · Inspection v2`)
  await label('Instance name').fill('Annual')
  await page.getByText('v1 → v2 · 1 new property · 1 new feature').waitFor()
  await button('Update component').click()
  await button('Save object').click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  const updated = (await request('objects')).find((o) => o.slug === 'vehicles')
  assert.equal(updated.recipe.components[0].version, 2)
  assert.equal(updated.recipe.features[1].fields.barcode, 'annual_barcode')
  assert.deepEqual((await request('records/' + car.id)).data, car.data)
  await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
  await button('Modules').click()
  await expand('Create a module or duplicate collections')
  await label('Module name').fill('Workshop')
  await checkbox('Vehicles').check()
  await expand('Customize copy keys')
  await expand('Vehicles · vehicles')
  await label('Copy key for Vehicles annual · Steps').fill('Service instructions')
  await button('Create module').click()
  await button('Disable workshop').waitFor()
  const copied = await request('workspace')
  assert.equal(
    copied.objects.find((x) => x.slug === 'workshop_vehicles').recipe.features[0].fields.steps,
    'service_instructions',
  )
  assert(!copied.records.some((r) => r.kind === 'workshop_vehicles'))
  console.log(
    'Created a reusable timer component on mobile, ran it on Vehicles and copied the configuration without records',
  )
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: 'test-results/modules-failure.png' })
  throw e
} finally {
  await browser.close()
}
