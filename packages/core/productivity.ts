import { sql } from 'drizzle-orm'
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

export async function resolveCodex(query: CodexQuery) {
  const d = (await definitions()).find(
    (x) => x.enabled && x.module?.id === 'codex' && x.module.source === 'standards',
  )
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
  const recipe = input.action === 'shopping'
  const id = recipe ? 'kitchen' : 'checklists'
  const objects = (await definitions()).filter((x) => x.enabled && x.module?.id === id)
  const d = objects.find((x) => x.module?.source === (recipe ? 'recipes' : 'checklist_templates'))
  const target = objects.find((x) => x.module?.source === (recipe ? 'shopping_lists' : 'checklists'))
  if (!d || !target || !canReadAllFields(d.slug) || !canReadAllFields(target.slug))
    throw new Problem('Module unavailable', 403)
  requireAction('schema.read', d.slug)
  requireAction('schema.read', target.slug)
  requireAction('records.create', target.slug)
  requireAction('records.read', target.slug)
  const source = await get(input.source)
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
