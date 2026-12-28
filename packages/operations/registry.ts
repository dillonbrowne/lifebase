import type { Action, WorkspaceAction } from '../contracts/permissions'

// A route must be deliberately classified. Exposing a session endpoint to an
// agent is never inferred from the HTTP verb or from a matching path prefix.
type Requirement =
  | Action
  | WorkspaceAction
  | 'public'
  | 'session'
  | 'administration'
  | 'filtered'
  | 'dispatch'
const groups: Partial<Record<Requirement, string[]>> = {
  public: ['health', 'ready', 'login', 'loginOptions', 'claimOwner', 'readShared'],
  session: [
    'releaseInfo',
    'studioMetrics',
    'syncConnections',
    'syncDevices',
    'manageSync',
    'pushPreferences',
    'issueConnection',
    'revokeConnection',
    'logout',
    'listKeys',
    'createKey',
    'rotateKey',
    'revokeKey',
    'consentRequest',
    'permissions',
    'profileHistory',
    'editCredential',
    'agents',
    'saveAgent',
    'deleteAgent',
    'agentHistory',
  ],
  administration: [
    'authSettings',
    'manageAuthentication',
    'systemHealth',
    'listBackups',
    'manageBackups',
    'listSnapshots',
    'takeSnapshot',
    'previewRollback',
    'rollBack',
    'pauseAgent',
    'listSessions',
    'revokeSession',
    'reindex',
    'aiProviders',
    'saveAIProvider',
    'aiModels',
    'testAIProvider',
    'resetAIProvider',
    'replaceSettings',
    'setModuleEnabled',
    'importArchive',
    'importWorkspace',
    'previewImport',
    'importFeed',
    'importNotion',
    'importEmail',
    'readExternal',
    'editExternal',
    'editProfile',
    'assignProfile',
    'inspectAccess',
    'clientPolicy',
    'serviceAccount',
    'policyAudit',
  ],
  filtered: ['workspace', 'workspaceChanges', 'status', 'collaboration', 'accessInfo'],
  dispatch: [
    'mcp',
    'collaborate',
    'share',
    'updateSettings',
    'updateRecord',
    'defineObject',
    'saveView',
  ],
  'records.read': ['getRecord', 'listRecords', 'queryRecords', 'resolveCodex'],
  'records.create': ['createRecord', 'dailyNote', 'runModule', 'addInventory', 'lookupBarcode'],
  'records.archive': ['archiveRecord'],
  'records.restore': ['restoreRecord'],
  'records.duplicate': ['duplicateRecord'],
  'records.history.read': ['activity'],
  'records.history.restore': ['restoreRevision'],
  'records.bulk': ['bulkEdit'],
  'records.export': ['exportArchive', 'exportCollection'],
  'schema.read': ['listObjects', 'objectSchema'],
  'modules.install': ['installModule'],
  'views.read': ['listViews'],
  'views.delete': ['deleteView'],
  'automations.manage': ['listRules', 'saveRule', 'deleteRule'],
  'files.read': ['listFiles', 'downloadFile'],
  'files.upload': ['uploadFile'],
  'search.read': ['search'],
  'ai.ask': ['ask', 'runAgent', 'applyAgentProposal', 'readInventoryPhoto', 'readMealPhoto'],
}
groups.dispatch?.push('stageBlueprint')
groups['schema.fields.create'] = ['addField']
groups['dashboards.manage'] = ['saveDashboard']
groups.administration?.push(
  'reviewBlueprint',
  'changeSets',
  'schemaVersions',
  'oidcTeam',
  'serviceStatus',
)
const registry = new Map<string, Requirement>()
for (const [capability, ids] of Object.entries(groups))
  for (const id of ids) {
    if (registry.has(id)) throw Error(`Duplicate operation ${id}`)
    registry.set(id, capability as Requirement)
  }
export const operationIds = [...registry.keys()]
export const toolNames: Record<string, string> = {
  runModule: 'run_module',
  resolveCodex: 'resolve_codex',
  listObjects: 'list_objects',
  getRecord: 'get_record',
  queryRecords: 'query_records',
  search: 'search_records',
  createRecord: 'create_record',
  updateRecord: 'update_record',
  defineObject: 'define_object',
}
export const codeNames: Record<string, string> = {
  resolveCodex: 'codex.resolve',
  runModule: 'modules.run',
  listObjects: 'objects.list',
  objectSchema: 'objects.get',
  getRecord: 'records.get',
  queryRecords: 'records.query',
  search: 'records.search',
  createRecord: 'records.create',
  updateRecord: 'records.update',
  defineObject: 'objects.define',
  addField: 'fields.add',
  stageBlueprint: 'changes.stage',
  listViews: 'views.list',
  saveView: 'views.save',
  deleteView: 'views.delete',
  saveDashboard: 'dashboard.save',
  archiveRecord: 'records.archive',
  restoreRecord: 'records.restore',
}
const reading = new Set<Requirement>([
  'filtered',
  'records.read',
  'records.history.read',
  'records.export',
  'schema.read',
  'views.read',
  'files.read',
  'search.read',
  'ai.ask',
])
/** Whether an operation that is not a plain GET can change saved content. Unknown ones count. */
export const changesContent = (id: string) => !reading.has(registry.get(id) ?? 'administration')
export function operation(id: string, method: string) {
  const capability = registry.get(id)
  if (!capability) throw Error(`Missing authorization classification: ${id}`)
  const effect =
    method === 'get' ||
    [
      'queryRecords',
      'resolveCodex',
      'search',
      'readShared',
      'consentRequest',
      'previewImport',
      'previewRollback',
      'inspectAccess',
    ].includes(id)
      ? 'read'
      : capability === 'dispatch'
        ? 'dispatch'
        : 'write'
  return {
    capability,
    effect,
    interfaces: [
      'rest',
      ...(Object.hasOwn(toolNames, id) ? ['mcp'] : []),
      ...(Object.hasOwn(codeNames, id) ? ['code'] : []),
    ],
    ...(toolNames[id] ? { tool: toolNames[id] } : {}),
    ...(codeNames[id] ? { method: codeNames[id] } : {}),
  }
}
