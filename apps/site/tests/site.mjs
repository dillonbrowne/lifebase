import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readdirSync, readFileSync, mkdirSync } from 'node:fs'
import { extname } from 'node:path'
import { Parser } from 'htmlparser2'
import sharp from 'sharp'
import { chromium } from 'playwright'
import { auditPage } from '../../../tests/accessibility.ts'
import { devices, measure, touch } from '../../../tests/touch.mjs'
import { objects, library } from '@lifebase/core/catalog'
import { checkFeatures } from './features.mjs'
import { version } from '../src/lib/product.ts'
import { tripArchive } from '../src/lib/trial.ts'
import { alternatives } from '../src/lib/alternatives.ts'
import { useCases } from '../src/lib/useCases.ts'

const target = new URL(process.env.SITE_URL ?? 'http://localhost:4321/')
const base = target.pathname
const assets = new Map()
const links = []
const routes = new Map()
const previews = new Set()
const titles = new Set()
const descriptions = new Set()
const textByRoute = new Map()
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
  const meta = new Map()
  let headings = 0
  let main = false
  let text = ''
  let inTitle = false
  let title = ''
  new Parser({
    ontext(value) {
      if (main) text += value
      if (inTitle) title += value
    },
    onclosetag(name) {
      if (name === 'main') main = false
      if (name === 'title') inTitle = false
    },
    onopentag(name, attrs) {
      if (name === 'main') main = true
      if (name === 'title') inTitle = true
      if (name === 'link' && attrs.rel === 'canonical') assert(!meta.has('canonical'), route)
      const key = attrs.property ?? attrs.name
      if (name === 'meta' && /^(og:|twitter:|description$)/.test(key)) {
        assert(!meta.has(key), `${route} duplicate ${key}`)
        assert(attrs.content?.trim(), `${route} empty ${key}`)
        meta.set(key, attrs.content)
      }
      if (name === 'link' && ['canonical', 'apple-touch-icon'].includes(attrs.rel))
        meta.set(attrs.rel, attrs.href)
      if (name === 'h1') headings++
      if (attrs.id) {
        assert(!ids.has(attrs.id), `Duplicate ID ${attrs.id} on ${route}`)
        ids.add(attrs.id)
      }
      const sources = attrs.srcset?.split(',').map((candidate) => candidate.trim().split(/\s+/)[0]) ?? []
      for (const href of [attrs.href, attrs.src, ...sources, attrs['data-src']]) {
        if (!href || href.startsWith('data:')) continue
        const url = new URL(href, new URL(route, target))
        if (url.origin === target.origin) links.push({ route, url })
        else
          assert(
            ['https:', 'mailto:'].includes(url.protocol) ||
              (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)),
            `Unexpected URL ${href}`,
          )
      }
    },
  }).end(bytes.toString())
  // Inspect the static response, as a crawler with no JavaScript or cookies would.
  const canonical = new URL(route, target).href
  textByRoute.set(route, text)
  assert(title.trim() && !titles.has(title), `Missing or duplicate title on ${route}: ${title}`)
  titles.add(title)
  assert(!descriptions.has(meta.get('description')), `Duplicate description on ${route}`)
  descriptions.add(meta.get('description'))
  assert.equal(meta.get('canonical'), canonical)
  assert.equal(meta.get('og:url'), canonical)
  assert.equal(meta.get('og:site_name'), 'Lifebase')
  assert.equal(meta.get('og:type'), 'website')
  assert.equal(meta.get('twitter:card'), 'summary_large_image')
  assert.equal(meta.get('og:description'), meta.get('description'))
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    assert(meta.has('og:' + field), `${route} missing ${field}`)
    assert.equal(meta.get('twitter:' + field), meta.get('og:' + field), route)
  }
  assert.equal(meta.get('og:image:type'), 'image/jpeg')
  assert.equal(meta.get('og:image:width'), '1200')
  assert.equal(meta.get('og:image:height'), '630')
  assert.match(meta.get('apple-touch-icon'), /\.png$/)
  const image = new URL(meta.get('og:image'))
  assert(image.href.startsWith(new URL('share/', target).href), `${route} → ${image}`)
  assert(!previews.has(image.pathname), `Duplicate preview: ${image}`)
  previews.add(image.pathname)
  assert.equal(headings, 1, route)
  routes.set(route, ids)
}
async function checkImage(path, width, height) {
  const asset = assets.get(path)
  assert(asset, `Missing artwork: ${path}`)
  assert(asset.bytes.length < 500_000, `Oversized artwork: ${path}`)
  const info = await sharp(asset.bytes).metadata()
  assert.deepEqual([info.format, info.width, info.height], ['jpeg', width, height], path)
}
for (const path of previews) await checkImage(path, 1200, 630)
await checkImage(base + 'share/square.jpg', 1080, 1080)
await checkImage(base + 'share/header.jpg', 1500, 500)
await checkImage(base + 'share/reddit.jpg', 1920, 256)
for (const { route, url } of links) {
  assert(assets.has(url.pathname), `${route} → ${url.pathname} missing`)
  if (url.hash)
    assert(
      routes.get(url.pathname)?.has(decodeURIComponent(url.hash.slice(1))),
      `${route} → ${url.href} missing target`,
    )
}
const sitemap = readFileSync('dist/sitemap.xml', 'utf8')
const install = assets.get(base + 'docs/install/').bytes.toString()
assert(install.includes('href="https://github.com/dillonbrowne/lifebase/releases"'))
const release = install.match(
  /href="https:\/\/github\.com\/dillonbrowne\/lifebase\/releases\/tag\/(v\d+\.\d+\.\d+(?:-rc\.\d+)?)"/,
)?.[1]
assert.equal(release, `v${version}`, 'Install guide must link to the published release')
for (const suffix of ['', 'index.md']) {
  const guideText = (slug) => assets.get(`${base}docs/${slug}/${suffix}`).bytes.toString()
  for (const slug of ['overview', 'install']) {
    const tags = [...guideText(slug).matchAll(/\/releases\/tag\/(v[\d.rc-]+)/g)]
    assert(tags.length && tags.every(([, tag]) => tag === release), `${slug}/${suffix} release`)
  }
  assert(guideText('upgrades').includes(`TAG=${release}\n`), `Compose tag in ${suffix}`)
  const pins = [...guideText('helm').matchAll(/\bhelm (?:upgrade|install|template) .*?--version (\S+)/g)]
  assert(pins.length >= 5 && pins.every(([, pin]) => pin === version), `Helm versions in ${suffix}`)
}
assert(
  assets
    .get(base + 'samples/trip.zip')
    .bytes.equals(tripArchive(readFileSync('../../docs/images/kyoto-filter.webp'))),
)
assert(install.includes(`href="${base}docs/upgrades/#install-a-published-release"`))
const notices = readFileSync('dist/third-party.txt', 'utf8')
for (const path of ['LICENSE-taste.txt', 'node_modules/lucide-react/LICENSE'])
  assert(notices.includes(readFileSync(path, 'utf8')), `Missing license: ${path}`)
