import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { prepareZXingModule as prepareWriter, writeBarcode } from 'zxing-wasm/writer'
import { prepareZXingModule as prepareReader, readBarcodes } from 'zxing-wasm/reader'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import { isolated } from './isolated.mjs'
import { library, moduleFor } from '../packages/module-sdk/library.ts'
import { copyModule } from '../packages/module-sdk/index.ts'

// Use the pinned local binaries even when the test host has no external network.
await prepareWriter({
  fireImmediately: true,
  overrides: {
    wasmBinary: await readFile(new URL(import.meta.resolve('zxing-wasm/writer/zxing_writer.wasm'))),
  },
})
await prepareReader({
  fireImmediately: true,
  overrides: {
    wasmBinary: await readFile(new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm'))),
  },
})
const calls = []
let reply = { status: 200, content: '{"items":[]}' }
const provider = createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  calls.push({ ...JSON.parse(body), key: req.headers.authorization })
  res.statusCode = reply.status
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify(
      reply.status === 200
        ? { choices: [{ message: { content: reply.content } }] }
        : { error: { message: 'image input is not supported' } },
    ),
  )
})
provider.listen(0, '127.0.0.1')
await once(provider, 'listening')

// The product service is one fixed address, so intercept it instead of adding a setting.
const lookups = []
let product = { status: 200, body: { items: [] } }
const network = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (url.hostname !== 'api.upcitemdb.com') return network(input, init)
  lookups.push({ url: url.href, init })
  return Response.json(product.body, { status: product.status })
}
const dir = await mkdtemp(join(tmpdir(), 'lb-inventory-'))
await mkdir('test-results', { recursive: true })
const camera = '4006381333931'
const { svg } = await writeBarcode(camera, { format: 'EAN13', scale: 5 })
const barcode = await sharp(Buffer.from(svg), { density: 144 })
  .resize({ width: 560 })
  .flatten({ background: '#fff' })
  .png()
  .toBuffer()
const frame = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#fff' } })
  .composite([{ input: barcode }])
  .jpeg()
  .toBuffer()
await writeFile(join(dir, 'camera.mjpeg'), Buffer.concat(Array(10).fill(frame)))
await writeFile(join(dir, 'barcode.jpg'), frame)
const photo = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#a65' } })
  .withExif({ IFD0: { Copyright: 'private-location' }, IFD3: { GPSLatitudeRef: 'N' } })
  .jpeg()
  .toBuffer()
assert(photo.includes('private-location'))
await writeFile(join(dir, 'box.jpg'), photo)

