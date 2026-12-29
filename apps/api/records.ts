import { z } from '@hono/zod-openapi'
import { createMiddleware } from 'hono/factory'
import { compress } from 'hono/compress'
import { and, desc, eq, gt, sql } from 'drizzle-orm'
import { db, records, revisions, config, types } from '../../packages/db'
import { findFeature } from '../../packages/contracts/features'
import {
  state,
  workspaceChanges,
  get,
  save,
  updateSettings,
  Problem,
  define,
  queryRecords,
  installModule,
  setModuleEnabled,
  createOnce,
  dailyNote,
  bulkEdit,
  editCollection,
} from '@lifebase/core/service'
import {
  definition,
  hierarchyEnabled,
  id,
  create,
  patch,
  settings,
  settingsPatch,
  workspace,
  record,
  query,
  key,
  compileObjectSchema,
  history,
  view,
  rule,
} from '../../packages/contracts'
import { moduleSchema } from '@lifebase/module-sdk'
import { app, base, body, ok, params, route, success } from './http'
import { present, one, administrator, cursor, setPresentation } from '../../packages/permissions'
import { metadata, savePersonalView, replacePersonalSettings } from '@lifebase/core/service'
import { isDeepStrictEqual } from 'node:util'
import {
  permits,
  requireAction,
  visibleDefinition,
  globalPermission,
} from '../../packages/permissions/policy'
import { principal } from '../../packages/db'

