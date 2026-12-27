import { chromium } from 'playwright'
import { studioControls } from './studio-controls.ts'
import { strict as assert } from 'node:assert'
import { mkdir, readFile } from 'node:fs/promises'
import { zipSync, strToU8, unzipSync } from 'fflate'
await mkdir('test-results', { recursive: true })
const url = process.env.LIFEBASE_TEST_URL
if (!url) throw Error('Set LIFEBASE_TEST_URL to a disposable seeded instance')
const browser = await chromium.launch({ channel: 'chrome' })
const p = await browser.newPage()
p.setDefaultTimeout(6000)
const errors = []
let expectedConflict = ''
p.on('pageerror', (e) => errors.push(e.message))
p.on('response', (r) => {
  if (
    expectedConflict &&
    r.url() === expectedConflict &&
    r.status() === 409 &&
    r.request().method() === 'PATCH'
  ) {
    expectedConflict = ''
    return
  }
  if (r.status() >= 400 && r.status() !== 401) errors.push(r.url() + ' ' + r.status())
})
const { button, nav, choose, pick } = studioControls(p)
const text = (name) => p.getByText(name, { exact: true })
async function checkGraph() {
  // A horizontal or vertical SVG line can have a zero-area bounding box while still visible.
  await p.locator('.map line').first().waitFor({ state: 'attached' })
  assert(
    await p.locator('.map').evaluate((map) => {
      const frame = map.getBoundingClientRect()
      const visible = [...map.querySelectorAll('g')].some((node) => {
        const box = node.getBoundingClientRect()
        return (
          box.x < frame.right && box.right > frame.left && box.y < frame.bottom && box.bottom > frame.top
        )
      })
      return (
        visible &&
        [...map.querySelectorAll('line')].some(
          (line) => line.getTotalLength() > 0 && getComputedStyle(line).stroke !== 'none',
        )
      )
    }),
  )
}
const stamp = String(Date.now())
const title = `Browser test ${stamp}`
async function storageFailures() {
  for (const mode of ['blocked', 'full', 'malformed']) {
    const page = await browser.newPage({ storageState: await p.context().storageState() })
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript((mode) => {
      if (mode === 'blocked') {
        for (const key of ['localStorage', 'sessionStorage'])
          Object.defineProperty(window, key, {
            get() {
              throw new DOMException('Blocked', 'SecurityError')
            },
          })
      } else if (mode === 'full') {
        Storage.prototype.setItem = () => {
          throw new DOMException('Full', 'QuotaExceededError')
        }
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('Full', 'QuotaExceededError')
        }
      } else localStorage.setItem('grid:tasks:default', 'not json')
    }, mode)
    const { nav, button } = studioControls(page)
    await page.goto(mode === 'blocked' ? `${url}/#/pair/${'x'.repeat(43)}` : url)
    if (mode === 'blocked') {
      await page.getByText('Allow session storage', { exact: false }).waitFor()
      assert(!page.url().includes('/pair/'))
    }
    await page.locator('.home').waitFor()
    await nav('Tasks')
    await button('Resize title').press('ArrowRight')
    if (mode === 'full') {
      await nav('Weekly review')
      const field = page.getByLabel('Page title', { exact: true })
      await field.waitFor()
      const endpoint = `${url}/api/v1/records/${page.url().split('/').at(-1)}`
      await page.route(endpoint, (route) =>
        route.request().method() === 'PATCH' ? route.abort() : route.continue(),
      )
      await field.fill('Unsynced review')
      await button('Not saved · Retry').waitFor()
      await page.screenshot({ path: 'test-results/unsaved-draft.png' })
      await nav('Home')
      await page.locator('.home').waitFor()
      assert(await page.evaluate(() => !dispatchEvent(new Event('beforeunload', { cancelable: true }))))
      await nav('Weekly review')
      assert.equal(await field.inputValue(), 'Unsynced review')
      await page.unroute(endpoint)
      await button('Not saved · Retry').click()
      await button('Saved').waitFor()
      assert.equal((await (await page.request.get(endpoint)).json()).title, 'Unsynced review')
      await field.fill('Weekly review')
      await button('Saved').waitFor()
    }
    await page.close()
  }
  console.log('Blocked storage, quota failure, malformed grid widths and unsaved draft retry')
}
try {
  await p.goto(url, { waitUntil: 'networkidle' })
  if (process.env.LIFEBASE_PASSWORD) {
    await p.getByLabel('Workspace password').fill(process.env.LIFEBASE_PASSWORD)
    await button('Sign in').click()
  }
  await button('Quick capture ⌘ J').waitFor()
  await storageFailures()
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1280, 800],
    [1024, 768],
    [820, 1180],
    [768, 1024],
    [390, 844],
    [320, 640],
  ]) {
    await p.setViewportSize({ width, height })
    assert(await p.locator('main').evaluate((x) => x.scrollWidth <= x.clientWidth + 1))
    await p.screenshot({ path: `test-results/home${width}.png` })
  }
  console.log('Home: 8 viewport widths, 320–1920px')
  await p.setViewportSize({ width: 1280, height: 850 })
  await button('New').click()
  await p.getByRole('menuitem', { name: 'Note', exact: true }).click()
  await p.getByLabel('Title', { exact: true }).fill(title)
  await p.getByPlaceholder('Add notes', { exact: false }).fill('See [[Japan trip]] for details.')
  await button('Create note').click()
  const editor = p.locator('.tiptap').first()
  await editor.waitFor()
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await editor
    .locator('p')
    .first()
    .click({ position: { x: 5, y: 5 } })
  await button('Copy block link').click()
  const block = await p.evaluate(() => navigator.clipboard.readText())
  assert.match(block, /#\^[a-f0-9-]{36}/)
  await button('Saved').waitFor()
  await p.reload()
  const blockId = block.split('#^')[1].slice(0, -2)
  await editor.locator(`[data-id="${blockId}"]`).waitFor()
  await editor.click()
  await p.keyboard.press('End')
  await p.keyboard.type(' Remember the train timetable.')
  await button('Saved').waitFor()
  await p.reload()
  await editor.getByText('Remember the train timetable.', { exact: false }).waitFor()
  await button('Markdown source').click()
  assert.match(await p.getByLabel('Markdown', { exact: true }).inputValue(), /\[\[Japan trip\]\]/)
  await button('Markdown source').click()
  await editor.locator(`[data-id="${blockId}"]`).waitFor()
  const file = 'Timetable ' + stamp + '.txt'
  await p
    .locator('article input[type=file]')
    .setInputFiles({ name: file, mimeType: 'text/plain', buffer: Buffer.from('Depart at 8:30') })
  const link = editor.getByRole('link', { name: file })
  const href = await link.getAttribute('href')
  assert.equal(await (await p.request.get(url + href)).text(), 'Depart at 8:30')
  await button('Saved').waitFor()
  console.log('Persistent block IDs and attachment bytes')
  await p.locator('.wiki').first().click()
  await p.getByLabel('Page title', { exact: true }).waitFor()
  assert.equal(await p.getByLabel('Page title', { exact: true }).inputValue(), 'Japan trip')
  await p.locator('article').getByRole('button', { name: title, exact: true }).waitFor()
  console.log('Create, rich editing, autosave, reload, Markdown, wikilinks, backlinks')
  await nav('Tasks')
  const first = p.locator('.dataTable tbody tr').first()
  await first.getByRole('checkbox').first().check()
  await p.getByText('1 selected', { exact: true }).waitFor()
  await button('Clear').click()
  const sizer = button('Resize title')
  const header = sizer.locator('..')
  const width = await header.evaluate((el) => el.clientWidth)
  await sizer.press('ArrowRight')
  await p.reload()
  assert((await header.evaluate((el) => el.clientWidth)) > width)
  await sizer.dblclick()
  await choose('Layout', 'Timeline')
  await choose('Timeline range', '1 week')
  assert.equal(await p.locator('.dayHeading').count(), 7)
  await choose('Layout', 'Calendar')
  await choose('Calendar mode', 'Week')
  assert.equal(await p.locator('.calendar.Week > div').count(), 7)
  await choose('Calendar mode', 'Day')
  await p.locator('.calendar.Day').waitFor()
  await choose('Layout', 'Board')
  await p.locator('.board').waitFor()
  await button('Add to In progress').click()
  await p
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Status' })
    .filter({ hasText: 'In progress' })
    .waitFor()
  await button('Cancel').click()
  console.log('Table selection, persistent widths, date ranges and board defaults')
  await button('Filter & sort').click()
  await choose('Group by', 'Project')
  await button('Filter').click()
  await choose('Filter property', 'Project')
  await button('Save view').click()
  assert(await button('Save').isDisabled())
  await pick('Project filter', 'Japan trip')
  await p.getByLabel('View name').fill('My board ' + stamp)
  await button('Save').click()
  await p
    .locator('aside')
    .getByText('My board ' + stamp)
    .waitFor()
  await p.getByRole('heading', { name: 'My board ' + stamp, exact: true }).waitFor()
  await p.reload()
  await p.locator('.board h2').filter({ hasText: 'Japan trip' }).waitFor()
  assert.equal(await p.locator('.boardCard').count(), 1)
  await p.locator('.boardCard').getByText('Book flights to Tokyo').waitFor()
  assert.equal(await p.locator('.tools small').innerText(), '1 of 6 records')
  await button('Filter & sort (1)').click()
  assert.equal(await button('Project filter: Japan trip').innerText(), 'Japan trip')
  await button('Remove filter').click()
  assert.equal(await p.locator('.boardCard').count(), 6)
  console.log('Project picker, saved filter, named board groups and row count after reload')
  await nav('Home')
  const task = p.locator('.taskCheck').first()
  const taskName = await task.getAttribute('aria-label')
  await task.click()
  await button(taskName).waitFor({ state: 'hidden' })
  await button('Upcoming').click()
  await p.getByRole('menuitem', { name: 'Completed' }).click()
  const reopen = button(taskName.replace('Complete ', 'Reopen '))
  await reopen.click()
  await reopen.waitFor({ state: 'hidden' })
  await nav('Graph view')
  await checkGraph()
  const graph = p.locator('.map svg')
  const widthBefore = await graph.evaluate((svg) => svg.getBoundingClientRect().width)
  await button('Zoom in').click()
  assert((await graph.evaluate((svg) => svg.getBoundingClientRect().width)) > widthBefore)
  console.log('Saved board, task completion and graph')
  await button('New object').click()
  const label = 'Recipes ' + stamp
  await p.getByLabel('Object name').fill(label)
  await button('Add property').click()
  await p.getByLabel('Property label').fill('Servings')
  await choose('Property type', 'number')
  await button('Create object').click()
  await p.getByRole('heading', { name: label }).waitFor()
  await p
    .locator('main')
    .getByText('New ' + label.toLowerCase())
    .click()
  await p.getByLabel('Title', { exact: true }).fill('Noodles')
  await p.getByLabel('Servings').fill('4')
  await p
    .getByRole('dialog')
    .getByText('Create ' + label.toLowerCase())
    .click()
  await p.getByLabel('Page title', { exact: true }).waitFor()
  assert.equal(await p.getByLabel('Page title', { exact: true }).inputValue(), 'Noodles')
  await nav(label)
  const servings = p.getByRole('spinbutton', { name: 'Servings' })
  await servings.fill('8')
  const edited = p.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/records/'),
  )
  await servings.press('Enter')
  assert.equal((await (await edited).json()).data.servings, 8)
  await p.reload()
  assert.equal(await servings.inputValue(), '8')
  await button('Filter & sort').click()
  await button('Filter').click()
  await choose('Filter property', 'Servings')
  await p.getByLabel('Filter value').fill('4')
  await p.locator('.empty').filter({ hasText: 'No matching records.' }).waitFor()
  await p.getByLabel('Filter value').fill('8')
  await servings.waitFor()
  console.log('Custom object, typed property, inline update, reload and filtering')
  await p.keyboard.press('Control+k')
  await p.getByPlaceholder('Search pages, people, tasks…').fill(title)
  await p.locator('.results').getByText(title, { exact: true }).click()
  await p.locator('.pageTitle').waitFor()
  const noteId = p.url().split('/').at(-1)
  const changed = await p.request.patch(`${url}/api/v1/records/${noteId}`, {
    data: { tags: ['external-edit'] },
  })
  assert(changed.ok())
  await text('#external-edit').waitFor({ timeout: 12000 })
  console.log('Changes made by an API client appeared in Studio')
  await button('Add relation').click()
  await p.getByPlaceholder('Works at').fill('Trip plans')
  await pick('Related record', 'Japan trip')
  await button('Link page').click()
  await button('Saved').waitFor()
  const endpoint = `${url}/api/v1/records/${noteId}`
  assert.equal((await (await p.request.get(endpoint)).json()).links[0].label, 'Trip plans')
  const titleField = p.getByLabel('Page title', { exact: true })
  const local = title + ' local draft'
  const remote = title + ' server version'
  // Hold one autosave so the API client can commit first without racing the poll timer.
  await p.route(
    endpoint,
    async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue()
      assert((await p.request.patch(endpoint, { data: { title: remote } })).ok())
      expectedConflict = endpoint
      await route.continue()
    },
    { times: 1 },
  )
  await titleField.fill(local)
  await button('Discard draft').waitFor()
  assert.equal(expectedConflict, '')
  await text('Compare with saved page').click()
  await p.getByRole('heading', { name: remote, exact: true }).waitFor()
  await p.reload()
  await button('Discard draft').waitFor()
  assert.equal(await titleField.inputValue(), local)
  await button('Discard draft').click()
  await button('Saved').waitFor()
  assert.equal(await titleField.inputValue(), remote)
  await titleField.fill(title)
  await button('Saved').waitFor()
  console.log('Searchable relation, conflicting autosave, IndexedDB draft recovery and resolution')
  await button('Ask AI').click()
  await p.getByPlaceholder('Ask about your workspace…').fill('airfare')
  await button('Send').click()
  await text('Sources').waitFor()
  await button('Close').click()
  await nav('Settings')
  await button('Import & export').click()
  const download = p.waitForEvent('download')
  await button('Download archive').click()
  const archive = await download
  assert.equal(archive.suggestedFilename(), 'lifebase.zip')
  await archive.saveAs('test-results/lifebase.zip')
  const archived = unzipSync(await readFile('test-results/lifebase.zip'))
  const attachment = Object.keys(archived).find((x) => x.endsWith(file))
  assert.equal(new TextDecoder().decode(archived[attachment]), 'Depart at 8:30')
  console.log('Search, Ask AI, archive download')
  const vault = zipSync({
    'Travel.md': strToU8(`[[Travel/Import test ${stamp}]]`),
    [`Travel/Import test ${stamp}.md`]: strToU8(
      '---\ntags: [life]\n---\nA note about [[Japan trip]]\n![[images/map.png]]',
    ),
    'Travel/images/map.png': new Uint8Array(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    ),
    'Activities.csv': strToU8('Name,ID,Title\nCooking,12,Pasta'),
  })
  await p
    .locator('[role=dialog] input[type=file]')
    .setInputFiles({ name: 'vault.zip', mimeType: 'application/zip', buffer: Buffer.from(vault) })
  await button('Import files').click()
  await p.getByText('Imported 3 records').waitFor()
  const imported = await (await p.request.get(url + '/api/v1/workspace')).json()
  const nested = imported.records.find((x) => x.title === `Import test ${stamp}`)
  assert.match(nested.body, /!\[map\.png\]\(\/api\/v1\/files\//)
  assert.deepEqual(nested.tags, ['life'])
  assert.equal(imported.records.find((x) => x.id === nested.parent).body, `[[Import test ${stamp}]]`)
  assert(imported.records.some((x) => x.title === 'Cooking' && x.data.column_1 === 'Pasta'))
  await nav('Settings')
  await button('Import & export').click()
  await p.locator('[role=dialog] input[type=file]').setInputFiles('test-results/lifebase.zip')
  await button('Restore backup').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  const restored = await (await p.request.get(url + '/api/v1/workspace')).json()
  assert.equal(
    restored.records.some((r) => r.title === title),
    true,
  )
  assert.equal(
    restored.records.some((r) => r.title === `Import test ${stamp}`),
    false,
  )
  assert.equal(await (await p.request.get(url + href)).text(), 'Depart at 8:30')
  await nav('Home')
  await p.keyboard.press('Control+j')
  await p.getByLabel('Title', { exact: true }).fill('A quick thought ' + stamp)
  await button('Save to inbox').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await p.locator('aside .nav').filter({ hasText: 'Inbox' }).click()
  await text('A quick thought ' + stamp).waitFor()
  await button('Mark processed: A quick thought ' + stamp).click()
  await text('A quick thought ' + stamp).waitFor({ state: 'hidden' })
  await nav('Notes')
  await text('A quick thought ' + stamp).waitFor()
  await nav('Daily note')
  await editor.waitFor()
  await button('More blocks').click()
  await p.getByRole('menuitem', { name: 'Mermaid diagram' }).click()
  await p.locator('img[alt="Mermaid diagram"]').first().waitFor({ timeout: 15000 })
  await button('Saved').waitFor()
  await nav('Projects')
  for (const layout of ['Calendar', 'Timeline', 'Canvas', 'Graph', 'List', 'Gallery', 'Table']) {
    await choose('Layout', layout)
    const selector = {
      Calendar: '.calendar',
      Timeline: '.timeline',
      Canvas: '.map rect',
      Graph: '.map circle',
      List: '.listRow',
      Gallery: '.gallery',
      Table: 'table',
    }[layout]
    await p
      .locator('main ' + selector)
      .first()
      .waitFor()
  }
  console.log('Archive restore, inbox capture, daily note, diagram rendering, all eight layouts')
  await p.setViewportSize({ width: 390, height: 844 })
  await button('Menu').click()
  await nav('Home')
  await button('Quick capture').click()
  await p.getByLabel('Title', { exact: true }).fill('Mobile thought ' + stamp)
  await button('Save to inbox').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await p.keyboard.press('Control+k')
  await p.getByPlaceholder('Search pages, people, tasks…').fill('>open graph')
  await p.keyboard.press('Enter')
  await checkGraph()
  console.log('Phone navigation, capture and keyboard command')
  assert.deepEqual(errors, [])
  console.log('Markdown import; no browser or HTTP errors')
} catch (e) {
  await p.screenshot({ path: 'test-results/failure.png' })
  console.log(
    errors,
    await p
      .locator('body')
      .innerText()
      .then((x) => x.slice(-500)),
  )
  throw e
} finally {
  await browser.close()
}
