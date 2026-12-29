import { scopeFor, type Scope } from '../permissions/scopes'
import { changesContent, type MethodId, type ToolName } from './registry'

const methods: Record<MethodId, { title: string; description: string; destructive: boolean }> = {
  listObjects: {
    title: 'List collections',
    description:
      'List accessible collection definitions. Use their slugs as kind and their field keys to query or write records.',
    destructive: false,
  },
  objectSchema: {
    title: 'Get collection schema',
    description:
      'Read one collection definition by slug, including its visible properties and field types.',
    destructive: false,
  },
  getRecord: {
    title: 'Get record',
    description:
      'Read one record by UUID, including visible fields and the current version. Use this before editing.',
    destructive: false,
  },
  queryRecords: {
    title: 'Query records',
    description:
      'Filter, sort and page through records in one collection. Returns matching records, not search excerpts.',
    destructive: false,
  },
  search: {
    title: 'Search records',
    description:
      'Find visible records by text or meaning across collections. Returns ranked IDs, scores and excerpts. Use a record ID to read the full record.',
    destructive: false,
  },
  resolveCodex: {
    title: 'Find coding standards',
    description:
      'Find approved coding rules that apply to a repository, language, framework or file path. Matches saved standards without accessing the repository.',
    destructive: false,
  },
  createRecord: {
    title: 'Create record',
    description:
      'Save a new record in a collection. Repeating the call creates another record. Returns the saved record or just its ID with write-only access.',
    destructive: false,
  },
  runModule: {
    title: 'Start a module run',
    description:
      'Create a checklist run, shopping list, workout log or training enrollment from a source record. A program also creates scheduled workouts. Use the latest source version.',
    destructive: false,
  },
  updateRecord: {
    title: 'Update record',
    description:
      'Edit an existing record. Include changes.version to detect conflicts. Omitted fields are preserved; data, tags and links each replace the whole supplied collection. Changing trashed requires archive or restore access.',
    destructive: true,
  },
  defineObject: {
    title: 'Define collection',
    description:
      'Create a collection or replace the entire definition with the same slug. Preserve existing fields and settings. Structural changes may require a proposal for approval.',
    destructive: true,
  },
  addField: {
    title: 'Add property',
    description:
      'Append one new property to an existing collection without replacing the other properties.',
    destructive: false,
  },
  stageBlueprint: {
    title: 'Propose changes',
    description:
      'Save a proposal for human approval. Collection, view and migration changes are applied only after approval.',
    destructive: false,
  },
  listViews: {
    title: 'List personal views',
    description: 'Read accessible personal views, including their IDs, filters and layouts.',
    destructive: false,
  },
  saveView: {
    title: 'Save personal view',
    description: 'Create a personal view without an ID, or replace the view at the supplied ID.',
    destructive: true,
  },
  deleteView: {
    title: 'Delete personal view',
    description: 'Remove a saved personal view by ID. Records in the collection are preserved.',
    destructive: true,
  },
  saveDashboard: {
    title: 'Update dashboard',
    description: 'Replace the personal dashboard widget order and layout settings.',
    destructive: true,
  },
  archiveRecord: {
    title: 'Archive record',
    description: 'Move a record to Trash. It can be recovered with records.restore.',
    destructive: true,
  },
  restoreRecord: {
    title: 'Restore record',
    description: 'Return a record from Trash to its collection.',
    destructive: false,
  },
}

// The same mutation classification drives snapshots and discovery. Even
// identical writes can create revisions, records or automation runs.
function annotations(changes: boolean, destructive: boolean) {
  return {
    readOnlyHint: !changes,
    destructiveHint: destructive,
    idempotentHint: !changes,
    openWorldHint: false, // Only the bounded Lifebase workspace is addressable.
  }
}
export function methodInfo(id: MethodId) {
  const { title, description, destructive } = methods[id]
  const changes = changesContent(id)
  return { title, description, changes, annotations: annotations(changes, destructive) }
}
type Info = Omit<ReturnType<typeof methodInfo>, 'changes'>
export const codeSearch: Info = {
  title: 'Find Code Mode methods',
  description:
    'Discover permitted JavaScript methods on lifebase, not workspace records. Pass an exact method name for its JSON input schema. Each method takes one object and returns a Promise.',
  annotations: annotations(false, false),
}
export function codeExecution(methods: Info[]): Info {
  const writes = methods.some((m) => !m.annotations.readOnlyHint)
  const destructive = methods.some((m) => m.annotations.destructiveHint)
  const effect = destructive
    ? 'This connection can overwrite or remove data.'
    : writes
      ? 'This connection can make additive changes.'
      : 'This connection is read-only.'
  return {
    title: 'Run Lifebase code',
    description: `Run an async JavaScript function using permitted lifebase methods. ${effect} Await every call. No direct network access. Errors roll back the entire execution.`,
    annotations: annotations(writes, destructive),
  }
}

const connectors: Record<ToolName, { scopes: Scope[]; invoking: string; invoked: string }> = {
  list_objects: {
    scopes: ['objects:read'],
    invoking: 'Listing collections…',
    invoked: 'Collections listed',
  },
  get_record: {
    scopes: ['records:read'],
    invoking: 'Reading record…',
    invoked: 'Record retrieved',
  },
  query_records: {
    scopes: ['records:read'],
    invoking: 'Querying records…',
    invoked: 'Query complete',
  },
  search_records: {
    scopes: ['records:read', 'search:read'],
    invoking: 'Searching records…',
    invoked: 'Search complete',
  },
  resolve_codex: {
    scopes: ['records:read', 'objects:read'],
    invoking: 'Finding coding standards…',
    invoked: 'Coding standards checked',
  },
  create_record: {
    scopes: ['records:create'],
    invoking: 'Creating record…',
    invoked: 'Record created',
  },
  run_module: {
    scopes: ['records:read', 'objects:read', 'records:create'],
    invoking: 'Starting module run…',
    invoked: 'Module run started',
  },
  update_record: {
    scopes: ['records:read', 'records:update'],
    invoking: 'Updating record…',
    invoked: 'Record updated',
  },
  archive_record: {
    scopes: ['records:read', 'records:delete'],
    invoking: 'Moving record to Trash…',
    invoked: 'Record moved to Trash',
  },
  define_object: {
    scopes: ['objects:write'],
    invoking: 'Saving collection definition…',
    invoked: 'Collection definition saved',
  },
  search: {
    scopes: ['mcp:code'],
    invoking: 'Finding Code Mode methods…',
    invoked: 'Method search complete',
  },
  execute: {
    scopes: ['mcp:code'],
    invoking: 'Running Lifebase code…',
    invoked: 'Execution complete',
  },
}
export function toolDescriptor(name: ToolName, info: Info, granted?: string[]) {
  const { scopes, invoking, invoked } = connectors[name]
  const securitySchemes = [{ type: 'oauth2', scopes: scopes.map((s) => scopeFor(s, granted)) }]
  return {
    name,
    title: info.title,
    description: info.description,
    annotations: info.annotations,
    securitySchemes,
    _meta: {
      securitySchemes,
      'openai/toolInvocation/invoking': invoking,
      'openai/toolInvocation/invoked': invoked,
    },
  }
}
