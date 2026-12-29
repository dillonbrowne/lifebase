import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { isolated } from './isolated.mjs'
import { devices, measure, touch } from './touch.mjs'

// Opens every screen at phone and tablet sizes with touch input.
const out = 'test-results/phone'
// A first visit on mobile data. fetch() undoes the compression, so sizes come from the header.
async function delivery(origin) {
  const get = (path, headers = {}) =>
    fetch(origin + path, { headers: { 'Accept-Encoding': 'br, gzip', ...headers } })
  const home = await get('/')
  assert.equal(home.headers.get('cache-control'), 'no-cache')
  const files = (await home.text()).match(/\/assets\/[\w.-]+/g)
  let total = 0
  for (const file of files) {
    const reply = await get(file)
    assert.match(reply.headers.get('cache-control'), /immutable/)
    if (Number(reply.headers.get('content-length')) > 1024)
      assert.equal(reply.headers.get('content-encoding'), 'br')
    total += Number(reply.headers.get('content-length'))
    await reply.arrayBuffer()
  }
  assert(total < 450_000, `The first screen needs ${total} bytes`)
  assert.equal((await get('/assets/gone-12345678.js')).status, 404)
  const login = await fetch(origin + '/api/login', {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'initial-secret' }),
  })
  const cookie = login.headers.getSetCookie()[0].split(';')[0]
  const all = await get('/api/v1/workspace', { cookie })
  assert.equal(all.headers.get('content-encoding'), 'gzip')
  await all.arrayBuffer()
  // Proxies that compress replies mark the tag as weak.
  const tag = all.headers.get('etag')
  assert.match(tag, /^"/)
  for (const seen of [tag, 'W/' + tag]) {
    const reply = await get('/api/v1/workspace', { cookie, 'If-None-Match': seen })
    assert.equal(reply.status, 304)
  }
}
const report = process.env.PHONE_REPORT === 'true'

