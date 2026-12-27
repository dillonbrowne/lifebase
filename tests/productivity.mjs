import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { auditPage } from './accessibility.ts'
import { studioControls } from './studio-controls.ts'
import { isolated } from './isolated.mjs'
import { library } from '../packages/module-sdk/library.ts'
import { reverseData } from '../packages/contracts/finance.ts'
import { trainingUI } from './training-ui.mjs'

const sandbox = process.env.LIFEBASE_SANDBOX
await isolated(
  async ({ origin }) => {
    const login = await fetch(origin + '/api/login', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'initial-secret' }),
    })
    const cookie = login.headers.get('set-cookie').split(';')[0]
    async function api(path, body, status = 200, method = body ? 'POST' : 'GET', token) {
      const res = await fetch(origin + '/api/v1/' + path, {
        method,
        headers: {
          origin,
          ...(token ? { authorization: 'Bearer ' + token } : { cookie }),
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify(body),
      })
      const result = await res.json()
      assert.equal(res.status, status, `${path} returned ${res.status}: ${result.error?.message}`)
      return result
    }
    const initial = await api('workspace')
    assert(initial.objects.every((d) => d.enabled))
    assert.deepEqual(
      new Set(initial.objects.flatMap((d) => (d.module ? [d.module.id] : []))),
      new Set(library.map((kit) => kit.id)),
    )
    const create = (kind, title, data, status = 200) => api('records', { kind, title, data }, status)
    const template = await create('checklist_templates', 'Trip', {
      items: {
        rows: [
          { item: 'Passport', done: true },
          { item: 'Boots', condition: 'Snow' },
        ],
      },
    })
    const run = {
      action: 'checklist',
      title: 'Weekend',
      version: 1,
      source: template.id,
      conditions: [],
    }
    const list = await api('modules/run', run)
    assert.deepEqual(list.data.items.rows, [{ item: 'Passport', done: false }])
    assert.deepEqual(list.data.template, [template.id])
    await api('records/' + template.id, { version: 1, title: 'Next trip' }, 200, 'PATCH')
    await api('modules/run', run, 409)
    const recipe = await create('recipes', 'Bread', {
      servings: 4,
      ingredients: { rows: [{ ingredient: 'flour', quantity: '1 1/2', unit: 'cups' }] },
      steps: { rows: [{ instruction: 'Mix' }, { instruction: 'Bake', minutes: 20 }] },
    })
    const cart = await api('modules/run', {
      action: 'shopping',
      source: recipe.id,
      version: 1,
      title: 'Shopping',
      servings: 3,
    })
    assert.equal(cart.data.items.rows[0].item, '1 1/8 cups flour')
    const trip = await create('trips', 'Europe', { start: '2026-09-30' })
    const habit = await create('habits', 'Walk', { weekly_target: 5 })
    await create('itinerary', 'Flight', {
      trip: [trip.id],
      date: '2026-09-30',
      start: '20:00',
      time_zone: 'America/New_York',
      arrival_date: '2026-10-01',
      arrival: '08:00',
      arrival_zone: 'Europe/London',
    })
    for (const status of ['Approved', 'Draft', 'Deprecated'])
      await create('standards', status + ' rule', {
        status,
        language: 'TypeScript',
        directory: 'src',
        pattern: '**/*.ts',
        rule: 'Use strict typing',
      })
    const query = { language: 'typescript', path: 'src/one/index.ts' }
    const result = await api('codex/resolve', query)
    assert.deepEqual(
      result.rules.map((r) => r.title),
      ['Approved rule'],
    )
    assert.equal((await api('codex/resolve', { ...query, path: 'src-other/a.ts' })).rules.length, 0)
    const { secret } = await api('keys', { scope: 'read', label: 'Codex' })
    const mcp = await api(
      'mcp',
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'resolve_codex', arguments: query },
      },
      200,
      'POST',
      secret,
    )
    assert.deepEqual(JSON.parse(mcp.result.content[0].text), result)
    const scopedToken = async (partial) => {
      const permissions = {
        interfaces: ['mcp', 'rest', ...(sandbox ? ['code'] : [])],
        policy: {
          global: sandbox ? ['mcp.code'] : [],
          objects: [
            {
              kind: 'standards',
              allow: ['schema.read', 'records.read'],
              ...(partial ? { readFields: ['$title'] } : {}),
            },
          ],
        },
      }
      return (await api('keys', { scope: 'custom', label: 'Scoped Codex', permissions })).secret
    }
    const limited = await scopedToken(true)
    await api('codex/resolve', query, 403, 'POST', limited)
    const tools = await api(
      'mcp',
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      200,
      'POST',
      limited,
    )
    assert(!tools.result.tools.some((x) => x.name === 'resolve_codex'))
    assert(!tools.result.tools.some((x) => x.name === 'run_module'))
    if (sandbox) {
      const code = async (token, name, args) =>
        JSON.parse(
          (
            await api(
              'mcp',
              { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
              200,
              'POST',
              token,
            )
          ).result.content[0].text,
        )
      assert.deepEqual(await code(limited, 'search', { name: 'codex.resolve' }), [])
      const full = await scopedToken(false)
      assert.deepEqual(
        await code(full, 'execute', {
          code: `async()=>lifebase.codex.resolve(${JSON.stringify(query)})`,
        }),
        result,
      )
      console.log('Code Mode Codex parity and restricted discovery passed')
    }
    console.log(
      `${library.length} default modules, independent packing runs, stale-source rejection, recipe scaling, approved Codex REST/MCP parity passed`,
    )
    const a = await create('accounts', 'Cash', { opening_balance: 'USD 120.50' })
    const b = await create('accounts', 'Savings', { opening_balance: 'USD 0' })
    const euro = await create('accounts', 'Euro', { opening_balance: 'EUR 0' })
    await create('credit_cards', 'Bad identifier', { last_four: '1234567812345678' }, 400)
    const data = {
      type: 'Transfer',
      amount: 'USD 20.45',
      date: '2026-01-01',
      account: [a.id],
      destination: [b.id],
      status: 'Posted',
    }
    await create('transactions', 'Currency mismatch', { ...data, destination: [euro.id] }, 400)
    await create('transactions', 'Same account', { ...data, destination: [a.id] }, 400)
    const posted = await create('transactions', 'Deposit', data)
    await api('records/' + posted.id, { title: 'Modified' }, 409, 'PATCH')
    await api('records/' + posted.id, undefined, 409, 'DELETE')
    await api('records/' + a.id, { data: { opening_balance: 'USD 55' } }, 409, 'PATCH')
    const d = (await api('workspace')).objects.find((o) => o.slug === 'transactions')
    const reversed = reverseData(d, posted)
    await create('transactions', 'Unequal', { ...reversed, amount: 'USD 1' }, 400)
    const race = await Promise.all(
      ['First', 'Second'].map((title) =>
        fetch(origin + '/api/v1/records', {
          method: 'POST',
          headers: { origin, cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ kind: 'transactions', title, data: reversed }),
        }),
      ),
    )
    assert.deepEqual(
      race.map((r) => r.status).sort((a, b) => a - b),
      [200, 409],
    )
    await create('transactions', 'Duplicate reversal', reversed, 409)
    const snapshot = await api('workspace')
    const invalid = structuredClone(snapshot)
    invalid.records.find((x) => x.id === posted.id).data.amount = 'JPY 5'
    await api('import/preview', { workspace: invalid, replace: true }, 400)
    snapshot.records.sort((a, b) => Number(!!b.data.reverses) - Number(!!a.data.reverses))
    await api('import', { workspace: snapshot, replace: true })
    await create('transactions', 'Repeated after restore', reversed, 409)
    const inspectPosted = await api('permissions/inspect', {
      subject: 'local',
      record: posted.id,
      kind: 'transactions',
      action: 'records.update',
    })
    assert.equal(inspectPosted.allowed, false)
    const { secret: write } = await api('keys', { scope: 'write', label: 'Draft only' })
    const generated = await api(
      'mcp',
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'run_module',
          arguments: { ...run, version: 2, feature: 'checklist', title: 'MCP trip' },
        },
      },
      200,
      'POST',
      write,
    )
    assert.deepEqual(JSON.parse(generated.result.content[0].text).data.items, list.data.items)
    await api('records', { kind: 'transactions', title: 'Unapproved', data }, 403, 'POST', write)
    await api(
      'records',
      { kind: 'standards', title: 'Unapproved', data: { status: 'Approved' } },
      403,
      'POST',
      write,
    )
    // An owner's write must not elevate a delegated rule. A control rule
    // with the same profile can tag drafts but cannot change governed data.
    for (const [kind, value] of [
      ['standards', 'Approved'],
      ['transactions', 'Posted'],
    ]) {
      const profile = await api('permissions', {
        name: 'Draft ' + kind,
        policy: { objects: [{ kind, allow: ['records.read', 'records.update'] }] },
      })
      for (const action of ['tag', 'set']) {
        await api(
          'rules',
          {
            id: crypto.randomUUID(),
            profile: profile.id,
            label: 'Review ' + kind,
            kind,
            event: 'created',
            action,
            field: action === 'set' ? 'status' : '',
            value: action === 'set' ? value : 'review',
            enabled: true,
            filter: null,
          },
          200,
          'PUT',
        )
      }
      const fields = kind === 'transactions' ? data : { rule: 'Check errors' }
      const draft = await create(kind, 'Review draft', { ...fields, status: 'Draft' })
      assert.equal(draft.data.status, 'Draft')
      assert.deepEqual(draft.tags, ['review'])
      const approved = await create(kind, 'Reviewed', { ...fields, status: value })
      assert.deepEqual(approved.tags, [])
      if (kind === 'transactions') await create(kind, 'Offset', reverseData(d, approved))
    }
    console.log('Delegated rules can tag drafts but cannot approve, post or modify governed records')
    console.log(
      'Balanced transfers, exact reversal, immutable history, currency, payment identifier and credential restrictions passed',
    )
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const context = await browser.newContext({ baseURL: origin })
      await context.addCookies([{ url: origin, name: 'lb', value: cookie.slice(3) }])
      const page = await context.newPage()
      page.setDefaultTimeout(9000)
      const { button } = studioControls(page)
      const workspace = await api('workspace')
      const definitions = workspace.objects.filter((x) => x.enabled)
      assert.equal(definitions.length, 41)
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: width < 600 ? 720 : 900 })
        for (const d of definitions) {
          await page.goto('/#/object/' + d.slug)
          const collection = page.locator('.collection')
          await collection.getByRole('heading', { name: d.label, exact: true }).first().waitFor()
          const add = collection
            .getByRole('button', { name: 'New ' + d.singular.toLowerCase(), exact: true })
            .first()
          await add.click()
          const form = page.locator('.recordForm')
          await form.waitFor()
          const overflow = await form.evaluate((el) =>
            [el, el.closest('[role="dialog"]'), ...el.querySelectorAll('.property,.formFooter')]
              .filter((x) => x && x.scrollWidth > x.clientWidth + 2)
              .map((x) => x.className + ': ' + (x.scrollWidth - x.clientWidth)),
          )
          assert.deepEqual(overflow, [], `${d.slug} at ${width}: ${overflow.join(', ')}`)
          await page.keyboard.press('Escape')
          await form.waitFor({ state: 'hidden' })
          const r = workspace.records.find((x) => x.kind === d.slug && !x.trashed)
          if (r) {
            await page.goto('/#/page/' + r.id)
            const title = page.locator('article.page > h1:not(.sr-only),textarea.pageTitle')
            await title.waitFor()
            assert(
              await title.evaluate(
                (el) => el.scrollHeight <= el.clientHeight + 2 && el.scrollWidth <= el.clientWidth + 2,
              ),
              `clipped ${d.slug} at ${width}`,
            )
          }
        }
        console.log('Checked every built-in collection, creation form and populated title at', width)
      }
      await page.setViewportSize({ width: 1280, height: 720 })
      const inspect = async (name) => {
        const { violations } = await auditPage(page)
        assert.deepEqual(
          violations.map((x) => x.id),
          [],
        )
        await page.screenshot({ path: `test-results/productivity-${name}.png` })
      }
      // Normal self-hosted configuration, with no chat or vision provider.
      assert.equal((await api('status')).vision, '')
      await page.goto('/#/object/food_log')
      await button('New food entry').click()
      const form = page.locator('.recordForm')
      await form.getByText(/choose a photo model/).waitFor()
      assert.equal(await button('Choose photo').count(), 0)
      await form.getByLabel('Title', { exact: true }).fill('Morning oats')
      await button('Add ingredient to Ingredients').click()
      await form.getByLabel('Ingredient', { exact: true }).fill('Oats')
      await form.getByLabel('Amount eaten (g)').fill('50')
      await form.getByLabel('Protein (g)').fill('12')
      await form.getByLabel('Carbs (g)').fill('90')
      await form.getByLabel('Fat (g)').fill('6')
      await button('Save ingredient').click()
      await form
        .getByRole('alert')
        .filter({ hasText: /exceed the weight/ })
        .waitFor()
      assert(await button('Create food entry').isDisabled())
      await form.getByLabel('Carbs (g)').fill('60')
      await button('Save ingredient').click()
      await button('Create food entry').click()
      await page.waitForURL(/#\/page\//)
      const oats = (await api('workspace')).records.find((r) => r.title === 'Morning oats')
      await create('food_log', 'Afternoon snack', {
        date: oats.data.date,
        ingredients: { rows: [{ ingredient: 'Yogurt', grams: 150, protein: 10, carbs: 4, fat: 2 }] },
      })
      await page.goto('/#/object/food_log')
      await page.reload()
      const totals = page.getByRole('region', { name: 'Daily macros' })
      await totals.locator('.macroTotals').getByText('≈ 282 kcal').waitFor()
      await button('Filter & sort').click()
      await button('Filter').click()
      await page.getByLabel('Filter value').fill('Morning')
      await totals.locator('.macroTotals').getByText('≈ 171 kcal').waitFor()
      await totals.getByText('1 entry in this view').click()
      assert.equal(await totals.locator('.macroEntry').count(), 1)
      await totals.locator('.macroEntry').getByText('Morning oats').waitFor()
      await inspect('nutrition-filter')
      console.log('Manual food logging without AI, label validation and filtered daily totals passed')
      await page.goto('/#/page/' + recipe.id)
      await button('Start cooking').click()
      await button('Next').click()
      await button('Start 20 min timer').click()
      await inspect('cooking')
      await button('Finish').click()
      await page.getByText('Scale ingredients & shop').click()
      await page.getByLabel('Servings', { exact: true }).first().fill('3')
      await page.getByText('1 1/8 cups flour').waitFor()
      await button('Create shopping list').click()
      await page.getByRole('checkbox', { name: '1 1/8 cups flour' }).check()
      await page.getByText('1 of 1 complete').waitFor()
      await page.goto('/#/page/' + trip.id)
      await page.getByText(/7h 0m/).waitFor()
      await inspect('travel')
      await page.goto('/#/page/' + a.id)
      await page.getByText('USD 120.50', { exact: true }).first().waitFor()
      await inspect('balance')
      console.log('Cooking timer, interactive shopping, cross-zone itinerary and balance screens passed')
      await page.goto('/#/page/' + habit.id)
      await button('Check in today').click()
      await button('Checked in today').waitFor()
      await page.getByText('1 of 5 in the last 7 days').waitFor()
      await page.goto('/#/home')
      await button('Customize home').click()
      for (const name of ['Timeline', 'Renewals', 'Checklists'])
        await page.getByRole('checkbox', { name, exact: true }).check()
      await button('Save home').click()
      await page.getByRole('heading', { name: 'Open checklists' }).waitFor()
      await button('Next week').click()
      await inspect('dashboard')
      await context.setOffline(true)
      await page
        .getByRole('button', { name: /Quick capture/ })
        .first()
        .click()
      const type = page.getByRole('combobox', { name: 'Object type', exact: true })
      await type.click()
      await page.getByRole('option', { name: 'Account', exact: true }).click()
      assert.equal(await button('Save on device').count(), 0)
      await type.click()
      await page.getByRole('option', { name: 'Note', exact: true }).click()
      await page.getByLabel('Title', { exact: true }).fill('Offline test')
      await button('Save on device').click()
      await page.getByText(/Saved on this device/).waitFor()
      assert(!(await api('workspace')).records.some((x) => x.title === 'Offline test'))
      await context.setOffline(false)
      await page.goto('/#/inbox')
      await page.reload()
      await button('Send to inbox').click()
      await button('Send to inbox').waitFor({ state: 'hidden' })
      assert.equal(
        (await api('workspace')).records.filter(
          (x) => x.title === 'Offline test' && x.tags.includes('inbox'),
        ).length,
        1,
      )
      console.log('Habit progress, dashboard timeline and explicit offline capture delivery passed')
      await trainingUI(page, api)
    } finally {
      await browser.close()
    }
  },
  sandbox ? { LIFEBASE_SANDBOX: sandbox } : {},
)
