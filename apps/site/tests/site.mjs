import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdirSync, readFileSync, mkdirSync } from 'node:fs'
import { extname } from 'node:path'
import { Parser } from 'htmlparser2'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'

const target = new URL(process.env.SITE_URL ?? 'http://localhost:4321/')
const base = target.pathname
const assets = new Map()
const links = []
const routes = new Map()
const filenames = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((file) =>
  file.isFile(),
)
for (const file of filenames) {
  const path = file.parentPath + '/' + file.name
  const route = base + path.replace(/^dist\//, '').replace(/index\.html$/, '')
  const bytes = readFileSync(path)
  assets.set(route, { bytes, ext: extname(path) })
  if (!path.endsWith('.html')) continue
  const ids = new Set()
  let headings = 0
  new Parser({
    onopentag(name, attrs) {
      if (name === 'h1') headings++
      if (attrs.id) {
        assert(!ids.has(attrs.id), `Duplicate ID ${attrs.id} on ${route}`)
        ids.add(attrs.id)
      }
      for (const href of [attrs.href, attrs.src]) {
        if (!href || href.startsWith('data:')) continue
        const url = new URL(href, new URL(route, target))
        if (url.origin === target.origin) links.push({ route, url })
        else
          assert(
            ['https:', 'mailto:'].includes(url.protocol) || url.hostname === '127.0.0.1',
            `Unexpected URL ${href}`,
          )
      }
    },
  }).end(bytes.toString())
  assert.equal(headings, 1, route)
  routes.set(route, ids)
}
for (const { route, url } of links) {
  assert(assets.has(url.pathname), `${route} → ${url.pathname} missing`)
  if (url.hash)
    assert(
      routes.get(url.pathname)?.has(decodeURIComponent(url.hash.slice(1))),
      `${route} → ${url.href} missing target`,
    )
}
const sitemap = readFileSync('dist/sitemap.xml', 'utf8')
const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
assert.deepEqual(locations.sort(), [...routes.keys()].map((path) => new URL(path, target).href).sort())
const search = JSON.parse(readFileSync('dist/search.json', 'utf8'))
assert.deepEqual(
  new Set(search.map((entry) => entry.href)),
  new Set(
    [...routes.keys()].filter((path) => path.startsWith(base + 'docs/') && path !== base + 'docs/'),
  ),
)
const catalog = readFileSync('dist/features/index.html', 'utf8')
assert.equal(
  new Set([...catalog.matchAll(/data-collection="([^"]+)"/g)].map((match) => match[1])).size,
  33,
)
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
}
const server = createServer((req, res) => {
  const asset = assets.get(req.url)
  if (!asset) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': types[asset.ext] + '; charset=utf-8' }).end(asset.bytes)
})
const browser = await chromium.launch({ channel: 'chrome' })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const host = `http://127.0.0.1:${server.address().port}`
const errors = new Set()
const out = '../../test-results/site/' + (base === '/' ? 'root' : 'pages')
mkdirSync(out, { recursive: true })
try {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', (error) => errors.add(error.message))
  page.on('response', (res) => {
    if (res.status() >= 400) errors.add(res.url())
  })
  page.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(host + '/')) errors.add(req.url())
  })
  async function audit(label) {
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    for (const v of result.violations)
      errors.add(`${label} ${v.id}: ${String(v.nodes[0].target)} ${v.nodes[0].failureSummary}`)
  }
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
    for (const route of routes.keys()) {
      const slug = route.slice(base.length)
      if (
        width !== 1440 &&
        width !== 320 &&
        !['', 'docs/', 'docs/install/', 'features/', 'compare/'].includes(slug)
      )
        continue
      await page.goto(host + route)
      await page.evaluate(() => document.fonts.ready)
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
        errors.add(`${width}px overflow: ${route}`)
      if (width === 1440 || width === 390) await audit(`${width} ${route}`)
      if (['', 'docs/install/', 'features/', 'compare/'].includes(slug))
        await page.screenshot({ path: `${out}/${width}-${slug.replaceAll('/', '-') || 'home'}.png` })
      if (!slug) {
        assert(
          await page.evaluate(
            () =>
              performance
                .getEntriesByType('resource')
                .reduce((sum, item) => sum + item.encodedBodySize, 0) < 1300000,
          ),
          'Homepage resource budget',
        )
        const tab = page.getByRole('tab', { name: 'Cook a meal' })
        await tab.click()
        await page.getByText('Sunday pancakes').waitFor()
        await tab.press('ArrowRight')
        await page.locator('#preview-2').waitFor()
        if (width === 390) {
          const menu = page.getByRole('button', { name: 'Menu', exact: true })
          await menu.click()
          await page.locator('.nav__links').getByText('Compare').click()
          await page.waitForURL(host + base + 'compare/')
        }
      }
    }
  }
  await page.goto(host + base + 'docs/')
  await page.getByRole('searchbox').fill('CalDAV')
  await page.locator('.results').getByText('iPhone and mobile').click()
  await page.waitForURL(host + base + 'docs/iphone/')
  await page.getByRole('link', { name: 'Separate service passwords' }).click()
  assert(page.url().endsWith('#separate-service-passwords'))
  await page.goto(host + base + 'features/')
  await page.locator('#module-kitchen summary').click()
  await page.locator('[data-collection="recipes"]').waitFor()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.goto(host + base + '#ownership')
  await page.locator('.mo-cr.is-on').first().waitFor()
  await audit('Animated product tour')
  assert.deepEqual([...errors], [])
  console.log(
    `${routes.size} pages, ${links.length} internal links, responsive layouts, axe, tour, navigation and search passed at ${base}`,
  )
} finally {
  await browser.close()
  server.close()
}
