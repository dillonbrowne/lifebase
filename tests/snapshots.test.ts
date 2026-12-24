import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { record, workspace } from '../packages/contracts'
import { rollbackPreview, rollbackResult, snapshotList } from '../packages/contracts/snapshots'
import { object, property } from '../packages/module-sdk'

// A rollback changes the whole workspace, so this file needs the database to itself.
const url = process.env['TEST_DATABASE_URL']
describe.runIf(url)('Snapshots and rollback', () => {
  let app: typeof import('../apps/api/app').default
  let db: typeof import('../packages/db').db
  const sample = crypto.randomUUID().slice(0, 8)
  const json = { host: 'localhost', 'content-type': 'application/json' }
  type Options = { method?: string; token?: string; status?: number }
  async function call(path: string, input?: unknown, { method, token, status = 200 }: Options = {}) {
    const res = await app.request('http://localhost/api/v1/' + path, {
      method: method ?? (input ? 'POST' : 'GET'),
      headers: { ...json, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: input ? JSON.stringify(input) : null,
    })
    const text = await res.text()
    expect(res.status, `${path} ${text.slice(0, 300)}`).toBe(status)
    return JSON.parse(text) as unknown
  }
  const add = async (kind: string, title: string, rest: object = {}, token?: string) =>
    record.parse(await call('records', { kind, title, ...rest }, token ? { token } : {}))
  const edit = async (id: string, change: object, token?: string) =>
    record.parse(await call('records/' + id, change, { method: 'PATCH', ...(token ? { token } : {}) }))
  const read = async (id: string) => record.parse(await call('records/' + id))
  async function key(label: string, scope = 'write') {
    const made = z.object({ secret: z.string() }).parse(await call('keys', { label, scope }))
    const keys = z.array(z.object({ id: z.uuid(), label: z.string() })).parse(await call('keys'))
    return { token: made.secret, id: keys.find((k) => k.label === label)?.id ?? '' }
  }
  const list = async () => snapshotList.parse(await call('snapshots'))
  const take = async () => z.object({ id: z.uuid() }).parse(await call('snapshots', {})).id
  const preview = async (id: string, options: object = {}) =>
    rollbackPreview.parse(await call(`snapshots/${id}/preview`, options))
  const apply = async (id: string, options: object = {}) => {
    const { digest } = await preview(id, options)
    return rollbackResult.parse(await call(`snapshots/${id}/rollback`, { ...options, digest }))
  }
  const forAgent = async (id: string) => (await list()).snapshots.filter((s) => s.agent === id)

  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_integration'))
      throw Error('Use a dedicated *_integration database')
    vi.stubEnv('DATABASE_URL', url)
    vi.stubEnv('LIFEBASE_SAMPLE', 'false')
    vi.stubEnv('LIFEBASE_STORAGE', 'postgres')
    for (const name of ['PASSWORD', 'CHAT_URL', 'EMBED_URL', 'WEBHOOK_URL', 'SNAPSHOT_DAYS'])
      vi.stubEnv('LIFEBASE_' + name, undefined)
    const database = await import('../packages/db')
    db = database.db
    await database.migrate()
    app = (await import('../apps/api/app')).default
  })
  afterAll(async () => {
    await db.$client.end()
    vi.unstubAllEnvs()
  })

  it('takes one snapshot before an agent’s first change, even with simultaneous requests', async () => {
    const agent = await key('First ' + sample)
    const note = await add('notes', 'Original ' + sample, { body: 'Before' })
    await call('records/' + note.id, undefined, { token: agent.token })
    expect(await forAgent(agent.id)).toEqual([])
    await Promise.all(
      Array.from({ length: 6 }, (_, i) => add('notes', `Burst ${i} ${sample}`, {}, agent.token)),
    )
    const [taken, ...others] = await forAgent(agent.id)
    expect(others).toEqual([])
    expect(taken).toMatchObject({ reason: 'agent', label: 'First ' + sample })
    // The snapshot must predate every one of those changes.
    expect(await preview(taken?.id ?? '')).toMatchObject({ trash: 6 })
    await db.$client`update snapshots set created=created-interval '61 minutes' where id=${taken?.id ?? ''}`
    await edit(note.id, { body: 'After' }, agent.token)
    expect(await forAgent(agent.id)).toHaveLength(2)
  })

  it('does not take a snapshot for people, rejected requests or read-only questions', async () => {
    const before = (await list()).snapshots.length
    await add('notes', 'By hand ' + sample)
    const reader = await key('Reader ' + sample, 'read')
    await call('records', { kind: 'notes', title: 'No' }, { token: reader.token, status: 403 })
    await call('search', { q: 'hand' }, { token: reader.token })
    expect((await list()).snapshots).toHaveLength(before)
  })

  it('takes a snapshot before an MCP tool changes something, but not before it reads', async () => {
    const agent = await key('MCP ' + sample)
    const note = await add('notes', 'Tool ' + sample)
    const tool = async (name: string, args: object) => {
      const res = await app.request('http://localhost/api/v1/mcp', {
        method: 'POST',
        headers: {
          ...json,
          accept: 'application/json, text/event-stream',
          Authorization: `Bearer ${agent.token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      })
      const { result } = z
        .object({ result: z.object({ isError: z.boolean().optional() }) })
        .parse(await res.json())
      expect(result.isError ?? false).toBe(false)
    }
    await tool('get_record', { id: note.id })
    expect(await forAgent(agent.id)).toEqual([])
    await tool('create_record', { record: { kind: 'notes', title: 'Made by tool ' + sample } })
    const [taken] = await forAgent(agent.id)
    expect(await preview(taken?.id ?? '', { agent: agent.id })).toMatchObject({ trash: 1 })
  })

  it('undoes everything since a snapshot, and can undo that', async () => {
    const agent = await key('Everything ' + sample)
    const changed = await add('notes', 'Changed ' + sample, { body: 'Original', tags: ['kept'] })
    const removed = await add('notes', 'Removed ' + sample)
    const untouched = await add('notes', 'Untouched ' + sample)
    const id = await take()
    await edit(changed.id, { title: 'Wrecked', body: 'Nonsense', tags: [] }, agent.token)
    await edit(changed.id, { body: 'More nonsense' }, agent.token)
    await edit(removed.id, { trashed: true }, agent.token)
    const extra = await add('notes', 'Extra ' + sample, {}, agent.token)
    const seen = await preview(id)
    expect(seen).toMatchObject({ revert: 1, restore: 1, trash: 1, later: 0, keptCount: 0 })
    expect(seen.agents).toMatchObject([{ id: agent.id, changes: 3, paused: false, own: true }])
    // A preview changes nothing.
    expect((await read(changed.id)).title).toBe('Wrecked')
    const done = await apply(id)
    expect(done).toMatchObject({ revert: 1, restore: 1, trash: 1, kept: 0 })
    expect(await read(changed.id)).toMatchObject({
      title: 'Changed ' + sample,
      body: 'Original',
      tags: ['kept'],
      version: 4,
    })
    expect((await read(removed.id)).trashed).toBe(false)
    expect((await read(extra.id)).trashed).toBe(true)
    expect((await read(untouched.id)).version).toBe(1)
    await call(`snapshots/${id}/rollback`, { digest: seen.digest }, { status: 409 })
    await apply(done.undo)
    expect(await read(changed.id)).toMatchObject({ title: 'Wrecked', body: 'More nonsense' })
    expect((await read(removed.id)).trashed).toBe(true)
    expect((await read(extra.id)).trashed).toBe(false)
  })

  it('undoes one agent and leaves everyone else’s work alone', async () => {
    const agent = await key('Rogue ' + sample)
    const helper = await key('Helper ' + sample)
    const page = (t: string) => add('notes', `${t} ${sample}`, { body: 'Original' })
    const [only, both, mine] = await Promise.all([page('Only'), page('Both'), page('Mine')])
    const id = await take()
    await edit(only.id, { body: 'My edit first' })
    await edit(only.id, { body: 'Rogue' }, agent.token)
    await edit(both.id, { body: 'Rogue' }, agent.token)
    await edit(both.id, { body: 'Fixed by hand' })
    await edit(mine.id, { body: 'Mine' })
    const helpful = await add('notes', 'Helpful ' + sample, {}, helper.token)
    const seen = await preview(id, { agent: agent.id })
    expect(seen).toMatchObject({ revert: 1, trash: 0, later: 1, keptCount: 1 })
    expect(seen.kept).toEqual([
      { title: 'Both ' + sample, reason: 'Someone else edited it after the agent.' },
    ])
    await apply(id, { agent: agent.id })
    // Back to the edit made before the agent, not all the way to the snapshot.
    expect((await read(only.id)).body).toBe('My edit first')
    expect((await read(both.id)).body).toBe('Fixed by hand')
    expect((await read(mine.id)).body).toBe('Mine')
    expect((await read(helpful.id)).trashed).toBe(false)
    await apply(id, { agent: agent.id, later: true })
    expect((await read(both.id)).body).toBe('Original')
  })

  it('refuses to apply a preview after the workspace changes', async () => {
    const note = await add('notes', 'Moving ' + sample)
    const id = await take()
    await edit(note.id, { title: 'One' })
    const { digest } = await preview(id)
    await edit(note.id, { title: 'Two' })
    await call(`snapshots/${id}/rollback`, { digest }, { status: 409 })
    expect((await read(note.id)).title).toBe('Two')
  })

  it('applies a rollback once when two people confirm it together', async () => {
    const note = await add('notes', 'Race ' + sample)
    const id = await take()
    await edit(note.id, { title: 'Raced' })
    const { digest } = await preview(id)
    const confirm = async () =>
      app.request(`http://localhost/api/v1/snapshots/${id}/rollback`, {
        method: 'POST',
        headers: json,
        body: JSON.stringify({ digest }),
      })
    const responses = await Promise.all([confirm(), confirm()])
    expect(responses.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([200, 409])
    expect(await read(note.id)).toMatchObject({ title: 'Race ' + sample, version: 3 })
  })

  it('restores collections and hides new ones, but keeps structure that kept pages need', async () => {
    const kind = 'gear_' + sample
    const gear = object('Gear', 'Item', 'Box', '#556677', [
      property('Weight', 'number'),
      property('Colour', 'text'),
    ])
    const define = (d: object, token?: string) => call('objects', d, token ? { token } : {})
    await define({ ...gear, slug: kind })
    const saved = (await objects()).find((d) => d.slug === kind)
    const tent = await add(kind, 'Tent', { data: { weight: 3, colour: 'Green' } })
    const id = await take()
    const without = { ...saved, label: 'Junk', fields: saved?.fields.filter((f) => f.key !== 'colour') }
    await edit(tent.id, { data: { weight: 9 } })
    await define(without)
    const extra = 'extra_' + sample
    await define({
      ...object('Extra', 'Item', 'Box', '#556677', [property('Note', 'text')]),
      slug: extra,
    })
    const page = await add(extra, 'New page', { data: { note: 'x' } })
    expect((await preview(id)).structure).toEqual([
      { label: 'Extra', action: 'hide' },
      { label: 'Junk', action: 'revert' },
    ])
    await apply(id)
    expect((await objects()).find((d) => d.slug === kind)).toEqual(saved)
    expect((await objects()).find((d) => d.slug === extra)?.enabled).toBe(false)
    expect((await read(tent.id)).data).toEqual({ weight: 3, colour: 'Green' })
    expect((await read(page.id)).trashed).toBe(true)
    // A page that stays still uses the new property, so the property has to stay too.
    const agent = await key('Structure ' + sample, 'schema')
    const next = await take()
    const size = { ...saved, fields: [...(saved?.fields ?? []), property('Size', 'text')] }
    await define(size, agent.token)
    await edit(tent.id, { data: { weight: 3, size: 'Large' } })
    const seen = await preview(next, { agent: agent.id })
    expect(seen.structure).toEqual([])
    expect(seen.kept).toEqual([
      { title: 'Gear', reason: 'Pages that you are keeping use its current properties.' },
    ])
  })
  const objects = async () => workspace.parse(await call('workspace')).objects

  it('keeps posted transactions and says so', async () => {
    const account = await add('accounts', 'Bank ' + sample, { data: { opening_balance: 'USD 5.00' } })
    const id = await take()
    const posted = await add('transactions', 'Posted ' + sample, {
      data: {
        type: 'Income',
        amount: 'USD 2.00',
        account: [account.id],
        status: 'Posted',
        date: '2027-01-02',
      },
    })
    const note = await add('notes', 'Beside ' + sample)
    const seen = await preview(id)
    expect(seen).toMatchObject({ trash: 1, keptCount: 1, kept: [{ title: 'Posted ' + sample }] })
    await apply(id)
    expect((await read(posted.id)).trashed).toBe(false)
    expect((await read(note.id)).trashed).toBe(true)
  })

  it('puts attachments back with the page', async () => {
    const form = new FormData()
    form.set('file', new File(['attached'], 'a.txt', { type: 'text/plain' }))
    const upload = await app.request('http://localhost/api/v1/files', {
      method: 'POST',
      headers: { host: 'localhost' },
      body: form,
    })
    const { id: file } = z.object({ id: z.uuid() }).parse(await upload.json())
    const note = await add('notes', 'Attached ' + sample, { body: `[a](/api/v1/files/${file})` })
    const refs = () => db.$client`select file from file_refs where record=${note.id}`
    expect(await refs()).toHaveLength(1)
    const id = await take()
    await edit(note.id, { body: 'Gone' })
    expect(await refs()).toHaveLength(0)
    await apply(id)
    expect(await refs()).toHaveLength(1)
  })

  it('lets a recurring task repeat again after its completion is undone', async () => {
    const task = await add('tasks', 'Water ' + sample, {
      data: { status: 'To do', due: '2027-03-01', repeat: 'Daily' },
    })
    const id = await take()
    const complete = () => edit(task.id, { data: { ...task.data, status: 'Done' } })
    const open = async () =>
      workspace
        .parse(await call('workspace'))
        .records.filter((r) => r.title === task.title && r.data['status'] === 'To do' && !r.trashed)
    await complete()
    expect(await open()).toHaveLength(1)
    await apply(id)
    expect((await open()).map((r) => r.id)).toEqual([task.id])
    await complete()
    expect(await open()).toHaveLength(1)
    expect((await open())[0]?.id).not.toBe(task.id)
  })

  it('restores views, the dashboard and automations only when asked', async () => {
    const before = workspace.parse(await call('workspace'))
    const id = await take()
    const rule = {
      id: crypto.randomUUID(),
      kind: 'notes',
      destination: 'tasks',
      event: 'created',
      action: 'task',
      value: 'Follow up',
      filter: null,
      field: '',
      enabled: true,
      label: 'Unwanted ' + sample,
    }
    await call('rules', rule, { method: 'PUT' })
    await call(
      'settings',
      { prefs: { ...before.prefs, name: 'Kept', widgets: [] } },
      { method: 'PATCH' },
    )
    const note = await add('notes', 'Trigger ' + sample)
    const seen = await preview(id)
    expect(seen.settings).toEqual({ views: 0, dashboard: true, automations: 1 })
    await apply(id)
    let now = workspace.parse(await call('workspace'))
    expect(now.rules.map((r) => r.id)).toContain(rule.id)
    expect((await read(note.id)).trashed).toBe(true)
    await apply(id, { settings: true })
    now = workspace.parse(await call('workspace'))
    expect(now.rules).toEqual(before.rules)
    expect(now.prefs).toEqual({ ...before.prefs, name: 'Kept' })
    await call('settings', { prefs: before.prefs }, { method: 'PATCH' })
  })

  it('pauses an agent immediately and lets its owner resume it', async () => {
    const agent = await key('Paused ' + sample)
    await add('notes', 'Before pause ' + sample, {}, agent.token)
    const pause = (paused: boolean, options: Options = {}) =>
      call('snapshots/agents/' + agent.id, { paused }, { method: 'PATCH', ...options })
    await pause(true)
    await call('records', { kind: 'notes', title: 'No' }, { token: agent.token, status: 401 })
    const [taken] = await forAgent(agent.id)
    const active = (await preview(taken?.id ?? '')).agents.find((a) => a.id === agent.id)
    expect(active).toMatchObject({ label: 'Paused ' + sample, paused: true })
    await pause(false)
    await add('notes', 'After pause ' + sample, {}, agent.token)
    await call(
      'snapshots/agents/' + crypto.randomUUID(),
      { paused: true },
      { method: 'PATCH', status: 404 },
    )
  })

  it('keeps every key, however powerful, away from snapshots', async () => {
    const id = await take()
    for (const scope of ['read', 'write', 'schema']) {
      const { token, id: self } = await key(`${scope} ${sample}`, scope)
      const digest = '0'.repeat(64)
      await call('snapshots', undefined, { token, status: 403 })
      await call('snapshots', {}, { token, status: 403 })
      await call(`snapshots/${id}/preview`, {}, { token, status: 403 })
      await call(`snapshots/${id}/rollback`, { digest }, { token, status: 403 })
      await call('snapshots/agents/' + self, { paused: false }, { method: 'PATCH', token, status: 403 })
    }
    // The database refuses too, whatever the API does.
    const { scoped, primaryTenant } = await import('../packages/db')
    const { sql } = await import('drizzle-orm')
    const visible = (credential?: string, role: 'owner' | 'viewer' = 'owner', who = 'local') =>
      scoped(
        { id: who, tenant: primaryTenant, role, ...(credential ? { credential } : {}) },
        async () => (await db.execute(sql`select id from snapshots`)).length,
      )
    expect(await visible()).toBeGreaterThan(0)
    expect(await visible(crypto.randomUUID())).toBe(0)
    expect(await visible(undefined, 'owner', 'somebody')).toBe(0)
  })

  it('records which agent made a change without showing it in history', async () => {
    const agent = await key('Traced ' + sample)
    const note = await add('notes', 'Traced ' + sample, {}, agent.token)
    await edit(note.id, { body: 'By hand' })
    const rows = await db.$client`select credential from revisions where id=${note.id} order by seq`
    expect(rows.map((r) => r['credential'])).toEqual([agent.id, null])
    expect(JSON.stringify(await call('activity?id=' + note.id))).not.toContain(agent.id)
  })

  it('takes a daily snapshot only after a change and removes old ones', async () => {
    const { dailySnapshot, pruneSnapshots } = await import('../packages/core/snapshots')
    const { eachTenant } = await import('../packages/permissions')
    const daily = async () => (await list()).snapshots.filter((s) => s.reason === 'daily').length
    await add('notes', 'Daily ' + sample)
    await eachTenant(dailySnapshot)
    await eachTenant(dailySnapshot)
    expect(await daily()).toBe(1)
    await add('notes', 'Daily again ' + sample)
    await eachTenant(dailySnapshot)
    expect(await daily()).toBe(2)
    await db.$client`update snapshots set created=now()-interval '8 days' where reason='daily'`
    await pruneSnapshots()
    expect(await daily()).toBe(0)
    expect((await list()).snapshots.length).toBeGreaterThan(0)
  })

  it('removes snapshots when an import replaces the workspace', async () => {
    await take()
    await call('import', { workspace: await call('workspace'), replace: true })
    expect((await list()).snapshots).toEqual([])
  })
})
