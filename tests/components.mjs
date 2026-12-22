import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import sharp from 'sharp'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
async function compare(control, name) {
  const path = 'tests/visual/' + name + '.png'
  const image = await control.screenshot({ animations: 'disabled', caret: 'hide' })
  await writeFile('test-results/' + name + '.png', image)
  if (process.env.UPDATE_VISUALS === '1') {
    await mkdir('tests/visual', { recursive: true })
    await writeFile(path, image)
    return
  }
  const pixels = (bytes) => sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const [actual, expected] = await Promise.all([pixels(image), pixels(await readFile(path))])
  assert.equal(actual.info.width, expected.info.width, name + ' width changed')
  assert.equal(actual.info.height, expected.info.height, name + ' height changed')
  let changed = 0
  for (let i = 0; i < actual.data.length; i += 3) {
    if ([0, 1, 2].some((n) => Math.abs(actual.data[i + n] - expected.data[i + n]) > 40)) changed++
  }
  const ratio = changed / (actual.info.width * actual.info.height)
  assert(
    ratio < 0.015,
    `${name}: ${(100 * ratio).toFixed(2)}% changed. Inspect test-results/${name}.png`,
  )
}
const server = await preview({
  configFile: false,
  build: { outDir: 'test-results/storybook' },
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 680, height: 520 }, reducedMotion: 'reduce' })
  await p.route('**/favicon.ico', (route) =>
    route.fulfill({ path: 'public/mark.svg', contentType: 'image/svg+xml' }),
  )
  p.on('response', (res) => {
    if (res.status() >= 400) console.error(res.status(), res.url())
  })
  p.setDefaultTimeout(7000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 250))
  })
  await p.goto(
    server.resolvedUrls.local[0] + 'iframe.html?id=lifebase-controls--record-form&viewMode=story',
  )
  // Use native keyboard events after Storybook finishes the form interaction.
  // Radix portals the options and moves focus after positioning the menu.
  const status = p.locator('[data-checked=true]').getByRole('combobox')
  await status.press('Enter')
  await p.locator('[role=option]:focus').filter({ hasText: 'Open' }).waitFor()
  await p.keyboard.press('End')
  await p.locator('[role=option]:focus').filter({ hasText: 'Done' }).waitFor()
  await p.keyboard.press('Enter')
  await status.filter({ hasText: 'Done' }).waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.mouse.move(650, 480)
  await p.evaluate(() => document.activeElement?.blur())
  await compare(p.locator('#storybook-root form'), 'record-form')
  await p.getByRole('checkbox').check()
  await p.getByRole('button', { name: 'Due date' }).click()
  await p.getByRole('button', { name: 'Today', exact: true }).click()
  assert.match(await p.getByRole('button', { name: 'Due date' }).innerText(), /09:00/)
  await p.goto(server.resolvedUrls.local[0] + 'iframe.html?id=lifebase-controls--actions&viewMode=story')
  await p.getByText('Options').waitFor()
  await p.evaluate(() => document.fonts.ready)
  await compare(p.locator('#storybook-root .row').first(), 'actions')
  await p.getByText('Options').click()
  await p.getByRole('menuitem', { name: 'Link' }).click()
  await p.getByLabel('URL').fill('invalid')
  await p.getByText('Insert', { exact: true }).click()
  await p.getByRole('alert').waitFor()
  await p.keyboard.press('Escape')
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await p.goto(
    server.resolvedUrls.local[0] + 'iframe.html?id=lifebase-controls--page-picker&viewMode=story',
  )
  const parent = p.getByRole('button', { name: 'Parent page' })
  await parent.click()
  const input = p.getByRole('combobox', { name: 'Search Parent page' })
  await input.waitFor()
  assert.equal(await p.getByRole('option').count(), 40)
  await p.getByRole('button', { name: 'Show more' }).click()
  await p.getByRole('option', { name: 'Field note 79', exact: true }).waitFor()
  await input.fill('Field note 1000')
  await input.press('Enter')
  assert.equal(await parent.innerText(), 'Field note 1000')
  await parent.click()
  await input.press('Enter')
  assert.equal(await parent.innerText(), 'No parent')
  await p.goto(
    server.resolvedUrls.local[0] + 'iframe.html?id=lifebase-controls--object-permissions&viewMode=story',
  )
  const check = (name) => p.getByRole('checkbox', { name, exact: true })
  await check('Notes: Records read').check()
  await p.getByRole('button', { name: 'Notes', exact: true }).click()
  await check('Limit readable properties').check()
  await check('Title').check()
  await p.getByRole('button', { name: 'Structure', exact: true }).click()
  await check('Tasks: Schema fields create').check()
  assert.match(await p.getByRole('status').innerText(), /Read 1 .*Change structure 1/)
  await p.getByRole('button', { name: 'Data', exact: true }).click()
  assert(await check('Title').isChecked())
  assert.deepEqual(errors, [])
  console.log(
    'Storybook: keyboard selection, validation, checkbox, date/time, menu, dialog and 1,000-option picker passed',
  )
} finally {
  await browser.close()
  await server.close()
}
