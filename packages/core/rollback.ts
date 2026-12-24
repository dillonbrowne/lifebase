import { compileObjectSchema, fieldSchema, type Definition, type Entry } from '../contracts'
import { dependencies, findFeature } from '../contracts/features'

export type Change = { now: Entry; next: Entry; owner: string }
export type Shape = { slug: string; now: Definition; goal: Definition; hide: boolean }
export type Placed = {
  kind: string
  parent: string | null
  trashed: boolean
  owner: string
  date: string | null
}
export type Draft = {
  /** Every visible record as it is now. */
  placed: Map<string, Placed>
  definitions: Map<string, Definition>
  changes: Map<string, Change>
  shapes: Map<string, Shape>
  /** Stored properties of every record in a changed collection, including private ones. */
  stored: { id: string; kind: string; trashed: boolean; data: Entry['data'] }[]
}
/** Drop properties that a collection no longer has from a page on its way to Trash. History keeps them. */
function trim(d: Definition, data: Entry['data']) {
  return Object.fromEntries(
    d.fields.flatMap((f) => {
      const value = data[f.key]
      return value !== undefined && fieldSchema(f).safeParse(value).success ? [[f.key, value]] : []
    }),
  )
}
/**
 * Leave out whatever would no longer be valid, such as a property that a page being kept still uses.
 * Each removal can affect the rest, so repeat until nothing else has to go.
 */
export function settle({ placed, definitions, changes, shapes, stored }: Draft) {
  const kept: { id?: string; title: string; reason: string }[] = []
  const compiled = new Map<Definition, ReturnType<typeof compileObjectSchema>>()
  const fits = (d: Definition, data: Entry['data']) => {
    const schema = compiled.get(d) ?? compileObjectSchema(d)
    compiled.set(d, schema)
    return schema.safeParse(data).success
  }
  const shape = (kind: string) => shapes.get(kind)?.goal ?? definitions.get(kind)
  const final = (c: Change) => {
    const goal = shapes.get(c.next.kind)?.goal
    return c.next.trashed && goal ? { ...c.next, data: trim(goal, c.next.data) } : c.next
  }
  function keepShape(s: Shape, reason: string) {
    shapes.delete(s.slug)
    kept.push({ title: s.now.label, reason })
  }
  function shapeIssue(s: Shape) {
    const planned = [...changes.values()].filter((c) => c.next.kind === s.slug).map(final)
    const others = stored.filter((r) => r.kind === s.slug && !changes.has(r.id))
    if (s.hide)
      return planned.some((r) => !r.trashed) || others.some((r) => !r.trashed)
        ? 'It still has pages that you are keeping.'
        : undefined
    return [...planned, ...others].every((r) => fits(s.goal, r.data))
      ? undefined
      : 'Pages that you are keeping use its current properties.'
  }
  const where = (id: string): Placed | undefined => {
    const c = changes.get(id)
    if (!c) return placed.get(id)
    const { kind, parent, trashed, data } = c.next
    const key = findFeature(shape(kind), 'daily')?.fields['date']
    const date = key && !trashed ? data[key] : null
    return { kind, parent, trashed, owner: c.owner, date: typeof date === 'string' ? date : null }
  }
  function changeIssue(id: string, c: Change) {
    const next = final(c)
    const d = shape(next.kind)
    if (!d || !fits(d, next.data)) return 'Its earlier properties no longer fit this collection.'
    if (next.trashed) return undefined
    for (let at = next.parent, seen = new Set([id]); at; at = where(at)?.parent ?? null) {
      if (seen.has(at)) return 'It would end up inside itself.'
      seen.add(at)
    }
    for (const f of d.fields) {
      const refs = f.type === 'relation' && f.target ? next.data[f.key] : undefined
      if (Array.isArray(refs) && refs.some((to) => typeof to === 'string' && other(to, f.target)))
        return 'A page it links to is now in another collection.'
    }
    const date = where(id)?.date
    if (date)
      for (const to of dated.get(`${c.owner}:${next.kind}:${date}`) ?? [])
        if (to !== id && where(to)?.date === date && where(to)?.kind === next.kind)
          return 'Another page already covers that date.'
    return undefined
  }
  const other = (id: string, kind?: string) => {
    const at = where(id)
    return !!at && at.kind !== kind
  }
  // Pages that hold a date now or would after the rollback.
  const dated = new Map<string, Set<string>>()
  for (const id of new Set([...placed.keys(), ...changes.keys()]))
    for (const at of [placed.get(id), where(id)])
      if (at?.date) {
        const key = `${at.owner}:${at.kind}:${at.date}`
        dated.set(key, (dated.get(key) ?? new Set()).add(id))
      }
  for (let settled = false; !settled;) {
    settled = true
    const objects = [...definitions.values()].map((d) => shape(d.slug) ?? d)
    const before = [...definitions.values()]
    const broken = objects.find(
      (d, i) => dependencies(d, objects) && !dependencies(before[i] ?? d, before),
    )
    for (const s of [...shapes.values()]) {
      const issue = broken ? 'Another collection depends on its current setup.' : shapeIssue(s)
      if (!issue) continue
      keepShape(s, issue)
      settled = false
    }
    for (const [id, c] of [...changes]) {
      const issue = changeIssue(id, c)
      if (!issue) continue
      changes.delete(id)
      kept.push({ id, title: c.now.title, reason: issue })
      settled = false
    }
  }
  for (const c of changes.values()) c.next = final(c)
  return kept
}
