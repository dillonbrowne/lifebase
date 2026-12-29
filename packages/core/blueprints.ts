import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { blueprint } from '../contracts/workflows'
import { definition, key, type Definition, compileObjectSchema, type Entry } from '../contracts'
import { principal, db, scoped, rootDB, persist } from '../db'
import { checkDefinition } from '../permissions/changes'
import { requireAction, permits, rule, fieldAllowed } from '../permissions/policy'
import { reload } from '../permissions/live'
import {
  personalSettings,
  setPersonal,
  allowed,
  administrator,
  changed,
  requireLevel,
} from '../permissions'
import { define, MissingScope, Problem } from './service'
import { settings, enabledLayouts } from '../contracts'

type Blueprint = z.infer<typeof blueprint>
async function baseline(input: Blueprint) {
  const rows = await rootDB.execute<{ slug: string; uid: string; version: number; value: Definition }>(
    sql`select slug,uid,version,value from object_types where tenant=${principal().tenant}`,
  )
  const [workspace] = await db.execute(sql`select value from workspace`)
  const views = (await personalSettings(settings.parse(workspace?.['value']), db, true)).views
  const targets = new Set([
    ...input.objects.map((d) => d.slug),
    ...input.views.map((v) => v.kind),
    ...input.objects.flatMap((d) => d.fields.map((f) => f.target).filter(Boolean)),
  ])
  return {
    objects: Object.fromEntries(
      [...targets].map((slug) => [slug, rows.find((r) => r.slug === slug) ?? null]),
    ),
    views: input.views.map((v) => views.find((x) => x.id === v.id) ?? null),
  }
}
export async function validateBlueprint(input: Blueprint) {
  if (!principal().policy && !administrator()) throw new Problem('Schema permission required', 403)
  if (input.objects.length && !allowed('objects:write'))
    throw new MissingScope('Schema scope required', 'objects:write')
  if (input.views.length && !allowed('views:write'))
    throw new MissingScope('View scope required', 'views:write')
  const before = await baseline(input)
  const creating = new Set(input.objects.filter((d) => !before.objects[d.slug]).map((d) => d.slug))
  for (const d of input.objects) {
    checkDefinition(d, before.objects[d.slug]?.value, creating)
    for (const f of d.fields)
      if (f.type === 'relation' && f.target && !creating.has(f.target) && !before.objects[f.target])
        throw new Problem('Unknown relation target')
  }
  if (input.migrations.length) {
    for (const scope of ['records:read', 'records:update'] as const)
      if (!allowed(scope)) throw new MissingScope('Migration outside grant', scope)
    if (input.migrations.length > (principal().bulk ?? 100))
      throw new Problem('Migration outside grant', 403)
    for (const m of input.migrations) {
      await requireLevel(m.id, 3)
      const [row] = await db.execute<{ value: Entry }>(sql`select value from records where id=${m.id}`)
      const r = row?.value
      if (!r || m.version !== r.version) throw new Problem('Migration target changed', 409)
      const d = input.objects.find((x) => x.slug === r.kind)
      if (!d) throw new Problem('Include the target definition')
      requireAction('schema.migrate', r.kind)
      requireAction('records.update', r.kind)
      if (rule(r.kind)?.readFields || rule(r.kind)?.writeFields)
        throw new Problem('Migration requires full field access', 403)
      if (!compileObjectSchema(d).safeParse(m.data).success)
        throw new Problem('Invalid migrated properties')
      const previous = before.objects[r.kind]?.value
      for (const f of d.fields.filter((f) => ['relation', 'file', 'photo'].includes(f.type))) {
        const old = previous?.fields.find((x) => x.key === f.key)
        if (
          !isDeepStrictEqual(m.data[f.key], r.data[f.key]) ||
          (m.data[f.key] !== undefined && (old?.type !== f.type || old.target !== f.target))
        )
          throw new Problem('Update references separately')
      }
    }
  }
  for (const [i, v] of input.views.entries()) {
    const prior = before.views[i]
    if (prior) {
      const source = before.objects[prior.kind]?.value
      if (!source || !enabledLayouts(source).includes(prior.layout))
        throw new Problem('View unavailable', 404)
      requireAction('views.read', prior.kind)
      requireAction('views.update', prior.kind)
      for (const k of [prior.sort, prior.group, ...prior.columns, ...prior.filters.map((x) => x.field)])
        if (k && !fieldAllowed(prior.kind, ['tags', 'title'].includes(k) ? '$' + k : k))
          throw new Problem('View unavailable', 404)
    }
    const def = input.objects.find((d) => d.slug === v.kind) ?? before.objects[v.kind]?.value
    if (!def) throw new Problem('Unknown view object')
    if (!enabledLayouts(def).includes(v.layout)) throw new Problem('Layout unavailable')
    if (creating.has(v.kind)) {
      const policy = principal().policy
      if (
        policy &&
        (!policy.future.includes('views.create') || !policy.future.includes('views.read') || prior)
      )
        throw new Problem('Future object view access required', 403)
    } else {
      requireAction(prior ? 'views.update' : 'views.create', v.kind)
      if (!permits('views.read', v.kind)) throw new Problem('View access required', 403)
    }
    for (const k of [v.sort, v.group, ...v.columns, ...v.filters.map((x) => x.field)]) {
      if (!k || ['created', 'updated', 'favorite'].includes(k)) continue
      if (!['title', 'tags'].includes(k) && !def.fields.some((f) => f.key === k))
        throw new Problem('Unknown view property')
      if (!fieldAllowed(v.kind, ['tags', 'title'].includes(k) ? '$' + k : k))
        throw new Problem('Restricted view property', 403)
    }
  }
  return before
}
export async function stage(input: Blueprint) {
  const before = await validateBlueprint(input)
  const p = principal()
  const [row] = await db.execute<{
    id: string
  }>(sql`insert into change_sets(credential,client,blueprint,baseline)
    values(${p.credential ?? null},${p.client ?? null},${JSON.stringify(input)}::jsonb,${JSON.stringify(before)}::jsonb) returning id`)
  if (!row) throw new Problem('Could not stage changes')
  return { id: row.id, state: 'pending' as const }
}
export async function review(id: string, accept: boolean) {
  const [item] = await db.execute<{
    actor: string
    credential: string | null
    client: string | null
    blueprint: unknown
    baseline: unknown
  }>(sql`select * from change_sets where id=${id} and state='pending' for update`)
  if (!item) throw new Problem('Change set is no longer pending', 409)
  if (accept) {
    const p = principal()
    const requester = await reload({
      tenant: p.tenant,
      id: item.actor,
      role: '',
      ...(item.credential ? { credential: item.credential } : {}),
      ...(item.client ? { client: item.client } : {}),
    })
    const input = blueprint.parse(item.blueprint)
    if (requester.credential && !requester.policy) throw new Problem('Grant no longer active', 403)
    if (input.views.length && p.id !== requester.id)
      throw new Problem('Only the originating account can install personal views', 403)
    await db.execute(sql`select pg_advisory_xact_lock(27414811)`)
    await db.execute(sql`select id from workspace for update`)
    const current = await scoped(requester, () => validateBlueprint(input))
    if (!isDeepStrictEqual(current, item.baseline))
      throw new Problem('The schema or views changed. Submit a fresh preview.', 409)
    if (input.migrations.length) {
      await db.transaction(async (tx) => {
        for (const m of input.migrations) {
          await requireLevel(m.id, 3, tx)
          const [row] = await tx.execute<{ value: Entry }>(
            sql`select value from records where id=${m.id} for update`,
          )
          if (!row || row.value.version !== m.version) throw new Problem('Migration target changed', 409)
          const protectedObject = await tx.execute(
            sql`select 1 from object_types where slug=${row.value.kind} and lb_governance(value) is not null`,
          )
          if (protectedObject.length)
            throw new Problem('Edit governed records through their record actions.', 403)
          await persist(
            tx,
            { ...row.value, data: m.data, version: m.version + 1, updated: new Date().toISOString() },
            'Approved migration ' + id,
            'updated',
          )
        }
      })
    }
    for (const object of input.objects)
      await define(
        object,
        input.migrations.map((m) => m.id),
        input.objects.map((x) => x.slug),
      )
    if (input.views.length) {
      const [workspace] = await db.execute(sql`select value from workspace`)
      const views = (await personalSettings(settings.parse(workspace?.['value']), db, true)).views
      for (const v of input.views) {
        if (!(await db.execute(sql`select 1 from object_types where slug=${v.kind}`)).length)
          throw new Problem('Unknown view object')
      }
      await setPersonal({
        views: [...views.filter((v) => !input.views.some((x) => x.id === v.id)), ...input.views],
      })
    }
  }
  await db.execute(
    sql`update change_sets set state=${accept ? 'approved' : 'rejected'},reviewer=lb_user(),reviewed=now() where id=${id}`,
  )
  await changed(accept ? 'approved blueprint' : 'rejected blueprint', id)
}
export const baselineSchema = z.record(key, z.object({ value: definition }).nullable())
