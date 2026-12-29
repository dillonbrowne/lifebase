import { z } from 'zod'
import {
  create,
  definition,
  field,
  id,
  key,
  patch,
  preferences,
  query,
  search,
  view,
} from '../contracts'
import { codexQuery, moduleRun } from '../contracts/productivity'
import { blueprint } from '../contracts/workflows'
import type { MethodId } from './registry'

// Keep tool guidance local to MCP, using the same validation and defaults as REST.
const kind = key.describe('Collection slug from the collection definition, not its display label.')
const recordID = id.describe('Record UUID from a search result, query or saved record.')
const viewID = id.describe('Personal view UUID from views.list.')
const trainingDate = 'Local date (YYYY-MM-DD). Required for workout, training_date and program.'

export const inputs = {
  listObjects: z.strictObject({}),
  objectSchema: z.strictObject({ kind }),
  getRecord: z.strictObject({ id: recordID }),
  queryRecords: query.extend({
    kind,
    filters: query.shape.filters.describe('Conditions on visible field keys. Use [] for all records.'),
    sort: query.shape.sort.describe(
      'Field key to sort by, such as title. Use an empty string for default order.',
    ),
    desc: query.shape.desc.describe('True for descending order, false for ascending.'),
    limit: query.shape.limit.describe('Maximum records to return per page (1–500, default 100).'),
    offset: query.shape.offset.describe('Number of matching records to skip, starting at 0.'),
  }),
  search: search.extend({
    q: search.shape.q.describe('Words or a phrase to find in visible records.'),
    kind: search.shape.kind.describe('Optional collection slug. Omit to search across collections.'),
    semantic: search.shape.semantic.describe(
      'Use the configured embedding provider for meaning-based matches when available. Set false for text only.',
    ),
  }),
  resolveCodex: codexQuery.extend({
    kind: codexQuery.shape.kind.describe(
      'Slug of the coding standards collection, if more than one is available.',
    ),
    repository: codexQuery.shape.repository.describe('Repository name used in the saved rules.'),
    language: codexQuery.shape.language.describe('Programming language of the file.'),
    framework: codexQuery.shape.framework.describe('Framework to match against the saved rules.'),
    path: codexQuery.shape.path.describe('Repository-relative file path using forward slashes.'),
  }),
  createRecord: z.strictObject({
    record: create
      .extend({
        kind,
        title: create.shape.title.describe('Display title for the new record.'),
        body: create.shape.body.describe('Page content as Markdown.'),
        data: create.shape.data.describe(
          'Property values keyed by field keys from the collection definition.',
        ),
      })
      .describe('New record with a collection slug, title and optional content and properties.'),
  }),
  updateRecord: z.strictObject({
    id: recordID,
    changes: patch
      .extend({
        version: patch.shape.version.describe(
          'Current record version. A stale version rejects the edit; reread before retrying.',
        ),
        body: patch.shape.body.describe('Replacement Markdown body, not text to append.'),
        data: patch.shape.data.describe(
          'Complete replacement property map. Include the values you want to keep.',
        ),
        tags: patch.shape.tags.describe('Complete replacement tag list. Use [] to clear.'),
        links: patch.shape.links.describe('Complete replacement link list. Use [] to clear.'),
        trashed: patch.shape.trashed.describe(
          'True to archive, false to restore. Omit for ordinary edits.',
        ),
      })
      .describe('Patch containing the current version and only the fields to change.'),
  }),
  runModule: moduleRun.extend({
    source: moduleRun.shape.source.describe(
      'UUID of the source template, recipe, workout, scheduled session or program.',
    ),
    version: moduleRun.shape.version.describe(
      'Current source record version. Reload if the source changed.',
    ),
    action: moduleRun.shape.action.describe(
      'Output to create: checklist run, shopping list, workout log, scheduled workout log or program enrollment.',
    ),
    title: moduleRun.shape.title.describe('Display title of the new run or enrollment.'),
    feature: moduleRun.shape.feature.describe(
      'Feature instance ID when the source has several features for this action.',
    ),
    date: moduleRun.shape.date.describe(trainingDate),
    start: moduleRun.shape.start.describe('Optional local start time for scheduled workouts (HH:mm).'),
    zone: moduleRun.shape.zone.describe('Time zone for scheduled workouts, such as Europe/Paris.'),
    request: moduleRun.shape.request.describe(
      'Request UUID required for training actions. Reuse it only to retry the same action.',
    ),
    servings: moduleRun.shape.servings.describe('Number of servings to scale shopping ingredients to.'),
    conditions: moduleRun.shape.conditions.describe(
      'Conditions to include when selecting checklist items.',
    ),
    includeOptional: moduleRun.shape.includeOptional.describe('Include optional checklist items.'),
  }),
  defineObject: z.strictObject({
    object: definition.describe(
      'Full collection definition. A matching slug replaces the existing definition.',
    ),
  }),
  addField: z.strictObject({
    kind,
    field: field.describe('New property with a unique key, label and type.'),
  }),
  stageBlueprint: z.strictObject({
    blueprint: blueprint.describe(
      'Named proposal with collection definitions, personal views and optional versioned record migrations.',
    ),
  }),
  listViews: z.strictObject({}),
  saveView: z.strictObject({
    view: view
      .omit({ id: true })
      .extend({ id: viewID.optional() })
      .describe('Full personal view settings. Omit id to create a new view.'),
  }),
  deleteView: z.strictObject({ id: viewID }),
  saveDashboard: preferences.pick({ widgets: true, fullWidth: true, landscape: true }).extend({
    widgets: preferences.shape.widgets.describe('Widget names in the desired display order.'),
    fullWidth: preferences.shape.fullWidth.describe('Widgets that should span the dashboard width.'),
    landscape: preferences.shape.landscape.describe('Use the landscape dashboard layout.'),
  }),
  archiveRecord: z.strictObject({ id: recordID }),
  restoreRecord: z.strictObject({ id: recordID }),
} satisfies Record<MethodId, z.ZodObject>

export const codeSearchInput = z.object({
  query: z
    .string()
    .max(160)
    .optional()
    .describe(
      'Keywords to match against method names and descriptions. Omit to list all permitted methods.',
    ),
  name: z
    .string()
    .max(100)
    .optional()
    .describe(
      'Exact method name, such as records.query. Returns its input schema and takes precedence over query.',
    ),
})
export const codeExecutionInput = z.object({
  code: z
    .string()
    .min(1)
    .max(32768)
    .describe(
      'Async function source, for example async () => await lifebase.objects.list({}). Use only methods returned by search.',
    ),
})
