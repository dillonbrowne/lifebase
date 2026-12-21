import type { Definition, Entry, Value, filter, query } from '../contracts'
import { day, related } from '../contracts'
import { valueText } from '../contracts/structured'
import { z } from 'zod'
import { Parser } from 'expr-eval-fork'

const parser = new Parser({ operators: { assignment: false, in: false, fndef: false } })
type Lookup = (ids: string[]) => Entry[]
// Build one index over the already permission-filtered rows for a whole view.
// Lookup rollups must preserve source order and count duplicate links once.
export function computeRows(rows: Entry[], def: Definition, records: Entry[]) {
  if (!def.fields.some((f) => f.type === 'rollup')) return rows.map((r) => compute(r, def, records))
  const index = new Map(records.map((r, i) => [r.id, { r, i }]))
  const lookup: Lookup = (ids) =>
    Array.from(new Set(ids))
      .flatMap((id) => {
        const item = index.get(id)
        return item && !item.r.trashed ? [item] : []
      })
      .sort((a, b) => a.i - b.i)
      .map((x) => x.r)
  return rows.map((r) => compute(r, def, records, lookup))
}
export function compute(r: Entry, def: Definition, records: Entry[], lookup?: Lookup): Entry {
  const data = { ...r.data }
  let references: Entry[] | undefined
  for (const f of def.fields) {
    if (f.type === 'formula') {
      try {
        if (!/^[\w\s+\-*/%().,]+$/.test(f.expression) || /\.[a-z_]/i.test(f.expression)) throw Error()
        const result: unknown = parser.evaluate(
          f.expression,
          Object.fromEntries(
            Object.entries(data).filter((pair): pair is [string, number] => typeof pair[1] === 'number'),
          ),
        )
        data[f.key] =
          typeof result === 'number' && Number.isFinite(result) ? Number(result.toFixed(6)) : '—'
      } catch {
        data[f.key] = '—'
      }
    }
    if (f.type === 'rollup') {
      const [op, prop, kind] = f.expression.split(' ')
      if (!references) {
        const ids = related(r, def)
        if (lookup) references = lookup(ids)
        else {
          const linked = new Set(ids)
          references = records.filter((x) => !x.trashed && linked.has(x.id))
        }
      }
      const rows = kind ? references.filter((x) => x.kind === kind) : references
      const sum = rows.reduce((n, x) => n + (Number(x.data[prop ?? '']) || 0), 0)
      data[f.key] =
        op === 'sum'
          ? sum
          : op === 'average'
            ? sum / (rows.length || 1)
            : op === 'lookup'
              ? rows.map((x) => valueText(x.data[prop ?? ''] ?? x.title))
              : rows.length
    }
  }
  return { ...r, data }
}
export function prop(r: Entry, k: string): Value {
  switch (k) {
    case 'title':
      return r.title
    case 'updated':
      return r.updated
    case 'created':
      return r.created
    case 'tags':
      return r.tags
    case 'favorite':
      return r.favorite
    default:
      return r.data[k] ?? ''
  }
}
export function match(r: Entry, f: z.infer<typeof filter>) {
  const v = prop(r, f.field)
  const a = valueText(v).toLowerCase()
  const b = f.value === '@today' ? day() : f.value.toLowerCase()
  const cmp = typeof v === 'number' ? v - Number(b) : a.localeCompare(b)
  switch (f.op) {
    case 'is':
      return a === b
    case 'is not':
      return a !== b
    case 'contains':
      return a.includes(b)
    case 'before':
      return !!a && cmp < 0
    case 'after':
      return !!a && cmp > 0
    case 'empty':
      return !a
    case 'not empty':
      return !!a
  }
}
export function select(records: Entry[], q: z.input<typeof query>) {
  const rows = records.filter(
    (r) => !r.trashed && r.kind === q.kind && q.filters.every((f) => match(r, f)),
  )
  if (q.sort)
    rows.sort(
      (a, b) =>
        valueText(prop(a, q.sort)).localeCompare(valueText(prop(b, q.sort)), undefined, {
          numeric: true,
        }) * (q.desc ? -1 : 1),
    )
  return rows.slice(q.offset ?? 0, q.limit ? (q.offset ?? 0) + q.limit : undefined)
}