const fonts = readFileSync('dist/fonts.txt', 'utf8')
for (const font of ['funnel-sans', 'funnel-display'])
  assert(fonts.includes(readFileSync(`node_modules/@fontsource-variable/${font}/LICENSE`, 'utf8')))
const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
assert.deepEqual(locations.sort(), [...routes.keys()].map((path) => new URL(path, target).href).sort())
assert(
  readFileSync('dist/robots.txt', 'utf8').includes(
    `Sitemap: ${new URL(base + 'sitemap.xml', target).href}`,
  ),
)
const starred = Number(process.env.SITE_STARS) > 0
// Agents read a Markdown copy of each page, found through the page or llms.txt.
const origins = (text) => [...text.matchAll(/\]\((https?:[^)\s]+)\)/g)].map((match) => new URL(match[1]))
for (const [route, ids] of routes) {
  const html = assets.get(route).bytes.toString()
  assert(html.includes(`aria-label="v${version}, latest version and release notes"`), route)
  assert(
    html.includes('nav__star" href="https://github.com/dillonbrowne/lifebase"'),
    `${route} star button`,
  )
  assert.equal(html.includes('class="nav__stars"'), starred, `${route} star count`)
  assert(html.includes(`type="text/markdown" href="${route}index.md"`), `${route} Markdown link`)
  assert(
    assets
      .get(route + 'index.md')
      ?.bytes.toString()
      .startsWith('# '),
    `${route}index.md missing`,
  )
  const graph = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].flatMap(
    ([, json]) => {
      const data = JSON.parse(json)
      assert.equal(data['@context'], 'https://schema.org')
      return data['@graph']
    },
  )
  const node = (type) => graph.find((entry) => entry['@type'] === type)
  if (route === base) {
    assert.equal(node('WebSite').url, target.href)
    assert.equal(node('WebSite').name, 'Lifebase')
    assert.equal(node('WebSite').about['@id'], node('SoftwareApplication')['@id'])
    assert.equal(node('SoftwareApplication').softwareVersion, version)
  }
  const detail = /^(?:alternatives|use-cases)\/[^/]+\/$/.test(route.slice(base.length))
  if (detail || /^docs\/[^/]+\/$/.test(route.slice(base.length))) {
    const crumbs = node('BreadcrumbList').itemListElement
    assert.equal(crumbs.at(-1).item, new URL(route, target).href)
    for (const crumb of crumbs) assert(routes.has(new URL(crumb.item).pathname), crumb.item)
  }
  if (detail) assert(node('FAQPage')?.mainEntity.length, route)
  const markdown = assets.get(route + 'index.md').bytes.toString()
  for (const question of node('FAQPage')?.mainEntity ?? [])
    for (const value of [question.name, question.acceptedAnswer.text]) {
      assert(textByRoute.get(route).includes(value), `Invisible FAQ on ${route}: ${value}`)
      assert(markdown.includes(value), `Missing FAQ in Markdown: ${route}: ${value}`)
    }
  assert(ids)
}
for (const file of [
  'llms.txt',
  'llms-full.txt',
  ...[...routes.keys()].map((r) => r.slice(base.length) + 'index.md'),
])
  for (const url of origins(readFileSync('dist/' + file, 'utf8')))
    if (url.origin === target.origin) {
      assert(assets.has(url.pathname), `${file} → ${url.href} missing`)
      const page = routes.get(url.pathname.replace(/index\.md$/, ''))
      if (url.hash) assert(page?.has(decodeURIComponent(url.hash.slice(1))), `${file} → ${url.href}`)
    }
