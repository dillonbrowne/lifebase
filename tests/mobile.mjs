import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { isolated } from './isolated.mjs'
import { shortcutRecipes } from '../apps/studio/shortcuts.ts'
import { Lifebase } from '../packages/sdk/index.ts'

await isolated(async ({ origin }) => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-fake-device-for-media-stream'],
  })
  try {
    const context = await browser.newContext({ baseURL: origin })
    const r = await context.request.post('/api/login', {
      headers: { origin },
      data: { password: 'initial-secret' },
    })
    assert.equal(r.status(), 200)
    const api = async (path, data) => {
      const response = await context.request.fetch('/api/v1/' + path, {
        headers: { origin },
        method: data ? 'POST' : 'GET',
        data,
      })
      assert.equal(response.status(), 200)
      return response.json()
    }
    const recipes = shortcutRecipes((await api('workspace')).objects)
    assert.equal(recipes.length, 10)
    async function shortcut(label) {
      const { grant } = recipes.find((x) => x.label === label)
      assert.deepEqual(grant.interfaces, ['rest'])
      const { secret } = await api('keys', { label, scope: 'custom', permissions: grant })
      return new Lifebase(origin + '/api/v1', secret)
    }
    const capture = await shortcut('Capture a note')
    const note = await capture.create({ kind: 'notes', title: 'Offline experiment', body: 'Before' })
    await assert.rejects(capture.create({ kind: 'tasks', title: 'Denied' }))
    await assert.rejects(capture.get(note.id))
    await assert.rejects(capture.connections())
    const ask = await shortcut('Ask Lifebase')
    assert((await ask.ask('Offline experiment')).text.includes('Offline experiment'))
    await assert.rejects(ask.create({ kind: 'notes', title: 'Denied' }))
    const files = await shortcut('Upload a file')
    const file = await files.upload(new File(['capture'], 'capture.txt'))
    await files.create({
      kind: 'notes',
      title: 'File capture',
      body: `[File](${new URL(file).pathname})`,
    })
    const journal = await shortcut('Open daily journal')
    const date = '2026-12-21'
    assert.equal((await journal.daily(date)).id, (await journal.daily(date)).id)
    const habit = await api('records', { kind: 'habits', title: 'Walk' })
    for (const label of [
      'Check in a habit',
      'Draft an expense',
      'Add a reminder',
      'Save from Safari',
      'Dictate a note',
    ]) {
      const key = await shortcut(label)
      const payload = JSON.parse(
        JSON.stringify(recipes.find((x) => x.label === label).payload)
          .replace('Habit ID', habit.id)
          .replace('YYYY-MM-DD', date),
      )
      const saved = await key.create(payload)
      assert.equal((await api('records/' + saved.id)).kind, payload.kind)
      if (label === 'Draft an expense')
        await assert.rejects(key.create({ ...payload, data: { ...payload.data, status: 'Posted' } }))
    }
    const search = await shortcut('Find notes')
    assert((await search.search('Offline experiment', false)).some((x) => x.id === note.id))
    console.log('Independent REST-only Apple Shortcut capture and AI permissions passed')
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const device = await api('sync', { label: 'Tablet', kind: 'tasks', protocol: 'reminders' })
    const { pairing } = await api('sync/devices', { action: 'pair', id: device.id })
    await page.goto('/#/pair/' + pairing)
    const button = (name) => page.getByRole('button', { name, exact: true }).first()
    await button('Finish pairing').click()
    const replacement = await page.getByLabel('App password', { exact: true }).inputValue()
    assert.equal(replacement.length, 43)
    assert.notEqual(replacement, device.password)
    assert(!page.url().includes(pairing))
    assert.equal(await page.evaluate(() => sessionStorage.getItem('devicePair')), null)
    console.log('Authenticated QR landing removed the pairing code and rotated the app password')
    await page.reload()
    const panel = async () => {
      await button('Settings').click()
      await button('Offline').click()
    }
    const pass = 'local-private-copy'
    const unlock = async () => {
      await page.getByLabel('Offline passphrase').fill(pass)
      await button('Unlock offline copy').click()
    }
    await panel()
    assert.equal(await page.getByRole('checkbox', { name: 'Transactions', exact: true }).count(), 0)
    await page.getByRole('checkbox', { name: 'Notes', exact: true }).check()
    await page.getByLabel('Offline passphrase').fill(pass)
    await button('Save offline copy').click()
    await button('Lock offline copy').waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    const paths = await page.evaluate(async () =>
      (
        await Promise.all(
          (await caches.keys()).map(async (k) =>
            (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname),
          ),
        )
      ).flat(),
    )
    assert(paths.includes('/'))
    assert(!paths.some((path) => path.startsWith('/api')))
    // Extras stay out of the first download, then keep working offline once used.
    assert(paths.length < 80, `${paths.length} files in the first download`)
    const extra = (await (await context.request.get('/sw.js')).text()).match(
      /\/assets\/KaTeX_Main-Regular-[\w-]+\.ttf/,
    )[0]
    assert(!paths.includes(extra))
    const read = (path) => page.evaluate(async (path) => (await fetch(path)).ok, path)
    assert(await read(extra))
    await page.waitForFunction((path) => caches.match(path).then(Boolean), extra)
    await context.setOffline(true)
    assert(await read(extra))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await page.getByLabel('Offline passphrase').fill('incorrect-passphrase')
    await button('Unlock offline copy').click()
    await page.getByText('Unable to unlock this copy.').first().waitFor()
    assert.equal(await button('Offline experiment').count(), 0)
    await unlock()
    await button('Offline experiment').click()
    await page.getByLabel('Offline text').fill('After reconnect')
    await button('Queue edit').click()
    await page.getByText('Queued', { exact: true }).waitFor()
    await context.setOffline(false)
    await page.setViewportSize({ width: 1280, height: 900 })
    // A rollout while this device was offline must not discard the queued edit.
    await page.route(
      '**/api/v1/workspace',
      async (route) => {
        const response = await route.fetch()
        const workspace = await response.json()
        workspace.objects.find((d) => d.fields.length).fields[0].type = 'future-property'
        await route.fulfill({ response, json: workspace })
      },
      { times: 1 },
    )
    const refreshed = page.waitForRequest(
      (req) => req.isNavigationRequest() && new URL(req.url()).searchParams.has('studio'),
    )
    await page.reload()
    await refreshed
    await panel()
    await unlock()
    await button('Sync edit').click()
    await page.getByText('Offline edit synced').waitFor()
    assert.equal((await api('records/' + note.id)).body, 'After reconnect')
    await button('Offline experiment').click()
    await page.getByLabel('Offline text').fill('Local change')
    await button('Queue edit').click()
    await button('Sync edit').waitFor()
    const remote = await context.request.patch('/api/v1/records/' + note.id, {
      headers: { origin },
      data: { body: 'Remote change' },
    })
    assert.equal(remote.status(), 200)
    await button('Sync edit').click()
    assert.equal(await page.getByLabel('Online text').inputValue(), 'Remote change')
    assert.equal(await page.getByLabel('Offline text').inputValue(), 'Local change')
    assert.equal((await api('records/' + note.id)).body, 'Remote change')
    await page.getByLabel('Offline text').fill('Reviewed both')
    await button('Queue reviewed edit').click()
    await button('Sync edit').click()
    await button('Sync edit').waitFor({ state: 'hidden' })
    assert.equal((await api('records/' + note.id)).body, 'Reviewed both')
    await button('Clear offline copy').click()
    await button('Clear').click()
    await button('Save offline copy').waitFor()
    console.log('PWA shell, encrypted offline launch, queued edit, reconciliation and clearing passed')
    const phone = await browser.newContext({
      baseURL: origin,
      storageState: await context.storageState(),
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      permissions: ['microphone'],
    })
    const mobile = await phone.newPage()
    mobile.setDefaultTimeout(12000)
    await mobile.goto('/#/capture')
    const title = mobile.getByLabel('Title', { exact: true })
    await title.waitFor()
    assert(!(await title.evaluate((el) => el === document.activeElement)))
    await title.fill('Camera and audio fixture')
    const camera = mobile.getByLabel(/Camera/)
    assert.equal(await camera.getAttribute('capture'), 'environment')
    await camera.setInputFiles('public/icon-192.png')
    await mobile.getByRole('button', { name: 'Record voice memo' }).click()
    const save = mobile.getByRole('button', { name: 'Save to inbox' })
    await mobile.getByRole('button', { name: 'Stop and attach' }).waitFor()
    assert(await save.isDisabled())
    await mobile.getByRole('button', { name: 'Stop and attach' }).click()
    await save.click()
    await title.waitFor({ state: 'hidden' })
    const captured = (await api('workspace')).records.find((r) => r.title === 'Camera and audio fixture')
    assert.match(captured.body, /!\[Photo\]\(\/api\/v1\/files\//)
    assert.match(captured.body, /\[Voice memo\]\(\/api\/v1\/files\//)
    await mobile.getByRole('navigation', { name: 'Mobile navigation' }).getByText('Inbox').click()
    await mobile.getByText(captured.title, { exact: true }).first().waitFor()
    console.log('Touch capture launch, camera file, simulated microphone upload and mobile inbox passed')
  } finally {
    await browser.close()
  }
})
