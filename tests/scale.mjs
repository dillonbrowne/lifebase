import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { initial } from '../packages/core/seed.ts'

// Test the production client without inserting synthetic records into the user's database.
const workspace = initial(true)
const task = workspace.records.find((r) => r.kind === 'tasks')
workspace.records = workspace.records.filter((r) => r.kind !== 'tasks')
for (let i = 1; i <= 10000; i++) {
  workspace.records.push({
    ...task,
    id: crypto.randomUUID(),
    kind: i <= 1000 ? 'tasks' : 'notes',
    folderPath: i <= 1000 ? '' : `Logs/Batch ${Math.floor(i / 1000)}`,
    title: `Field log ${i}`,
    data: i <= 1000 ? task.data : {},
  })
}
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 860 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(10000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  await p.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/v1/workspace') return route.fulfill({ json: workspace })
    if (path === '/api/v1/release')
      return route.fulfill({ json: { version: 'test', revision: 'dev', browser: false } })
    if (path === '/api/v1/status')
      return route.fulfill({
        json: { pending: 0, failed: 0, chat: '', protected: false, embeddingName: 'fixture' },
      })
    errors.push(`Unexpected API call: ${path}`)
    return route.abort()
  })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const nav = (name) => p.locator('aside').getByRole('button', { name, exact: true }).click()
  await p.goto(server.resolvedUrls.local[0])
  await button('View all').click()
  const recent = p.locator('.listRow')
  await recent.first().waitFor()
  assert((await recent.count()) <= 100)
  await p.getByRole('button', { name: /Show more/ }).click()
  assert((await recent.count()) > 100)
  await nav('Tasks')
  await p.locator('tr[data-index="0"]').waitFor()
  const mounted = await p.locator('tr[data-index]').count()
  assert(mounted < 80)
  await p.locator('.gridScroll').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await p.locator('tr[data-index="999"]').getByText('Field log 1000', { exact: true }).waitFor()
  await nav('Notes')
  await button('Hierarchy').click()
  const branches = p.locator('.hierarchy .branch')
  assert.equal(await branches.count(), 100)
  await button('Show more').click()
  assert.equal(await branches.count(), 200)
  await button('Collapse Logs').click()
  assert((await branches.count()) < 10)
  await nav('Weekly review')
  await button('Insert view or page').click()
  await p.getByRole('option').first().waitFor()
  assert((await p.getByRole('option').count()) <= 50)
  await p.getByRole('combobox', { name: 'Search Insert view or page' }).fill('Field log 10000')
  await p.getByRole('option', { name: 'Field log 10000', exact: true }).waitFor()
  await p.keyboard.press('Escape')
  await p.keyboard.press('Control+k')
  await p.locator('.results button').first().waitFor()
  assert((await p.locator('.results button').count()) <= 100)
  assert.deepEqual(errors, [])
  console.log(
    `10,000 fixture records: paged lists, ${mounted} mounted grid rows, last row and last page reachable`,
  )
} finally {
  await browser.close()
  await server.close()
}
