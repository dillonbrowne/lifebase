import type { z } from 'zod'
import { destination, recipeOf, scope as bindFeature } from '../contracts/features'
import type { FeatureType } from '../contracts/recipes'
import { stage } from '../core/blueprints'
import {
  save,
  get,
  define,
  queryRecords,
  Problem,
  savePersonalView,
  metadata,
  addField,
  saveDashboard,
} from '../core/service'
import { definitions } from '../db/repository'
import { find } from '../ai'
import { allowed, writer, administrator } from '../permissions'
import { principal } from '../db'
import {
  anyPermission,
  canReadAllFields,
  permits,
  visibleDefinition,
  globalPermission,
  requireAction,
} from '../permissions/policy'
import { codeNames, toolFor, type MethodId } from './registry'
import { inputs } from './inputs'
import { methodInfo } from './metadata'
import { resolveCodex, runModule } from '../core/productivity'

type Operation = ReturnType<typeof methodInfo> & {
  tool: ReturnType<typeof toolFor>
  input: z.ZodObject
  invoke: (value: unknown) => Promise<unknown>
}
type Input<K extends MethodId> = z.infer<(typeof inputs)[K]>

export async function catalog(scope: string, actor: string) {
  const access = principal()
  const entries = new Map<string, Operation>()
  function add<K extends MethodId>(op: K, run: (value: Input<K>) => Promise<unknown>) {
    const name = codeNames[op]
    if (!name || entries.has(name)) throw Error('Unregistered or duplicate Code Mode operation')
    const input = inputs[op]
    entries.set(name, {
      ...methodInfo(op),
      tool: toolFor(op),
      input,
      invoke: (raw) => run(input.parse(raw) as Input<K>),
    })
  }
  const read = allowed('records:read') && anyPermission('records.read')
  const write = writer() && (scope !== 'read' || !!access.scopes)
  const schema = allowed('objects:read') && anyPermission('schema.read')
  const design =
    (access.policy
      ? globalPermission('schema.objects.create') ||
        access.policy.objects.some((o) =>
          o.allow.some(
            (a) => (a.startsWith('schema.') && a !== 'schema.read') || a === 'layouts.manage',
          ),
        )
      : administrator() && !access.kinds?.length) &&
    !access.space &&
    (scope === 'schema' || scope === 'owner' || !!access.scopes) &&
    allowed('objects:write')
  if (schema) {
    add('listObjects', async () =>
      (await definitions()).filter((x) => permits('schema.read', x.slug)).map(visibleDefinition),
    )
    add('objectSchema', async ({ kind }) => {
      requireAction('schema.read', kind)
      const d = (await definitions()).find((x) => x.slug === kind)
      if (!d) throw new Problem('Object unavailable', 404)
      return visibleDefinition(d)
    })
  }
  if (read) {
    if (schema) {
      const objects = (await definitions()).filter((d) => d.enabled && permits('schema.read', d.slug))
      const available = (type: FeatureType, target?: FeatureType) =>
        objects.some(
          (d) =>
            canReadAllFields(d.slug) &&
            permits('records.read', d.slug) &&
            recipeOf(d).features.some((f) => {
              if (f.type !== type) return false
              if (!target) return true
              const out = destination(objects, bindFeature(d, f), target)
              return (
                out &&
                canReadAllFields(out.slug) &&
                permits('records.create', out.slug) &&
                permits('records.read', out.slug)
              )
            }),
        )
      if (available('standards')) add('resolveCodex', resolveCodex)
      if (
        write &&
        allowed('records:create') &&
        (available('checklist', 'run') ||
          available('shopping', 'list') ||
          available('workout', 'performance') ||
          available('training_date', 'performance') ||
          available('program', 'enrollment'))
      )
        add('runModule', (input) => runModule(input, actor))
    }
    add('getRecord', (p) => get(p.id))
    add('queryRecords', queryRecords)
    if (allowed('search:read') && anyPermission('search.read')) add('search', find)
  }
  if (write && allowed('records:create') && anyPermission('records.create'))
    add('createRecord', async (p) => {
      const result = await save(p.record, actor)
      return !read || !permits('records.read', p.record.kind) ? { id: result.id } : result
    })
  if (write && read && allowed('records:update') && anyPermission('records.update'))
    add('updateRecord', (p) => save(p.changes, actor, p.id))
  if (design) {
    add('defineObject', (p) => define(p.object))
    if (schema && anyPermission('schema.fields.create'))
      add('addField', (p) => addField(p.kind, p.field))
  }
  if (access.policy && (design || (allowed('views:write') && anyPermission('views.create'))))
    add('stageBlueprint', (p) => stage(p.blueprint))
  if (access.policy && allowed('views:write')) {
    if (write && globalPermission('dashboards.manage')) add('saveDashboard', saveDashboard)
    if (anyPermission('views.read')) add('listViews', async () => (await metadata()).views)
    if (anyPermission('views.create') || anyPermission('views.update'))
      add('saveView', async (p) => {
        const next = { ...p.view, id: p.view.id ?? crypto.randomUUID() }
        await savePersonalView(next.id, next)
        return next
      })
    if (anyPermission('views.delete'))
      add('deleteView', async (p) => {
        await savePersonalView(p.id)
        return { ok: true }
      })
  }
  if (read && write && allowed('records:delete')) {
    if (anyPermission('records.archive'))
      add('archiveRecord', (p) => save({ trashed: true }, actor, p.id))
    if (access.policy && anyPermission('records.restore'))
      add('restoreRecord', (p) => save({ trashed: false }, actor, p.id))
  }
  return entries
}