await isolated(async ({ origin }) => {
  await mkdir(out, { recursive: true })
  await delivery(origin)
  const browser = await chromium.launch({ channel: 'chrome' })
  const results = {}
  const errors = []
  async function walk(device) {
    const context = await browser.newContext({
      baseURL: origin,
      ...touch(device),
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => errors.push(`${device}: ${e.message}`))
    const button = (name) => page.getByRole('button', { name, exact: true })
    async function inspect(name) {
      await page.evaluate(() => document.fonts.ready)
      const found = await page.evaluate(measure, devices[device].width)
      results[`${device}/${name}`] = found
      await page.screenshot({
        path: `${out}/${device}-${name.replaceAll(/[^\w-]+/g, '-')}.png`,
        animations: 'disabled',
      })
    }
    const step = async (name, action) => {
      try {
        await action()
        await inspect(name)
      } catch (e) {
        errors.push(`${device}/${name}: ${e.message.split('\n')[0]}`)
      }
    }
    await page.goto('/')
    await step('sign-in', () => button('Sign in').waitFor())
    const login = await context.request.post('/api/login', {
      headers: { origin },
      data: { password: 'initial-secret' },
    })
    assert.equal(login.status(), 200)
    const w = await (await context.request.get('/api/v1/workspace')).json()
    await page.goto('/')
    const route = async (path) => {
      await page.evaluate((path) => (location.hash = '#/' + path), path)
      await page.locator('main').waitFor()
      await page.waitForFunction(
        () => !document.querySelector('main')?.textContent.includes('Loading view'),
      )
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      )
    }
    const drawer = async () => {
      if (await button('Menu').isVisible()) await button('Menu').click()
    }
    const enterStudio = async () => {
      await drawer()
      await page.locator('aside .profile').tap()
      await button('Switch to Studio mode').waitFor()
      assert.equal(await button('Modules').count(), 0)
      await inspect('user-settings')
      await button('Switch to Studio mode').tap()
      await page.locator('.app[data-mode="studio"]').waitFor()
      await button('Close').tap()
      await page.locator('.modal').waitFor({ state: 'detached' })
      await button('Close sidebar').tap()
      await page.waitForFunction(() => !history.state?.layer)
    }
    const dismiss = async () => {
      await page.keyboard.press('Escape')
      await page.locator('.modal').waitFor({ state: 'detached' })
      // Studio then steps back in history. Opening a page by address before that would be undone.
      await page.waitForFunction(() => !history.state?.layer)
    }
    await page.locator('.home').waitFor()
    assert.equal(await page.locator('.app').getAttribute('data-mode'), 'user')
    for (const path of ['home', 'inbox', 'graph', 'recent', 'shared', 'trash'])
      await step(path, () => route(path))
    const compact = device !== 'tablet'
    const note = w.records.find((r) => r.title === 'Weekly review')
    await step('drawer', async () => {
      await route('home')
      await drawer()
    })
    await page.reload()
    await page.locator('.home').waitFor()
    const objects = w.objects.filter((d) => d.enabled)
    for (const d of objects) {
      await step('list-' + d.slug, async () => {
        await route('object/' + d.slug)
        if (d.slug !== 'tasks') return
        const rows = page.locator('.dataTable tbody tr')
        await rows.first().waitFor()
        const heights = await rows.evaluateAll((all) => all.map((row) => row.offsetHeight))
        assert(
          heights.length > 5 && Math.max(...heights) <= (device === 'small' ? 90 : 72),
          `Rows stay short: ${heights.join()}`,
        )
      })
      const r = w.records.find((r) => r.kind === d.slug && !r.trashed)
      if (r)
        await step('page-' + d.slug, async () => {
          await route('page/' + r.id)
          await page.locator('article').waitFor()
        })
      await step('create-' + d.slug, async () => {
        await route('object/' + d.slug)
        await page.locator('.collection > .row:first-child > .primary').click()
        await page.locator('.modal').waitFor()
      })
      if (await page.locator('.modal').count()) await dismiss()
    }
    for (const layout of ['List', 'Board', 'Calendar', 'Gallery', 'Timeline', 'Graph', 'Canvas'])
      await step('tasks-' + layout, async () => {
        await route('home')
        await route('object/tasks')
        await page.getByRole('combobox', { name: 'Layout', exact: true }).click()
        await page.getByRole('option', { name: layout, exact: true }).click()
        await page.locator('.selectMenu').waitFor({ state: 'detached' })
      })
    await step('tasks-filter', async () => {
      await route('home')
      await route('object/tasks')
      await button('Filter & sort').click()
      await button('Filter').click()
    })
    if (compact) {
      await step('calendar-day', async () => {
        await route('home')
        await route('object/tasks')
        await page.getByRole('combobox', { name: 'Layout', exact: true }).tap()
        await page.getByRole('option', { name: 'Calendar', exact: true }).tap()
        const days = page.locator('.compactMonth button')
        assert.equal((await days.count()) % 7, 0)
        await days.nth(10).tap()
        assert.equal(await days.nth(10).getAttribute('aria-pressed'), 'true')
        await page.locator('.compactMonth button:has(i)').first().tap()
        await page.locator('.collection .listRow').first().waitFor()
      })
      await step('select-rows', async () => {
        await route('home')
        await route('object/tasks')
        const boxes = page.locator('.dataTable input[type=checkbox]')
        assert.equal(await boxes.count(), 0)
        await button('Select').tap()
        await boxes.nth(1).tap()
        assert(await boxes.nth(1).isChecked())
        await button('Done').tap()
        assert.equal(await boxes.count(), 0)
      })
    }
    await step('graph-gestures', async () => {
      await route('home')
      await route('graph')
      const map = page.locator('.map')
      await map.scrollIntoViewIfNeeded()
      const box = await map.boundingBox()
      const x = box.x + box.width / 2
      const y = Math.min(box.y + box.height / 2, devices[device].height - 90)
      const cdp = await context.newCDPSession(page)
      const touches = (type, ...points) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: points.map(([x, y], id) => ({ x, y, id })),
        })
      const width = () => map.evaluate((el) => el.scrollWidth)
      await touches('touchStart', [x - 30, y])
      await touches('touchStart', [x - 30, y], [x + 30, y])
      const before = await width()
      for (let d = 35; d <= 60; d += 5) await touches('touchMove', [x - d, y], [x + d, y])
      await touches('touchEnd')
      await page.waitForFunction(
        (before) => document.querySelector('.map').scrollWidth > before * 1.3,
        before,
      )
      assert.equal(
        await page.evaluate(() => visualViewport.scale),
        1,
        'Pinching zooms the graph, not the page',
      )
      // A tap opens the record.
      const node = page.getByRole('button', { name: /Weekly review/ }).last()
      await node.scrollIntoViewIfNeeded()
      await node.tap()
      await page.locator('article').waitFor()
    })
    await step('date-menu', async () => {
      await route('home')
      await route('page/' + w.records.find((r) => r.title === 'Japan trip').id)
      await page.locator('.dateTrigger').first().tap()
      await page.locator('.dateMenu').waitFor()
    })
    await page.keyboard.press('Escape')
    if (compact) {
      const cdp = await context.newCDPSession(page)
      const drag = async (from, to) => {
        const at = ([x, y]) => [{ x, y }]
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
        await send('touchStart', at(from))
        for (let i = 1; i <= 6; i++)
          await send('touchMove', at(from.map((v, k) => v + ((to[k] - v) * i) / 6)))
        await send('touchEnd', [])
      }
      const middle = devices[device].width / 2
      const modal = page.locator('.modal')
      const gone = () => modal.waitFor({ state: 'detached' })
      const hash = () => page.evaluate(() => location.hash)
      const open = async (name) => {
        await button(name).first().tap()
        await modal.waitFor()
      }
      await step('back-closes', async () => {
        await route('home')
        await route('object/tasks')
        await open('Capture')
        await page.locator('.titleField').fill('Half a thought')
        await page.goBack()
        await gone()
        assert.equal(await hash(), '#/object/tasks', 'Back closes the dialog and stays on the page')
        await button('Menu').tap()
        await page.locator('.app.mobile').waitFor()
        await page.goBack()
        await page.locator('.app.mobile').waitFor({ state: 'detached' })
        assert.equal(await hash(), '#/object/tasks', 'Back closes the menu and stays on the page')
      })
      await step('unfinished-form', async () => {
        await open('Capture')
        assert.equal(await page.locator('.titleField').inputValue(), 'Half a thought')
        const top = async () => (await modal.boundingBox()).y
        const before = await top()
        // A nudge springs back. A push closes, and the text is still there next time.
        await drag([middle, before + 20], [middle, before + 45])
        assert.equal(await top(), before)
        await drag([middle, before + 20], [middle, before + 260])
        await gone()
        await open('Capture')
        assert.equal(await page.locator('.titleField').inputValue(), 'Half a thought')
        await button('Start over').tap()
        assert.equal(await page.locator('.titleField').inputValue(), '')
        await button('Cancel').tap()
        await gone()
      })
      await step('swipe-menu', async () => {
        await button('Menu').tap()
        await page.locator('.app.mobile').waitFor()
        await drag([200, 200], [20, 205])
        await page.locator('.app.mobile').waitFor({ state: 'detached' })
        await button('Menu').tap()
        assert(await page.locator('aside').getByText('Inbox').isVisible(), 'The menu opens again')
        await button('Close sidebar').tap()
        await page.locator('.app.mobile').waitFor({ state: 'detached' })
      })
      await step('unsaved-changes', async () => {
        await enterStudio()
        await open('Customize object')
        await modal.getByLabel('Object name').fill('Renamed')
        await page.goBack()
        await page.getByRole('heading', { name: 'Discard changes?' }).waitFor()
        await button('Cancel').tap()
        await page.getByRole('heading', { name: 'Discard changes?' }).waitFor({ state: 'detached' })
        assert.equal(await modal.getByLabel('Object name').inputValue(), 'Renamed')
        await button('Close').tap()
        await button('Discard').tap()
        await gone()
        assert.equal(await hash(), '#/object/tasks')
      })
      await step('keep-place', async () => {
        // Moves with the app's own links, which is what gives a page its place in history.
        await button('Home').tap()
        await page.locator('.home').waitFor()
        const main = page.locator('main')
        await main.evaluate((el) => (el.scrollTop = 260))
        await page.waitForFunction(() => document.querySelector('[data-scrolled=true]'))
        const top = await main.evaluate((el) => el.scrollTop)
        assert(top > 200)
        await page.locator('.taskLine .growText').first().tap()
        await page.locator('article').waitFor()
        assert.equal(await main.evaluate((el) => el.scrollTop), 0)
        await button('Back').tap()
        await page.locator('.home').waitFor()
        await page.waitForFunction(
          (top) => Math.abs(document.querySelector('main').scrollTop - top) < 2,
          top,
        )
      })
      await step('no-signal', async () => {
        // Every device in this test shares one workspace, so each edits a note of its own.
        const own = await (
          await context.request.post('/api/v1/records', {
            headers: { origin },
            data: { kind: 'notes', title: 'Written on a ' + device, body: 'Before' },
          })
        ).json()
        await page.reload()
        await button('Home').tap()
        await page.locator('.home').waitFor()
        await page.locator('.recentCard > .action').filter({ hasText: own.title }).first().tap()
        const editor = page.locator('.tiptap[contenteditable=true]')
        await editor.waitFor()
        await context.setOffline(true)
        await editor.locator('p').first().tap()
        await page.keyboard.type(device)
        await page.getByText('Saved on this device', { exact: true }).waitFor()
        await page.locator('.offlineNote').waitFor()
        assert.equal(await page.locator('[data-sonner-toast]').count(), 0)
        // The edit goes out once there is a connection, even from another page.
        await button('Back').tap()
        await page.locator('article').waitFor({ state: 'detached' })
        await context.setOffline(false)
        for (let i = 0; ; i++) {
          const r = await (await context.request.get('/api/v1/records/' + own.id)).json()
          if (r.body.includes(device)) break
          assert(i < 60, 'The edit was sent after reconnecting')
          await page.waitForTimeout(200)
        }
      })
    }
    await step('typing', async () => {
      await route('home')
      await route('page/' + note.id)
      const editor = page.locator('.tiptap[contenteditable=true]')
      await editor.waitFor()
      const bar = page.locator('.toolbar')
      assert(await page.locator('.mobileNav').isVisible())
      assert.equal(await bar.isVisible(), !compact, 'Reading needs no toolbar on a phone')
      await editor.locator('h2').first().tap()
      // The keyboard needs this space.
      assert(!(await page.locator('.mobileNav').isVisible()))
      const box = await bar.boundingBox()
      assert(box.height < 60, 'The toolbar is one row')
      if (!compact) return
      assert.equal(Math.round(box.y + box.height), devices[device].height, 'It sits on the keyboard')
      await button('Bold').tap()
      assert(await editor.evaluate((el) => el === document.activeElement), 'Tools keep the keyboard')
      await button('Bold').tap()
      // Let the pressed button return to its size before measuring it.
      await page.waitForTimeout(200)
    })
    await step('record-menu', async () => {
      await route('home')
      await route('page/' + note.id)
      await button('Options for Weekly review').tap()
      await page.locator('.menu').waitFor()
    })
    await step('history', async () => {
      await page.getByRole('menuitem', { name: 'History', exact: true }).tap()
      await page.locator('.modal').waitFor()
    })
    if (await page.locator('.modal').count()) await dismiss()
    await step('share', async () => {
      await button('Share and discuss').tap()
      await page.locator('.modal').waitFor()
    })
    if (await page.locator('.modal').count()) await dismiss()
    await step('hierarchy', async () => {
      await route('home')
      await route('object/notes')
      await button('Hierarchy').click()
    })
    await route('home')
    await enterStudio()
    for (const [name, open] of Object.entries({
      capture: () => button('Capture').first().click(),
      search: async () => {
        if (await button('Search').isVisible()) await button('Search').click()
        else await page.keyboard.press('Control+k')
      },
      assistant: () => button('Ask AI').click(),
      layout: () => button('Customize home').click(),
    })) {
      await step(name, async () => {
        await open()
        const modal = page.locator('.modal')
        await modal.waitFor()
        if (!compact) return
        const box = await modal.boundingBox()
        assert.equal(box.width, devices[device].width)
        assert.equal(Math.round(box.y + box.height), devices[device].height, 'Rises from the bottom')
      })
      if (await page.locator('.modal').count()) await dismiss()
    }
    await step('new-menu', () => button('New').click())
    await page.keyboard.press('Escape')
    await step('schema', async () => {
      await route('object/tasks')
      await button('Customize object').click()
      await page.locator('.modal').waitFor()
    })
    await dismiss()
    await step('open-settings', async () => {
      await drawer()
      await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
      await page.locator('.settingsWorkspace').waitFor()
    })
    if (!(await page.locator('.settingsWorkspace').count())) return context.close()
    const tabs = page.locator('.settingsWorkspace nav button')
    for (const tab of await tabs.allTextContents())
      await step('settings-' + tab, async () => {
        if (await button('All settings').isVisible()) await button('All settings').click()
        await tabs.filter({ hasText: tab }).first().click()
        await page.waitForFunction(
          () =>
            !/Loading|Opening/.test(document.querySelector('.settingsWorkspace > section').textContent),
        )
      })
    if (compact)
      await step('settings-list', async () => {
        await button('All settings').tap()
        assert(await tabs.first().isVisible())
        assert(!(await page.locator('.settingsWorkspace > section').isVisible()))
      })
    await context.close()
  }
  try {
    await Promise.all(
      Object.keys(devices).map((device) =>
        walk(device).catch((e) => errors.push(`${device}: ${e.message.split('\n')[0]}`)),
      ),
    )
  } finally {
    await browser.close()
    await writeFile(`${out}/report.json`, JSON.stringify(results, null, 1))
  }
  const failures = Object.entries(results).flatMap(([screen, found]) => found.map((f) => [screen, ...f]))
  if (report) {
    const by = {}
    for (const [screen, kind, what, size] of failures) {
      const key = kind + ' | ' + what
      ;(by[key] ??= { n: 0, screens: new Set(), size }).n++
      by[key].screens.add(screen)
    }
    const count = {}
    for (const [, kind] of failures) count[kind] = (count[kind] ?? 0) + 1
    console.log(Object.keys(results).length, 'screens', count)
    await writeFile(
      `${out}/summary.txt`,
      Object.entries(by)
        .sort((a, b) => b[1].screens.size - a[1].screens.size)
        .map(([k, v]) => `${v.screens.size}\t${k}\t${v.size}\t${[...v.screens].slice(0, 3).join(', ')}`)
        .join('\n'),
    )
    console.log(errors)
  } else {
    assert.deepEqual([...errors, ...failures], [])
    console.log(`${Object.keys(results).length} phone and tablet screens passed`)
  }
})
