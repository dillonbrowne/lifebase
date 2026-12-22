import { fieldTypes, type Definition, type Entry, type View } from '../../../packages/contracts'
import { computeRows, select } from '../../../packages/core/query'

export function defaultView(d: Definition): View {
  return {
    id: crypto.randomUUID(),
    kind: d.slug,
    label: d.label,
    layout: d.layout,
    sort: '',
    desc: false,
    columns: [],
    group: d.fields.find((x) => fieldTypes[x.type].editor === 'choice')?.key ?? '',
    filters: [],
  }
}

// The grid and board need computed fields, but edits must start from the stored records.
export function viewRows(source: Entry[], d: Definition, v: View, records: Entry[]) {
  const rawRows = new Map(source.map((r) => [r.id, r]))
  const computed = d.fields.some((f) => fieldTypes[f.type].editor === 'computed')
  const filtered = select(computed ? computeRows(source, d, records) : source, v)
  const stored = computed ? filtered.flatMap((r) => rawRows.get(r.id) ?? []) : filtered
  return { rawRows, filtered, stored }
}

export type Condition = View['filters'][number]
export const newFilter = (): Condition => ({ field: 'title', op: 'contains', value: '' })
export function needsValue({ op }: Condition) {
  return op !== 'empty' && op !== 'not empty'
}

export function missingRelation(d: Definition, f: Condition) {
  return needsValue(f) && !f.value && d.fields.some((x) => x.key === f.field && x.type === 'relation')
}