// The whole workspace travels in one reply, often to a phone. The tag is a cursor that clients send
// back to ask for changes, so keep it as it was.
const zip = compress()
const smaller = createMiddleware(async (c, next) => {
  await zip(c, next)
  const tag = c.res.headers.get('ETag')
  if (tag?.startsWith('W/')) c.res.headers.set('ETag', tag.slice(2))
})
app.use(`${base}/workspace`, smaller)
app.use(`${base}/workspace/changes`, smaller)
app.openapi(
  route('workspace', 'Workspace', 'Read a complete workspace snapshot', 'read', {
    method: 'get',
    path: `${base}/workspace`,
    request: { headers: z.object({ 'if-none-match': z.string().optional() }) },
    responses: { ...ok(workspace), 304: { description: 'Workspace has not changed' } },
  }),
  async (c) => {
    const data = await db.transaction(
      async (tx) => {
        const [row] = await tx.select({ generation: config.generation }).from(config)
        if (!row) throw new Problem('Workspace unavailable', 404)
        const tag = `"${(await cursor(tx))(row.generation)}"`
        c.header('ETag', tag)
        // A proxy that compresses replies marks the tag as weak. It still names the same snapshot.
        return c.req.header('If-None-Match')?.replace(/^W\//, '') === tag ? null : state(tx)
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    )
    return data ? c.json(data, 200) : c.body(null, 304)
  },
)
app.openapi(
  route(
    'workspaceChanges',
    'Workspace',
    'Read changed records since a workspace ETag; reload the snapshot when reset is true',
    'read',
    {
      method: 'get',
      path: `${base}/workspace/changes`,
      request: {
        query: z.object({ since: id.describe('Workspace ETag UUID without quotation marks') }),
      },
      responses: ok(z.object({ generation: id, reset: z.boolean(), records: z.array(record) })),
    },
  ),
  async (c) => c.json(await workspaceChanges(c.req.valid('query').since), 200),
)
app.openapi(
  route('listObjects', 'Objects', 'List object definitions', 'read', {
    method: 'get',
    path: `${base}/objects`,
    responses: ok(z.array(definition)),
  }),
  async (c) =>
    c.json(
      (await db.select().from(types).orderBy(types.slug))
        .filter((x) => permits('schema.read', x.slug))
        .map((x) => visibleDefinition(definition.parse(x.value))),
      200,
    ),
)
app.openapi(
  route('defineObject', 'Objects', 'Create or update an object definition', 'schema', {
    method: 'post',
    path: `${base}/objects`,
    request: body(definition),
    responses: ok(definition),
  }),
  async (c) => c.json(await define(c.req.valid('json')), 200),
)
app.openapi(
  route('objectSchema', 'Objects', 'Discover JSON Schema for writable record data', 'read', {
    method: 'get',
    path: `${base}/objects/{slug}/schema`,
    request: { params: z.object({ slug: key }) },
    responses: ok(z.record(z.string(), z.unknown())),
  }),
  async (c) => {
    const [row] = await db
      .select()
      .from(types)
      .where(eq(types.slug, c.req.valid('param').slug))
    if (!row || !permits('schema.read', row.slug)) throw new Problem('Unknown object type', 404)
    const d = visibleDefinition(definition.parse(row.value))
    const schema = z.toJSONSchema(
      compileObjectSchema({
        ...d,
        fields: d.fields.filter((f) => !['rollup', 'formula'].includes(f.type)),
      }),
      { io: 'input' },
    )
    return c.json(
      {
        ...schema,
        'x-relations': Object.fromEntries(
          d.fields.filter((f) => f.type === 'relation').map((f) => [f.key, f.target]),
        ),
      },
      200,
    )
  },
)
app.openapi(
  route('installModule', 'Objects', 'Install a module transactionally', 'owner', {
    method: 'post',
    path: `${base}/modules`,
    request: body(moduleSchema),
    responses: ok(moduleSchema),
  }),
  async (c) => c.json(await installModule(c.req.valid('json')), 200),
)
app.openapi(
  route('setModuleEnabled', 'Objects', 'Enable or disable all collections in a module', 'owner', {
    method: 'patch',
    path: `${base}/modules/{id}`,
    request: {
      params: z.object({ id: key }),
      ...body(z.strictObject({ enabled: z.boolean() })),
    },
    responses: ok(success),
  }),
  async (c) => c.json(await setModuleEnabled(c.req.valid('param').id, c.req.valid('json').enabled), 200),
)
const page = z.object({
  kind: key.optional(),
  after: id.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
})
app.openapi(
  route('listRecords', 'Records', 'Page through active records by stable ID', 'read', {
    method: 'get',
    path: `${base}/records`,
    request: { query: page },
    responses: ok(z.object({ items: z.array(record), next: id.nullable() })),
  }),
  async (c) => {
    const { kind, after, limit } = c.req.valid('query')
    const rows = await db
      .select({ value: records.value })
      .from(records)
      .where(
        and(
          kind ? eq(records.kind, kind) : undefined,
          after ? gt(records.id, after) : undefined,
          sql`${records.value}->>'trashed'='false'`,
        ),
      )
      .orderBy(records.id)
      .limit(limit + 1)
    return c.json(
      {
        items: await present(rows.slice(0, limit).map((r) => r.value)),
        next: rows.length > limit ? (rows[limit - 1]?.value.id ?? null) : null,
      },
      200,
    )
  },
)
app.openapi(
  route('createRecord', 'Records', 'Create a record', 'write', {
    method: 'post',
    path: `${base}/records`,
    request: {
      ...body(create),
      headers: z.object({
        'idempotency-key': z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe('Retry the same creation safely for 24 hours.'),
      }),
    },
    responses: ok(record),
  }),
  async (c) =>
    c.json(
      await createOnce(c.req.valid('json'), c.var.actor, c.req.valid('header')['idempotency-key']),
      200,
    ),
)
app.openapi(
  route('dailyNote', 'Records', 'Open or create a daily note atomically', 'write', {
    method: 'post',
    path: `${base}/daily`,
    request: body(z.object({ date: z.iso.date(), kind: key.optional() })),
    responses: ok(record),
  }),
  async (c) =>
    c.json(await dailyNote(c.req.valid('json').date, c.var.actor, c.req.valid('json').kind), 200),
)
app.openapi(
  route('bulkEdit', 'Records', 'Edit up to 100 records atomically', 'write', {
    method: 'post',
    path: `${base}/records/bulk`,
    request: body(z.array(z.object({ id, patch })).min(1).max(100)),
    responses: ok(z.array(record)),
  }),
  async (c) => c.json(await bulkEdit(c.req.valid('json'), c.var.actor), 200),
)
app.openapi(
  route('duplicateRecord', 'Records', 'Duplicate a record', 'write', {
    method: 'post',
    path: `${base}/records/{id}/duplicate`,
    request: { params },
    responses: ok(record),
  }),
  async (c) => {
    const r = await get(c.req.valid('param').id)
    requireAction('records.duplicate', r.kind)
    const [row] = await db.select().from(types).where(eq(types.slug, r.kind))
    const d = row?.value
    if (r.folderPath && (!d || !hierarchyEnabled(d))) delete r.folderPath
    const data = { ...r.data }
    const date = findFeature(d, 'daily')?.fields['date']
    if (date) delete data[date]
    return c.json(
      await save(
        {
          ...r,
          data,
          title: r.title.slice(0, 293) + ' (copy)',
          trashed: false,
        },
        c.var.actor,
      ),
      200,
    )
  },
)
app.openapi(
  route('restoreRevision', 'Records', 'Restore a snapshot as a new revision', 'write', {
    method: 'post',
    path: `${base}/records/{id}/revisions/{seq}`,
    request: {
      params: params.extend({ seq: z.coerce.number().int().positive() }),
      ...body(z.object({ version: z.number().int().positive() })),
    },
    responses: ok(record),
  }),
  async (c) => {
    const { id, seq } = c.req.valid('param')
    const [revision] = await db
      .select()
      .from(revisions)
      .where(and(eq(revisions.id, id), eq(revisions.seq, seq)))
    if (!revision) throw new Problem('Revision not found', 404)
    requireAction('records.history.restore', revision.snapshot.kind)
    requireAction('records.history.read', revision.snapshot.kind)
    const current = await get(id)
    requireAction('records.history.restore', current.kind)
    const {
      created: _created,
      updated: _updated,
      id: _id,
      favorite: _favorite,
      ...data
    } = await one(revision.snapshot)
    // Missing paths in pre-hierarchy snapshots mean the record was at the root.
    if (current.folderPath && data.folderPath === undefined) data.folderPath = ''
    return c.json(await save({ ...data, version: c.req.valid('json').version }, c.var.actor, id), 200)
  },
)
app.openapi(
  route('getRecord', 'Records', 'Read a record', 'read', {
    method: 'get',
    path: `${base}/records/{id}`,
    request: { params },
    responses: ok(record),
  }),
  async (c) => c.json(await get(c.req.valid('param').id), 200),
)
app.openapi(
  route('updateRecord', 'Records', 'Edit a record with optional version check', 'write', {
    method: 'patch',
    path: `${base}/records/{id}`,
    request: { params, ...body(patch) },
    responses: ok(record),
  }),
  async (c) => c.json(await save(c.req.valid('json'), c.var.actor, c.req.valid('param').id), 200),
)
app.openapi(
  route('archiveRecord', 'Records', 'Move a record to trash', 'write', {
    method: 'delete',
    path: `${base}/records/{id}`,
    request: { params },
    responses: ok(record),
  }),
  async (c) => c.json(await save({ trashed: true }, c.var.actor, c.req.valid('param').id), 200),
)
app.openapi(
  route('restoreRecord', 'Records', 'Restore a trashed record', 'write', {
    method: 'post',
    path: `${base}/records/{id}/restore`,
    request: { params },
    responses: ok(record),
  }),
  async (c) => c.json(await save({ trashed: false }, c.var.actor, c.req.valid('param').id), 200),
)
app.openapi(
  route('queryRecords', 'Records', 'Filter, sort and compute record properties', 'read', {
    method: 'post',
    path: `${base}/query`,
    request: body(query),
    responses: ok(z.array(record)),
  }),
  async (c) => c.json(await queryRecords(c.req.valid('json')), 200),
)
app.openapi(
  route('activity', 'Workspace', 'Read the latest 100 revisions', 'read', {
    method: 'get',
    path: `${base}/activity`,
    request: { query: z.object({ id: id.optional() }) },
    responses: ok(z.array(history.extend({ seq: z.number(), id }))),
  }),
  async (c) => {
    const target = c.req.valid('query').id
    const entries = await db
      .select()
      .from(revisions)
      .where(target ? eq(revisions.id, target) : undefined)
      .orderBy(desc(revisions.seq))
      .limit(100)
    const visible = entries.filter(
      (x) =>
        permits('records.history.read', x.snapshot.kind) && permits('records.read', x.snapshot.kind),
    )
    const snapshots = await present(visible.map((x) => x.snapshot))
    return c.json(
      visible.map((x, i) => ({ ...x, snapshot: record.parse(snapshots[i]) })),
      200,
    )
  },
)
app.openapi(
  route('replaceSettings', 'Workspace', 'Replace all settings', 'owner', {
    method: 'put',
    path: `${base}/settings`,
    request: body(settings),
    responses: ok(success),
  }),
  async (c) => {
    const input = c.req.valid('json')
    await replacePersonalSettings(input)
    await updateSettings({ rules: input.rules })
    return c.json({ ok: true as const }, 200)
  },
)
app.openapi(
  route('updateSettings', 'Workspace', 'Update only modified settings sections', 'owner', {
    method: 'patch',
    path: `${base}/settings`,
    request: body(settingsPatch),
    responses: ok(success),
  }),
  async (c) => {
    const input = c.req.valid('json')
    if (principal().policy) {
      if (input.views || input.rules) throw new Problem('Settings restricted', 403)
      if (input.prefs) {
        const current = (await metadata()).prefs
        for (const key of ['widgets', 'landscape', 'fullWidth', 'order', 'positions'] as const) {
          if (
            !isDeepStrictEqual(input.prefs[key], current[key]) &&
            !globalPermission(key === 'order' ? 'navigation.manage' : 'dashboards.manage')
          )
            throw new Problem('Settings restricted', 403)
        }
      }
    }
    if (input.rules && !administrator()) throw new Problem('Administrator required', 403)
    if (input.prefs || input.views)
      await replacePersonalSettings(settings.partial().parse(input) as Partial<z.infer<typeof settings>>)
    if (input.rules) await updateSettings({ rules: input.rules })
    const { desktopMode, shortcutsHome, hideShortcuts } = input
    if (desktopMode || shortcutsHome || hideShortcuts !== undefined)
      await setPresentation({ desktopMode, shortcutsHome, hideShortcuts }, (await metadata()).prefs)
    return c.json({ ok: true as const }, 200)
  },
)
for (const resource of ['views', 'rules'] as const) {
  const label = resource === 'views' ? 'View' : 'Rule'
  const schema = resource === 'views' ? view : rule
  const path = `${base}/${resource}`
  app.openapi(
    route(`list${label}s`, 'Workspace', `List ${resource}`, 'read', {
      method: 'get',
      path,
      responses: ok(z.array(schema)),
    }),
    async (c) => {
      return c.json((await metadata())[resource], 200)
    },
  )
  app.openapi(
    route(`save${label}`, 'Workspace', `Create or replace one ${label.toLowerCase()}`, 'owner', {
      method: 'put',
      path,
      request: body(schema),
      responses: ok(success),
    }),
    async (c) => {
      const item = c.req.valid('json')
      if (resource === 'views') {
        await savePersonalView(item.id, view.parse(item))
      } else await editCollection(resource, item.id, rule.parse(item))
      return c.json({ ok: true as const }, 200)
    },
  )
  app.openapi(
    route(`delete${label}`, 'Workspace', `Delete one ${label.toLowerCase()}`, 'owner', {
      method: 'delete',
      path: `${path}/{id}`,
      request: { params },
      responses: ok(success),
    }),
    async (c) => {
      if (resource === 'views') {
        await savePersonalView(c.req.valid('param').id)
      } else await editCollection(resource, c.req.valid('param').id)
      return c.json({ ok: true as const }, 200)
    },
  )
}