const guide = readFileSync('dist/llms.txt', 'utf8')
const full = readFileSync('dist/llms-full.txt', 'utf8')
for (const item of [...useCases, ...alternatives]) {
  const hub = base + ('topic' in item ? 'use-cases/' : 'alternatives/')
  const route = `${hub}${item.slug}/`
  const markdown = assets.get(route + 'index.md').bytes.toString()
  assert(
    links.some((link) => link.route === hub && link.url.pathname === route),
    `Missing hub link: ${route}`,
  )
  assert(textByRoute.get(route).includes(item.answer), `Missing answer: ${route}`)
  assert(markdown.includes(item.answer) && full.includes(markdown), `Missing Markdown: ${route}`)
  if ('topic' in item)
    for (const slug of item.related) {
      const peer = `${base}alternatives/${slug}/`
      for (const [from, to] of [
        [route, peer],
        [peer, route],
      ]) {
        assert(
          links.some((link) => link.route === from && link.url.pathname === to),
          `${from} → ${to}`,
        )
        assert(
          assets
            .get(from + 'index.md')
            .bytes.toString()
            .includes(new URL(to + 'index.md', target).href),
          `${from} → ${to} Markdown`,
        )
      }
    }
}
for (const route of routes.keys())
  if (route !== base + 'docs/')
    assert(guide.includes(new URL(route + 'index.md', target).href), `${route} missing from llms.txt`)
