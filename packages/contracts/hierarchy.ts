import type { Entry } from './index'

// Only index the visible subset. A missing, filtered, or cross-collection
// parent must never make a visible child disappear or disclose a hidden title.
export function descendants(rows: readonly Entry[], id: string) {
  const children = new Map<string, string[]>()
  for (const row of rows) {
    if (!row.parent) continue
    const list = children.get(row.parent) ?? []
    list.push(row.id)
    children.set(row.parent, list)
  }
  const blocked = new Set([id])
  for (const key of blocked) for (const child of children.get(key) ?? []) blocked.add(child)
  return blocked
}

export function ancestors(rows: readonly Entry[], entry: Entry) {
  const index = new Map(rows.map((row) => [row.id, row]))
  const seen = new Set([entry.id])
  const path: Entry[] = []
  let id = entry.parent
  while (id && !seen.has(id)) {
    const parent = index.get(id)
    if (!parent) break
    path.push(parent)
    seen.add(id)
    id = parent.parent
  }
  return path.reverse()
}

export function folderPaths(rows: readonly Entry[]) {
  const paths = new Map<string, number>()
  for (const row of rows) {
    let path = ''
    if (!row.folderPath) continue
    for (const name of row.folderPath.split('/')) {
      path = path ? `${path}/${name}` : name
      paths.set(path, (paths.get(path) ?? 0) + 1)
    }
  }
  return paths
}

type Branch = { key: string; title: string; record?: Entry; count?: number }
export function outline(rows: readonly Entry[], closed: ReadonlySet<string>) {
  const children = new Map<string, Branch[]>()
  function add(parent: string, item: Branch) {
    const list = children.get(parent) ?? []
    list.push(item)
    children.set(parent, list)
  }
  const folder = (path = '') => `folder:${path}`
  const index = new Map(rows.map((row) => [row.id, row]))
  for (const [path, count] of [...folderPaths(rows)].sort(([a], [b]) => a.localeCompare(b))) {
    const i = path.lastIndexOf('/')
    add(folder(path.slice(0, Math.max(0, i))), { key: folder(path), title: path.slice(i + 1), count })
  }
  for (const row of rows) {
    const parent = row.parent && index.get(row.parent)
    const nested =
      parent && parent.kind === row.kind && (parent.folderPath ?? '') === (row.folderPath ?? '')
    add(nested ? parent.id : folder(row.folderPath), { key: row.id, title: row.title, record: row })
  }
  // Iterative traversal keeps long chains of imported pages off the call stack.
  const result: (Branch & { depth: number; expandable: boolean })[] = []
  const pending: (Branch & { depth: number })[] = [{ key: folder(), title: '', depth: -1 }]
  const seen = new Set<string>()
  while (pending.length) {
    const next = pending.pop()
    if (!next || seen.has(next.key)) continue
    seen.add(next.key)
    const group = children.get(next.key)
    if (next.depth >= 0) result.push({ ...next, expandable: !!group })
    if (!group || closed.has(next.key)) continue
    for (let i = group.length - 1; i >= 0; i--) {
      const child = group[i]
      if (child) pending.push({ ...child, depth: next.depth + 1 })
    }
  }
  return result
}
