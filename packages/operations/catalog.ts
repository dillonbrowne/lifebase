import { z } from 'zod'
import { destination, recipeOf, scope as bindFeature } from '../contracts/features'
import type { FeatureType } from '../contracts/recipes'
import {
  id,
  query,
  create,
  patch,
  search,
  definition,
  field,
  key,
  view,
  preferences,
} from '../contracts'
import { blueprint } from '../contracts/workflows'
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
import { toolNames, codeNames, changesContent } from './registry'
import { codexQuery, moduleRun } from '../contracts/productivity'
import { resolveCodex, runModule } from '../core/productivity'

export async function catalog(scope: string, actor: string) {
  const access = principal()
  const entries = new Map<
    string,
    {
      tool: string | undefined
      description: string
      input: z.ZodObject
      changes: boolean
      invoke: (value: unknown) => Promise<unknown>
    }
  >()
  function add<T extends z.ZodObject>(
    op: string,
    description: string,
    input: T,
    run: (value: z.infer<T>) => Promise<unknown>,
  ) {
    const name = codeNames[op]
    if (!name || entries.has(name)) throw Error('Unregistered or duplicate Code Mode operation')
    entries.set(name, {
      tool: toolNames[op],
      description,
      input,
      changes: changesContent(op),
      invoke: (raw) => run(input.parse(raw)),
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
    add('listObjects', 'Inspect permitted definitions', z.strictObject({}), async () =>
      (await definitions()).filter((x) => permits('schema.read', x.slug)).map(visibleDefinition),
    )
    add(
      'objectSchema',
      'Get an object definition by slug',
      z.strictObject({ kind: key }),
      async ({ kind }) => {
        requireAction('schema.read', kind)
        const d = (await definitions()).find((x) => x.slug === kind)
        if (!d) throw new Problem('Object unavailable', 404)
        return visibleDefinition(d)
      },
    )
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
      if (available('standards'))
        add(
          'resolveCodex',
          'Resolve approved coding standards for a repository, language, framework and path',
          codexQuery,
          resolveCodex,
        )
      if (
        write &&
        allowed('records:create') &&
        (available('checklist', 'run') ||
          available('shopping', 'list') ||
          available('workout', 'performance') ||
          available('training_date', 'performance') ||
          available('program', 'enrollment'))
      )
        add(
          'runModule',
          'Run a checklist, shopping list, workout or training program',
          moduleRun,
          (input) => runModule(input, actor),
        )
    }
    add('getRecord', 'Read a record by ID', z.strictObject({ id }), (p) => get(p.id))
    add('queryRecords', 'Filter, sort and paginate records by object type', query, (p) =>
      queryRecords(p),
    )
    if (allowed('search:read') && anyPermission('search.read'))
      add('search', 'Search visible content by text or meaning', search, (p) => find(p))
  }
  if (write && allowed('records:create') && anyPermission('records.create'))
    add('createRecord', 'Create a record', z.strictObject({ record: create }), async (p) => {
      const result = await save(p.record, actor)
      return !read || !permits('records.read', p.record.kind) ? { id: result.id } : result
    })
  if (write && read && allowed('records:update') && anyPermission('records.update'))
    add(
      'updateRecord',
      'Patch a record; supply changes.version for conflict detection',
      z.strictObject({ id, changes: patch }),
      (p) => save(p.changes, actor, p.id),
    )
  if (design) {
    add(
      'defineObject',
      'Create or replace an object definition. Stage destructive edits instead.',
      z.strictObject({ object: definition }),
      (p) => define(p.object),
    )
    if (schema && anyPermission('schema.fields.create'))
      add(
        'addField',
        'Add a property to an existing object',
        z.strictObject({ kind: key, field }),
        (p) => addField(p.kind, p.field),
      )
  }
  if (access.policy && (design || (allowed('views:write') && anyPermission('views.create'))))
    add(
      'stageBlueprint',
      'Submit a blueprint of objects and personal views for human approval',
      z.strictObject({ blueprint }),
      (p) => stage(p.blueprint),
    )
  if (access.policy && allowed('views:write')) {
    if (write && globalPermission('dashboards.manage'))
      add(
        'saveDashboard',
        'Set personal dashboard widgets and width',
        preferences.pick({ widgets: true, fullWidth: true, landscape: true }),
        saveDashboard,
      )
    if (anyPermission('views.read'))
      add(
        'listViews',
        'List accessible personal views',
        z.strictObject({}),
        async () => (await metadata()).views,
      )
    if (anyPermission('views.create') || anyPermission('views.update'))
      add(
        'saveView',
        'Create or update a personal view',
        z.strictObject({ view: view.omit({ id: true }).extend({ id: id.optional() }) }),
        async (p) => {
          const next = { ...p.view, id: p.view.id ?? crypto.randomUUID() }
          await savePersonalView(next.id, next)
          return next
        },
      )
    if (anyPermission('views.delete'))
      add('deleteView', 'Remove a personal view', z.strictObject({ id }), async (p) => {
        await savePersonalView(p.id)
        return { ok: true }
      })
  }
  if (access.policy && read && write && allowed('records:delete')) {
    if (anyPermission('records.archive'))
      add('archiveRecord', 'Archive an accessible record', z.strictObject({ id }), (p) =>
        save({ trashed: true }, actor, p.id),
      )
    if (anyPermission('records.restore'))
      add('restoreRecord', 'Restore an accessible record from trash', z.strictObject({ id }), (p) =>
        save({ trashed: false }, actor, p.id),
      )
  }
  return entries
}
