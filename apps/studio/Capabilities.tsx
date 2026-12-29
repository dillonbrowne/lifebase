import { createContext, useContext } from 'react'
import { isFinancial, selectFeature } from '../../packages/contracts/features'
import type { Directory } from '../../packages/contracts/access'
import type { Definition, StudioMode } from '../../packages/contracts'
import type { Action, WorkspaceAction } from '../../packages/contracts/permissions'
import { conversionChecks } from '../../packages/permissions/conversion'

// A single snapshot for menus, drag targets, shortcuts, tables and the editor.
// The server always rechecks the current grant on write.
export function capabilities(
  account: boolean,
  d?: Directory,
  objects: Definition[] = [],
  mode: StudioMode = 'studio',
) {
  const studio = mode === 'studio'
  const owner = !account || d?.role === 'owner'
  const admin = owner || d?.administrator === true
  const writer = admin || d?.role === 'editor'
  const rule = (kind: string) => d?.policy?.objects.find((x) => x.kind === kind)
  const allow = (kind: string, action: Action) => !d?.policy || !!rule(kind)?.allow.includes(action)
  const convert = (from: string, to: string) =>
    writer &&
    conversionChecks(from, to, (action, kind) => allow(kind, action), rule).every((x) => x.passed)
  const global = (action: WorkspaceAction) => !d?.policy || d.policy.global.includes(action)
  const any = (action: Action) =>
    !d?.policy || d.policy.objects.some((row) => row.allow.includes(action))
  const fullRead = (kind: string) => !rule(kind)?.readFields
  const deviceWrite = (
    kind: string,
    action: 'records.update' | 'records.create' | 'records.archive' = 'records.update',
  ) => writer && allow(kind, action) && !rule(kind)?.writeFields
  const subscribe = (kind: string) => writer && allow(kind, 'sharing.links')
  const download = (kind: string) => fullRead(kind) && allow(kind, 'files.read')
  const modules = admin || (!!d?.policy && global('modules.install') && global('schema.objects.create'))
  const automations = admin || (!!d?.policy && global('automations.manage'))
  const createKind = (kind: string) => writer && allow(kind, 'records.create') && field(kind, '$title')
  // Partial definitions omit the binding. Only offer local storage when
  // Studio can distinguish a normal object from a financial collection.
  const captureLocally = (d: Definition) =>
    d.enabled &&
    createKind(d.slug) &&
    allow(d.slug, 'schema.read') &&
    fullRead(d.slug) &&
    d.recipe?.offline !== false &&
    !isFinancial(d)
  const field = (kind: string, key: string) =>
    !d?.policy || rule(kind)?.writeFields?.includes(key) !== false
  const create = writer && (!d?.policy || d.policy.objects.some((x) => createKind(x.kind)))
  const writableObjects = objects.filter((o) => o.enabled && createKind(o.slug))
  const capture = selectFeature(writableObjects, 'capture')?.slug
  const task = selectFeature(writableObjects, 'completion')
  const daily = selectFeature(objects, 'daily')
  const date = daily?.instance?.fields['date']
  const dailyNote = !!(
    daily &&
    date &&
    createKind(daily.slug) &&
    allow(daily.slug, 'records.read') &&
    field(daily.slug, date) &&
    rule(daily.slug)?.readFields?.includes(date) !== false
  )
  const design = (kind: string) =>
    studio &&
    (!d?.policy
      ? admin
      : kind
        ? !!d.policy.objects
            .find((x) => x.kind === kind)
            ?.allow.some(
              (a) => (a.startsWith('schema.') && a !== 'schema.read') || a === 'layouts.manage',
            )
        : d.policy.global.includes('schema.objects.create'))
  const owned = new Set(d?.editableOwned ?? (d?.policy ? [] : d?.owned))
  const writable = new Set(d?.editableShared)
  const managed = new Set(d?.manageableShared)
  const edit = (id: string) => writer && (!account || owned.has(id) || writable.has(id))
  const move = (kind: string, id: string) =>
    edit(id) &&
    (!account || owned.has(id) || managed.has(id)) &&
    allow(kind, 'records.move') &&
    allow(kind, 'records.update') &&
    fullRead(kind) &&
    field(kind, '$parent')
  const instanceOwner = !account || d?.instanceOwner === true
  const manageMember = (member: Directory['members'][number]) =>
    admin && member.id !== d?.id && member.role !== 'owner' && (owner || member.role !== 'admin')
  const modify = (id: string) => edit(id) || (writer && !!d?.owned.includes(id))
  return {
    studio,
    owner,
    admin,
    create,
    createKind,
    captureLocally,
    convert,
    dailyNote,
    capture,
    task,
    design,
    field,
    edit,
    move,
    modify,
    allow,
    any,
    fullRead,
    deviceWrite,
    subscribe,
    download,
    global,
    modules,
    automations,
    instanceOwner,
    manageMember,
  }
}
export const Capabilities = createContext(capabilities(false))
export function useCapabilities() {
  return useContext(Capabilities)
}
