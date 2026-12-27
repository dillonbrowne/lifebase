import { z } from 'zod'
import { type Scoped } from './features'
import { id, name, type Entry, type Definition } from './index'
import { rowSchemas, structuredSchema } from './structured'
import { timezone } from './structured'

export const moduleRun = z.strictObject({
  feature: z.string().min(1).max(63).optional(),
  source: id,
  version: z.int().positive(),
  title: name,
  action: z.enum(['checklist', 'shopping', 'workout', 'training_date', 'program']),
  date: z.iso.date().optional(),
  start: z.iso.time({ precision: -1 }).optional(),
  zone: timezone.optional(),
  request: z.uuid().optional(),
  servings: z.int().positive().max(10000).optional(),
  conditions: z.array(name).max(1000).optional(),
  includeOptional: z.boolean().default(true),
})
export const codexQuery = z.strictObject({
  kind: name.optional(),
  language: name.optional(),
  framework: name.optional(),
  repository: name.optional(),
  path: z
    .string()
    .min(1)
    .max(1024)
    .refine((p) => !p.startsWith('/') && !p.includes('\\') && !p.split('/').includes('..'))
    .optional(),
})
export const codexResult = z.object({
  rules: z.array(
    z.object({
      id,
      version: z.int(),
      title: name,
      priority: z.string(),
      rule: z.string(),
      good: z.string(),
      bad: z.string(),
    }),
  ),
  markdown: z.string(),
})
export type CodexQuery = z.infer<typeof codexQuery>
export const mapped = (d: Scoped, k: string) => d.instance?.fields[k] ?? d.module?.fields[k] ?? k
export function readField(d: Definition, r: Entry, k: string) {
  const value = r.data[mapped(d, k)]
  return typeof value === 'string' ? value : ''
}
export function scopedRules(d: Definition, records: Entry[], query: CodexQuery) {
  const rules = records
    .flatMap((r) => {
      const field = (k: string) => readField(d, r, k)
      if (r.trashed || r.kind !== d.slug || field('status') !== 'Approved') return []
      const selectors = ['language', 'framework', 'repository'] as const
      if (selectors.some((k) => field(k) && field(k).toLowerCase() !== query[k]?.toLowerCase()))
        return []
      const dir = field('directory').replace(/\/+$/, '')
      if (dir && !query.path?.startsWith(dir + '/')) return []
      const pattern = field('pattern')
      if (pattern && (!query.path || !globMatches(pattern, query.path))) return []
      const priority = field('priority')
      return [
        {
          specificity:
            selectors.filter((k) => field(k)).length +
            (dir ? dir.split('/').length : 0) +
            (pattern ? 1 : 0),
          result: {
            id: r.id,
            version: r.version,
            title: r.title,
            priority,
            rule: field('rule') || r.body,
            good: field('good_example'),
            bad: field('bad_example'),
          },
        },
      ]
    })
    .sort(
      (a, b) =>
        b.specificity - a.specificity ||
        b.result.priority.localeCompare(a.result.priority) ||
        a.result.title.localeCompare(b.result.title) ||
        a.result.id.localeCompare(b.result.id),
    )
    .map((x) => x.result)
  const markdown = rules
    .map((r) =>
      [
        `## ${r.title}`,
        r.priority,
        r.rule,
        r.good && `Good example:\n\n${r.good}`,
        r.bad && `Avoid:\n\n${r.bad}`,
        `Source: ${r.id} · v${r.version}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    )
    .join('\n\n')
  return { rules, markdown }
}
// Match path segments without compiling user-defined regular expressions.
export function globMatches(pattern: string, path: string) {
  if (pattern.length > 512 || path.length > 1024) return false
  const parts = pattern.split('/')
  const names = path.split('/')
  if (parts.length === 1) names.splice(0, names.length - 1)
  function segment(p: string, s: string) {
    let i = 0,
      j = 0,
      star = -1,
      at = 0
    while (j < s.length) {
      if (p[i] === '*') {
        star = i++
        at = j
      } else if (p[i] === '?' || p[i] === s[j]) {
        i++
        j++
      } else if (star >= 0) {
        i = star + 1
        j = ++at
      } else return false
    }
    return !p.slice(i).replaceAll('*', '')
  }
  let reachable = new Set([0])
  for (const part of parts) {
    if (!reachable.size) return false
    if (part === '**') {
      for (let i = Math.min(...reachable); i <= names.length; i++) reachable.add(i)
    } else
      reachable = new Set(
        [...reachable]
          .filter((i) => i < names.length && segment(part, names[i] ?? ''))
          .map((i) => i + 1),
      )
  }
  return reachable.has(names.length)
}
export function checklist(value: unknown, conditions?: string[], includeOptional = true) {
  return structuredSchema('checklist')
    .parse(value)
    .rows.filter(
      (row) =>
        (includeOptional || !row.optional) &&
        (!row.condition || !conditions || conditions.includes(row.condition)),
    )
    .map((row) => ({ ...row, done: false }))
}
export function scaleQuantity(input: string, base: number, target: number) {
  if (!Number.isSafeInteger(base) || !Number.isSafeInteger(target) || base < 1 || target < 1)
    throw Error('Use whole positive serving counts')
  const quantity = rowSchemas.ingredients.shape.quantity.unwrap().parse(input)
  let num = 0n,
    den = 1n
  if (quantity.includes('/')) {
    const [whole, fraction] = quantity.includes(' ') ? quantity.split(' ') : ['0', quantity]
    const [n, d] = (fraction ?? '').split('/')
    den = BigInt(d ?? '')
    num = BigInt(whole ?? '') * den + BigInt(n ?? '')
  } else {
    den = 10n ** BigInt(quantity.split('.')[1]?.length ?? 0)
    num = BigInt(quantity.replace('.', ''))
  }
  num *= BigInt(target)
  den *= BigInt(base)
  let a = num,
    b = den
  while (b) [a, b] = [b, a % b]
  const rem = num % den
  const whole = num / den
  return rem ? `${whole ? whole + ' ' : ''}${rem / a}/${den / a}` : String(whole)
}
export function ingredients(value: unknown, base: number, target: number) {
  return structuredSchema('ingredients')
    .parse(value)
    .rows.map((row) => ({
      item: [row.quantity && scaleQuantity(row.quantity, base, target), row.unit, row.ingredient]
        .filter(Boolean)
        .join(' '),
      ...(row.section ? { section: row.section } : {}),
      done: false,
    }))
}