try {
  await isolated(
    async ({ origin, sql }) => {
      const headers = { origin, 'content-type': 'application/json' }
      const login = await network(origin + '/api/login', {
        method: 'POST',
        headers,
        body: JSON.stringify({ password: 'initial-secret' }),
      })
      headers.cookie = login.headers.get('set-cookie').split(';')[0]
      async function api(path, body, status = 200, extra = {}, method = body ? 'POST' : 'GET') {
        const form = body instanceof FormData
        const { 'content-type': type, ...rest } = headers
        const res = await network(origin + '/api/v1/' + path, {
          method,
          headers: { ...(form ? rest : { ...rest, 'content-type': type }), ...extra },
          body: form ? body : JSON.stringify(body),
        })
        const result = await res.json()
        assert.equal(res.status, status, `${path}: ${res.status} ${result.error?.message}`)
        return result
      }
      const things = async () => (await api('workspace')).records.filter((x) => x.kind === 'inventory')
      const upload = (bytes = photo, mode = 'contents', status = 200, extra = {}) => {
        const form = new FormData()
        form.set('file', new File([bytes], 'box.jpg', { type: 'image/jpeg' }))
        return api('inventory/photo?mode=' + mode, form, status, extra)
      }
      // Turning off the default module also disables its tools before any provider call.
      const enabled = (await api('workspace')).objects.filter((d) => d.module?.id === 'inventory')
      assert.equal(enabled.length, 2)
      assert(enabled.every((d) => d.enabled))
      await api('modules/inventory', { enabled: false }, 200, {}, 'PATCH')
      await api('inventory/items', { items: [{ title: 'Disabled' }] }, 409)
      await upload(photo, 'contents', 409)
      // Recreate an older workspace in this disposable database to cover installation and upgrade.
      await sql`delete from object_types where value->'module'->>'id'='inventory'`
      await api('inventory/items', { items: [{ title: 'Early' }] }, 409)
      await upload(photo, 'contents', 409)
      const kit = library.find((x) => x.id === 'inventory')
      // Upgrade an existing collection with a saved view and data from before scanning.
      const view = {
        id: crypto.randomUUID(),
        label: 'Office equipment',
        kind: 'inventory',
        layout: 'Table',
        filters: [{ field: 'room', op: 'is', value: 'Office' }],
        sort: 'title',
        desc: false,
        group: '',
        columns: ['room', 'serial_number'],
      }
      await api('modules', {
        ...kit.manifest,
        version: '1.0.0',
        package: { id: 'inventory', revision: 1 },
        objects: kit.manifest.objects.map((d) =>
          d.slug === 'inventory'
            ? { ...d, recipe: undefined, fields: d.fields.slice(0, 6) }
            : { ...d, recipe: undefined },
        ),
        views: [view],
      })
      const legacy = await api('records', {
        kind: 'inventory',
        title: 'Printer',
        data: { room: 'Office', serial_number: '00042' },
      })
      await api('inventory/items', { items: [{ title: 'Too soon' }] }, 409)
      await api('modules', moduleFor(kit, (await api('workspace')).objects))
      const upgraded = await api('workspace')
      assert.deepEqual(
        upgraded.records.find((x) => x.id === legacy.id),
        legacy,
      )
      assert.deepEqual(
        upgraded.views.find((x) => x.id === view.id),
        view,
      )
      assert.equal(calls.length, 0)

      // A box and its contents arrive together, and a retry returns the same records.
      const request = {
        container: { title: 'Holiday box', type: 'Box', barcode: 'BOX-1' },
        items: [
          { title: 'Lights', quantity: 2, brand: 'Glow' },
          { title: 'Star', serial: '0042' },
        ],
      }
      const key = { 'idempotency-key': 'one' }
      const { records } = await api('inventory/items', request, 200, key)
      assert.deepEqual(
        records.map((x) => x.title),
        ['Holiday box', 'Lights', 'Star'],
      )
      const [box, lights, star] = records
      assert.equal(box.parent, null)
      assert(lights.parent === box.id && star.parent === box.id)
      assert.deepEqual(lights.data, { type: 'Item', quantity: 2, brand: 'Glow' })
      assert.equal(star.data.serial_number, '0042')
      const again = await api('inventory/items', request, 200, key)
      assert.deepEqual(
        again.records.map((x) => x.id),
        records.map((x) => x.id),
      )
      await api('inventory/items', { items: [{ title: 'Other' }] }, 409, key)
      const together = await Promise.all(
        [1, 2].map(() =>
          api('inventory/items', { items: [{ title: 'Once' }] }, 200, { 'idempotency-key': 'race' }),
        ),
      )
      assert.equal(together[0].records[0].id, together[1].records[0].id)
      assert.equal((await things()).length, 5)

      // A failure partway through leaves nothing behind, including the new box.
      await sql.unsafe(`create function reject_item() returns trigger language plpgsql as
        $$begin if new.value->>'title'='Bad' then raise exception 'rejected'; end if; return new; end$$;
        create trigger reject_item before insert on records for each row execute function reject_item()`)
      const partial = { container: { title: 'Half' }, items: [{ title: 'Good' }, { title: 'Bad' }] }
      await api('inventory/items', partial, 500, { 'idempotency-key': 'half' })
      await sql.unsafe('drop trigger reject_item on records; drop function reject_item()')
      assert.equal((await things()).length, 5)
      const note = await api('records', { kind: 'notes', title: 'Not a box' })
      await api('inventory/items', { parent: note.id, items: [{ title: 'Nope' }] }, 400)
      await api('inventory/items', { items: [{ title: 'Good' }, { title: '' }] }, 400)
      assert.equal((await things()).length, 5)

      // Read-only and unprivileged keys cannot use any inventory tool.
      const { secret } = await api('keys', { label: 'Reader', scope: 'read' })
      const reader = { authorization: 'Bearer ' + secret, cookie: '' }
      await api('inventory/items', { items: [{ title: 'No' }] }, 403, reader)
      await api('inventory/barcode', { code: camera }, 403, reader)
      await upload(photo, 'contents', 403, reader)
      const estimate = (kind, status, extra = {}, bytes = photo, revision) => {
        const form = new FormData()
        form.set('file', new File([bytes], 'meal.jpg', { type: 'image/jpeg' }))
        const query = new URLSearchParams({ kind })
        if (revision) query.set('visionRevision', revision)
        return api('nutrition/photo?' + query, form, status, extra)
      }
      await estimate('food_log', 403, reader)
      await estimate('inventory', 409)
      await estimate('food_log', 400, {}, Buffer.from('<svg/>'))
      await estimate('food_log', 400, {}, Buffer.alloc(5 * 1024 * 1024 + 1))
      await estimate('food_log', 413, {}, Buffer.alloc(6 * 1024 * 1024))
      await api('modules/nutrition', { enabled: false }, 200, {}, 'PATCH')
      await estimate('food_log', 409)
      await api('modules/nutrition', { enabled: true }, 200, {}, 'PATCH')
      assert.equal(calls.length, 0)

      // Lookup stays silent while off, and never receives a private asset tag.
      await api('inventory/barcode', { code: camera }, 409)
      assert.equal(lookups.length, 0)
      process.env.LIFEBASE_PRODUCT_LOOKUP = 'upcitemdb'
      assert.deepEqual(await api('inventory/barcode', { code: '12345678' }), { product: null })
      assert.equal(lookups.length, 0)
      product.body = { items: [{ title: 'Marker', brand: 'Stabilo', model: '', offers: [] }] }
      assert.deepEqual(await api('inventory/barcode', { code: camera }), {
        product: { title: 'Marker', brand: 'Stabilo' },
      })
      assert.equal(lookups[0].url, 'https://api.upcitemdb.com/prod/trial/lookup?upc=' + camera)
      assert.deepEqual(Object.keys(lookups[0].init.headers), ['Accept'])
      product = { status: 404, body: {} }
      assert.deepEqual(await api('inventory/barcode', { code: camera }), { product: null })
      product = { status: 429, body: {} }
      await api('inventory/barcode', { code: camera }, 503)

      // A photo produces a draft only. Bad replies and text-only models explain themselves.
      const count = (await things()).length
      reply.content = JSON.stringify({
        items: [
          { title: 'Drill', quantity: '2', brand: 'Bosch', model: null, price: 'USD 5' },
          { title: 'Tape', quantity: -4 },
        ],
      })
      assert.deepEqual(await upload(), {
        items: [
          { title: 'Drill', quantity: 2, brand: 'Bosch' },
          { title: 'Tape', quantity: 1 },
        ],
      })
      assert.equal((await upload(photo, 'item')).items.length, 1)
      assert.equal((await things()).length, count)
      reply.content = 'I see a drill'
      assert.match((await upload(photo, 'contents', 503)).error.message, /unreadable list/)
      reply.status = 400
      assert.match((await upload(photo, 'contents', 503)).error.message, /accepts images/)
      const sent = calls.length
      await upload(Buffer.from('<svg/>'), 'contents', 400)
      await upload(Buffer.alloc(5 * 1024 * 1024 + 1), 'contents', 400)
      assert.equal(calls.length, sent)
      reply.status = 200

      // Photos can use their own model. It is saved only after it proves it can see.
      const settings = (body, status = 200, extra = {}, method = 'PUT', path = '') =>
        api('ai/providers' + path, body, status, extra, method)
      const url = `http://127.0.0.1:${provider.address().port}/v1`
      const better = { purpose: 'vision', provider: 'custom', url, model: 'better-vision' }
      const model = async () => (await api('status')).vision
      assert.equal(await model(), 'vision-test')
      reply.content = '{"color":"blue"}'
      assert.match((await settings(better, 503)).error.message, /did not see the test image/)
      reply.status = 400
      assert.match((await settings(better, 503)).error.message, /accepts images/)
      reply.status = 200
      assert.equal(await model(), 'vision-test')
      reply.content = '{"color":"Yellow"}'
      const { visionRevision } = await api('status')
      assert.match(visionRevision, /^[a-f0-9]{64}$/)
      const saved = await settings({ ...better, apiKey: 'photo-key' })
      const afterSwitch = calls.length
      await estimate('food_log', 409, {}, photo, visionRevision)
      assert.equal(calls.length, afterSwitch)
      assert.equal(saved.vision.model, 'better-vision')
      assert.equal(saved.chat.model, 'vision-test')
      assert(!JSON.stringify(saved).includes('photo-key'))
      assert.match(calls.at(-1).messages[1].content[0].image_url.url, /^data:image\/png;base64,/)
      reply.content = '{"items":[{"title":"Lamp"}]}'
      assert.equal((await upload()).items[0].title, 'Lamp')
      assert.equal(calls.at(-1).model, 'better-vision')
      assert.equal(calls.at(-1).key, 'Bearer photo-key')
      assert.equal(await model(), 'better-vision')
      await settings({ purpose: 'vision', provider: 'local' })
      await upload()
      assert.equal(calls.at(-1).model, 'vision-test')
      assert.equal(calls.at(-1).key, 'Bearer chat-key')
      await settings(undefined, 200, {}, 'DELETE', '/vision')

      // On the server, a model name alone keeps the chat provider and key.
      process.env.LIFEBASE_VISION_MODEL = 'server-vision'
      await upload()
      assert.equal(calls.at(-1).model, 'server-vision')
      assert.equal(calls.at(-1).key, 'Bearer chat-key')
      // A different endpoint never receives the chat key.
      process.env.LIFEBASE_VISION_URL = url.replace('127.0.0.1', 'localhost')
      await upload()
      assert.equal(calls.at(-1).model, 'server-vision')
      assert.doesNotMatch(calls.at(-1).key ?? '', /chat-key/)
      delete process.env.LIFEBASE_VISION_URL
      delete process.env.LIFEBASE_VISION_MODEL

      const browser = await chromium.launch({
        channel: 'chrome',
        args: [
          '--use-fake-ui-for-media-stream',
          '--use-fake-device-for-media-stream',
          '--use-file-for-fake-video-capture=' + join(dir, 'camera.mjpeg'),
        ],
      })
      const errors = []
      async function studio(options) {
        const context = await browser.newContext({
          baseURL: origin,
          reducedMotion: 'reduce',
          ...options,
        })
        const page = await context.newPage()
        page.setDefaultTimeout(10000)
        page.on('pageerror', (e) => errors.push(e.message))
        page.on('request', (r) => {
          const url = new URL(r.url())
          if (/^https?:$/.test(url.protocol) && url.origin !== origin) errors.push('External ' + url)
        })
        const signedIn = await context.request.post('/api/login', {
          headers: { origin },
          data: { password: 'initial-secret' },
        })
        assert.equal(signedIn.status(), 200)
        return {
          context,
          page,
          button: (name) => page.getByRole('button', { name, exact: true }),
          label: (name) => page.getByLabel(name, { exact: true }),
          async inspect(name) {
            await page.screenshot({ path: `test-results/inventory-${name}.png`, animations: 'disabled' })
            const wide = await page.evaluate(() => {
              const modal = document.querySelector('.modal') ?? document.documentElement
              return modal.scrollWidth - modal.clientWidth
            })
            if (wide > 1) errors.push(`${name} overflows by ${wide}px`)
            // Every control in a phone tool needs a finger-sized target.
            if (options.hasTouch)
              errors.push(
                ...(await page.evaluate((name) => {
                  const controls =
                    '.modal :is(button, summary, input:not([type=file], .checkbox), .draftItems label:has(.checkbox)), .inventoryActions button, .inventoryContents button'
                  return [...document.querySelectorAll(controls)].flatMap((x) => {
                    const { width, height } = x.getBoundingClientRect()
                    return width && (width < 43.5 || height < 43.5)
                      ? [`${name}: ${x.textContent || x.ariaLabel} is ${width}x${height}`]
                      : []
                  })
                }, name)),
              )
            const { violations } = await auditPage(page)
            errors.push(...violations.map((v) => [name, v.id, v.nodes.map((n) => n.target)]))
          },
        }
      }
      try {
        // A meal photo follows the same privacy boundary as inventory. Review before appending.
        const yogurt = { ingredient: 'Yogurt', grams: 150, protein: 10, carbs: 4, fat: 2 }
        reply.content = JSON.stringify({ rows: [{ ...yogurt, grams: -1 }] })
        await estimate('food_log', 503)
        reply.content = JSON.stringify({ rows: [yogurt] })
        const original = (await api('workspace')).objects.find((o) => o.slug === 'food_log')
        await api(
          'modules',
          copyModule(
            'Lunches',
            'lunch',
            [original],
            { food_log: 'lunches' },
            {
              food_log: { ingredients: 'foods', date: 'eaten' },
            },
          ),
        )
        const grant = (writeFields, global = ['ai.ask']) => ({
          policy: {
            global,
            objects: [
              {
                kind: 'lunches',
                allow: ['schema.read', 'records.read', 'records.create'],
                writeFields,
              },
            ],
          },
        })
        const issued = await api('keys', {
          label: 'Meal estimates',
          scope: 'custom',
          permissions: grant(['$title', 'foods']),
        })
        const keyId = (await api('keys')).find((k) => k.label === 'Meal estimates').id
        const scoped = { authorization: 'Bearer ' + issued.secret, cookie: '' }
        await api('modules/nutrition', { enabled: false }, 200, {}, 'PATCH')
        assert.deepEqual(await estimate('lunches', 200, scoped), { rows: [yogurt] })
        const allowedCalls = calls.length
        for (const permissions of [grant(['$title']), grant(['$title', 'foods'], [])]) {
          await api('keys/' + keyId, { permissions }, 200, {}, 'PATCH')
          await estimate('lunches', 403, scoped)
          assert.equal(calls.length, allowedCalls)
        }
        await api('modules/nutrition', { enabled: true }, 200, {}, 'PATCH')
        await api('modules/lunch', { enabled: false }, 200, {}, 'PATCH')
        const meal = await studio({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        })
        const food = async () => (await api('workspace')).records.filter((r) => r.kind === 'food_log')
        const start = calls.length
        await meal.page.goto('/#/home')
        await meal.button('Menu').tap()
        await meal.page.getByRole('button', { name: /^All collections/ }).tap()
        await meal.page.locator('aside').getByText('Food log', { exact: true }).first().tap()
        await meal.button('New food entry').tap()
        await meal.label('Title').fill('Breakfast bowl')
        await meal.button('Add ingredient to Ingredients').tap()
        await meal.label('Ingredient').fill('Berries')
        await meal.label('Amount eaten (g)').fill('50')
        await meal.label('Protein (g)').fill('0')
        await meal.label('Carbs (g)').fill('10')
        await meal.label('Fat (g)').fill('0')
        await meal.inspect('manual-ingredient')
        await meal.button('Save ingredient').tap()
        await meal.page.getByText(/Total · ≈ 20 kcal/).waitFor()
        await meal.label('Choose a photo').setInputFiles(join(dir, 'box.jpg'))
        await meal.button('Estimate ingredients').waitFor()
        assert.equal(calls.length, start)
        await meal.button('Estimate ingredients').tap()
        await meal.button('Add reviewed ingredients').waitFor()
        assert.equal(calls.length, start + 1)
        assert(!JSON.stringify(calls.at(-1)).includes('Breakfast bowl'))
        assert(
          !Buffer.from(
            calls.at(-1).messages[1].content[0].image_url.url.split(',')[1],
            'base64',
          ).includes('private-location'),
        )
        assert.deepEqual(await food(), [])
        await meal.inspect('meal-review')
        await meal.button('Actions for ingredient 1').last().tap()
        await meal.page.getByRole('menuitem', { name: 'Edit ingredient' }).tap()
        await meal.label('Amount eaten (g)').fill('100')
        assert(await meal.button('Add reviewed ingredients').isDisabled())
        await meal.button('Save ingredient').tap()
        await meal.button('Add reviewed ingredients').tap()
        await meal.page.getByText(/Total · ≈ 94 kcal/).waitFor()
        assert.deepEqual(await food(), [])
        await meal.button('Create food entry').tap()
        await meal.page.waitForURL(/#\/page\//)
        const [breakfast] = await food()
        assert.deepEqual(breakfast.data.ingredients.rows, [
          { ingredient: 'Berries', grams: 50, protein: 0, carbs: 10, fat: 0 },
          { ...yogurt, grams: 100, estimated: true },
        ])
        await meal.button('Back').tap()
        await meal.page.locator('.macroTotals').getByText('≈ 94 kcal').waitFor()
        await meal.inspect('meal-totals')
        await meal.page.getByText('1 entry in this view').tap()
        await meal.page.locator('.macroEntry').getByText('Breakfast bowl').waitFor()
        await meal.button('Previous day').tap()
        await meal.page.getByText('No ingredients logged for this date in this view.').waitFor()
        await meal.button('New food entry').tap()
        await meal.label('Title').fill('Earlier snack')
        await meal.button('Recent ingredients').tap()
        await meal.page.getByRole('option', { name: /Yogurt/ }).tap()
        assert.equal(await meal.label('Amount eaten (g)').inputValue(), '100')
        await meal.label('Amount eaten (g)').fill('45')
        await meal.label('Label serving (g)').fill('30')
        await meal.label('Calories (kcal)').fill('80')
        await meal.label('Estimated from a photo').uncheck()
        await meal.page.getByText(/Your portion · ≈ 120 kcal/).waitFor()
        await meal.button('Save ingredient').tap()
        await meal.label('Choose a photo').setInputFiles(join(dir, 'box.jpg'))
        await meal.button('Estimate ingredients').tap()
        await meal.button('Discard estimates').tap()
        await meal.button('Create food entry').tap()
        await meal.page.waitForURL(/#\/page\//)
        const logged = await food()
        const snack = logged.find((r) => r.title === 'Earlier snack')
        const prior = new Date(breakfast.data.date)
        prior.setUTCDate(prior.getUTCDate() - 1)
        assert.equal(snack.data.date, prior.toISOString().slice(0, 10))
        assert.deepEqual(snack.data.ingredients.rows, [
          { ...yogurt, grams: 45, serving: 30, calories: 80 },
        ])
        assert.deepEqual(
          logged.find((r) => r.id === breakfast.id),
          breakfast,
        )
        await meal.button('Back').tap()
        await meal.page.locator('.macroTotals').getByText('≈ 120 kcal').waitFor()
        await meal.button('Back to today').tap()
        await meal.page.locator('.macroTotals').getByText('≈ 94 kcal').waitFor()
        await meal.page.getByText('1 entry in this view').tap()
        await meal.page.locator('.macroEntry').tap()
        await meal.button('Actions for ingredient 1').tap()
        await meal.page.getByRole('menuitem', { name: 'Edit ingredient' }).tap()
        const amount = meal.label('Amount eaten (g)')
        await amount.fill('')
        await amount.pressSequentially('25.05')
        assert.equal(await amount.inputValue(), '25.05')
        const corrected = meal.page.waitForResponse(
          (response) =>
            response.request().method() === 'PATCH' &&
            response.url().endsWith('/records/' + breakfast.id),
        )
        await meal.button('Save ingredient').tap()
        assert((await corrected).ok())
        await meal.button('Back').tap()
        await meal.page.locator('.macroTotals').getByText('≈ 84 kcal').waitFor()
        assert.equal(
          (await food()).find((r) => r.id === breakfast.id).data.ingredients.rows[0].grams,
          25.05,
        )
        await meal.context.close()
        console.log('Manual nutrition, photo review, permission checks and saved daily macros passed')

        // An administrator can pick a separate photo model, on a computer or a phone.
        for (const width of [1440, 320]) {
          const admin = await studio({ viewport: { width, height: 800 } })
          await admin.page.goto('/#/home')
          if (width < 700) {
            await admin.button('Menu').click()
            await studioControls(admin.page).switchToStudio()
          }
          await admin.button('Settings').click()
          await admin.page
            .locator('.settingsWorkspace nav')
            .getByRole('button', { name: 'AI & search', exact: true })
            .click()
          const form = admin.page.getByRole('form', { name: 'Photo settings' })
          await form.getByText('vision-test (chat model)').waitFor()
          await form.getByRole('combobox', { name: 'Photo provider' }).click()
          await admin.page.getByRole('option', { name: 'OpenAI-compatible' }).click()
          await admin.label('Base URL').last().fill(url)
          await admin.label('Photo model ID').fill('better-vision')
          await form.scrollIntoViewIfNeeded()
          await admin.inspect(`${width}-photo-model`)
          reply.content = '{"color":"yellow"}'
          await form.getByRole('button', { name: 'Test connection' }).click()
          await form.getByText('Connected · The model can read photos').waitFor()
          await form.getByRole('button', { name: 'Save photo model' }).click()
          await form.getByText('better-vision', { exact: true }).waitFor()
          await form.getByRole('button', { name: 'Use server defaults' }).click()
          await admin.button('Reset').click()
          await form.getByText('vision-test (chat model)').waitFor()
          await admin.context.close()
        }

        // A USB reader types and presses Enter. The field is ready without a click.
        product = { status: 200, body: { items: [{ title: 'Cocoa tin', brand: 'Van' }] } }
        const desk = await studio({ viewport: { width: 1440, height: 900 } })
        await desk.page.goto('/#/object/inventory')
        await desk.button('Scan').click()
        await desk.label('Barcode').and(desk.page.locator(':focus')).waitFor()
        await desk.page.keyboard.type('box-1', { delay: 3 })
        await desk.page.keyboard.press('Enter')
        await desk.page.getByText('2 in Holiday box').waitFor()
        await desk.inspect('desktop-scan')
        await desk.page.keyboard.type('036000291452', { delay: 3 })
        await desk.page.keyboard.press('Enter')
        await desk.page.waitForFunction(() =>
          [...document.querySelectorAll('.itemForm input')].some((x) => x.value === 'Cocoa tin'),
        )
        await desk.inspect('desktop-new')
        await desk.button('Add to Holiday box').click()
        await desk.page.getByText('3 in Holiday box').waitFor()
        const cocoa = (await things()).find((x) => x.title === 'Cocoa tin')
        assert.equal(cocoa.parent, box.id)
        assert.equal(cocoa.data.barcode, '036000291452')
        // The same product in its EAN-13 form is recognized.
        await desk.label('Barcode').fill('0036000291452')
        await desk.page.keyboard.press('Enter')
        await desk.button('Add one').click()
        await desk.page.getByText('Cocoa tin: 2').waitFor()
        // A printed place label changes the destination. Moving preserves the item and count.
        const [garage] = (await api('inventory/items', { items: [{ title: 'Garage', type: 'Place' }] }))
          .records
        await desk.page.reload()
        await desk.button('Scan').click()
        await desk.label('Barcode').fill(`${origin}/#/page/${garage.id}`)
        await desk.page.keyboard.press('Enter')
        await desk.page.getByText('0 in Garage').waitFor()
        await desk.label('Barcode').fill('036000291452')
        await desk.page.keyboard.press('Enter')
        await desk.button('Move to Garage').click()
        await desk.page.getByText('1 in Garage').waitFor()
        const moved = (await things()).find((x) => x.id === cocoa.id)
        assert.equal(moved.parent, garage.id)
        assert.equal(moved.data.quantity, 2)
        await desk.label('Barcode').fill('BOX-1')
        await desk.page.keyboard.press('Enter')
        await desk.page.getByText('2 in Holiday box').waitFor()
        // A second scan while naming an item must not become its name.
        await desk.label('Barcode').fill('TAG-9')
        await desk.page.keyboard.press('Enter')
        await desk.label('Name').fill('4006381333931')
        await desk.button('Add to Holiday box').click()
        await desk.page.getByText('That looks like a barcode').waitFor()
        assert(!(await things()).some((x) => x.title === '4006381333931'))
        await desk.button('Back').click()
        // Another site's link is only text.
        await desk.label('Barcode').fill(`https://evil.example/#/page/${lights.id}`)
        await desk.page.keyboard.press('Enter')
        await desk.label('Name').waitFor()
        assert(desk.page.url().startsWith(origin))
        await desk.button('Back').click()
        // The barcode decoder reads a still photo without a camera.
        await desk.page.locator('.scanner input[type=file]').setInputFiles(join(dir, 'barcode.jpg'))
        await desk.label('Name').waitFor()
        assert.equal(await desk.label('Barcode').inputValue(), camera)
        await desk.button('Close').click()

        // Labels print alone, and the printed code opens the right box.
        await desk.page.goto('/#/page/' + box.id)
        await desk.button('Print label').click()
        await desk.page.locator('.labelPreview img').waitFor()
        await desk.inspect('desktop-label')
        await desk.page.emulateMedia({ media: 'print' })
        const sheet = desk.page.locator('.printSheet')
        assert(await sheet.isVisible())
        assert(!(await desk.page.locator('#root').isVisible()))
        assert(!(await desk.page.locator('.modal').isVisible()))
        const [printed] = await readBarcodes(new Blob([await sheet.screenshot()]))
        assert.equal(printed.text, `${origin}/#/page/${box.id}`)
        await desk.page.emulateMedia({ media: 'screen' })
        await desk.context.close()

        reply.content = JSON.stringify({
          items: [
            { title: 'Cordless drill with a long descriptive name', brand: 'Bosch', category: 'Tools' },
            { title: 'Masking tape', quantity: 3 },
            { title: 'A shadow' },
          ],
        })
        for (const width of [390, 320]) {
          const phone = await studio({
            viewport: { width, height: width === 390 ? 844 : 568 },
            hasTouch: true,
            isMobile: true,
            permissions: ['camera'],
          })
          const { page, button, label } = phone
          // Compare the actual source pixels sent to the decoder with the visible guide.
          await page.addInitScript(() => {
            const draw = Reflect.get(CanvasRenderingContext2D.prototype, 'drawImage')
            CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
              if (source instanceof HTMLVideoElement && source.closest('.viewfinder')) {
                const video = source.getBoundingClientRect()
                const guide = source.nextElementSibling.getBoundingClientRect()
                const scale = Math.max(
                  video.width / source.videoWidth,
                  video.height / source.videoHeight,
                )
                window.scanCrop = {
                  width: args[2] * scale,
                  height: args[3] * scale,
                  guideWidth: guide.width,
                  guideHeight: guide.height,
                }
              }
              return draw.call(this, source, ...args)
            }
          })
          await page.goto('/#/object/inventory')
          const nav = page.getByRole('navigation', { name: 'Mobile navigation' })
          await nav.getByRole('button', { name: 'Scan' }).waitFor()
          await phone.inspect(`${width}-list`)
          await nav.getByRole('button', { name: 'Scan' }).tap()
          // The camera starts by itself and reads the barcode in view.
          await label('Name').waitFor()
          assert.equal(await label('Barcode').inputValue(), camera)
          const crop = await page.evaluate(() => window.scanCrop)
          assert(
            crop.width <= crop.guideWidth + 1 && crop.height <= crop.guideHeight + 1,
            JSON.stringify(crop),
          )
          await phone.inspect(`${width}-new`)
          await button('Back').tap()
          await page.locator('.viewfinder video').waitFor()
          await phone.inspect(`${width}-camera`)
          // The same code stays quiet while it remains in view.
          await page.waitForTimeout(700)
          assert(!(await label('Name').isVisible()))
          assert(!(await page.evaluate(() => document.activeElement?.matches('input'))))
          await page.evaluate(() => {
            window.cameraTrack = document.querySelector('video').srcObject.getTracks()[0]
          })
          await button('Close').tap()
          assert.equal(await page.evaluate(() => window.cameraTrack.readyState), 'ended')

          const before = (await things()).length
          const from = calls.length
          await button('Add from photo').tap()
          await label('Choose a photo').setInputFiles(join(dir, 'box.jpg'))
          await page.locator('.inventoryPhoto').waitFor()
          assert.equal(calls.length, from)
          await button('Find items').tap()
          await label('Include item 3').waitFor()
          const target = await label('Include item 3').evaluate((x) =>
            (x.closest('label') ?? x).getBoundingClientRect(),
          )
          assert(target.width >= 44 && target.height >= 44)
          await label('Include item 3').uncheck()
          await label('Name of item 2').fill('Blue tape')
          await label('New box (optional)').fill(`Tools ${width}`)
          assert.equal((await things()).length, before)
          await phone.inspect(`${width}-review`)
          const image = calls.at(-1).messages[1].content[0].image_url.url
          const bytes = Buffer.from(image.split(',')[1], 'base64')
          assert(!bytes.includes('private-location'))
          assert.equal((await sharp(bytes).metadata()).width, 1600)
          await button('Add 2 items').tap()
          await page.waitForURL(/#\/page\//)
          const added = await things()
          const tools = added.find((x) => x.title === `Tools ${width}`)
          assert.equal(tools.data.type, 'Box')
          assert.match(tools.data.photo, /^\/api\/v1\/files\//)
          assert.deepEqual(
            added
              .filter((x) => x.parent === tools.id)
              .map((x) => [x.title, x.data.quantity])
              .sort(),
            [
              ['Blue tape', 3],
              ['Cordless drill with a long descriptive name', 1],
            ],
          )
          await button('Scan into this').waitFor()
          // Contents are on the first screen, above the property list.
          const inside = page.getByRole('region', { name: 'Inside' })
          await inside.getByText('2 things inside').waitFor()
          await phone.inspect(`${width}-box`)
          if (width === 390)
            assert((await inside.boundingBox()).y + (await inside.boundingBox()).height < 844)
          await nav.getByRole('button', { name: 'Scan' }).tap()
          await label(`Destination: Tools ${width}`).waitFor()
          await button('Close').tap()
          await inside.getByRole('button', { name: 'Blue tape' }).tap()
          await label('Page title').and(page.getByText('Blue tape')).waitFor()
          await phone.context.close()
        }

        // A Home Screen shortcut opens the scanner. A sideways phone keeps every control reachable.
        const side = await studio({
          viewport: { width: 844, height: 390 },
          hasTouch: true,
          isMobile: true,
          permissions: ['camera'],
        })
        await side.page.goto('/#/scan')
        await side.label('Name').waitFor()
        await side.inspect('landscape-new')
        await side.button('Back').tap()
        await side.page.locator('.viewfinder video').waitFor()
        await side.inspect('landscape-camera')
        const view = await side.page.locator('.viewfinder').boundingBox()
        const entry = await side.label('Barcode').boundingBox()
        assert(entry.x >= view.x + view.width, 'The barcode field sits beside the camera')
        await side.context.close()

        // The keyboard shrinks the visible area. The save button stays above it.
        const typing = await studio({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        })
        await typing.page.addInitScript(() => {
          const view = new EventTarget()
          Object.assign(view, { height: 844, offsetTop: 0, scale: 1 })
          Object.defineProperty(window, 'visualViewport', { value: view })
          window.keyboard = (height) => {
            view.height = height
            view.dispatchEvent(new Event('resize'))
          }
        })
        await typing.page.goto('/#/object/inventory')
        await typing.button('Add from photo').tap()
        await typing.button('Add an item yourself').tap()
        await typing.label('Name of item 1').fill('Manual entry')
        await typing.label('Choose a photo').setInputFiles(join(dir, 'box.jpg'))
        await typing.button('Find items').tap()
        await typing.label('Name of item 4').waitFor()
        await typing.label('Choose a photo').setInputFiles(join(dir, 'barcode.jpg'))
        await typing.page.waitForFunction(
          () => document.querySelector('.inventoryPhoto')?.naturalWidth === 1280,
        )
        assert.equal(await typing.label('Name of item 1').inputValue(), 'Manual entry')
        assert.equal(await typing.label('Name of item 2').count(), 0)
        await typing.button('Remove item 1').tap()
        await typing.label('New box (optional)').fill('Books')
        await typing.page.evaluate(() => window.keyboard(480))
        const footer = await typing.button('Add box').boundingBox()
        assert(footer.y > 0 && footer.y + footer.height <= 480, 'The keyboard hides the save button')
        await typing.inspect('390-keyboard')
        await typing.context.close()

        // An existing item gains missing details. What was already saved wins.
        reply.content = JSON.stringify({
          items: [{ title: 'Something else', brand: 'Other', model: 'LX-1', serial: 'S9' }],
        })
        const edit = await studio({ viewport: { width: 390, height: 844 }, hasTouch: true })
        await edit.page.goto('/#/page/' + lights.id)
        await edit.button('Fill in from photo').click()
        await edit.label('Choose a photo').setInputFiles(join(dir, 'box.jpg'))
        await edit.button('Fill in details').click()
        await edit.page.waitForFunction(() =>
          [...document.querySelectorAll('.itemForm input')].some((x) => x.value === 'LX-1'),
        )
        await edit.button('Save details').click()
        await edit.page.getByText('Details saved').waitFor()
        const saved = (await things()).find((x) => x.id === lights.id)
        assert.equal(saved.title, 'Lights')
        assert.equal(saved.data.brand, 'Glow')
        assert.equal(saved.data.quantity, 2)
        assert.equal(saved.data.model, 'LX-1')
        assert.equal(saved.data.serial_number, 'S9')
        assert.match(saved.data.photo, /^\/api\/v1\/files\//)
        await edit.button('Fill in from photo').click()
        await edit.label('Choose a photo').setInputFiles(join(dir, 'barcode.jpg'))
        await edit.button('Fill in details').click()
        await edit.button('Fill in details').waitFor()
        await edit.page.locator('.itemForm').getByLabel('Quantity').fill('')
        const updated = edit.page.waitForResponse(
          (r) => r.url().endsWith('/records/' + lights.id) && r.request().method() === 'PATCH',
        )
        await edit.button('Save details').click()
        assert.equal((await updated).status(), 200)
        const revised = (await things()).find((x) => x.id === lights.id)
        assert.equal(revised.data.quantity, undefined)
        assert.equal(revised.data.photo, saved.data.photo)
        await edit.context.close()

        // A refused camera explains the alternatives.
        const denied = await studio({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        })
        await denied.page.addInitScript(() => {
          navigator.mediaDevices.getUserMedia = () =>
            Promise.reject(new DOMException('Denied', 'NotAllowedError'))
        })
        await denied.page.goto('/#/object/inventory')
        await denied.button('Scan').first().tap()
        await denied.page.getByText('Camera access is off').waitFor()
        await denied.button('Use camera').waitFor()
        await denied.inspect('390-denied')
        await denied.context.close()
        assert.deepEqual(errors, [])
      } finally {
        await browser.close()
      }
    },
    {
      LIFEBASE_CHAT_PROVIDER: 'custom',
      LIFEBASE_CHAT_URL: `http://127.0.0.1:${provider.address().port}/v1`,
      LIFEBASE_CHAT_MODEL: 'vision-test',
      LIFEBASE_CHAT_KEY: 'chat-key',
    },
  )
} finally {
  globalThis.fetch = network
  provider.close()
  await rm(dir, { recursive: true, force: true })
}
console.log('Inventory passed')
