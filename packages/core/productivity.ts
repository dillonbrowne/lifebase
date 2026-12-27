import { sql } from 'drizzle-orm'
import { destination, recipeOf, scope, selectFeature } from '../contracts/features'
import type { z } from 'zod'
import { db } from '../db'
import { definitions } from '../db/repository'
import { canReadAllFields, requireAction } from '../permissions/policy'
import {
  scopedRules,
  checklist,
  ingredients,
  mapped,
  type moduleRun,
  type CodexQuery,
} from '../contracts/productivity'
import type { Entry } from '../contracts'
import { groupValue } from '../contracts/structured'
import { get, save, Problem } from './service'
import { startTraining } from './training'

export async function resolveCodex(query: CodexQuery) {
  const d = selectFeature(await definitions(), 'standards', query.kind)
  if (!d || !canReadAllFields(d.slug)) throw new Problem('Codex unavailable', 403)
  requireAction('schema.read', d.slug)
  const rows = await db.execute<{
    value: Entry
  }>(sql`select value from records where kind=${d.slug} and value->>'trashed'='false'
    and value->'data'->>${mapped(d, 'status')}::text='Approved'`)
  return scopedRules(
    d,
    rows.map((r) => r.value),
    query,
  )
}
export async function runModule(input: z.infer<typeof moduleRun>, actor: string) {
  if (input.action !== 'shopping' && input.action !== 'checklist')
    return startTraining(input, actor, input.action)
  const recipe = input.action === 'shopping'
  const objects = await definitions()
  const source = await get(input.source)
  const object = objects.find((x) => x.enabled && x.slug === source.kind)
  const actions = object
    ? recipeOf(object).features.filter(
        (f) =>
          f.type === (recipe ? 'shopping' : 'checklist') && (!input.feature || f.id === input.feature),
      )
    : []
  if (!object || actions.length !== 1 || !actions[0])
    throw new Problem('Choose an available feature', 403)
  const d = scope(object, actions[0])
  const target = destination(objects, d, recipe ? 'list' : 'run')
  if (!d || !target || !canReadAllFields(d.slug) || !canReadAllFields(target.slug))
    throw new Problem('Module unavailable', 403)
  requireAction('schema.read', d.slug)
  requireAction('schema.read', target.slug)
  requireAction('records.create', target.slug)
  requireAction('records.read', target.slug)
  if (source.kind !== d.slug || source.trashed || source.version !== input.version)
    throw new Problem('Source changed. Reload and retry.', 409)
  const field = (k: string) => source.data[mapped(d, k)]
  const base = Number(field('servings') ?? 1)
  if (recipe && (!Number.isSafeInteger(base) || base < 1))
    throw new Problem('Choose a whole positive number of servings')
  const rows = recipe
    ? ingredients(field('ingredients'), base, input.servings ?? base)
    : checklist(field('items'), input.conditions, input.includeOptional)
  if (!rows.length) throw new Problem('No items selected')
  return save(
    {
      kind: target.slug,
      title: input.title,
      data: {
        [mapped(target, 'items')]: groupValue.parse({ rows }),
        [mapped(target, recipe ? 'recipes' : 'template')]: [source.id],
        ...(!recipe ? { [mapped(target, 'template_version')]: source.version } : {}),
      },
    },
    actor,
  )
}
