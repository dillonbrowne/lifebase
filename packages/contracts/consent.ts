import {
  action,
  structureActions,
  presentationActions,
  type Action,
  type ObjectRule,
  type Policy,
  type WorkspaceAction,
} from './permissions'

export const recordAccess = {
  'records.read': 'Read',
  'search.read': 'Search',
  'records.create': 'Create',
  'records.update': 'Edit',
  'records.archive': 'Move to Trash',
} as const
export const recordActions = Object.keys(recordAccess) as (keyof typeof recordAccess)[]
export function consentActions(actions: readonly Action[], code: boolean) {
  return actions.filter((a) => code || !a.startsWith('views.'))
}
export const individualActions = recordActions.filter((a) => a !== 'records.create')
export function individualPolicy(value: Policy) {
  return narrowConsent(value, individualActions, [], [])
}

export function scopeActions(scopes: readonly string[]): Action[] {
  const has = (...names: string[]) => names.some((name) => scopes.includes(name))
  return action.options.filter((a) => {
    switch (a) {
      case 'records.read':
        return has('records:read')
      case 'search.read':
        return has('records:read') && has('search:read')
      case 'records.create':
        return has('records:create', 'records:write')
      case 'records.update':
        return has('records:read') && has('records:update', 'records:write')
      case 'records.archive':
        return has('records:read') && has('records:archive', 'records:delete')
      case 'schema.read':
        return has('schema:read', 'objects:read')
      default:
        if (structureActions.some((v) => v === a)) return has('schema:write', 'objects:write')
        if (presentationActions.some((v) => v === a) && a !== 'layouts.manage') return has('views:write')
        return false
    }
  })
}

export function scopeGlobals(scopes: readonly string[]) {
  const result: WorkspaceAction[] = []
  if (scopes.includes('mcp:code')) result.push('mcp.code')
  if (scopes.includes('schema:write') || scopes.includes('objects:write'))
    result.push('schema.objects.create')
  return result
}

const intersect = (values: string[] | undefined, ceiling: string[] | undefined) =>
  !ceiling ? values : (values?.filter((v) => ceiling.includes(v)) ?? ceiling)

// Never apply a preset to a whole policy. Narrow the existing rows, keeping
// field restrictions and denials even on deselected rows.
export function narrowConsent(
  value: Policy,
  actions: readonly Action[],
  globals: readonly WorkspaceAction[],
  ceilings: Policy[],
): Policy {
  const limits = ceilings.map((p) => new Map(p.objects.map((row) => [row.kind, row])))
  const global = value.global.filter(
    (a) =>
      globals.includes(a) &&
      !value.deny.includes(a) &&
      ceilings.every((p) => p.global.includes(a) && !p.deny.includes(a)),
  )
  const available = consentActions(actions, global.includes('mcp.code'))
  return {
    ...value,
    future: [],
    spaces: ceilings.reduce((spaces, p) => intersect(spaces, p.spaces), value.spaces),
    global,
    objects: value.objects.map((row) => {
      const rules = limits.map((byKind) => byKind.get(row.kind))
      const allowed = row.allow.filter(
        (a) =>
          available.includes(a) &&
          !row.deny.includes(a) &&
          rules.every((r) => r?.allow.includes(a) && !r.deny.includes(a)),
      )
      const fields = (key: 'readFields' | 'writeFields') =>
        rules.reduce((current, r) => intersect(current, r?.[key]), row[key])
      return {
        ...row,
        allow: allowed.filter(
          (a) =>
            !['search.read', 'records.update', 'records.archive'].includes(a) ||
            allowed.includes('records.read'),
        ),
        readFields: fields('readFields'),
        writeFields: fields('writeFields'),
      }
    }),
  }
}

export function selectTypes(
  value: Policy,
  kinds: readonly string[],
  actions: readonly Action[],
  selected: boolean,
): Policy {
  const rows = new Map(value.objects.map((row) => [row.kind, row]))
  for (const kind of kinds) {
    const row: ObjectRule = rows.get(kind) ?? { kind, allow: [], deny: [] }
    rows.set(kind, {
      ...row,
      allow: selected
        ? [...new Set([...row.allow, ...actions.filter((a) => !row.deny.includes(a))])]
        : row.allow.filter((a) => !actions.includes(a)),
    })
  }
  return { ...value, objects: [...rows.values()] }
}

export function hasConsent(value: Policy) {
  return (
    value.spaces?.length !== 0 &&
    (value.global.includes('schema.objects.create') || value.objects.some((row) => row.allow.length > 0))
  )
}
