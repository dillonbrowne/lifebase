import { desc, eq, sql, and } from 'drizzle-orm'
import {
  dependencies as recipeDependencies,
  governed as guardFor,
  scope,
  findFeature,
} from '../contracts/features'
import { isDeepStrictEqual } from 'node:util'
import { log } from '../observability'
import { createHash } from 'node:crypto'
import {
  db,
  rootDB,
  config,
  records,
  types,
  persist,
  revisions,
  chunks,
  principal,
  type Tx,
} from '../db'
import {
  administrator,
  allowed,
  personalSettings,
  present,
  requireLevel,
  one,
  cursor,
  setPersonal,
  retainHidden,
} from '../permissions'
import { byIds, definitions, dependencies, pageRecords } from '../db/repository'
import {
  fieldAllowed,
  permits,
  project,
  requireAction,
  rule,
  visibleDefinition,
  globalPermission,
} from '../permissions/policy'
import { checkDefinition, checkMutation, movesRecord } from '../permissions/changes'
import {
  automationAllowed,
  bindAutomation,
  syncAutomations,
  personalRules,
  savePersonalRule,
} from '../permissions/automations'
import {
  compileObjectSchema,
  hierarchyEnabled,
  numericField,
  day,
  record,
  related,
  workspace,
  settings,
  definition,
  viewEnabled,
  type Definition,
  type Entry,
  type Patch,
  type Settings,
  type Workspace,
  type Input,
} from '../contracts'
import { match, select, computeRows } from './query'
import { valueText } from '../contracts/structured'
import { moduleSchema, planModule, ModuleConflict } from '../module-sdk'
import type { z } from 'zod'
import type { query } from '../contracts'
import type { Scope } from '../permissions/scopes'

