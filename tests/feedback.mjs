import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
const url = process.env.LIFEBASE_TEST_URL
assert(url && new URL(url).hostname === '127.0.0.1')
const cross = process.argv.includes('--cross')
for (const engine of cross ? [chromium, firefox, webkit] : [chromium]) {
  const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {})
  try {
    const context = await browser.newContext({ viewport: { width: 1350, height: 930 } })
    const page = await context.newPage()
    const external = []
    page.on('request', (req) => {
      if (req.url().startsWith('http') && !req.url().startsWith(url + '/')) external.push(req.url())
    })
    await page.addInitScript(() => {
      window.open = (href) => {
        window.draft = href
        return null
      }
    })
    const { button } = studioControls(page)
    await page.goto(url)
    await button('Help & feedback').click()
    const source = await page.getByRole('link', { name: /Source code/ }).getAttribute('href')
    assert.equal(source, 'https://github.com/dillonbrowne/lifebase/tree/main')
    await button('Report a bug').click()
    await page.getByLabel('Title', { exact: true }).fill('Editor & search #1')
    await page.getByLabel('What went wrong?').fill('A & B')
    await button('Open GitHub issue').click()
    const draft = async () => new URL(await page.evaluate(() => window.draft))
    assert.equal((await draft()).searchParams.get('title'), 'Editor & search #1')
    assert(!(await draft()).searchParams.get('report').includes('Lifebase'))
    await page.getByLabel('Include technical details').check()
    await button('Open GitHub issue').click()
    assert((await draft()).searchParams.get('report').includes('Lifebase'))
    assert(
      await page.getByRole('heading', { name: 'Report a bug' }).evaluate((el) => {
        const heading = el.getBoundingClientRect()
        const dialog = el.closest('[role=dialog]').getBoundingClientRect()
        return heading.top >= dialog.top && heading.bottom <= dialog.bottom
      }),
    )
    const scan = async (name) => {
      if (cross) return
      const { violations } = await auditPage(page)
      assert.deepEqual(
        violations.flatMap((v) =>
          v.nodes.map((n) => `${name}: ${v.id} ${n.target.join(' ')} ${n.failureSummary}`),
        ),
        [],
      )
      await page.screenshot({ path: `test-results/${name}.png` })
    }
    await scan('report-bug')
    await button('Cancel').click()
    await button('Settings').click()
    await button('System health').click()
    await page.getByText('Local restore drill').waitFor()
    await page.getByText('API / worker replicas').waitFor()
    await scan('system-health')
    await page.setViewportSize({ width: 375, height: 812 })
    await scan('system-health-mobile')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1350, height: 930 })
    await page.locator('aside .searchBar').click()
    const query = page.getByPlaceholder('Search pages, people, tasks…')
    await query.fill('>request a feature')
    await query.press('Enter')
    await page.getByLabel('Title', { exact: true }).fill('New view')
    await page.getByLabel('What problem are you trying to solve?').fill('Long report '.repeat(200))
    await button('Open GitHub issue').click()
    assert.equal((await draft()).searchParams.get('template'), 'feature.yml')
    assert(!(await draft()).searchParams.has('report'))
    if (!cross) {
      const sent = page.waitForResponse((r) => r.url().endsWith('/studio-metrics'), { timeout: 15000 })
      await page.evaluate(() => {
        window.dispatchEvent(new ErrorEvent('error', { message: 'SECRET_CANARY' }))
        document.dispatchEvent(new Event('visibilitychange'))
      })
      const response = await sent
      assert.equal(response.status(), 200)
      assert(!response.request().postData().includes('SECRET_CANARY'))
    }
    assert.deepEqual(external, [])
    console.log(engine.name(), 'feedback, diagnostics, health, external request checks passed')
  } finally {
    await browser.close()
  }
}
