import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { db, records, types, type Tx } from './index'
import {
  day,
  definition,
  related,
  numericField,
  fieldTypes,
  type Entry,
  type Definition,
  type query,
} from '../contracts'
import type { z } from 'zod'

export async function definitions(client: Tx | typeof db = db) {
  return (await client.select().from(types).orderBy(types.slug)).map((x) => definition.parse(x.value))
}
export async function byIds(ids: string[], client: Tx | typeof db = db) {
  if (!ids.length) return []
  const keys = [...new Set(ids)]
  // A filtered rollup may reference more rows than PostgreSQL's bind parameter
  // limit. Keep it a single RLS-scoped lookup even for very wide graphs.
  const membership =
    keys.length < 4096
      ? inArray(records.id, keys)
      : sql`${records.id}=any(array(select jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb)::uuid))`
  return (await client.select({ value: records.value }).from(records).where(membership)).map(
    (r) => r.value,
  )
}
export async function dependencies(tx: Tx, r: Entry, d: Definition) {
  const ids = related(r, d)
  if (r.parent) {
    const tree = await tx.execute<{ id: string }>(sql`
      with recursive parents as (
        select id,(value->>'parent')::uuid as parent from records where id=${r.parent}
        union select r.id,(r.value->>'parent')::uuid from records r join parents p on r.id=p.parent
      ) select id from parents`)
    ids.push(...tree.map((x) => x.id))
  }
  return byIds(ids, tx)
}
function field(key: string) {
  if (key === 'favorite')
    return sql`(exists(select 1 from stars where stars.record=${records.id} and principal=lb_user()))::text`
  const root = ['title', 'updated', 'created', 'tags', 'favorite'].includes(key)
  const json = root
    ? sql`(${records.value}->${key}::text)`
    : sql`(${records.value}->'data'->${key}::text)`
  return sql`coalesce(case when jsonb_typeof(${json})='array' then (select string_agg(v,',') from jsonb_array_elements_text(${json}) v) else ${json}#>>'{}' end,'')`
}
export async function pageRecords(q: z.infer<typeof query>, d: Definition) {
  const computed = d.fields
    .filter(
      (f) => ['formula', 'rollup', 'relation'].includes(f.type) || fieldTypes[f.type].editor === 'group',
    )
    .map((f) => f.key)
  const local = computed.includes(q.sort) || q.filters.some((f) => computed.includes(f.field))
  const where: SQL[] = [eq(records.kind, q.kind), sql`${records.value}->>'trashed'='false'`]
  for (const f of q.filters) {
    if (computed.includes(f.field)) continue
    const target = f.value === '@today' ? day() : f.value.toLowerCase()
    const val = sql`lower(${field(f.field)})`
    const numeric = d.fields.some((x) => x.key === f.field && numericField(x))
    const cmp = numeric ? sql`nullif(${val},'')::numeric` : val
    const right = numeric ? Number(target) : target
    switch (f.op) {
      case 'is':
        where.push(sql`${val}=${target}`)
        break
      case 'is not':
        where.push(sql`${val}<>${target}`)
        break
      case 'contains':
        where.push(sql`strpos(${val},${target})>0`)
        break
      case 'empty':
        where.push(sql`${val}=''`)
        break
      case 'not empty':
        where.push(sql`${val}<>''`)
        break
      case 'before':
      case 'after':
        if (typeof right === 'number' && !Number.isFinite(right)) return { rows: [], local }
        where.push(sql`${val}<>'' and ${cmp} ${f.op === 'before' ? sql`<` : sql`>`} ${right}`)
        break
    }
  }
  const sort = q.sort && !local ? field(q.sort) : sql`${records.value}->>'updated'`
  const numeric = d.fields.some((f) => f.key === q.sort && numericField(f))
  const order = numeric ? sql`nullif(${sort},'')::numeric` : sql`lower(${sort})`
  const rows = await db
    .select({ value: records.value })
    .from(records)
    .where(and(...where))
    .orderBy(!q.sort || q.desc ? desc(order) : order, records.id)
    .limit(local ? 5001 : q.limit)
    .offset(local ? 0 : q.offset)
  return { rows: rows.map((r) => r.value), local }
}