import { validatePosting } from './finance'
import { refs } from '../contracts/finance'
import { readField } from '../contracts/productivity'
import { sessionError } from '../contracts/training'
export class Problem extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 404 | 409 | 403 | 429 | 503 = 400,
  ) {
    super(message)
  }
}
export class MissingScope extends Problem {
  constructor(
    message: string,
    readonly scope: Scope,
  ) {
    super(message, 403)
  }
}
export async function metadata(client: Tx | typeof db = db, internal = false) {
  const [row] = await client.select().from(config)
  if (!row) throw Error('Workspace not initialized')
  const objects = await definitions(client)
  return {
    ...(await personalSettings(settings.parse(row.value), client, false, objects)),
    ...(internal
      ? {
          rules: row.value.rules.filter(
            (x) =>
              x.profile ||
              (!principal().policy &&
                !principal().credential &&
                ['admin', 'owner'].includes(principal().role)),
          ),
        }
      : principal().policy
        ? { rules: await personalRules(client) }
        : {}),
    objects: internal
      ? objects
      : objects
          .filter(
            (d) =>
              permits('schema.read', d.slug) ||
              (!principal().credential &&
                (permits('records.read', d.slug) || permits('records.create', d.slug))),
          )
          .map(visibleDefinition),
  }
}
export async function state(client: Tx | typeof db = db): Promise<Workspace> {
  if (client === db)
    return db.transaction((tx) => state(tx), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    })
  const meta = await metadata(client)
  return {
    ...meta,
    records: await present(
      (
        await client
          .select()
          .from(records)
          .orderBy(desc(sql`${records.value}->>'updated'`))
      ).map((x) => x.value),
      client,
      meta.objects,
    ),
  }
}
export async function queryRecords(q: z.infer<typeof query>) {
  requireAction('records.read', q.kind)
  for (const k of [q.sort, ...q.filters.map((f) => f.field)])
    if (k && !fieldAllowed(q.kind, ['title', 'tags'].includes(k) ? '$' + k : k))
      throw new Problem('Cannot filter by a restricted property', 403)
  const [row] = await db.select().from(types).where(eq(types.slug, q.kind))
  if (!row) return []
  const d = visibleDefinition(definition.parse(row.value))
  if (principal().policy)
    for (const k of [q.sort, ...q.filters.map((f) => f.field)])
      if (
        k &&
        !['title', 'tags', 'updated', 'created', 'favorite'].includes(k) &&
        !d.fields.some((f) => f.key === k)
      )
        throw new Problem('Cannot filter by a restricted property', 403)
  const { rows, local } = await pageRecords(q, d)
  if (local && rows.length > 5000)
    throw new Problem('Filter to at most 5,000 rows before sorting or filtering computed fields')
  const refs = d.fields.some((f) => f.type === 'rollup')
    ? await present(await byIds(rows.flatMap((r) => related(r, d))))
    : []
  const values = computeRows(await present(rows), d, refs).map((x) => project(x))
  return local ? select(values, q) : values
}
export function setModuleEnabled(id: string, enabled: boolean) {
  if (!administrator() || principal().policy || principal().credential)
    throw new Problem('Workspace administrator required', 403)
  // Change all bound collections together without replacing customized definitions.
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(27414811)`)
    await tx.select({ id: config.id }).from(config).for('update')
    const bound = await tx
      .update(types)
      .set({ value: sql`jsonb_set(${types.value}, '{enabled}', to_jsonb(${enabled}::boolean))` })
      .where(sql`${types.value}->'module'->>'id' = ${id}`)
      .returning({ slug: types.slug })
    if (!bound.length) throw new Problem('Module not installed', 404)
    await tx.update(config).set({ generation: crypto.randomUUID() })
    return { ok: true as const }
  })
}
export function installModule(input: z.input<typeof moduleSchema>) {
  const m = moduleSchema.parse(input)
  return locked(async (tx, w) => {
    const upgrading = !!m.package && Object.keys(m.package.bindings).length > 0
    if (upgrading && (principal().policy || !['owner', 'admin'].includes(principal().role)))
      throw new Problem('Only workspace administrators can attach or upgrade modules', 403)
    let planned: Definition[]
    try {
      planned = planModule(m, w.objects)
    } catch (err) {
      if (err instanceof ModuleConflict) throw new Problem(err.message, 409)
      throw err
    }
    if (principal().policy) {
      if (!globalPermission('modules.install')) throw new Problem('Module access required', 403)
      const { validateBlueprint } = await import('./blueprints')
      const { blueprint } = await import('../contracts/workflows')
      const prior = await validateBlueprint(
        blueprint.parse({ name: m.name, objects: planned, views: m.views }),
      )
      if (m.objects.some((o) => prior.objects[o.slug]) || prior.views.some(Boolean))
        throw new Problem('Module requires new objects and views', 409)
    }
    const [row] = await tx.select().from(config)
    w.views = (await personalSettings(settings.parse(row?.value), tx, true)).views
    for (const value of planned) {
      const original = w.objects.findIndex((d) => d.slug === value.slug)
      if (original >= 0) {
        if (!upgrading) throw new Problem(`${value.label} already exists`, 409)
        const guard = guardFor(value)
        const prior = guardFor(w.objects[original])
        if (prior && !isDeepStrictEqual(prior, guard))
          throw new Problem('Cannot replace a governed capability', 409)
        if (!prior && guard) {
          // Binding a populated object must not silently approve standards or
          // establish an unvalidated ledger, including records hidden by RLS.
          const { type: source, fields } = guard
          const status = fields['status'] ?? 'status'
          const digits = fields['last_four'] ?? 'last_four'
          const invalid =
            await rootDB.execute(sql`select 1 from records where tenant=${principal().tenant}
            and kind=${value.slug} and (
              (${source === 'standards'} and value->'data'->>${status}::text='Approved')
              or (${source === 'transactions'} and value->'data'->>${status}::text='Posted')
              or (${['accounts', 'credit_cards'].includes(source)} and
                coalesce(value->'data'->>${digits}::text,'') !~ '^([0-9]{4})?$')
            ) limit 1`)
          if (invalid.length)
            throw new Problem(
              'Adoption requires draft transactions, unapproved standards and only four-digit payment identifiers.',
              409,
            )
        }
        await tx.update(types).set({ value }).where(eq(types.slug, value.slug))
        w.objects[original] = value
      } else {
        await tx.insert(types).values({ slug: value.slug, value })
        w.objects.push(value)
      }
    }
    for (const d of planned)
      for (const f of d.fields)
        if (f.type === 'relation' && f.target && !w.objects.some((x) => x.slug === f.target))
          throw new Problem('Unknown relation target')
    checkDependencies(w.objects)
    for (const v of m.views) {
      if (!viewEnabled(w.objects, v) || w.views.some((x) => x.id === v.id))
        throw new Problem('Invalid or duplicate view')
      w.views.push(v)
    }
    await setPersonal({ views: w.views })
    return { ...m, objects: planned }
  })
}
export async function get(id: string) {
  const [row] = await db.select().from(records).where(eq(records.id, id))
  if (!row) throw new Problem('Record not found', 404)
  return one(row.value)
}
function validate(r: Entry, w: Workspace) {
  const d = w.objects.find((d) => d.slug === r.kind)
  if (!d) throw new Problem(`Unknown type: ${r.kind}`)
  compileObjectSchema(d).parse(r.data)
  const log = findFeature(d, 'performance')
  if (log) {
    const message = sessionError(scope(d, log), r)
    if (message) throw new Problem(message)
  }
  for (const to of related(r, d)) {
    if (to === r.id || !w.records.some((x) => x.id === to)) throw new Problem('Invalid relation')
  }
  for (const f of d.fields) {
    const ids = r.data[f.key]
    if (
      f.type === 'relation' &&
      f.target &&
      Array.isArray(ids) &&
      ids.some((id) => !w.records.find((x) => x.id === id && x.kind === f.target))
    )
      throw new Problem(`Expected ${f.target} in ${f.label}`)
  }
  const seen = new Set([r.id])
  let parent = r.parent
  while (parent) {
    if (seen.has(parent)) throw new Problem('A page cannot be its own ancestor')
    seen.add(parent)
    parent = w.records.find((x) => x.id === parent)?.parent ?? null
  }
}
async function locked<T>(fn: (tx: Tx, w: Workspace) => Promise<T>, preview = false) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(27414811)`)
    await tx.select({ id: config.id }).from(config).for('update')
    const result = await fn(tx, await state(tx))
    if (!preview && result !== false) await tx.update(config).set({ generation: crypto.randomUUID() })
    return result
  })
}
export const updateSettings = (value: { [K in keyof Settings]?: Settings[K] | undefined }) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select id from workspace for update`)
    if (value.rules) await syncAutomations(tx, value.rules)
    await tx
      .update(config)
      .set({
        value: sql`${config.value} || ${JSON.stringify(value)}::jsonb`,
        generation: crypto.randomUUID(),
      })
      .where(eq(config.id, 1))
  })
export async function addField(kind: string, field: Definition['fields'][number]) {
  requireAction('schema.fields.create', kind)
  requireAction('schema.read', kind)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(27414811)`)
    const [row] = await tx.select().from(types).where(eq(types.slug, kind))
    if (!row) throw new Problem('Object unavailable', 404)
    return visibleDefinition(
      await define(definition.parse({ ...row.value, fields: [...row.value.fields, field] })),
    )
  })
}
export async function saveDashboard(
  input: Pick<Settings['prefs'], 'widgets' | 'fullWidth' | 'landscape'>,
) {
  if (!globalPermission('dashboards.manage')) throw new Problem('Dashboard permission required', 403)
  await db.execute(sql`select id from workspace for update`)
  const [row] = await db.select().from(config)
  const base = await personalSettings(settings.parse(row?.value), db, true)
  await setPersonal({ prefs: { ...base.prefs, ...input } })
  return { ok: true as const }
}
function checkDependencies(objects: Definition[]) {
  for (const d of objects) {
    const issue = recipeDependencies(d, objects)
    if (issue) throw new Problem(issue, 409)
  }
}
export function define(d: Definition, migrated: string[] = [], batch: string[] = []) {
  return locked(async (tx, w) => {
    const [before] = await tx.select().from(types).where(eq(types.slug, d.slug))
    if (!before && d.module) throw new Problem('Use the module installer to create bindings', 403)
    if (
      !before &&
      principal().policy &&
      (
        await rootDB.execute(
          sql`select 1 from object_types where tenant=${principal().tenant} and slug=${d.slug}`,
        )
      ).length
    )
      throw new Problem('Object unavailable', 403)
    checkDefinition(d, before?.value)
    if (
      principal().policy &&
      before &&
      ((!d.enabled && before.value.enabled) ||
        before.value.fields.some(
          (old) =>
            !d.fields.some(
              (f) =>
                f.key === old.key &&
                f.type === old.type &&
                old.options.every((x) => f.options.includes(x)),
            ),
        ) ||
        d.fields.some(
          (f) => f.required && !before.value.fields.some((old) => old.key === f.key && old.required),
        ))
    )
      throw new Problem('Submit this structural change for approval', 403)
    w.objects = [...w.objects.filter((x) => x.slug !== d.slug), d]
    if (!principal().policy) checkDependencies(w.objects)
    if (!principal().policy) for (const r of w.records.filter((x) => x.kind === d.slug)) validate(r, w)
    // Schema edits affect private pages too. Check their stored properties
    // under the schema barrier without exposing values or validation details.
    const schema = compileObjectSchema(d)
    const tenant = principal().tenant
    const properties = await rootDB.execute<{ data: Entry['data'] }>(
      sql`select value->'data' as data from records where tenant=${tenant} and kind=${d.slug} and not(id=any(${'{' + migrated.join(',') + '}'}::uuid[]))`,
    )
    if (properties.some((r) => !schema.safeParse(r.data).success))
      throw new Problem('This definition is incompatible with existing records.', 409)
    for (const f of d.fields) {
      if (f.type !== 'relation' || !f.target) continue
      if (!batch.includes(f.target) && !w.objects.some((x) => x.slug === f.target))
        throw new Problem('Unknown relation target')
      const invalid =
        await rootDB.execute(sql`select 1 from records r cross join lateral jsonb_array_elements_text(r.value->'data'->${f.key}::text) ref
        where r.tenant=${tenant} and r.kind=${d.slug} and not(r.id=any(${'{' + migrated.join(',') + '}'}::uuid[])) and not exists(select from records t where t.tenant=r.tenant and t.id=ref.value::uuid and t.kind=${f.target}) limit 1`)
      if (invalid.length)
        throw new Problem('An existing relation requires a different target type.', 409)
    }
    if (before) await tx.update(types).set({ value: d }).where(eq(types.slug, d.slug))
    else await tx.insert(types).values({ slug: d.slug, value: d })
    return d
  })
}
type RelatedTask = { kind: string; status: string; due: string; title: string }
function taskDestination(objects: Definition[], kind = 'tasks') {
  const d = objects.find((o) => o.enabled && o.slug === kind)
  const fields = findFeature(d, 'completion')?.fields
  if (fields?.['status'] && fields['due']) return { kind, status: fields['status'], due: fields['due'] }
  return undefined
}
async function applyRules(tx: Tx, w: Workspace, r: Entry, event: string, tasks: RelatedTask[]) {
  const personal = await personalRules(tx)
  for (const rule of [...w.rules.filter((x) => !personal.some((y) => y.id === x.id)), ...personal]) {
    if (!rule.enabled || rule.kind !== r.kind || rule.event !== event) continue
    const delegated = personal.includes(rule)
    const definition = w.objects.find((x) => x.slug === r.kind)
    const binding = guardFor(definition)
    const governed =
      binding?.type === 'standards'
        ? 'codex.approve'
        : binding?.type === 'transactions'
          ? 'finance.post'
          : undefined
    const status = binding?.fields['status'] ?? 'status'
    const protectedWrite =
      governed &&
      rule.action !== 'task' &&
      (r.data[status] === (governed === 'finance.post' ? 'Posted' : 'Approved') ||
        (rule.action === 'set' && rule.field === status))
    const task = rule.action === 'task' ? taskDestination(w.objects, rule.destination) : undefined
    const permitted = await automationAllowed(
      tx,
      rule,
      r,
      event === 'created',
      delegated,
      protectedWrite ? governed : undefined,
      task,
    )
    if (rule.profile || delegated)
      await tx.execute(sql`insert into audit_events(credential,operation,resource,decision)
      values(${rule.id},'automation.run',${r.id},${permitted ? 'allowed' : 'denied'})`)
    if (!permitted || (rule.filter && !match(r, rule.filter))) continue
    const value = rule.value.replaceAll('{{title}}', () => r.title)
    if (rule.action === 'tag') r.tags = [...new Set([...r.tags, value])]
    if (task) tasks.push({ ...task, title: value })
    if (rule.action === 'set') {
      const f = w.objects.find((x) => x.slug === r.kind)?.fields.find((f) => f.key === rule.field)
      r.data[rule.field] =
        f?.type === 'checkbox' ? value === 'true' : f && numericField(f) ? Number(value) : value
    }
  }
}
function fresh(data: Patch) {
  const now = new Date().toISOString()
  return record.parse({ ...data, id: crypto.randomUUID(), version: 1, created: now, updated: now })
}
async function write(
  tx: Tx,
  w: Workspace,
  p: Patch,
  actor: string,
  id?: string,
  daily = false,
  changes?: string[],
  canonical?: Entry,
) {
  const old = id ? w.records.find((x) => x.id === id) : undefined
  if (id && !old) throw new Problem('Record not found', 404)
  p = checkMutation(p, old, canonical)
  if (old && p.version && old.version !== p.version)
    throw new Problem('This page changed elsewhere. Reload before saving.', 409)
  if (old && !principal().job) {
    if (p.trashed !== undefined && !allowed('records:delete'))
      throw new MissingScope('Deletion scope required', 'records:delete')
    if (p.favorite !== undefined) {
      if (p.favorite)
        await tx.execute(sql`insert into stars(record) values(${old.id}) on conflict do nothing`)
      else await tx.execute(sql`delete from stars where record=${old.id} and principal=lb_user()`)
      if (Object.keys(p).every((k) => ['version', 'favorite'].includes(k)))
        return { ...old, favorite: p.favorite }
    }
    await requireLevel(old.id, movesRecord(p, old) ? 4 : 3, tx)
  }
  if (p.parent && p.parent !== old?.parent) {
    await requireLevel(p.parent, 3, tx)
    if (canonical?.parent && !old?.parent) throw new Problem('Parent unavailable', 403)
  }
  if (p.body !== undefined && p.doc === undefined) p.doc = null
  const r = old
    ? record.parse({
        ...old,
        ...p,
        ...(canonical && p.data === undefined && rule(old.kind)?.readFields
          ? { data: { ...canonical.data, ...old.data } }
          : {}),
        version: old.version + 1,
        updated: new Date().toISOString(),
      })
    : fresh(p)
  const event = daily
    ? 'daily'
    : !old
      ? 'created'
      : old.trashed && !r.trashed
        ? 'restored'
        : r.trashed
          ? 'trashed'
          : 'updated'
  const tasks: RelatedTask[] = []
  if (!r.trashed) await applyRules(tx, w, r, event, tasks)
  if (
    daily &&
    !tasks.length &&
    JSON.stringify(r.data) === JSON.stringify(old?.data) &&
    JSON.stringify(r.tags) === JSON.stringify(old?.tags)
  )
    return r
  if (changes) {
    const d = w.objects.find((d) => d.slug === r.kind)
    if (!d) throw new Problem('Unknown object type')
    compileObjectSchema(d).parse(r.data)
    w.records = await dependencies(tx, r, d)
  }
  if (p.parent && p.parent !== old?.parent) {
    const parent = w.records.find((x) => x.id === p.parent)
    if (parent && !permits('records.read', parent.kind)) throw new Problem('Parent unavailable', 403)
    if (parent?.trashed) throw new Problem('Restore the parent before nesting records')
  }
  validate(record.parse(r), w)
  if (old && !canonical) {
    const [source] = await tx
      .select({ value: records.value })
      .from(records)
      .where(eq(records.id, old.id))
      .for('update')
    canonical = source?.value
  }
  if (old && old.kind !== r.kind) {
    if (canonical && JSON.stringify(canonical.data) !== JSON.stringify(old.data))
      throw new Problem('A restricted relation prevents conversion.', 409)
    const inbound =
      await rootDB.execute(sql`select 1 from records source join object_types t on t.tenant=source.tenant and t.slug=source.kind
      cross join lateral jsonb_array_elements(t.value->'fields') f where source.tenant=${principal().tenant}
      and f->>'type'='relation' and f->>'target'=${old.kind} and (source.value->'data'->(f->>'key')) @> ${JSON.stringify([r.id])}::jsonb limit 1`)
    if (inbound.length) throw new Problem('Remove incoming typed relations before converting this page.')
    const updated = { ...w, records: w.records.map((x) => (x.id === r.id ? r : x)) }
    for (const other of w.records) {
      const type = w.objects.find((x) => x.slug === other.kind)
      if (type && related(other, type).includes(r.id)) validate(other, updated)
    }
  }
  const def = w.objects.find((x) => x.slug === r.kind)
  if (
    def &&
    p.folderPath !== undefined &&
    (old?.folderPath ?? '') !== p.folderPath &&
    !hierarchyEnabled(def)
  )
    throw new Problem('Enable hierarchy before assigning folders')
  const stored = canonical && old && def ? retainHidden(canonical, old, r, def) : r
  await validatePosting(tx, w.objects, stored, canonical ?? old)
  await persist(tx, stored, actor, event)
  changes?.push(r.id)
  w.records = [r, ...w.records.filter((x) => x.id !== id)]
  for (const { title, kind, status, due } of tasks) {
    if (!allowed('records:create'))
      throw new MissingScope('Task creation scope required', 'records:create')
    requireAction('records.create', kind)
    const task = fresh({
      title,
      kind,
      links: [{ to: r.id, label: 'Source' }],
      data: { [status]: 'To do', [due]: day() },
    })
    checkMutation(task)
    validate(task, w)
    await persist(tx, task, 'Automation', 'created')
    changes?.push(task.id)
  }
  const recurring = findFeature(def, 'recurrence')
  const { repeat: frequency = 'repeat', due = 'due', status = 'status' } = recurring?.fields ?? {}
  const repeat = r.data[frequency]
  if (
    recurring &&
    def?.enabled &&
    repeat &&
    old &&
    old.data[status] !== 'Done' &&
    r.data[status] === 'Done'
  ) {
    if (!allowed('records:create'))
      throw new MissingScope('Task creation scope required', 'records:create')
    requireAction('records.create', r.kind)
    if (rule(r.kind)?.readFields || rule(r.kind)?.writeFields || guardFor(def))
      throw new Problem('Recurrence requires full task fields', 403)
    const date = new Date(valueText(r.data[due] ?? day()) + 'T12:00:00')
    if (repeat === 'Monthly') {
      const due = date.getDate()
      date.setMonth(date.getMonth() + 2, 0)
      date.setDate(Math.min(due, date.getDate()))
    } else date.setDate(date.getDate() + (repeat === 'Weekly' ? 7 : 1))
    const next = fresh({ ...r, data: { ...r.data, [status]: 'To do', [due]: day(date) } })
    validate(next, w)
    const created = await tx.execute(
      sql`insert into recurrence(source,successor) values(${r.id},${next.id}) on conflict do nothing returning source`,
    )
    if (created.length) {
      await persist(tx, next, 'Recurrence', 'created')
      changes?.push(next.id)
    }
  }
  return r
}
export function save(p: Patch, actor: string, id?: string) {
  // A type conversion can invalidate inbound typed references. Serialize it with schema operations.
  if (id && p.kind)
    return locked(async (tx, w) => {
      if (w.records.some((r) => r.id === id && r.kind === p.kind)) {
        const { kind: _kind, ...changes } = p
        return one(await saveOne(tx, changes, actor, id), tx)
      }
      await requireLevel(id, 4, tx)
      // Validate against the actual definitions, not the caller's schema.read projection.
      if (principal().policy) w.objects = await definitions(tx)
      return one(await write(tx, w, p, actor, id), tx)
    })
  return db.transaction(async (tx) => one(await saveOne(tx, p, actor, id), tx))
}
export function createOnce(
  input: Input,
  actor: string,
  key?: string,
  occurrence?: { field: string; source: string },
) {
  if (!key) return save(input, actor)
  const payload = createHash('sha256').update(JSON.stringify(input)).digest('hex')
  const token = JSON.stringify([principal().id, principal().credential ?? actor, key])
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
    // The lifetime of an occurrence exceeds the HTTP retry window. Serialize
    // starts from different devices and credentials of the same principal.
    if (occurrence) {
      await tx.execute(sql`select pg_advisory_xact_lock(27414816,hashtext(${occurrence.source}))`)
      const [found] = await tx
        .select()
        .from(records)
        .where(
          and(
            eq(records.kind, input.kind),
            eq(records.owner, principal().id),
            sql`${records.value}->>'trashed'='false' and ${records.value}->'data'->${occurrence.field}::text @> ${JSON.stringify([occurrence.source])}::jsonb`,
          ),
        )
      if (found) return one(found.value, tx)
    }
    await tx.execute(sql`select pg_advisory_xact_lock(27414814,hashtext(${token}))`)
    await tx.execute(sql`delete from request_keys where created < now()-interval '24 hours'`)
    const [prior] = await tx.execute<{ payload: string; value: Entry }>(
      sql`select payload,value from request_keys k join records r on k.record=r.id where key=${token}`,
    )
    if (prior) {
      if (prior.payload !== payload)
        throw new Problem('Idempotency key already used for another request', 409)
      return one(prior.value, tx)
    }
    const r = await saveOne(tx, input, actor)
    await tx.execute(
      sql`insert into request_keys(key,payload,record) values(${token},${payload},${r.id})`,
    )
    return one(r, tx)
  })
}
/** Create several records together. With `nest`, the first one contains the rest. */
export function createBatch(
  inputs: Input[],
  actor: string,
  { key, nest = false }: { key?: string | undefined; nest?: boolean } = {},
) {
  if (inputs.length > (principal().bulk ?? 100))
    throw new Problem('Credential batch limit exceeded', 403)
  const payload = createHash('sha256')
    .update(JSON.stringify([inputs, nest]))
    .digest('hex')
  const token = JSON.stringify([principal().id, principal().credential ?? actor, 'batch', key])
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
    if (key) {
      await tx.execute(sql`select pg_advisory_xact_lock(27414814,hashtext(${token}))`)
      await tx.execute(sql`delete from request_keys where created < now()-interval '24 hours'`)
      const prior = await tx.execute<{ payload: string; value: Entry }>(
        sql`select payload,value from request_keys k join records r on k.record=r.id
          where key in (${sql.join(
            inputs.map((_, i) => sql`${token + i}`),
            sql`,`,
          )}) order by substring(key from ${token.length + 1}::int)::int`,
      )
      if (prior.length) {
        if (prior.length !== inputs.length || prior.some((x) => x.payload !== payload))
          throw new Problem('Idempotency key already used for another request', 409)
        return present(
          prior.map((x) => x.value),
          tx,
        )
      }
    }
    const result: Entry[] = []
    for (const [i, input] of inputs.entries()) {
      const parent = nest && result[0] ? { parent: result[0].id } : {}
      const r = await saveOne(tx, { ...input, ...parent }, actor)
      result.push(r)
      if (key)
        await tx.execute(
          sql`insert into request_keys(key,payload,record) values(${token + i},${payload},${r.id})`,
        )
    }
    return present(result, tx)
  })
}
export function dailyNote(date: string, actor: string, kind = 'journal') {
  requireAction('records.create', kind)
  requireAction('records.read', kind)
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
    await tx.execute(sql`select pg_advisory_xact_lock(27414815,hashtext(${date}))`)
    const [d] = await tx.select().from(types).where(eq(types.slug, kind))
    const field = d?.value.enabled && findFeature(d.value, 'daily')?.fields['date']
    if (!field || !fieldAllowed(kind, field)) throw new Problem('Journal date access required', 403)
    const [found] = await tx
      .select()
      .from(records)
      .where(
        and(
          eq(records.kind, kind),
          eq(records.owner, principal().id),
          sql`${records.value}->>'trashed'='false' and ${records.value}->'data'->>${field}::text=${date}`,
        ),
      )
    if (found) return one(found.value, tx)
    const title = new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', {
      dateStyle: 'long',
      timeZone: 'UTC',
    })
    return one(
      await saveOne(tx, { kind, title, data: { [field]: date }, body: d?.value.template ?? '' }, actor),
      tx,
    )
  })
}
export function bulkEdit(changes: { id: string; patch: Patch }[], actor: string) {
  if (changes.length > (principal().bulk ?? 100))
    throw new Problem('Credential batch limit exceeded', 403)
  if (new Set(changes.map((x) => x.id)).size !== changes.length)
    throw new Problem('Duplicate ID in batch')
  if (changes.some((x) => x.patch.kind)) throw new Problem('Convert record types individually')
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
    if (changes.some((x) => x.patch.parent !== undefined))
      await tx.execute(sql`select pg_advisory_xact_lock(27414812)`)
    const result = new Map<string, Entry>()
    const sorted = [...changes].sort((a, b) => a.id.localeCompare(b.id))
    for (const { id } of sorted) {
      const [target] = await tx
        .select({ kind: records.kind })
        .from(records)
        .where(eq(records.id, id))
        .for('update')
      if (target) requireAction('records.bulk', target.kind)
    }
    for (const { id, patch } of sorted) result.set(id, await saveOne(tx, patch, actor, id))
    return present(
      changes.map((x) => record.parse(result.get(x.id))),
      tx,
    )
  })
}
export function editCollection<K extends 'views' | 'rules'>(
  section: K,
  id: string,
  value?: Settings[K][number],
) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
    const [row] = await tx.select().from(config).for('update')
    const current = settings.parse(row?.value)
    if (value) {
      const [kind] = await tx.select().from(types).where(eq(types.slug, value.kind))
      if (!kind) throw new Problem('Unknown object type')
      if (
        'action' in value &&
        value.action === 'task' &&
        value.enabled &&
        !taskDestination(await definitions(tx), value.destination)
      )
        throw new Problem('Choose an enabled task destination')
    }
    if (section === 'rules' && principal().policy)
      return savePersonalRule(tx, id, settings.shape.rules.element.optional().parse(value))
    const items = current[section].filter((x) => x.id !== id)
    if (value) items.push(value)
    else if (items.length === current[section].length) throw new Problem('Item not found', 404)
    const next = settings.parse({ ...current, [section]: items })
    if (section === 'rules') {
      const item = next.rules.find((x) => x.id === id)
      if (item) await bindAutomation(tx, item)
      else await tx.execute(sql`delete from rule_bindings where id=${id}`)
    }
    await tx.update(config).set({ value: next, generation: crypto.randomUUID() })
  })
}
export async function replacePersonalSettings(input: Partial<Settings>) {
  if (!input.views) return setPersonal(input)
  const [row] = await db.select().from(config).for('update')
  const objects = await definitions(db)
  const current = await personalSettings(settings.parse(row?.value), db, true)
  const dormant = current.views.filter((v) => !viewEnabled(objects, v))
  const views = [...input.views, ...dormant]
  if (
    input.views.some((v) => !viewEnabled(objects, v)) ||
    new Set(views.map((v) => v.id)).size !== views.length
  )
    throw new Problem('Duplicate view or unavailable layout')
  await setPersonal({ ...input, views })
}
export async function savePersonalView(id: string, next?: Settings['views'][number]) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(config).for('update')
    const base = settings.parse(row?.value)
    const { views } = await personalSettings(base, tx, true)
    const prior = views.find((v) => v.id === id)
    if (prior) {
      requireAction('views.read', prior.kind)
      requireAction(next ? 'views.update' : 'views.delete', prior.kind)
      if (!(await personalSettings(base, tx)).views.some((x) => x.id === id))
        throw new Problem('View unavailable', 404)
    } else if (!next) throw new Problem('View unavailable', 404)
    if (next) {
      requireAction(prior ? 'views.update' : 'views.create', next.kind)
      if (!viewEnabled(await definitions(tx), next)) throw new Problem('Layout unavailable')
      for (const k of [next.sort, next.group, ...next.columns, ...next.filters.map((x) => x.field)])
        if (k && !fieldAllowed(next.kind, ['tags', 'title'].includes(k) ? '$' + k : k))
          throw new Problem('Restricted property', 403)
    }
    await setPersonal({ views: [...views.filter((v) => v.id !== id), ...(next ? [next] : [])] })
  })
}
async function saveOne(tx: Tx, p: Patch, actor: string, id?: string) {
  // Independent edits share the schema barrier. Only reparenting needs exclusive tree access.
  await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
  if (id && p.parent !== undefined) await tx.execute(sql`select pg_advisory_xact_lock(27414812)`)
  const starOnly =
    p.favorite !== undefined && Object.keys(p).every((k) => k === 'favorite' || k === 'version')
  if (id && !starOnly) {
    await requireLevel(id, 3, tx)
    if (principal().policy) {
      const [target] = await tx.select({ kind: records.kind }).from(records).where(eq(records.id, id))
      if (!target) throw new Problem('Record unavailable', 404)
      requireAction(
        p.trashed === undefined ? 'records.update' : p.trashed ? 'records.archive' : 'records.restore',
        target.kind,
      )
    }
  }
  const query = id ? tx.select({ value: records.value }).from(records).where(eq(records.id, id)) : null
  const old = query ? await (starOnly ? query : query.for('update')) : []
  const meta = await metadata(tx, true)
  const w = {
    ...meta,
    records: await present(
      old.map((x) => x.value),
      tx,
      meta.objects,
    ),
  }
  const changes: string[] = []
  const result = await write(tx, w, p, actor, id, false, changes, old[0]?.value)
  if (!changes.length) changes.push(result.id)
  if (p.parent !== undefined && id && p.parent !== old[0]?.value.parent) {
    await tx.update(config).set({ generation: crypto.randomUUID() })
    return result
  }
  const next = crypto.randomUUID()
  // Link tags in commit order, including automation and recurrence side effects.
  await tx.execute(sql`insert into workspace_changes(previous,next,ids)
    select generation,${next},${'{' + changes.join(',') + '}'}::uuid[] from workspace where id=1 for update`)
  await tx.update(config).set({ generation: next })
  return result
}
export async function workspaceChanges(since: string) {
  return db.transaction(
    async (tx) => {
      const [row] = await tx.select({ generation: config.generation }).from(config)
      if (!row) throw Error('Workspace not initialized')
      const transform = await cursor(tx)
      const generation = transform(row.generation)
      if (generation === since) return { generation, reset: false, records: [] }
      const steps = await tx.execute<{ next: string; ids: string[] }>(sql`
      with recursive chain as (
        select next,ids,1 as n from workspace_changes where previous=${transform(since)}
        union all select c.next,c.ids,n+1 from workspace_changes c join chain on c.previous=chain.next where n<100
      ) select next,ids from chain order by n`)
      if (steps.at(-1)?.next !== row.generation) return { generation, reset: true, records: [] }
      return {
        generation,
        reset: false,
        records: await present(
          await byIds(
            steps.flatMap((s) => s.ids),
            tx,
          ),
          tx,
        ),
      }
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
}
export function syncSource(source: string, p: Patch) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock_shared(27414811)`)
    await tx.execute(sql`select pg_advisory_xact_lock(27414813,hashtext(${source}))`)
    const [current] = await tx.execute<{ value: Entry }>(
      sql`select value from source_records join records using(id) where source=${source} for update of records`,
    )
    if (current) {
      const r = current.value
      if (r.trashed || r.kind !== p.kind || source.startsWith('mail:')) return 0
      const data = { ...r.data, ...p.data }
      if (r.title === p.title && r.body === p.body && JSON.stringify(data) === JSON.stringify(r.data))
        return 0
      await saveOne(tx, { title: p.title, body: p.body ?? '', data, version: r.version }, 'Sync', r.id)
    } else {
      const r = await saveOne(tx, p, 'Sync')
      await tx.execute(sql`insert into source_records(source,id) values(${source},${r.id})`)
    }
    return 1
  })
}
export async function runDaily() {
  const [current] = await db.select({ last: config.lastRun }).from(config)
  if (current?.last === day()) return
  await locked(async (tx, w) => {
    const [row] = await tx.select({ last: config.lastRun }).from(config)
    if (row?.last === day()) return false
    await tx.execute(sql`delete from workspace_changes where created<now()-interval '1 day'`)
    for (const r of w.records)
      if (
        !r.trashed &&
        w.rules.some((x) => x.enabled && x.event === 'daily' && x.kind === r.kind) &&
        (
          await tx.execute(
            sql`select 1 from records where id=${r.id} and (owner_id=lb_user() or lb_level(id)>=3)`,
          )
        ).length
      )
        await write(tx, w, {}, 'Automation', r.id, true)
    await tx.update(config).set({ lastRun: day() })
    return true
  })
}
export async function restore(
  input: Workspace,
  replace: boolean,
  preview = false,
  stage?: (tx: Tx) => Promise<void>,
) {
  const incoming = workspace.parse(input)
  const count = await locked(async (tx, old) => {
    const w = replace
      ? incoming
      : {
          ...old,
          objects: [
            ...old.objects,
            ...incoming.objects.filter((d) => !old.objects.some((x) => x.slug === d.slug)),
          ],
          records: [...old.records, ...incoming.records],
        }
    if (new Set(w.records.map((x) => x.id)).size !== w.records.length)
      throw new Problem('Duplicate record ID', 409)
    if (!w.objects.length || new Set(w.objects.map((d) => d.slug)).size !== w.objects.length)
      throw new Problem('Missing or duplicate objects')
    const imported = new Map(incoming.records.map((r) => [r.id, r]))
    checkDependencies(w.objects)
    const dailyKeys = new Map(w.objects.map((d) => [d.slug, findFeature(d, 'daily')?.fields['date']]))
    const days = new Set<string>()
    if (!replace && incoming.records.some((r) => dailyKeys.get(r.kind))) {
      for (const row of await tx.execute<{ kind: string; daily_date: string }>(
        sql`select kind,daily_date from records where owner_id=lb_user() and daily_date is not null`,
      ))
        days.add(`${row.kind}:${row.daily_date}`)
    }
    const offsets = new Set<string>()
    const corrections = new Set<string>()
    for (const r of incoming.records) {
      validate(r, w)
      const key = dailyKeys.get(r.kind)
      const value = key && r.data[key]
      if (!r.trashed && typeof value === 'string' && value) {
        const date = `${r.kind}:${value}`
        if (days.has(date)) throw new Problem('Duplicate daily record in import', 409)
        days.add(date)
      }
      const d = w.objects.find((x) => x.slug === r.kind)
      const guard = guardFor(d)
      if (!d || !guard) continue
      await validatePosting(tx, w.objects, r, undefined, imported)
      if (guard.type === 'transactions' && readField(scope(d, guard), r, 'status') === 'Posted') {
        const [target] = refs(scope(d, guard), r, 'reverses')
        if (target) {
          if (offsets.has(target)) throw new Problem('Duplicate reversal in import', 409)
          offsets.add(target)
          corrections.add(r.id)
        }
      }
    }
    if (preview) return incoming.records.length
    if (stage) await stage(tx)
    if (replace) {
      if (
        (await tx.execute(sql`select 1 from members where tenant=lb_tenant() and principal<>lb_user()`))
          .length
      )
        throw new Problem('Replacement requires an unshared workspace.', 403)
      await tx.delete(chunks)
      // Snapshots point at the history this removes.
      await tx.execute(sql`delete from snapshots`)
      await tx.delete(revisions)
      await tx.delete(records)
      await tx.delete(types)
      await tx.execute(sql`delete from personal where principal=lb_user()`)
      await tx.execute(
        sql`insert into personal(prefs,views) values(${JSON.stringify(w.prefs)}::jsonb,${JSON.stringify(w.views)}::jsonb)`,
      )
      await syncAutomations(tx, w.rules)
      await tx.update(config).set({ value: { prefs: w.prefs, views: w.views, rules: w.rules } })
    }
    for (const value of w.objects)
      await tx.insert(types).values({ slug: value.slug, value }).onConflictDoNothing()
    // A portable archive may be sorted newest first; insert originals before
    // their corrections so the ledger foreign key remains valid.
    const ordered = corrections.size
      ? incoming.records.toSorted(
          (a, b) => Number(corrections.has(a.id)) - Number(corrections.has(b.id)),
        )
      : incoming.records
    for (const r of ordered) {
      await persist(tx, r, 'Import', 'imported')
      for (const tag of r.tags)
        if (/^(ics|vcf|mail|notion):[a-f0-9]{24}$/.test(tag))
          await tx.execute(
            sql`insert into source_records(source,id) values(${tag},${r.id}) on conflict do nothing`,
          )
    }
    return incoming.records.length
  }, preview)
  if (!preview && count >= 1000) {
    // Flush pending GIN entries after large loads, outside the restore transaction.
    await db.$client`vacuum analyze records`.catch(() => log('warn', 'db.maintenance'))
  }
  return count
}