const search = JSON.parse(readFileSync('dist/search.json', 'utf8'))
assert.deepEqual(
  new Set(search.map((entry) => entry.href)),
  new Set(
    [...routes.keys()].filter((path) => path.startsWith(base + 'docs/') && path !== base + 'docs/'),
  ),
)
const catalog = readFileSync('dist/features/index.html', 'utf8')
assert.deepEqual(
  new Set([...catalog.matchAll(/data-collection="([^"]+)"/g)].map((match) => match[1])),
  new Set(objects.keys()),
)
for (const kit of library) assert(routes.get(base + 'features/').has('module-' + kit.id), kit.name)
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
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
    const result = await auditPage(page)
    for (const v of result.violations)
      errors.add(`${label} ${v.id}: ${String(v.nodes[0].target)} ${v.nodes[0].failureSummary}`)
  }
  for (const width of [640, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(host + base)
    await page.evaluate(() => document.fonts.ready)
    assert.equal((await page.locator('.nav__star svg').boundingBox())?.width, 16, `${width}px star`)
    const overlap = await page.evaluate(() => {
      const items = [
        ...document.querySelectorAll(
          'header .nav__logo, header .nav__link, header .btn, header .nav__toggle',
        ),
      ]
        .map((el) => el.getBoundingClientRect())
        .sort((a, b) => a.left - b.left)
      return items.some((box, i) => i && box.left < items[i - 1].right - 1)
    })
    if (overlap) errors.add(`${width}px header links overlap`)
  }
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
    for (const route of routes.keys()) {
      const slug = route.slice(base.length)
      if (
        width !== 1440 &&
        width !== 320 &&
        ![
          '',
          'docs/',
          'docs/install/',
          'ai/',
          'features/',
          'compare/',
          'alternatives/',
          'alternatives/notion/',
          'alternatives/fibery/',
          'use-cases/',
          'use-cases/self-hosting/',
          'use-cases/import-data/',
          'use-cases/calorie-tracker/',
          'use-cases/iphone-sync/',
          'use-cases/home-inventory/',
        ].includes(slug)
      )
        continue
      await page.goto(host + route)
      await page.evaluate(() => document.fonts.ready)
      if (await page.locator('main [data-placeholder]').count())
        errors.add(`Visible placeholder on ${route}`)
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))
        errors.add(`${width}px overflow: ${route}`)
      for (const id of await page.evaluate(() =>
        [...document.querySelectorAll('main > .section:not(.hero), footer')]
          .filter(
            (el) =>
              el.firstElementChild.getBoundingClientRect().bottom > el.getBoundingClientRect().bottom ||
              el.scrollHeight > el.clientHeight + 1,
          )
          .map((el) => el.id || el.className),
      ))
        errors.add(`${width}px content runs out of ${id}: ${route}`)
      if (width === 1440 || width === 390) await audit(`${width} ${route}`)
      if (
        [
          '',
          'ai/',
          'docs/install/',
          'features/',
          'compare/',
          'alternatives/',
          'alternatives/notion/',
          'alternatives/fibery/',
          'use-cases/',
          'use-cases/self-hosting/',
          'use-cases/import-data/',
          'use-cases/calorie-tracker/',
          'use-cases/iphone-sync/',
          'use-cases/home-inventory/',
        ].includes(slug)
      )
        await page.screenshot({ path: `${out}/${width}-${slug.replaceAll('/', '-') || 'home'}.png` })
      if (!slug) {
        assert(await page.locator('.hero__window .loop-pause').isHidden(), 'Reduced motion')
        assert(
          await page.locator('#inventory img[loading="lazy"]').count(),
          'Inventory images stay lazy',
        )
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
        await page.keyboard.press('Home')
        assert.equal(await page.locator('#tour [role=tab]:focus').getAttribute('id'), 'tab-0')
        if (width === 390) {
          const menu = page.getByRole('button', { name: 'Menu', exact: true })
          await menu.click()
          assert(await page.locator('.nav__star').isVisible(), 'Star button in the phone menu')
          assert(await page.locator('.nav__links a:focus').count(), 'Focus enters the menu')
          assert(await page.locator('main').evaluate((el) => el.inert))
          await audit('Phone menu')
          await page.keyboard.press('Escape')
          assert(await menu.evaluate((el) => document.activeElement === el))
          assert(!(await page.locator('main').evaluate((el) => el.inert)))
          await menu.click()
          await page.locator('.nav__links').getByText('Compare').click()
          await page.waitForURL(host + base + 'compare/')
        }
      }
    }
  }
  // Every page again with touch input: nothing off-screen, tiny, or zooming when tapped.
  await Promise.all(
    Object.keys(devices).map(async (device) => {
      const context = await browser.newContext(touch(device))
      const page = await context.newPage()
      for (const route of routes.keys()) {
        await page.goto(host + route)
        await page.evaluate(() => document.fonts.ready)
        for (const found of await page.evaluate(measure, devices[device].width))
          errors.add(`${device} ${route}: ${found.join(' ')}`)
      }
      await context.close()
    }),
  )
  await page.goto(host + base + 'docs/')
  const searchbox = page.getByRole('searchbox')
  // A missing index should leave guides usable and allow a new request.
  await page.route(host + base + 'search.json', (route) => route.abort(), { times: 1 })
  await searchbox.fill('Notes')
  await page.getByText('Search unavailable.', { exact: false }).waitFor()
  await searchbox.fill('unmatched term <<&>>')
  await page.getByText('No matches.', { exact: false }).waitFor()
  await searchbox.press('Escape')
  assert.equal(await searchbox.inputValue(), '')
  await searchbox.fill('CalDAV')
  await page.locator('.results a').first().waitFor()
  await audit('Mobile search results')
  await page.locator('.results').getByText('iPhone and mobile').click()
  await page.waitForURL(host + base + 'docs/iphone/')
  await page.getByRole('link', { name: 'Separate service passwords' }).click()
  assert(page.url().endsWith('#separate-service-passwords'))
  await checkFeatures(page, {
    address: host + base + 'features/',
    markdown: readFileSync('dist/features/index.md', 'utf8'),
    audit,
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 820, height: 1180 })
  await page.goto(host + base + '#ownership')
  await page.locator('.mo-cr.is-on').first().waitFor()
  await audit('Animated product tour')
  await page.goto('about:blank')
  await page.goto(host + base)
  await page.locator('.hero.is-entered').waitFor()
  await audit('Homepage after entrance')
  await page.locator('.hero__window[data-fx-mounted]').waitFor()
  if (!(await page.locator('.hero__window[data-fx-fallback]').count())) {
    await page.getByRole('button', { name: 'Pause animation', exact: true }).click()
    await page.getByRole('button', { name: 'Play animation', exact: true }).click()
  }
  const staticPage = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  })
  staticPage.setDefaultTimeout(5000)
  await staticPage.goto(host + base + 'docs/')
  assert(await staticPage.locator('.doc-search').isHidden())
  await staticPage
    .getByRole('navigation', { name: 'Guides', exact: true })
    .getByText('Standalone client kit')
    .click()
  await staticPage.getByRole('heading', { name: 'Try the standalone archive' }).waitFor()
  await staticPage.getByRole('link', { name: 'Use the SDK', exact: true }).click()
  assert(staticPage.url().endsWith('/docs/client/#use-the-sdk'))
  await staticPage.close()
  assert.deepEqual([...errors], [])
  console.log(
    `${routes.size} pages, ${previews.size} link previews, ${links.length} internal links, responsive layouts, axe, tour, navigation and search passed at ${base}`,
  )
} finally {
  await browser.close()
  server.close()
}
