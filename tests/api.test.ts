import { beforeAll, afterAll, expect, it, describe, vi } from 'vitest'
import { z } from 'zod'
import { definition, record, workspace, hit, day } from '../packages/contracts'
import { property, object, copyModule } from '../packages/module-sdk'
import { routine } from '../packages/module-sdk/training'
import { rowsOf } from '../packages/contracts/training'
import { codeNames, toolNames } from '../packages/operations/registry'
import { scopes } from '../packages/permissions/scopes'

// Use an isolated database; never clear the operator's live workspace.
const url = process.env['TEST_DATABASE_URL']
describe.runIf(url)('Lifebase API with pgvector', () => {
  let app: typeof import('../apps/api/app').default
  const sample = crypto.randomUUID().slice(0, 8)
  const kind = 'books_' + sample
  const headers = { host: 'localhost', 'content-type': 'application/json' }
  async function call(path: string, input?: unknown, method = input ? 'POST' : 'GET', token?: string) {
    return app.request('http://localhost/api/v1/' + path, {
      method,
      headers: { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: input ? JSON.stringify(input) : null,
    })
  }
  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_integration'))
      throw Error('Use a dedicated *_integration database')
    process.env['DATABASE_URL'] = url
    process.env['LIFEBASE_SAMPLE'] = 'false'
    // Browser credentials and optional production providers must not affect the in-process fixture.
    delete process.env['LIFEBASE_PASSWORD']
    vi.stubEnv('LIFEBASE_PASSWORD_LOGIN', 'true')
    delete process.env['LIFEBASE_CHAT_URL']
    delete process.env['LIFEBASE_EMBED_URL']
    for (const key of [
      'LIFEBASE_CHAT_PROVIDER',
      'LIFEBASE_EMBED_PROVIDER',
      'LIFEBASE_EMBED_DIMENSIONS',
      'LIFEBASE_EMBED_KEY',
      'LIFEBASE_CHAT_KEY',
      'LIFEBASE_VISION_PROVIDER',
      'LIFEBASE_VISION_URL',
      'LIFEBASE_VISION_MODEL',
      'LIFEBASE_VISION_KEY',
      'OPENROUTER_API_KEY',
      'OPENAI_API_KEY',
    ])
      delete process.env[key]
    delete process.env['LIFEBASE_WEBHOOK_URL']
    process.env['LIFEBASE_STORAGE'] = 'local'
    process.env['LIFEBASE_FILES_DIR'] = 'test-results/integration-files'
    const { migrate, db, aiSettings } = await import('../packages/db')
    await migrate()
    await db.delete(aiSettings)
    app = (await import('../apps/api/app')).default
  })
  afterAll(async () => {
    await (await import('../packages/db')).db.$client.end()
  })
  it('executes independent recipes against mapped properties while the originals are disabled', async () => {
    const originals = (await import('../packages/core/seed')).initial(false).objects
    const fields = Object.fromEntries(
      originals.map((d) => [
        d.slug,
        Object.fromEntries(d.fields.map((f) => [f.key, 'custom_' + f.key])),
      ]),
    )
    const prefix = 'custom_' + sample
    const name = (s: string) => prefix + '_' + s
    const manifest = copyModule('Workshop', prefix, originals, {}, fields)
    const installed = await call('modules', manifest)
    expect(installed.status, await installed.text()).toBe(200)
    const toggle = async (enabled: boolean) => {
      for (const id of new Set(originals.flatMap((o) => (o.module ? [o.module.id] : []))))
        expect((await call(`modules/${id}`, { enabled }, 'PATCH')).status).toBe(200)
      for (const o of originals.filter((d) => !d.module))
        expect((await call('objects', { ...o, enabled })).status).toBe(200)
    }
    const make = async (kind: string, data: unknown) =>
      record.parse(await (await call('records', { kind: name(kind), title: kind, data })).json())
    try {
      await toggle(false)
      const isolated = workspace.parse(await (await call('workspace')).json())
      expect(
        isolated.objects
          .filter((o) => o.enabled)
          .map((o) => o.slug)
          .sort(),
      ).toEqual(originals.map((o) => name(o.slug)).sort())
      for (const d of originals) {
        const created = await make(d.slug, {})
        expect(created.kind).toBe(name(d.slug))
        expect(
          (await call(`records/${created.id}`, { version: 1, title: 'Independent ' + d.label }, 'PATCH'))
            .status,
        ).toBe(200)
      }
      const plan = rowsOf(routine('Bench press|Plank'))
      const workout = await make('workouts', { custom_plan: plan })
      const program = await make('training_programs', {
        custom_days: {
          rows: [{ id: crypto.randomUUID(), name: workout.title, workout: workout.id, week: 2, day: 2 }],
        },
      })
      const runProgram = {
        action: 'program',
        source: program.id,
        date: '2027-03-07',
        version: 1,
        title: 'Strength',
        request: crypto.randomUUID(),
      }
      const enroll = async () => record.parse(await (await call('modules/run', runProgram)).json())
      const enrollment = await enroll()
      expect(enrollment.kind).toBe(name('program_enrollments'))
      expect((await enroll()).id).toBe(enrollment.id)
      const sessions = workspace
        .parse(await (await call('workspace')).json())
        .records.filter((r) => r.parent === enrollment.id)
      expect(sessions).toHaveLength(1)
      const scheduled = sessions[0]
      if (!scheduled) throw Error('Missing schedule')
      expect(scheduled.data).toMatchObject({ custom_date: '2027-03-15', custom_plan: plan })
      const start = () =>
        call('modules/run', {
          action: 'training_date',
          source: scheduled.id,
          version: 1,
          date: '2027-03-15',
          title: 'Day two',
          request: crypto.randomUUID(),
        })
      const begin = async () => record.parse(await (await start()).json())
      const enrollmentStatus = (version: number, custom_status: string) =>
        call(
          `records/${enrollment.id}`,
          { version, data: { ...enrollment.data, custom_status } },
          'PATCH',
        )
      expect((await enrollmentStatus(1, 'Paused')).status).toBe(200)
      expect((await start()).status).toBe(409)
      expect((await enrollmentStatus(2, 'Active')).status).toBe(200)
      const limited = await issue({
        interfaces: ['rest'],
        policy: {
          objects: [
            { kind: workout.kind, allow: ['schema.read', 'records.read'], readFields: ['$title'] },
            { kind: name('workout_log'), allow: ['schema.read', 'records.read', 'records.create'] },
          ],
        },
      })
      expect(
        (
          await call(
            'modules/run',
            { ...runProgram, action: 'workout', source: workout.id, request: crypto.randomUUID() },
            'POST',
            limited,
          )
        ).status,
      ).toBe(403)
      const [left, right] = await Promise.all([begin(), begin()])
      expect(left.id).toBe(right.id)
      expect(left.kind).toBe(name('workout_log'))
      expect(
        (
          await call(
            `records/${left.id}`,
            {
              version: left.version,
              data: {
                ...left.data,
                custom_status: 'Completed',
                custom_started: '2027-03-15T12:00:00Z',
                custom_finished: '2027-03-15T12:15:00Z',
              },
            },
            'PATCH',
          )
        ).status,
      ).toBe(400)
      expect(left.data).toMatchObject({
        custom_plan: plan,
        custom_sets: plan,
        custom_scheduled: [scheduled.id],
        custom_status: 'Ready',
      })
      expect(
        (
          await call(
            `records/${workout.id}`,
            { version: 1, data: { custom_plan: rowsOf(routine('Push-up')) } },
            'PATCH',
          )
        ).status,
      ).toBe(200)
      expect((await begin()).data['custom_plan']).toEqual(plan)
      const item = await call('inventory/items', {
        kind: name('inventory'),
        items: [{ title: 'Drill', barcode: 'TAG' }],
      })
      expect(await item.json()).toMatchObject({
        records: [{ kind: name('inventory'), data: { custom_barcode: 'TAG' } }],
      })
      const recipe = await make('recipes', {
        custom_servings: 2,
        custom_ingredients: { rows: [{ ingredient: 'Paint', quantity: '3' }] },
      })
      const list = await call('modules/run', {
        action: 'shopping',
        source: recipe.id,
        version: 1,
        title: 'Supplies',
        servings: 1,
      })
      expect(await list.json()).toMatchObject({
        kind: name('shopping_lists'),
        data: { custom_items: { rows: [{ item: '1 1/2 Paint' }] } },
      })
      const template = await make('checklist_templates', {
        custom_items: { rows: [{ item: 'Inspect', done: true }] },
      })
      expect(
        await (
          await call('modules/run', {
            action: 'checklist',
            source: template.id,
            version: 1,
            title: 'Run',
          })
        ).json(),
      ).toMatchObject({
        kind: name('checklists'),
        data: { custom_template: [template.id], custom_items: { rows: [{ done: false }] } },
      })
      const daily = async () =>
        record.parse(await (await call('daily', { date: day(), kind: name('journal') })).json())
      const [first, second] = await Promise.all([daily(), daily()])
      expect(first).toEqual(second)
      expect(first.data).toEqual({ custom_date: day() })
      expect(
        (await call('records', { kind: first.kind, title: 'Duplicate', data: first.data })).status,
      ).toBe(409)
      const task = await make('tasks', {
        custom_status: 'To do',
        custom_due: '2028-01-31',
        custom_repeat: 'Monthly',
      })
      expect(
        (await call('records/' + task.id, { data: { ...task.data, custom_status: 'Done' } }, 'PATCH'))
          .status,
      ).toBe(200)
      const rows = workspace.parse(await (await call('workspace')).json()).records
      expect(
        rows
          .filter((r) => r.kind === task.kind && r.id !== task.id && r.title === task.title)
          .map((r) => r.data),
      ).toMatchObject([{ custom_due: '2028-02-29', custom_status: 'To do' }])
      const rule = {
        id: crypto.randomUUID(),
        kind: name('vehicles'),
        destination: task.kind,
        event: 'created',
        action: 'task',
        value: 'Service {{title}}',
        filter: null,
        field: '',
        enabled: true,
        label: 'Maintenance',
      }
      expect((await call('rules', rule, 'PUT')).status).toBe(200)
      try {
        const vehicle = await make('vehicles', { custom_year: 2026 })
        const result = workspace.parse(await (await call('workspace')).json())
        expect(result.records.filter((r) => r.links.some((l) => l.to === vehicle.id))).toMatchObject([
          {
            kind: task.kind,
            title: 'Service vehicles',
            data: { custom_status: 'To do', custom_due: day() },
          },
        ])
      } finally {
        await call('rules/' + rule.id, undefined, 'DELETE')
      }
      const feed = {
        kind: name('people'),
        format: 'vcf',
        text: `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:${sample}\r\nFN:Remapped\r\nEMAIL:mapped@example.org\r\nEND:VCARD\r\n`,
      }
      expect(await (await call('import/feed', feed)).json()).toEqual({ count: 1 })
      expect(await (await call('import/feed', feed)).json()).toEqual({ count: 0 })
      expect(
        workspace
          .parse(await (await call('workspace')).json())
          .records.find((r) => r.title === 'Remapped'),
      ).toMatchObject({ kind: feed.kind, data: { custom_email: 'mapped@example.org' } })
      const account = await make('accounts', { custom_opening_balance: 'USD 5.00' })
      const tx = await make('transactions', {
        custom_type: 'Income',
        custom_amount: 'USD 2.00',
        custom_account: [account.id],
        custom_status: 'Posted',
        custom_date: day(),
      })
      expect((await call('records/' + tx.id, { title: 'Changed' }, 'PATCH')).status).toBe(409)
      const reversal = { ...tx.data, custom_type: 'Expense', custom_reverses: [tx.id] }
      await make('transactions', reversal)
      expect((await call('records', { title: 'Again', kind: tx.kind, data: reversal })).status).toBe(409)
      expect(
        (await call('records/' + account.id, { data: { custom_opening_balance: 'USD 1.00' } }, 'PATCH'))
          .status,
      ).toBe(409)
      const ledger = isolated.objects.find((d) => d.slug === tx.kind)
      expect((await call('objects', { ...ledger, recipe: { version: 1, features: [] } })).status).toBe(
        403,
      )
      const standard = await make('standards', {
        custom_status: 'Approved',
        custom_rule: 'Keep history',
      })
      expect(await (await call('codex/resolve', { kind: standard.kind })).json()).toMatchObject({
        rules: [{ id: standard.id, rule: 'Keep history' }],
      })
    } finally {
      await toggle(true)
      await call('modules/' + prefix, { enabled: false }, 'PATCH')
    }
  })
  it('generates OpenAPI for the schema and record lifecycle', async () => {
    expect(await (await call('openapi.json')).json()).toHaveProperty('paths./api/v1/records/{id}.patch')
  })
  it('reprojects existing dates atomically and rejects duplicate restore previews and untrashing', async () => {
    const slug = 'log_' + sample
    const base = object(slug, 'Log', 'Book', '#556677', [
      property('Start', 'date'),
      property('End', 'date'),
      property('Clash', 'date'),
    ])
    const mapped = (date: string) => ({
      ...base,
      slug,
      recipe: { version: 1, features: [{ type: 'daily', id: 'log', version: 1, fields: { date } }] },
    })
    expect((await call('objects', mapped('start'))).status).toBe(200)
    const a = '2027-10-01',
      b = '2027-10-02'
    const add = async (start: string, end: string) =>
      record.parse(
        await (
          await call('records', { kind: slug, title: start, data: { start, end, clash: a } })
        ).json(),
      )
    const one = await add(a, b),
      two = await add(b, a)
    expect((await call('objects', mapped('end'))).status).toBe(200)
    expect((await call('objects', mapped('clash'))).status).toBe(409)
    const onDay = async () => record.parse(await (await call('daily', { kind: slug, date: a })).json())
    expect((await onDay()).id).toBe(two.id)
    const copy = record.parse(await (await call('records/' + two.id + '/duplicate', {})).json())
    expect(copy.data).toEqual({ start: b, clash: a })
    expect((await call('records/' + two.id, { trashed: true }, 'PATCH')).status).toBe(200)
    const replacement = await onDay()
    expect(replacement.id).not.toBe(two.id)
    expect((await call('records/' + two.id, { trashed: false }, 'PATCH')).status).toBe(409)
    const snapshot = workspace.parse(await (await call('workspace')).json())
    const duplicate = { ...one, id: crypto.randomUUID(), data: replacement.data }
    const preview = await call('import/preview', {
      workspace: { ...snapshot, records: [replacement, duplicate] },
      replace: true,
    })
    expect(preview.status).toBe(409)
    expect(await preview.text()).toContain('Duplicate daily record')
    expect((await onDay()).id).toBe(replacement.id)
  })
  it('preserves a personal accent in monochrome and rejects invalid colors atomically', async () => {
    const read = async () => workspace.parse(await (await call('workspace')).json()).prefs
    const original = await read()
    const prefs = { ...original, theme: 'System', accent: 'Mono', accentColor: '#db8e52' }
    expect((await call('settings', { prefs }, 'PATCH')).status).toBe(200)
    expect(await read()).toEqual(prefs)
    const invalid = { ...prefs, theme: 'Light', accentColor: 'red' }
    expect((await call('settings', { prefs: invalid }, 'PATCH')).status).toBe(400)
    expect(await read()).toEqual(prefs)
    expect((await call('settings', { prefs: original }, 'PATCH')).status).toBe(200)
    expect(await read()).toEqual(original)
  })
  const issue = async (permissions: unknown) => {
    const res = await call('keys', { scope: 'custom', label: 'Policy ' + sample, permissions })
    expect(res.status).toBe(200)
    return z.object({ secret: z.string() }).parse(await res.json()).secret
  }
  async function mcp(token: string, params?: { name: string; arguments: unknown }) {
    const response = await app.request('http://localhost/api/v1/mcp', {
      method: 'POST',
      headers: {
        ...headers,
        accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: params ? 'tools/call' : 'tools/list',
        params: params ?? {},
      }),
    })
    expect(response.status).toBe(200)
    return z.object({ result: z.unknown() }).parse(await response.json()).result
  }
  const summary = z.object({
    name: z.string(),
    title: z.string().trim().min(1),
    description: z.string().trim().min(1),
    annotations: z.object({
      readOnlyHint: z.boolean(),
      destructiveHint: z.boolean(),
      idempotentHint: z.boolean(),
      openWorldHint: z.literal(false),
    }),
  })
  const schemes = z
    .array(z.object({ type: z.literal('oauth2'), scopes: z.array(z.enum(scopes)).min(1) }))
    .length(1)
  const status = z.string().trim().min(1).max(64)
  const descriptor = summary.extend({
    inputSchema: z.object({
      type: z.literal('object'),
      properties: z.record(z.string(), z.object({ description: z.string().trim().min(1) })),
    }),
    securitySchemes: schemes,
    _meta: z.object({
      securitySchemes: schemes,
      'openai/toolInvocation/invoking': status,
      'openai/toolInvocation/invoked': status,
    }),
  })
  async function listTools(token: string) {
    const { tools } = z.object({ tools: z.array(descriptor) }).parse(await mcp(token))
    for (const tool of tools) expect(tool._meta.securitySchemes).toEqual(tool.securitySchemes)
    return tools
  }
  async function callTool(token: string, name: string, args: unknown) {
    return z
      .object({
        isError: z.boolean().optional(),
        content: z.array(z.object({ text: z.string() })),
      })
      .parse(await mcp(token, { name, arguments: args }))
  }
  it('archives through standard MCP without giving the app general update access', async () => {
    const token = await issue({
      policy: { objects: [{ kind: 'notes', allow: ['records.read', 'records.archive'] }] },
      interfaces: ['mcp'],
    })
    expect((await listTools(token)).map((t) => t.name).sort()).toEqual([
      'archive_record',
      'get_record',
      'query_records',
    ])
    const { id } = z
      .object({ id: z.uuid() })
      .parse(await (await call('records', { kind: 'notes', title: 'Archive only' })).json())
    expect((await callTool(token, 'archive_record', { id })).isError).toBeFalsy()
    expect(await (await call('records/' + id)).json()).toMatchObject({
      title: 'Archive only',
      trashed: true,
    })
  })
  it('publishes complete connector metadata and distinguishes reads, additions and replacements', async () => {
    const { secret } = z
      .object({ secret: z.string() })
      .parse(await (await call('keys', { label: 'Schema ' + sample, scope: 'schema' })).json())
    const tools = await listTools(secret)
    expect(tools.map((t) => t.name).sort()).toEqual(Object.values(toolNames).sort())
    expect(
      tools
        .filter((t) => !t.annotations.readOnlyHint)
        .map((t) => t.name)
        .sort(),
    ).toEqual(['archive_record', 'create_record', 'define_object', 'run_module', 'update_record'])
    expect(
      tools
        .filter((t) => t.annotations.destructiveHint)
        .map((t) => t.name)
        .sort(),
    ).toEqual(['archive_record', 'define_object', 'update_record'])
    for (const tool of tools) expect(tool.annotations.idempotentHint).toBe(tool.annotations.readOnlyHint)
    expect(tools.find((t) => t.name === 'run_module')?.securitySchemes[0]?.scopes).toEqual([
      'records:read',
      'objects:read',
      'records:create',
    ])
  })
  it.runIf(process.env['LIFEBASE_SANDBOX'])(
    'derives execute risk from the permitted methods and describes every Code Mode method',
    async () => {
      const code = (allow: string[], global: string[] = []) =>
        issue({
          interfaces: ['code'],
          policy: {
            global: ['mcp.code', ...global],
            objects: ['notes', 'standards', 'checklist_templates', 'checklists'].map((kind) => ({
              kind,
              allow: ['schema.read', 'records.read', ...allow],
            })),
          },
        })
      const check = async (token: string, readOnlyHint: boolean, destructiveHint: boolean) => {
        const tools = await listTools(token)
        expect(tools.map((t) => t.name).sort()).toEqual(['execute', 'search'])
        for (const tool of tools) expect(tool.securitySchemes[0]?.scopes).toEqual(['mcp:code'])
        expect(tools.find((t) => t.name === 'search')?.annotations).toMatchObject({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
        })
        expect(tools.find((t) => t.name === 'execute')?.annotations).toMatchObject({
          readOnlyHint,
          destructiveHint,
          idempotentHint: readOnlyHint,
        })
      }
      await check(await code([]), true, false)
      await check(await code(['records.create']), false, false)
      const full = await code(
        [
          'records.create',
          'records.update',
          'records.archive',
          'records.restore',
          'search.read',
          'views.read',
          'views.create',
          'views.delete',
          'schema.fields.create',
        ],
        ['dashboards.manage'],
      )
      await check(full, false, true)
      const found = await callTool(full, 'search', {})
      const methods = z
        .array(summary.extend({ changes: z.boolean() }))
        .parse(JSON.parse(found.content[0]?.text ?? 'null'))
      expect(methods.map((m) => m.name).sort()).toEqual(Object.values(codeNames).sort())
      for (const m of methods) expect(m.changes).toBe(!m.annotations.readOnlyHint)
      expect(
        methods
          .filter((m) => m.annotations.destructiveHint)
          .map((m) => m.name)
          .sort(),
      ).toEqual([
        'dashboard.save',
        'objects.define',
        'records.archive',
        'records.update',
        'views.delete',
        'views.save',
      ])
      const exact = await callTool(full, 'search', { name: 'records.update' })
      expect(JSON.parse(exact.content[0]?.text ?? 'null')).toMatchObject([
        {
          changes: true,
          input: {
            properties: {
              changes: { properties: { version: { description: expect.stringMatching(/stale/) } } },
            },
          },
        },
      ])
    },
  )
  it('bounds grants, preserves hidden fields, enforces live reductions and rejects stale blueprints', async () => {
    const title = 'visible-' + sample
    const body = 'hidden-' + sample
    const folderPath = 'Private/' + sample
    const note = record.parse(
      await (await call('records', { kind: 'notes', title, body, folderPath })).json(),
    )
    const grant = {
      objects: [
        {
          kind: 'notes',
          allow: ['records.read', 'records.update', 'search.read'],
          readFields: ['$title'],
          writeFields: ['$title'],
        },
      ],
    }
    const profile = z
      .object({ id: z.uuid(), version: z.number() })
      .parse(await (await call('permissions', { name: sample, policy: grant })).json())
    const token = await issue({ profile: profile.id })
    const url = 'records/' + note.id
    const read = async () => call(url, undefined, 'GET', token)
    expect(await (await read()).json()).toMatchObject({ title, body: '' })
    expect(await (await read()).json()).not.toHaveProperty('folderPath')
    expect(await (await call('search', { q: body, semantic: false }, 'POST', token)).json()).toEqual([])
    expect((await call(url, { body: 'no' }, 'PATCH', token)).status).toBe(403)
    expect((await call(url, { title: 'updated-' + sample }, 'PATCH', token)).status).toBe(200)
    expect(await (await call(url)).json()).toMatchObject({
      title: 'updated-' + sample,
      body,
      folderPath,
    })
    expect((await call(url, undefined, 'DELETE', token)).status).toBe(403)
    expect((await call('export/archive', undefined, 'GET', token)).status).toBe(403)
    const exporter = await issue({ policy: { ...grant, global: ['records.export'] } })
    const zip = await call('export/archive', undefined, 'GET', exporter)
    expect(zip.status).toBe(200)
    const { unzipSync, strFromU8 } = await import('fflate')
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    const manifest = files['.lifebase/workspace.json']
    if (!manifest) throw Error('Missing archive manifest')
    const exported = workspace.parse(JSON.parse(strFromU8(manifest)))
    expect(exported.records.every((r) => r.kind === 'notes' && !r.body)).toBe(true)
    expect(exported.records.some((r) => r.id === note.id)).toBe(true)
    expect(Object.values(files).some((file) => Buffer.from(file).includes(body))).toBe(false)
    expect((await call('records', { kind: 'notes', title }, 'POST', token)).status).toBe(403)
    const expanded = {
      objects: [{ kind: 'notes', allow: ['records.read', 'records.update', 'records.create'] }],
    }
    expect((await call('permissions', { ...profile, name: sample, policy: expanded })).status).toBe(200)
    expect((await call('records', { kind: 'notes', title }, 'POST', token)).status).toBe(403)
    expect(
      (await call('permissions', { ...profile, version: 2, name: sample, policy: { objects: [] } }))
        .status,
    ).toBe(200)
    expect((await read()).status).toBe(403)
    const inbox = await issue({ policy: { objects: [{ kind: 'notes', allow: ['records.create'] }] } })
    const insert = await call('records', { kind: 'notes', title }, 'POST', inbox)
    expect(await insert.json()).toMatchObject({ title: 'Restricted' })
    const designer = await issue({
      policy: { objects: [{ kind: 'notes', allow: ['schema.read', 'schema.fields.create'] }] },
    })
    const [d] = z
      .array(definition)
      .parse(await (await call('objects', undefined, 'GET', designer)).json())
    expect(d?.slug).toBe('notes')
    expect((await call(url, undefined, 'GET', designer)).status).toBe(403)
    const next = {
      ...d,
      fields: [...(d?.fields ?? []), { key: 'custom_' + sample, type: 'text', label: 'Extra' }],
    }
    const staged = await call('changes', { name: 'Test', objects: [next] }, 'POST', designer)
    const proposal = z.object({ id: z.uuid() }).parse(await staged.json())
    expect((await call('objects', next, 'POST', designer)).status).toBe(200)
    expect((await call('changes/' + proposal.id, { accept: true })).status).toBe(409)
    expect((await call('changes/' + proposal.id, { accept: false })).status).toBe(200)
    expect((await call('objects', d)).status).toBe(200)
  })
  it('excludes future types until granted and does not reuse deleted property identities', async () => {
    const slug = 'future_' + sample
    const d = definition.parse({
      slug,
      label: 'Future',
      singular: 'Future',
      icon: 'Box',
      color: '#17684e',
      fields: [{ key: 'code', type: 'text', label: 'Code' }],
    })
    const view = {
      id: crypto.randomUUID(),
      label: 'Review',
      kind: slug,
      layout: 'Table',
      filters: [],
      sort: '',
      desc: false,
      group: '',
    }
    const request = { name: 'Install with view', objects: [d], views: [view] }
    const policy = { objects: [], global: ['schema.objects.create'] }
    const closed = await issue({ policy })
    const open = await issue({
      policy: { ...policy, future: ['views.read', 'views.create', 'schema.read'] },
    })
    expect((await call('changes', request, 'POST', closed)).status).toBe(403)
    const staged = z
      .object({ id: z.uuid() })
      .parse(await (await call('changes', request, 'POST', open)).json())
    expect((await call('changes/' + staged.id, { accept: true })).status).toBe(200)
    expect((await call('objects', undefined, 'GET', closed)).status).toBe(403)
    expect(await (await call('views', undefined, 'GET', open)).json()).toMatchObject([{ id: view.id }])
    const reader = await issue({
      policy: { objects: [{ kind: slug, allow: ['records.read'], readFields: ['code'] }] },
    })
    expect((await call('objects', { ...d, fields: [] })).status).toBe(200)
    expect((await call('objects', d)).status).toBe(200)
    const r = record.parse(
      await (
        await call('records', { kind: slug, title: 'Field test', data: { code: 'private' } })
      ).json(),
    )
    const projected = record.parse(
      await (await call('records/' + r.id, undefined, 'GET', reader)).json(),
    )
    expect(projected.title).toBe('Restricted')
    expect(projected.data).toEqual({})
  })
  it.runIf(process.env['LIFEBASE_SANDBOX'])(
    'rolls back in-flight calls on cancellation or live suspension',
    async () => {
      const { scoped, principal, db } = await import('../packages/db')
      const { authorize } = await import('../packages/permissions/policy')
      const { execute } = await import('../packages/operations/executor')
      const { save } = await import('../packages/core/service')
      for (const interrupt of ['abort', 'suspend']) {
        const secret = await issue({
          policy: {
            global: ['mcp.code'],
            objects: [{ kind: 'notes', allow: ['records.create', 'records.read'] }],
          },
          interfaces: ['code'],
        })
        const { createHash } = await import('node:crypto')
        const hash = createHash('sha256').update(secret).digest('hex')
        const [key] = await db.$client`select id,restrictions from api_keys where hash=${hash}`
        const id = z.uuid().parse(key?.['id'])
        const user = await authorize({
          ...principal(),
          credential: id,
          restrictions: key?.['restrictions'],
          tokenDigest: hash,
        })
        const control = new AbortController()
        const title = interrupt + sample
        let wrote = false
        await expect(
          scoped(user, () =>
            execute(
              'async()=>lifebase.records.create({})',
              ['records.create'],
              async () => {
                await save({ kind: 'notes', title }, 'Code Mode')
                wrote = true
                if (interrupt === 'abort') control.abort()
                else await db.$client`update api_keys set suspended=true where id=${id}`
                return true
              },
              control.signal,
            ),
          ),
        ).rejects.toThrow(/cancelled|revoked/)
        expect(wrote).toBe(true)
        expect(await db.$client`select id from records where value->>'title'=${title}`).toHaveLength(0)
      }
    },
  )
  it.runIf(process.env['LIFEBASE_SANDBOX'])(
    'executes authorized Code Mode calls, rolls back failures and hides host globals',
    async () => {
      const permissions = {
        policy: {
          global: ['mcp.code'],
          objects: [{ kind: 'notes', allow: ['records.create', 'records.read', 'schema.read'] }],
        },
        interfaces: ['code'],
      }
      const secret = await issue(permissions)
      const tool = (name: string, args: unknown) => callTool(secret, name, args)
      const search = await tool('search', { query: 'records' })
      expect(search.content[0]?.text).toContain('records.create')
      expect(search.content[0]?.text).not.toContain('records.update')
      const program = `async()=>{const r=await lifebase.records.create({record:{kind:'notes',title:'Code ${sample}',folderPath:'Code/Notes'}});return [r.title,r.folderPath,typeof process,typeof fetch]}`
      const result = await tool('execute', { code: program })
      expect(result.content[0]?.text).toEqual(
        JSON.stringify(['Code ' + sample, 'Code/Notes', 'undefined', 'undefined']),
      )
      const failed = await tool('execute', { code: program.replace('return [', 'throw [') })
      expect(failed.isError).toBe(true)
      const w = workspace.parse(await (await call('workspace')).json())
      expect(w.records.filter((r) => r.title === 'Code ' + sample)).toHaveLength(1)
      expect(
        (
          await tool('execute', {
            code: `async()=>lifebase.records.create({record:{kind:'tasks',title:'no'}})`,
          })
        ).isError,
      ).toBe(true)
      expect((await tool('execute', { code: `async()=>'x'.repeat(300000)` })).isError).toBe(true)
      expect(
        (
          await tool('execute', {
            code: `async()=>{for(let i=0;i<51;i++)await lifebase.objects.list()}`,
          })
        ).isError,
      ).toBe(true)
      expect(
        (
          await tool('execute', {
            code: `async()=>await lifebase.objects.list().then(x=>x.map(d=>d.slug))`,
          })
        ).content[0]?.text,
      ).toBe('["notes"]')
    },
  )
  it('applies validated migration batches atomically and records definition history', async () => {
    const slug = 'migrate_' + sample
    const before = definition.parse({
      slug,
      label: 'Migration test',
      singular: 'Value',
      icon: 'Box',
      color: '#114477',
      fields: [{ key: 'value', type: 'text', label: 'Value' }],
    })
    expect((await call('objects', before)).status).toBe(200)
    const r = record.parse(
      await (await call('records', { kind: slug, title: 'Migration', data: { value: '1' } })).json(),
    )
    const after = { ...before, fields: [{ ...before.fields[0], type: 'number' }] }
    const request = {
      name: 'Change to numeric',
      objects: [after],
      migrations: [{ id: r.id, version: r.version, data: { value: 1 } }],
    }
    const proposal = z.object({ id: z.uuid() }).parse(await (await call('changes', request)).json())
    const review = () => call('changes/' + proposal.id, { accept: true })
    expect((await review()).status).toBe(200)
    expect((await review()).status).toBe(409)
    expect(await (await call('records/' + r.id)).json()).toMatchObject({
      data: { value: 1 },
      version: r.version + 1,
    })
    expect(await (await call('objects/' + slug + '/versions')).json()).toHaveLength(2)
    expect((await call('changes', request)).status).toBe(409)
  })
  it('runs a constrained agent and a separately revocable service identity', async () => {
    const grant = {
      global: ['ai.ask'],
      objects: [
        {
          kind: 'notes',
          allow: ['records.read', 'records.create', 'search.read'],
          readFields: ['$title'],
        },
      ],
    }
    const { id } = z
      .object({ id: z.uuid() })
      .parse(await (await call('permissions', { name: 'Agent ' + sample, policy: grant })).json())
    const agent = z
      .object({ id: z.uuid() })
      .parse(
        await (
          await call(
            'agents',
            { name: 'Planner', profile: id, instructions: 'Summarize this note' },
            'PUT',
          )
        ).json(),
      )
    const page = record.parse(
      await (
        await call('records', { kind: 'notes', title: 'Agent ' + sample, body: 'hidden agent text' })
      ).json(),
    )
    const run = await call('agents/' + agent.id, { context: page.id, prompt: 'Extract tasks' })
    expect(run.status).toBe(200)
    expect(await run.text()).not.toContain('hidden agent text')
    expect(await (await call('agents/' + agent.id + '/history')).json()).toHaveLength(1)
    const service = z
      .object({ principal: z.string(), secret: z.string() })
      .parse(
        await (await call('permissions/services', { name: 'Service ' + sample, profile: id })).json(),
      )
    expect((await call('records/' + page.id, undefined, 'GET', service.secret)).status).toBe(404)
    const created = await call('records', { kind: 'notes', title: sample }, 'POST', service.secret)
    expect(created.status).toBe(200)
    const item = record.parse(await created.json())
    expect((await call('records/' + item.id)).status).toBe(404)
    expect(
      (await call('permissions/services', { principal: service.principal, suspended: true }, 'PUT'))
        .status,
    ).toBe(200)
    expect((await call('records/' + item.id, undefined, 'GET', service.secret)).status).toBe(401)
    expect((await call('agents/' + agent.id, undefined, 'DELETE')).status).toBe(200)
    const { db } = await import('../packages/db')
    await db.$client`delete from records where id=${item.id}`
    await db.$client`delete from api_keys where owner_id=${service.principal}`
    await db.$client`delete from members where principal=${service.principal}`
    await db.$client`delete from principals where id=${service.principal}`
  })
  it('uses stored agent proposals once, rechecking live grants before applying', async () => {
    const name = 'Task agent ' + sample
    const policy = { global: ['ai.ask'], objects: [{ kind: 'tasks', allow: ['records.create'] }] }
    const { id: profile } = z
      .object({ id: z.uuid() })
      .parse(await (await call('permissions', { name, policy })).json())
    const { id } = z
      .object({ id: z.uuid() })
      .parse(
        await (await call('agents', { name, profile, instructions: 'Extract tasks' }, 'PUT')).json(),
      )
    const path = 'agents/' + id
    const propose = async () =>
      z.object({ runId: z.uuid() }).parse(await (await call(path, { prompt: 'Todo: ' + name })).json())
    const first = { ...(await propose()), section: 'suggestions', index: 0 }
    expect((await call(path + '/apply', { ...first, patch: { title: 'Unreviewed' } })).status).toBe(400)
    expect((await call(path + '/apply', first)).status).toBe(200)
    expect(await (await call('snapshots')).json()).toMatchObject({
      snapshots: expect.arrayContaining([expect.objectContaining({ reason: 'agent', agent: id })]),
    })
    expect((await call(path + '/apply', first)).status).toBe(409)
    const pending = { ...(await propose()), section: 'suggestions', index: 0 }
    expect(
      (await call('permissions', { name, id: profile, version: 1, policy: { objects: [] } })).status,
    ).toBe(200)
    expect((await call(path + '/apply', pending)).status).toBe(403)
    expect(await (await call(path + '/history')).json()).toMatchObject([
      { result: null },
      { result: null },
    ])
    await call(path, undefined, 'DELETE')
  })
  it('reports structured validation details and correlates them with a request ID', async () => {
    const res = await call('records', { kind: 'notes', title: '' })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        requestId: res.headers.get('x-request-id'),
        details: [{ path: 'title' }],
      },
    })
    const schema = await call('objects/tasks/schema')
    expect(await schema.json()).toMatchObject({
      type: 'object',
      'x-relations': { project: 'projects' },
      properties: { due: { format: 'date' } },
    })
  })
  it('serializes duplicate daily notes, client retries and simultaneous feed syncs', async () => {
    const notes = await Promise.all(
      [1, 2, 3].map(async () => record.parse(await (await call('daily', { date: day() })).json())),
    )
    expect(new Set(notes.map((n) => n.id)).size).toBe(1)
    const once = (title: string) =>
      app.request('http://localhost/api/v1/records', {
        method: 'POST',
        headers: { ...headers, 'Idempotency-Key': sample },
        body: JSON.stringify({ title, kind: 'notes' }),
      })
    const created = await Promise.all(
      [1, 2].map(async () => record.parse(await (await once('Retry')).json())),
    )
    expect(created[0]?.id).toBe(created[1]?.id)
    expect((await once('Changed')).status).toBe(409)
    const counts = await Promise.all(
      [1, 2].map(
        async () =>
          z.object({ count: z.number() }).parse(
            await (
              await call('email', {
                messageId: 'sync-' + sample,
                from: 'a@example.com',
                subject: 'Concurrent',
                text: 'Example',
              })
            ).json(),
          ).count,
      ),
    )
    expect(counts.sort((a, b) => a - b)).toEqual([0, 1])
  })
  it('paginates without duplicates and rolls back a stale bulk edit', async () => {
    await call('records', { kind: 'notes', title: 'Second' })
    const page = z.object({ items: z.array(record), next: z.uuid().nullable() })
    const one = page.parse(await (await call('records?kind=notes&limit=1')).json())
    const two = page.parse(await (await call(`records?kind=notes&limit=1&after=${one.next}`)).json())
    const a = one.items[0],
      b = two.items[0]
    if (!a || !b) throw Error('Missing paginated results')
    expect(a.id).not.toBe(b.id)
    expect(
      (
        await call('records/bulk', [
          { id: a.id, patch: { title: 'Temporary' } },
          { id: b.id, patch: { version: b.version + 1, title: 'Stale' } },
        ])
      ).status,
    ).toBe(409)
    expect(await (await call('records/' + a.id)).json()).toEqual(a)
    expect(
      (
        await call('records/bulk', [
          { id: a.id, patch: { version: a.version, favorite: true } },
          { id: b.id, patch: { version: b.version, favorite: true } },
        ])
      ).status,
    ).toBe(200)
    const rows = z.array(record).parse(
      await (
        await call('query', {
          kind: 'notes',
          filters: [{ field: 'favorite', op: 'is', value: 'true' }],
          sort: 'title',
          desc: false,
          limit: 2,
        })
      ).json(),
    )
    expect(rows).toHaveLength(2)
    expect(rows.every((r) => r.favorite)).toBe(true)
  })
  it('checks restore data and attachment checksums before committing any changes', async () => {
    const { zipSync, strToU8 } = await import('fflate')
    const snapshot = workspace.parse(await (await call('workspace')).json())
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set(
      'files',
      new File(
        [
          new Uint8Array(
            zipSync({
              '.lifebase/workspace.json': strToU8(JSON.stringify(snapshot)),
              '.lifebase/files.json': strToU8(
                JSON.stringify([
                  { id, path: 'document', name: 'document', mime: 'text/plain', checksum: 'wrong' },
                ]),
              ),
              document: strToU8('Contents'),
            }),
          ),
        ],
        'backup.zip',
      ),
    )
    const res = await app.request('http://localhost/api/v1/import/archive?mode=replace', {
      method: 'POST',
      headers: { host: 'localhost' },
      body: form,
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('Checksum mismatch')
    expect((await call('files/' + id)).status).toBe(404)
    expect(workspace.parse(await (await call('workspace')).json())).toEqual(snapshot)
  })
  it('previews and commits multiple multipart files without losing siblings', async () => {
    const form = new FormData()
    form.append('files', new File(['Hello'], 'First.md'))
    form.append('files', new File(['See [it](photo.bin)'], 'Second.md'))
    form.append('files', new File(['Evidence'], 'photo.bin', { type: 'application/octet-stream' }))
    const upload = (mode: string) =>
      app.request('http://localhost/api/v1/import/archive?mode=' + mode, {
        method: 'POST',
        headers: { host: 'localhost' },
        body: form,
      })
    const before = workspace.parse(await (await call('workspace')).json())
    expect(await (await upload('preview')).json()).toEqual({ count: 2, attachments: 1, replace: false })
    expect(workspace.parse(await (await call('workspace')).json())).toEqual(before)
    expect((await upload('merge')).status).toBe(200)
    const notes = workspace
      .parse(await (await call('workspace')).json())
      .records.filter((x) => !before.records.some((r) => x.id === r.id))
    const attachment = notes.find((x) => x.title === 'Second')?.body.match(/files\/([\w-]+)/)?.[1]
    expect(notes).toHaveLength(2)
    expect(await (await call('files/' + attachment)).text()).toBe('Evidence')
  })
  it('delivers committed changes once, including trash and recurrence, and resets after metadata edits', async () => {
    const since = (await call('workspace')).headers.get('etag')?.replaceAll('"', '')
    const list = z.object({ generation: z.uuid(), reset: z.boolean(), records: z.array(record) })
    const changes = async (tag: string | undefined) =>
      list.parse(await (await call('workspace/changes?since=' + tag)).json())
    expect(await changes(since)).toMatchObject({ reset: false, records: [] })
    const task = record.parse(
      await (
        await call('records', { kind: 'tasks', title: 'Delta', data: { repeat: 'Weekly', due: day() } })
      ).json(),
    )
    const note = record.parse(
      await (await call('records', { kind: 'notes', title: 'Temporary' })).json(),
    )
    await Promise.all([
      call('records/' + note.id, undefined, 'DELETE'),
      call('records/' + task.id, { data: { ...task.data, status: 'Done' } }, 'PATCH'),
    ])
    const delta = await changes(since)
    expect(delta.reset).toBe(false)
    expect(delta.records).toHaveLength(3)
    expect(delta.records.find((r) => r.id === note.id)?.trashed).toBe(true)
    expect(delta.records.find((r) => r.id === task.id)?.version).toBe(2)
    expect((await changes(delta.generation)).records).toHaveLength(0)
    await call('settings', { rules: [] }, 'PATCH')
    expect((await changes(delta.generation)).reset).toBe(true)
  })
  it('rotates scoped keys without allowing privilege escalation', async () => {
    const schema = z.object({ secret: z.string() })
    const old = schema.parse(
      await (await call('keys', { label: 'Rotate ' + sample, scope: 'write' })).json(),
    )
    const key = z
      .array(z.object({ hash: z.string(), label: z.string() }))
      .parse(await (await call('keys')).json())
      .find((x) => x.label === 'Rotate ' + sample)
    const fresh = schema.parse(await (await call(`keys/${key?.hash}/rotate`, {})).json())
    expect((await call('status', undefined, 'GET', old.secret)).status).toBe(401)
    expect((await call('status', undefined, 'GET', fresh.secret)).status).toBe(200)
    expect((await call('settings', { rules: [] }, 'PATCH', fresh.secret)).status).toBe(403)
    expect((await call('reindex', {}, 'POST', fresh.secret)).status).toBe(403)
    await call(`keys/${key?.hash}`, undefined, 'DELETE')
  })
  it('invalidates workspace snapshots after another client writes and protects typed relationships', async () => {
    const tag = (await call('workspace')).headers.get('ETag')
    if (!tag) throw Error('Missing ETag')
    const reload = () =>
      app.request('http://localhost/api/v1/workspace', { headers: { ...headers, 'If-None-Match': tag } })
    expect((await reload()).status).toBe(304)
    const target = record.parse(
      await (await call('records', { kind: 'projects', title: 'Garden' })).json(),
    )
    const task = record.parse(
      await (
        await call('records', { kind: 'tasks', title: 'Plant basil', data: { project: [target.id] } })
      ).json(),
    )
    const changed = await reload()
    expect(changed.status).toBe(200)
    expect(changed.headers.get('ETag')).not.toBe(tag)
    expect(workspace.parse(await changed.json()).records).toContainEqual(task)
    expect((await call('records/' + target.id, { kind: 'notes' }, 'PATCH')).status).toBe(400)
  })
  it('compiles dynamic schemas, rejects invalid properties, evaluates formulas and preserves history', async () => {
    const d = object(kind, 'Book', 'BookOpen', '#995533', [
      property('Price', 'currency'),
      property('Quantity', 'number'),
      { ...property('Total', 'formula'), expression: 'price * quantity' },
    ])
    expect(definition.parse(await (await call('objects', d)).json()).slug).toBe(kind)
    expect((await call('records', { kind, title: 'Test', data: { price: 'oops' } })).status).toBe(400)
    const r = record.parse(
      await (
        await call('records', { kind, title: 'Field guide', data: { price: 12.5, quantity: 4 } })
      ).json(),
    )
    const res = await call('query', {
      kind,
      sort: 'title',
      filters: [{ field: 'total', op: 'after', value: '45' }],
      desc: false,
    })
    expect(z.array(record).parse(await res.json())[0]?.data['total']).toBe(50)
    const edits = await Promise.all(
      ['A', 'B'].map((body) => call('records/' + r.id, { version: 1, body }, 'PATCH')),
    )
    expect(edits.map((x) => x.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(record.parse(await (await call('records/' + r.id)).json()).data).toEqual(r.data)
    expect((await call('records/' + r.id, { parent: r.id }, 'PATCH')).status).toBe(400)
    expect(await (await call('activity?id=' + r.id)).json()).toHaveLength(2)
    expect((await call('objects', { ...d, fields: [] })).status).toBe(400)
  })
  it('keeps folders dormant across schema edits and checks paths, moves and page ancestry', async () => {
    const d = object('Record crates ' + sample, 'Crate', 'Box', '#123456')
    const create = (title: string, extra: Record<string, unknown> = {}) =>
      call('records', { kind: d.slug, title, ...extra })
    const define = (hierarchy: boolean, token?: string) =>
      call('objects', { ...d, hierarchy }, 'POST', token)
    expect((await define(true)).status).toBe(200)
    const parent = record.parse(await (await create('Shelf', { folderPath: 'Music/Jazz' })).json())
    const child = record.parse(
      await (await create('Album', { parent: parent.id, folderPath: 'Music/Jazz' })).json(),
    )
    expect(child.folderPath).toBe('Music/Jazz')
    const path = 'records/' + child.id
    const move = (folderPath: string, token?: string) => call(path, { folderPath }, 'PATCH', token)
    expect((await move('Music/../Jazz')).status).toBe(400)
    expect((await call('records/' + parent.id, { parent: child.id }, 'PATCH')).status).toBe(400)
    const allow = ['records.read', 'records.update', 'schema.read', 'schema.objects.update']
    const key = (extra: Record<string, unknown>) =>
      issue({ policy: { objects: [{ kind: d.slug, allow, ...extra }] } })
    const editor = await key({})
    expect((await define(false, editor)).status).toBe(403)
    expect((await move('Hidden', editor)).status).toBe(403)
    const mover = [...allow, 'records.move']
    for (const restriction of [{ writeFields: ['$title'] }, { readFields: ['$title', '$parent'] }])
      expect((await move('Hidden', await key({ allow: mover, ...restriction }))).status).toBe(403)
    expect((await define(false)).status).toBe(200)
    expect((await move('Hidden')).status).toBe(400)
    expect((await create('Other', { folderPath: 'Hidden' })).status).toBe(400)
    expect(record.parse(await (await call(path + '/duplicate', {})).json())).not.toHaveProperty(
      'folderPath',
    )
    expect(await (await call(path, { title: 'Renamed' }, 'PATCH')).json()).toMatchObject({
      folderPath: 'Music/Jazz',
      parent: parent.id,
    })
    expect((await define(true)).status).toBe(200)
    expect(await (await move('', await key({ allow: mover }))).json()).toMatchObject({
      folderPath: '',
      parent: parent.id,
    })
    expect((await call('records/' + parent.id, { trashed: true }, 'PATCH')).status).toBe(200)
    expect((await create('Archived parent', { parent: parent.id })).status).toBe(400)
    expect((await call(path, { parent: null }, 'PATCH')).status).toBe(200)
    const plain = record.parse(await (await create('Top level')).json())
    const url = 'records/' + plain.id
    const seq = z
      .array(z.object({ seq: z.number() }))
      .parse(await (await call('activity?id=' + plain.id)).json())[0]?.seq
    const filed = record.parse(await (await call(url, { folderPath: 'Reference' }, 'PATCH')).json())
    expect(
      await (await call(`${url}/revisions/${seq}`, { version: filed.version })).json(),
    ).toMatchObject({ folderPath: '' })
  })
  it('keeps conversion separate from delegated access to sharing metadata', async () => {
    const note = record.parse(
      await (await call('records', { kind: 'notes', title: 'Convertible ' + sample })).json(),
    )
    const path = 'collaboration/' + note.id
    const allow = ['records.read', 'records.update', 'records.convert']
    const target = { kind: 'tasks', allow: ['records.read', 'records.create'] }
    const converter = await issue({ policy: { objects: [{ kind: 'notes', allow }, target] } })
    expect((await call(path, undefined, 'GET', converter)).status).toBe(403)
    for (const restricted of [true, false]) {
      const reviewer = await issue({
        policy: {
          objects: [
            { kind: 'notes', allow: [...allow, 'comments.read'] },
            restricted ? { ...target, writeFields: [] } : target,
          ],
        },
      })
      expect(await (await call(path, undefined, 'GET', reviewer)).json()).toMatchObject({
        level: restricted ? 3 : 4,
        owner: '',
        space: null,
        inherit: false,
        grants: [],
        links: [],
        paths: [],
      })
    }
  })
  it('separates comment access, sharing and restricted journal dates', async () => {
    const note = record.parse(
      await (await call('records', { kind: 'notes', title: 'Discussion ' + sample })).json(),
    )
    const path = 'collaboration/' + note.id
    const comment = { action: 'comment', body: 'Review comment', mentions: [], assigned: null }
    const author = await issue({
      policy: { objects: [{ kind: 'notes', allow: ['records.read', 'comments.create'] }] },
    })
    expect((await call(path, comment, 'POST', author)).status).toBe(200)
    expect((await call(path, undefined, 'GET', author)).status).toBe(403)
    const reviewer = await issue({
      policy: { objects: [{ kind: 'notes', allow: ['records.read', 'comments.read'] }] },
    })
    expect(await (await call(path, undefined, 'GET', reviewer)).json()).toMatchObject({
      comments: [{ body: comment.body }],
      owner: '',
      grants: [],
      paths: [],
    })
    expect((await call(path, comment, 'POST', reviewer)).status).toBe(403)
    const link = { action: 'link', expires: new Date(Date.now() + 60000).toISOString() }
    expect((await call(path, link, 'POST', reviewer)).status).toBe(403)
    const partial = await issue({
      policy: {
        objects: [{ kind: 'notes', allow: ['records.read', 'sharing.links'], readFields: ['$title'] }],
      },
    })
    expect((await call(path, link, 'POST', partial)).status).toBe(403)
    const journal = await issue({
      policy: {
        objects: [
          { kind: 'journal', allow: ['records.read', 'records.create'], readFields: ['$title'] },
        ],
      },
    })
    expect((await call('daily', { date: day() }, 'POST', journal)).status).toBe(403)
  })
  it('limits automation side effects to their profile at issue and at execution', async () => {
    const policy = {
      objects: [{ kind: 'notes', allow: ['records.read', 'records.update'], writeFields: ['$tags'] }],
    }
    const name = 'Automation ' + sample
    const profile = z
      .object({ id: z.uuid() })
      .parse(await (await call('permissions', { name, policy })).json())
    const rule = {
      id: crypto.randomUUID(),
      kind: 'notes',
      event: 'created',
      action: 'tag',
      label: name,
      value: 'permitted',
      field: '',
      filter: null,
      enabled: true,
      profile: profile.id,
    }
    expect((await call('rules', rule, 'PUT')).status).toBe(200)
    const create = async () =>
      record.parse(await (await call('records', { kind: 'notes', title: name })).json())
    expect((await create()).tags).toContain('permitted')
    const second = { ...rule, id: crypto.randomUUID(), value: 'batch' }
    expect((await call('settings', { rules: [second] }, 'PATCH')).status).toBe(200)
    expect((await create()).tags).toEqual(['batch'])
    const limited = await issue({
      policy: {
        objects: [{ kind: 'notes', allow: ['records.read', 'records.create'], writeFields: ['$title'] }],
      },
    })
    expect(
      await (await call('records', { kind: 'notes', title: name }, 'POST', limited)).json(),
    ).toMatchObject({ tags: [] })
    expect((await call('settings', { rules: [rule] }, 'PATCH')).status).toBe(200)
    expect(
      (await call('permissions', { ...profile, version: 1, name, policy: { objects: [] } })).status,
    ).toBe(200)
    expect((await create()).tags).toEqual([])
    expect((await call('rules/' + rule.id, undefined, 'DELETE')).status).toBe(200)
  })
  it('isolates delegated automations by credential and checks module installation separately', async () => {
    const policy = {
      objects: [{ kind: 'notes', allow: ['records.read', 'records.update', 'records.create'] }],
      global: ['automations.manage', 'modules.install'],
    }
    const token = await issue({ policy })
    const other = await issue({ policy })
    const rule = {
      id: crypto.randomUUID(),
      kind: 'notes',
      event: 'created',
      action: 'tag',
      label: 'Private',
      value: 'auto',
      field: '',
      filter: null,
      enabled: true,
    }
    expect((await call('rules', rule, 'PUT', token)).status).toBe(200)
    expect((await call('rules', { ...rule, event: 'daily' }, 'PUT', token)).status).toBe(403)
    expect(await (await call('rules', undefined, 'GET', other)).json()).toEqual([])
    const create = async (key: string) =>
      record.parse(
        await (
          await call('records', { kind: 'notes', title: 'Personal ' + sample }, 'POST', key)
        ).json(),
      )
    expect((await create(token)).tags).toEqual(['auto'])
    expect((await create(other)).tags).toEqual([])
    expect((await call('rules/' + rule.id, undefined, 'DELETE', token)).status).toBe(200)
    const module = {
      name: 'Module',
      version: '1',
      objects: [object('Module ' + sample, 'Item', 'Box', '#116644')],
    }
    expect((await call('modules', module, 'POST', token)).status).toBe(403)
    const builder = await issue({
      policy: { ...policy, global: ['modules.install', 'schema.objects.create'] },
    })
    expect((await call('modules', module, 'POST', builder)).status).toBe(200)
    expect((await call('modules/inventory', { enabled: false }, 'PATCH', builder)).status).toBe(403)
  })
  it('persists disabled modules through migration and restores their saved views and data', async () => {
    const read = async () => workspace.parse(await (await call('workspace')).json())
    const item = record.parse(
      await (await call('records', { kind: 'inventory', title: 'Toolbox ' + sample })).json(),
    )
    const view = {
      id: crypto.randomUUID(),
      kind: item.kind,
      label: 'Tools',
      layout: 'Table',
      columns: ['quantity'],
      filters: [],
      sort: 'title',
      group: '',
      desc: false,
    }
    expect((await call('views', view, 'PUT')).status).toBe(200)
    const before = await read()
    const toggle = (enabled: boolean) => call('modules/inventory', { enabled }, 'PATCH')
    expect((await call('modules/not_a_module', { enabled: false }, 'PATCH')).status).toBe(404)
    expect((await toggle(false)).status).toBe(200)
    await (await import('../packages/db')).migrate()
    const off = await read()
    expect(off.objects).toEqual(
      before.objects.map((d) => (d.module?.id === 'inventory' ? { ...d, enabled: false } : d)),
    )
    expect(off.views).not.toContainEqual(view)
    expect(off.records).toContainEqual(item)
    expect((await toggle(true)).status).toBe(200)
    const restored = await read()
    expect(restored.objects).toEqual(before.objects)
    expect(restored.views).toContainEqual(view)
    expect(restored.records).toContainEqual(item)
  })
  it('applies automations and advances recurring tasks once', async () => {
    const w = workspace.parse(await (await call('workspace')).json())
    const rule = {
      id: crypto.randomUUID(),
      kind: 'tasks',
      event: 'created',
      action: 'tag',
      label: 'Inbox',
      value: 'urgent',
      field: '',
      filter: null,
      enabled: true,
    }
    await call('settings', { ...w, rules: [rule] }, 'PUT')
    const task = record.parse(
      await (
        await call('records', { kind: 'tasks', title: sample, data: { repeat: 'Weekly', due: day() } })
      ).json(),
    )
    expect(task.tags).toContain('urgent')
    await call('records/' + task.id, { data: { ...task.data, status: 'Done' } }, 'PATCH')
    const after = workspace.parse(await (await call('workspace')).json())
    expect(after.records.filter((x) => x.title === sample)).toHaveLength(2)
    await call('records/' + task.id, { data: { ...task.data, status: 'To do' } }, 'PATCH')
    await call('records/' + task.id, { data: { ...task.data, status: 'Done' } }, 'PATCH')
    expect(
      workspace.parse(await (await call('workspace')).json()).records.filter((x) => x.title === sample),
    ).toHaveLength(2)
    const monthly = record.parse(
      await (
        await call('records', {
          kind: 'tasks',
          title: `Monthly ${sample}`,
          data: { repeat: 'Monthly', due: '2027-01-31' },
        })
      ).json(),
    )
    await call('records/' + monthly.id, { data: { ...monthly.data, status: 'Done' } }, 'PATCH')
    const next = workspace
      .parse(await (await call('workspace')).json())
      .records.find((r) => r.title === monthly.title && r.id !== monthly.id)
    expect(next?.data['due']).toBe('2027-02-28')
  })
  it('indexes locally and hides trashed vectors immediately', async () => {
    const r = record.parse(
      await (
        await call('records', {
          kind: 'notes',
          title: 'Booking flights to Tokyo',
          body: 'Airline tickets to Japan',
        })
      ).json(),
    )
    const { indexBatch } = await import('../packages/ai')
    while (await indexBatch()) continue
    const results = async () =>
      z
        .array(hit)
        .parse(await (await call('search', { q: 'airfare' })).json())
        .map((x) => x.id)
    expect(await results()).toContain(r.id)
    await call('records/' + r.id, undefined, 'DELETE')
    expect(await results()).not.toContain(r.id)
  }, 30000)
  it('separates OpenRouter catalogs, tests synthetic input and keeps failed switches private', async () => {
    const input = {
      purpose: 'embedding',
      provider: 'openrouter',
      model: 'openai/text-embedding-3-small',
      url: 'https://ignored.invalid',
      dimensions: null,
    }
    const path = 'ai/providers'
    const secret = 'fixture-router-token'
    vi.stubEnv('OPENROUTER_API_KEY', secret)
    const remote = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = z.string().parse(url)
      if (path.endsWith('/models'))
        return Response.json({
          data: path.includes('/embeddings/')
            ? [{ id: 'vector' }]
            : [
                { id: 'chat', architecture: { input_modalities: ['text'] } },
                { id: 'sees', architecture: { input_modalities: ['text', 'image'] } },
              ],
        })
      if (z.string().parse(init?.body).includes('denied'))
        return Response.json({ error: { message: secret } }, { status: 401 })
      return Response.json({ data: [{ embedding: Array(3072).fill(0.5) }] })
    })
    try {
      for (const [purpose, ids] of [
        ['embedding', ['vector']],
        ['chat', ['chat', 'sees']],
        ['vision', ['sees']],
      ] as const) {
        expect(await (await call(path + '/models', { ...input, purpose })).json()).toEqual(
          ids.map((id) => ({ id, title: id })),
        )
      }
      expect(await (await call(path + '/test', input)).json()).toEqual({ size: 3072 })
      const [url, init] = remote.mock.calls[3] ?? []
      expect(url).toBe('https://openrouter.ai/api/v1/embeddings')
      expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${secret}`)
      expect(JSON.parse(z.string().parse(init?.body))).toEqual({
        input: 'Lifebase connection test',
        model: input.model,
        encoding_format: 'float',
      })
      const denied = await call(path, { ...input, model: 'denied' }, 'PUT')
      expect(denied.status).toBe(503)
      expect(await denied.text()).not.toContain(secret)
      expect((await call(path, { ...input, dimensions: 512 }, 'PUT')).status).toBe(503)
      expect(await (await call(path)).json()).toMatchObject({
        embedding: { provider: 'local', size: 384 },
      })
    } finally {
      remote.mockRestore()
      vi.unstubAllEnvs()
    }
  })
  it('isolates native-size embeddings by provider, switches back to offline and binds saved keys to their endpoint', async () => {
    const { db } = await import('../packages/db')
    const { indexBatch } = await import('../packages/ai')
    const path = 'ai/providers'
    const input = {
      purpose: 'embedding',
      provider: 'openrouter',
      model: 'same-id',
      url: '',
      dimensions: null,
    }
    const token = 'fixture-' + crypto.randomUUID()
    const calls: { url: string; auth: string | null }[] = []
    const remote = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = z.string().parse(url)
      calls.push({ url: path, auth: new Headers(init?.headers).get('authorization') })
      if (path.endsWith('/chat/completions'))
        return Response.json({ choices: [{ message: { content: '{"text":"OK"}' } }] })
      return Response.json({ data: [{ embedding: Array(1536).fill(0.2) }] })
    })
    const results = async () =>
      z
        .array(hit)
        .parse(await (await call('search', { q: 'zzqvunmatched' + sample, semantic: true })).json())
    try {
      const saved = await call(path, { ...input, apiKey: token }, 'PUT')
      expect(saved.status).toBe(200)
      expect(await saved.text()).not.toContain(token)
      expect(await (await call(path)).json()).toMatchObject({
        embedding: { size: 1536, keySource: 'saved' },
      })
      const secret = await db.$client`select secret from ai_settings where purpose='embedding'`
      expect(secret[0]?.['secret']).not.toContain(token)
      expect(await (await call('workspace')).text()).not.toContain(token)
      expect(await results()).toHaveLength(0)
      await indexBatch()
      expect((await results()).length).toBeGreaterThan(0)
      const chat = { ...input, purpose: 'chat', model: 'another-id', copyKey: true }
      expect((await call(path, chat, 'PUT')).status).toBe(200)
      expect(calls.at(-1)?.url).toBe('https://openrouter.ai/api/v1/chat/completions')
      expect((await results()).length).toBeGreaterThan(0)
      expect(calls.every((x) => x.auth === `Bearer ${token}`)).toBe(true)
      const other = { ...input, provider: 'custom', url: 'http://localhost:3210/v1' }
      expect((await call(path, { ...other, copyKey: true }, 'PUT')).status).toBe(400)
      expect((await call(path, other, 'PUT')).status).toBe(200)
      expect(calls.at(-1)?.auth).not.toContain(token)
      expect(await results()).toHaveLength(0)
      await indexBatch()
      expect((await results()).length).toBeGreaterThan(0)
      expect((await call(path + '/embedding', undefined, 'DELETE')).status).toBe(200)
      const n = calls.length
      await results()
      expect(calls).toHaveLength(n)
      expect(await (await call(path)).json()).toMatchObject({
        embedding: { provider: 'local' },
        chat: { provider: 'openrouter' },
      })
    } finally {
      remote.mockRestore()
      await db.$client`delete from ai_settings`
    }
  })
  it('enforces workspace layouts across individual, settings, module and staged writes while retaining dormant views', async () => {
    const d = object('Layouts ' + sample, 'Item', 'Box', '#198a62')
    expect((await call('objects', d)).status).toBe(200)
    const saved = {
      id: crypto.randomUUID(),
      kind: d.slug,
      label: 'Dormant',
      layout: 'Calendar',
      filters: [],
      sort: 'title',
      desc: false,
      group: '',
      columns: ['title'],
    }
    expect((await call('views', saved, 'PUT')).status).toBe(200)
    const limited = { ...d, enabledLayouts: ['Table', 'List'] }
    const key = await issue({
      policy: { objects: [{ kind: d.slug, allow: ['schema.read', 'schema.objects.update'] }] },
    })
    expect((await call('objects', limited, 'POST', key)).status).toBe(403)
    expect((await call('objects', limited)).status).toBe(200)
    expect(await (await call('views')).json()).not.toContainEqual(saved)
    expect(workspace.parse(await (await call('workspace')).json()).views).not.toContainEqual(saved)
    const blocked = { ...saved, id: crypto.randomUUID() }
    expect((await call('views', blocked, 'PUT')).status).toBe(400)
    expect((await call('settings', { views: [blocked] }, 'PATCH')).status).toBe(400)
    const request = { name: 'Try disabled', version: '1', objects: [], views: [blocked] }
    expect((await call('modules', request)).status).toBe(400)
    expect((await call('changes', { name: request.name, objects: [], views: [blocked] })).status).toBe(
      400,
    )
    const active = { ...blocked, layout: 'List' }
    const visible = z.array(z.unknown()).parse(await (await call('views')).json())
    expect((await call('settings', { views: [...visible, active] }, 'PATCH')).status).toBe(200)
    expect((await call('objects', d)).status).toBe(200)
    expect(await (await call('views')).json()).toEqual(expect.arrayContaining([saved, active]))
  })
  it('attaches and upgrades a versioned module without rewriting records or customizations', async () => {
    const d = object(
      'Kitchen ' + sample,
      'Dish',
      'Coffee',
      '#198a62',
      [property('Method', 'steps'), property('Family')],
      'Gallery',
    )
    expect((await call('objects', d)).status).toBe(200)
    const r = record.parse(
      await (
        await call('records', {
          kind: d.slug,
          title: 'Muffins',
          data: { method: { rows: [{ instruction: 'Mix' }] }, family: 'Baker' },
        })
      ).json(),
    )
    const recipes = object('Recipes', 'Recipe', 'Box', '#234567', [property('Steps', 'steps')])
    const bind = (from: number, fields = recipes.fields) => ({
      name: 'Recipe kit',
      version: String(from + 1),
      package: {
        id: 'cook_' + sample,
        revision: from + 1,
        bindings: { recipes: { target: d.slug, from, fields: { steps: 'method' } } },
      },
      objects: [{ ...recipes, fields }],
    })
    expect((await call('modules', bind(0))).status).toBe(200)
    expect((await call('modules', bind(0))).status).toBe(409)
    expect((await call('modules', bind(1, [property('Steps', 'text')]))).status).toBe(409)
    const upgrade = bind(1, [...recipes.fields, property('Ingredients', 'ingredients')])
    const [one, two] = await Promise.all([call('modules', upgrade), call('modules', upgrade)])
    expect([one.status, two.status].sort((a, b) => a - b)).toEqual([200, 409])
    const final = z
      .array(definition)
      .parse(await (await call('objects')).json())
      .find((x) => x.slug === d.slug)
    expect(final).toMatchObject({
      layout: 'Gallery',
      label: d.label,
      module: { version: 2, fields: { steps: 'method' } },
    })
    expect(final?.fields.map((x) => x.key)).toEqual(['method', 'family', 'ingredients'])
    expect(await (await call('records/' + r.id)).json()).toEqual(r)
  })
  it('rolls back a conflicting module and can load a multi-object module', async () => {
    const extra = object('Shelves ' + sample, 'Shelf', 'Library', '#198a62')
    const module = {
      name: 'Library',
      version: '1',
      objects: [extra, object('Notes', 'Note', 'FileText', '#123456')],
    }
    expect((await call('modules', module)).status).toBe(409)
    const objects = z.array(definition).parse(await (await call('objects')).json())
    expect(objects.some((x) => x.slug === extra.slug)).toBe(false)
    expect(
      (
        await call('modules', {
          ...module,
          objects: [extra, object('Volumes ' + sample, 'Volume', 'BookOpen', '#ab342c')],
        })
      ).status,
    ).toBe(200)
  })
  it('deduplicates calendar, contact, and email imports by source identity', async () => {
    for (const [path, data] of [
      [
        'import/feed',
        {
          format: 'ics',
          text: `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${sample}\r\nDTSTART:20261221T090000Z\r\nSUMMARY:Check in\r\nEND:VEVENT\r\nEND:VCALENDAR`,
        },
      ],
      ['import/feed', { format: 'vcf', text: `BEGIN:VCARD\r\nUID:${sample}\r\nFN:Julie\r\nEND:VCARD` }],
      [
        'email',
        { messageId: sample, subject: 'Quick question', from: 'name@example.com', text: 'An idea' },
      ],
    ] as const) {
      expect(await (await call(path, data)).json()).toEqual({ count: 1 })
      expect(await (await call(path, data)).json()).toEqual({ count: 0 })
    }
  })
  it('syncs Notion page Markdown by ID and refuses to overwrite it with truncated content', async () => {
    const id = crypto.randomUUID()
    const title = 'Notion ' + sample
    vi.stubEnv('LIFEBASE_NOTION_TOKEN', 'fixture')
    let truncated = false
    const remote = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const path = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      if (path.endsWith('/markdown'))
        return Response.json({ markdown: truncated ? 'Partial' : '## Original', truncated })
      return Response.json({ properties: { Name: { title: [{ plain_text: title }] } } })
    })
    try {
      expect(await (await call('notion', { id })).json()).toEqual({ count: 1 })
      expect(await (await call('notion', { id: id.replaceAll('-', '') })).json()).toEqual({ count: 0 })
      truncated = true
      expect((await call('notion', { id })).status).toBe(400)
      const w = workspace.parse(await (await call('workspace')).json())
      expect(w.records.filter((r) => r.title === title).map((r) => r.body)).toEqual(['## Original'])
    } finally {
      remote.mockRestore()
      vi.unstubAllEnvs()
    }
  })
  it('grounds chat proposals in current records without applying edits', async () => {
    const page = record.parse(
      await (await call('records', { kind: 'notes', title: 'Research on memory' })).json(),
    )
    const { askAI } = await import('../packages/ai')
    vi.stubEnv('LIFEBASE_CHAT_URL', 'http://localhost:1234/v1')
    vi.stubEnv('LIFEBASE_CHAT_MODEL', 'fixture')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                text: 'Suggestion',
                changes: [{ id: page.id, patch: { title: 'New title' } }],
              }),
            },
          },
        ],
      }),
    )
    try {
      const answer = await askAI('Rename this page', page.id)
      expect(answer.changes[0]?.patch.version).toBe(1)
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:1234/v1/chat/completions',
        expect.objectContaining({ body: expect.stringContaining(page.title) }),
      )
      expect(record.parse(await (await call('records/' + page.id)).json()).title).toBe(page.title)
    } finally {
      fetchMock.mockRestore()
      vi.unstubAllEnvs()
    }
  })
  it('validates an entire import before restoring and preserves IDs and references', async () => {
    const snapshot = workspace.parse(await (await call('workspace')).json())
    const first = snapshot.records[0]
    if (!first) throw Error()
    const invalid = { ...snapshot, records: [{ ...first, parent: first.id }] }
    expect((await call('import', { workspace: invalid, replace: true })).status).toBe(400)
    expect(record.parse(await (await call('records/' + first.id)).json())).toEqual(first)
    expect((await call('import', { workspace: snapshot, replace: true })).status).toBe(200)
    expect(record.parse(await (await call('records/' + first.id)).json())).toEqual(first)
  })
  it('checks for updates only for the instance owner, even with a cached release', async () => {
    const { secret } = z
      .object({ secret: z.string() })
      .parse(await (await call('keys', { label: 'Update test ' + sample, scope: 'read' })).json())
    const published = {
      tag_name: 'v2099.12.1',
      published_at: '2026-12-24T19:02:51Z',
      immutable: true,
      draft: false,
      prerelease: false,
    }
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (url) =>
        Response.json(typeof url === 'string' && url.endsWith('/latest') ? published : [published]),
      )
    vi.stubEnv('LIFEBASE_UPDATE_CHECK', 'true')
    try {
      const delegated = async () => {
        const response = await call('release', undefined, 'GET', secret)
        expect(response.status).toBe(200)
        expect(await response.json()).not.toHaveProperty('update')
      }
      await delegated()
      expect(fetch).not.toHaveBeenCalled()
      const response = await call('release')
      expect(response.headers.get('cache-control')).toContain('no-store')
      expect(await response.json()).toMatchObject({ update: '2099.12.1' })
      await delegated()
      expect(fetch).toHaveBeenCalledTimes(1)
    } finally {
      fetch.mockRestore()
      vi.unstubAllEnvs()
    }
  })
  it('enforces token scopes, revocation, and MCP discovery', async () => {
    const { secret } = z
      .object({ secret: z.string() })
      .parse(await (await call('keys', { label: sample, scope: 'read' })).json())
    expect((await call('records', { kind: 'notes', title: 'Denied' }, 'POST', secret)).status).toBe(403)
    expect((await call('ai/providers', undefined, 'GET', secret)).status).toBe(403)
    const tools = await listTools(secret)
    expect(tools.some((t) => t.name === 'search_records')).toBe(true)
    expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true)
    const result = await callTool(secret, 'query_records', {
      kind,
      sort: 'title',
      desc: false,
      filters: [],
    })
    const rows = z.array(record).parse(JSON.parse(result.content[0]?.text ?? 'null'))
    expect(rows.map((x) => x.kind)).toEqual([kind])
    expect(rows[0]?.data['total']).toBe(50)
    const keys = z
      .array(z.object({ hash: z.string(), label: z.string() }))
      .parse(await (await call('keys')).json())
    await call('keys/' + keys.find((k) => k.label === sample)?.hash, undefined, 'DELETE')
    expect((await call('workspace', undefined, 'GET', secret)).status).toBe(401)
  })
})
