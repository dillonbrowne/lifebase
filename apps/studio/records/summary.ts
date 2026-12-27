import { excerpt } from '@lifebase/content/markdown'
export { excerpt }
import type { Definition, Entry, Field, Value } from '../../../packages/contracts'
import { recipeOf } from '../../../packages/contracts/features'
import { isGroup, type Row, type RowType } from '../../../packages/contracts/structured'
import { macroTotals, portions } from '../../../packages/contracts/nutrition'

export function macroText(totals: ReturnType<typeof macroTotals>) {
  const grams = (n: number) => `${Math.round(n * 10) / 10} g`
  return `≈ ${Math.round(totals.calories)} kcal · ${grams(totals.protein)} protein · ${grams(totals.carbs)} carbs · ${grams(totals.fat)} fat`
}

export function rowText(type: RowType, row: Row) {
  const join = (keys: string[], sep = ' ') =>
    keys
      .map((k) => row[k])
      .filter((v) => v !== undefined && v !== '')
      .join(sep)
  switch (type) {
    case 'prescription':
    case 'performance':
      return join(['exercise', 'load', 'unit', 'reps', 'seconds', 'meters', 'result'])
    case 'cycle':
      return `Week ${row['week']} · Day ${row['day']} · ${row['name']}`
    case 'nutrition':
      return `${row['ingredient']} · ${row['grams']} g${row['estimated'] ? ' · Photo estimate' : ''} · ${macroText(macroTotals(portions({ rows: [row] })))}`
    case 'ingredients':
      return join(['quantity', 'unit', 'ingredient']).replace(
        /^(?:(\d+) )?(1\/2|1\/4|3\/4|1\/3|2\/3)(?= |$)/,
        (_, whole: string | undefined, f: string) =>
          (whole ?? '') +
          ({ '1/2': '½', '1/4': '¼', '3/4': '¾', '1/3': '⅓', '2/3': '⅔' } as Record<string, string>)[f],
      )
    case 'steps':
      return join(['instruction']) + (row['minutes'] ? ` · ${row['minutes']} min` : '')
    case 'contacts':
      return join(['label', 'value'], ': ')
    case 'addresses':
      return join(['label', 'street', 'city', 'region', 'postal', 'country'], ', ')
    case 'measurements':
      return join(['amount', 'unit', 'date'])
    case 'coordinates':
      return join(['latitude', 'longitude'], ', ')
    case 'checklist':
      return join(['quantity', 'item']) + (row['condition'] ? ` · If ${row['condition']}` : '')
  }
}

export function displayValue(f: Field, v: Value | undefined): string {
  if (v === undefined || v === '' || f.type === 'file' || f.type === 'photo' || f.type === 'relation')
    return ''
  if (isGroup(v) && f.type === 'nutrition') return macroText(macroTotals(portions(v)))
  if (isGroup(v))
    return f.type === 'checklist'
      ? `${v.rows.filter((x) => x['done']).length}/${v.rows.length} complete`
      : `${f.label}: ${v.rows.length}`
  if (Array.isArray(v)) return v.join(', ')
  if (typeof v === 'boolean') return v ? f.label : ''
  if (f.type === 'url' && typeof v === 'string' && URL.canParse(v)) return new URL(v).hostname
  if (f.type === 'date')
    return new Date(`${v}T12:00`).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  if (f.type === 'rating') return `${v}/5 ★`
  if (f.type === 'percentage' || f.type === 'progress') return `${v}%`
  if (f.type === 'duration') return `${v} min`
  if (f.type === 'rich text' || f.type === 'long text') return excerpt(String(v), 60)
  return String(v)
}

export function summary(d: Definition, r: Entry) {
  const keys = recipeOf(d).summary
  const fields = keys ? keys.flatMap((key) => d.fields.filter((f) => f.key === key)) : d.fields
  return fields
    .flatMap((f) => {
      const value = r.data[f.key]
      const label = displayValue(f, value)
      if (!label) return []
      const prefix = ['date', 'duration', 'number'].includes(f.type)
        ? f.label.replace(/ minutes$/, '') + ' '
        : ''
      return [
        {
          key: f.key,
          label: prefix + label,
          progress:
            typeof value === 'number' && ['percentage', 'progress'].includes(f.type) ? value : undefined,
        },
      ]
    })
    .slice(0, 4)
}
