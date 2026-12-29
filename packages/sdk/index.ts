import { z } from 'zod'
import { mealDraft } from '../contracts/nutrition'
import { release, health, batch, type Measurement } from '../contracts/health'
import { moduleSchema } from '../module-sdk'
import { backupAction, backupStatus, backupResult } from '../contracts/backups'
import {
  pauseInput,
  rollbackInput,
  rollbackOptions,
  rollbackPreview,
  rollbackResult,
  snapshotList,
} from '../contracts/snapshots'
import {
  connectionInfo,
  connectionInput,
  issuedConnection,
  exchangeFile,
  devices,
  syncCommand,
  syncResult,
  pushCommand,
} from '../contracts/sync'
import { codexQuery, codexResult, moduleRun, type CodexQuery } from '../contracts/productivity'
import {
  barcodeProduct,
  inventoryAdd,
  inventoryAdded,
  photoDraft,
  type PhotoMode,
} from '../contracts/inventory'
import { oidcTeam, serviceStatus } from '../contracts/permissions'
import { authSettings, type AuthChange } from '../contracts/authentication'
import {
  keyInfo,
  keyInput,
  policyDirectory,
  profile,
  profileEdit,
  assignment,
  decision,
  inspection,
  clientRule,
  auditEvent,
  serviceInput,
  editCredential,
  type CredentialOptions,
} from '../contracts/permissions'
import {
  agent,
  agentRun,
  agentConfig,
  agentAnswer,
  proposal,
  changeSet,
  blueprint,
  schemaVersion,
} from '../contracts/workflows'
import createClient from 'openapi-fetch'
import { aiProbe, aiModels, aiProfiles, type ConnectionInput, type Purpose } from '../contracts/ai'
import type { paths, operations } from './generated'
import {
  directory,
  joinWorkspace,
  loginOptions,
  setup,
  result,
  accessInfo,
  sharedPage,
  externalPage,
  externalEdit,
  consentInfo,
  connectionInfo as appConnection,
  previewInput,
  previewResult,
  invitationInfo,
  sharedCreation,
  appLimits,
  type DirectoryCommand,
  type ShareCommand,
} from '../contracts/access'
import {
  workspace,
  record,
  hit,
  definition,
  answer,
  settings,
  type settingsPatch,
  history,
  type Definition,
  type Workspace,
  type Settings,
  type Input,
  type Patch,
  type View,
  type Rule,
} from '../contracts'
export type { paths, operations }
export function createLifebaseClient({ baseUrl = '', token = '' } = {}) {
  return createClient<paths>({
    baseUrl,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    fetch: (request) => send(request),
  })
}
export class ApiError extends Error {
  static from(
    { message, code, requestId }: { message: string; code: string; requestId: string },
    status: number,
  ) {
    return new ApiError(message, status, code, requestId)
  }
  constructor(
    message: string,
    readonly status: number,
    readonly code = '',
    readonly requestId = '',
  ) {
    super(message)
  }
}
const gateway = 'GATEWAY_LOGIN'
const expired = () =>
  new ApiError('The login in front of Lifebase has expired. Sign in again to continue.', 401, gateway)
/** Something in front of Lifebase, such as Cloudflare Access, wants its own sign-in renewed. */
export const gatewayLogin = (err: unknown) => err instanceof ApiError && err.code === gateway
/**
 * A login page in front of Lifebase answers in its place when that login expires.
 * It replies with a redirect, or with 401 when a request says it comes from a script.
 */
export async function send(input: string | URL | Request, init: RequestInit = {}) {
  const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined))
  headers.set('X-Requested-With', 'XMLHttpRequest')
  const response = await fetch(input, {
    ...init,
    headers,
    ...(typeof document === 'undefined' ? {} : { redirect: 'manual' }),
  })
  if (
    response.type === 'opaqueredirect' ||
    (response.status === 401 && !response.headers.get('Content-Type')?.includes('json'))
  )
    throw expired()
  return response
}
export class Lifebase {
  readonly client
  tenant = ''
  principal = ''
  account = false
  onMeasurement?: (measurement: Measurement) => void
  get namespace() {
    return this.account ? `${this.principal}:${this.tenant}:` : ''
  }
  constructor(
    readonly url = '/api/v1',
    readonly token = '',
  ) {
    this.client = createLifebaseClient({ baseUrl: url.replace(/\/api\/v1\/?$/, ''), token })
  }
  async login(password: string) {
    const result = await this.client.POST('/api/login', { body: { password } })
    if (result.error) throw ApiError.from(result.error.error, result.response.status)
  }
  loginOptions() {
    return this.request('/account/options', loginOptions)
  }
  authentication() {
    return this.request('/account/auth-settings', authSettings)
  }
  changeAuthentication(change: AuthChange) {
    return this.request('/account/auth-settings', authSettings, 'POST', change)
  }
  backups() {
    return this.request('/backups', backupStatus)
  }
  releaseInfo() {
    return this.request('/release', release)
  }
  health() {
    return this.request('/system-health', health)
  }
  sendMetrics(values: Measurement[]) {
    return this.request(
      '/studio-metrics',
      z.object({ ok: z.literal(true) }),
      'POST',
      batch.parse(values),
    )
  }
  connections() {
    return this.request('/sync', z.array(connectionInfo))
  }
  devices() {
    return this.request('/sync/devices', devices)
  }
  async checkConnector(server: string) {
    const url = new URL(server)
    const check = async (path: string, schema: z.ZodType) => {
      try {
        const res = await fetch(new URL(path, url.origin), {
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        })
        return res.ok && schema.safeParse(await res.json()).success
      } catch {
        return false
      }
    }
    const issuer = url.origin + '/api/auth'
    const [resource, authorization] = await Promise.all([
      check(
        '/.well-known/oauth-protected-resource' + url.pathname,
        z.object({
          resource: z.literal(server),
          authorization_servers: z.array(z.string()).refine((values) => values.includes(issuer)),
        }),
      ),
      check(
        '/.well-known/oauth-authorization-server/api/auth',
        z.object({
          issuer: z.literal(issuer),
          authorization_endpoint: z.url(),
          token_endpoint: z.url(),
          code_challenge_methods_supported: z
            .array(z.string())
            .refine((values) => values.includes('S256')),
        }),
      ),
    ])
    return { resource, authorization }
  }
  async checkExchange(server: string) {
    const url = new URL(server)
    const check = async (path: string, header: string, expected: string) => {
      try {
        const res = await fetch(new URL(path, url.origin), {
          method: 'OPTIONS',
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        })
        return res.ok && !!res.headers.get(header)?.includes(expected)
      } catch {
        return false
      }
    }
    const [discovery, sync] = await Promise.all([
      check('/autodiscover/autodiscover.xml', 'X-Lifebase-Discovery', 'MobileSync'),
      check('/Microsoft-Server-ActiveSync', 'MS-ASProtocolCommands', 'FolderSync'),
    ])
    return { https: url.protocol === 'https:' && !url.port, discovery, sync }
  }
  manageSync(command: z.input<typeof syncCommand>) {
    return this.request('/sync/devices', syncResult, 'POST', syncCommand.parse(command))
  }
  pushPreferences(command: z.input<typeof pushCommand>) {
    return this.request(
      '/sync/push',
      z.object({ ok: z.literal(true) }),
      'POST',
      pushCommand.parse(command),
    )
  }
  issueConnection(data: z.input<typeof connectionInput>) {
    return this.request('/sync', issuedConnection, 'POST', connectionInput.parse(data))
  }
  revokeConnection(id: string) {
    return this.request('/sync/' + encodeURIComponent(id), z.object({ ok: z.literal(true) }), 'DELETE')
  }
  exportCollection(kind: string) {
    return this.request('/sync/export/' + encodeURIComponent(kind), exchangeFile)
  }
  manageBackups(input: z.input<typeof backupAction>) {
    return this.request('/backups', backupResult, 'POST', backupAction.parse(input))
  }
  snapshots() {
    return this.request('/snapshots', snapshotList)
  }
  takeSnapshot() {
    return this.request('/snapshots', z.object({ id: z.uuid() }), 'POST')
  }
  previewRollback(id: string, input: z.input<typeof rollbackOptions> = {}) {
    return this.request(
      `/snapshots/${id}/preview`,
      rollbackPreview,
      'POST',
      rollbackOptions.parse(input),
    )
  }
  rollBack(id: string, input: z.input<typeof rollbackInput>) {
    return this.request(`/snapshots/${id}/rollback`, rollbackResult, 'POST', rollbackInput.parse(input))
  }
  pauseAgent(id: string, paused: boolean) {
    return this.request(`/snapshots/agents/${id}`, result, 'PATCH', pauseInput.parse({ paused }))
  }
  setup(data: z.input<typeof setup>) {
    return this.request('/account/setup', result, 'POST', data)
  }
  directory() {
    return this.request('/collaboration', directory)
  }
  joinWorkspace(token: string) {
    return this.request('/account/join', result, 'POST', joinWorkspace.parse({ token }))
  }
  invitation(token: string) {
    return this.request('/account/invitation', invitationInfo, 'POST', { token })
  }
  reviewApp(id: string) {
    return this.request('/account/connections/' + id, appConnection)
  }
  previewConsent(input: z.input<typeof previewInput>) {
    return this.request('/account/preview', previewResult, 'POST', previewInput.parse(input))
  }
  createShared(data: z.input<typeof sharedCreation>) {
    return this.request('/account/shared-record', record, 'POST', sharedCreation.parse(data))
  }
  collaborate(data: DirectoryCommand) {
    return this.request('/collaboration', result, 'POST', data)
  }
  access(id: string) {
    return this.request('/collaboration/' + id, accessInfo)
  }
  share(id: string, data: ShareCommand) {
    return this.request('/collaboration/' + id, result, 'POST', data)
  }
  shared(token: string) {
    return this.request('/shared', sharedPage, 'POST', { token })
  }
  external(id: string) {
    return this.request('/external/' + id, externalPage)
  }
  editExternal(id: string, input: z.input<typeof externalEdit>) {
    return this.request('/external/' + id, result, 'PATCH', input)
  }
  consent(query: string) {
    return this.request('/account/consent', consentInfo, 'POST', { query })
  }
  async approve(input: {
    oauth_query: string
    limits?: z.infer<typeof appLimits>
    accept: boolean
    scope: string
    space?: string
    kinds?: string[]
    permissions?: CredentialOptions
  }) {
    const response = await send(this.url.replace(/\/v1$/, '') + '/auth/oauth2/consent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lifebase-Workspace': this.tenant,
        'X-Lifebase-Principal': this.principal,
      },
      body: JSON.stringify(input),
    })
    if (!response.ok)
      throw new ApiError('Unable to complete authorization. Restart the connection.', response.status)
    const result = z
      .union([z.object({ url: z.url() }), z.object({ redirect_uri: z.url() })])
      .parse(await response.json())
    return 'url' in result ? result.url : result.redirect_uri
  }
  async logout() {
    const result = await this.client.POST('/api/logout')
    if (result.error) throw ApiError.from(result.error.error, result.response.status)
  }
  async download(id: string) {
    const result = await this.client.GET('/api/v1/files/{id}', {
      params: { path: { id } },
      parseAs: 'arrayBuffer',
    })
    if (result.error) throw ApiError.from(result.error.error, result.response.status)
    return result.data
  }
  async exportArchive() {
    const result = await this.client.GET('/api/v1/export/archive', { parseAs: 'arrayBuffer' })
    if (result.error) throw ApiError.from(result.error.error, result.response.status)
    return result.data
  }
  archive(files: File[], mode: 'preview' | 'merge' | 'replace') {
    const data = new FormData()
    for (const file of files) data.append('files', file)
    return this.request(
      '/import/archive?mode=' + mode,
      z.object({ count: z.number(), replace: z.boolean(), attachments: z.number() }),
      'POST',
      data,
    )
  }
  async request<T>(
    path: string,
    shape: z.ZodType<T>,
    method = 'GET',
    data?: unknown,
    cache?: { tag: string; value?: T },
    idempotencyKey?: string,
  ) {
    const headers = new Headers()
    if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey)
    if (this.tenant) headers.set('X-Lifebase-Workspace', this.tenant)
    if (this.principal) headers.set('X-Lifebase-Principal', this.principal)
    if (cache?.tag) headers.set('If-None-Match', cache.tag)
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`)
    if (data && !(data instanceof FormData)) headers.set('Content-Type', 'application/json')
    const start = performance.now()
    const measure = path !== '/studio-metrics' ? this.onMeasurement : undefined
    const res = await send(this.url + path, {
      method,
      headers,
      body: data instanceof FormData ? data : data ? JSON.stringify(data) : null,
    }).catch((error) => {
      measure?.({ event: 'failure', value: 1 })
      throw error
    })
    measure?.({
      event:
        res.status >= 400
          ? 'failure'
          : method === 'PATCH' && path.startsWith('/records/')
            ? 'autosave'
            : idempotencyKey
              ? 'sync'
              : 'api',
      value: performance.now() - start,
    })
    if (res.status === 304 && cache?.value !== undefined) return cache.value
    const value: unknown = await res.json()
    if (!res.ok) {
      const err = z
        .object({
          error: z.union([
            z.string(),
            z.object({
              message: z.string(),
              code: z.string().optional(),
              requestId: z.string().optional(),
            }),
          ]),
        })
        .safeParse(value)
      if (res.status === 401 && !err.success) throw expired()
      const why = err.data?.error
      throw new ApiError(
        typeof why === 'string' ? why : (why?.message ?? 'Request failed'),
        res.status,
        typeof why === 'object' ? why.code : '',
        typeof why === 'object' ? why.requestId : '',
      )
    }
    const parsed = shape.parse(value)
    if (path === '/workspace' || path === '/account/consent') {
      this.tenant = res.headers.get('X-Lifebase-Workspace') ?? ''
      this.principal = res.headers.get('X-Lifebase-Principal') ?? ''
      this.account = res.headers.get('X-Lifebase-Account') === 'true'
    }
    if (cache) {
      cache.value = parsed
      cache.tag = res.headers.get('ETag') ?? ''
    }
    return parsed
  }
  async workspace(cache?: { tag: string; value?: Workspace }) {
    if (cache?.value && cache.tag) {
      const since = cache.tag.replace(/^W\//, '').replaceAll('"', '')
      const delta = await this.request(
        '/workspace/changes?since=' + encodeURIComponent(since),
        z.object({ generation: z.uuid(), reset: z.boolean(), records: z.array(record) }),
      )
      if (!delta.reset) {
        if (delta.records.length) {
          const ids = new Set(delta.records.map((r) => r.id))
          cache.value = {
            ...cache.value,
            records: [...delta.records, ...cache.value.records.filter((r) => !ids.has(r.id))].sort(
              (a, b) => b.updated.localeCompare(a.updated),
            ),
          }
        }
        cache.tag = `"${delta.generation}"`
        return cache.value
      }
    }
    return this.request('/workspace', workspace, 'GET', undefined, cache)
  }
  get(id: string) {
    return this.request(`/records/${id}`, record)
  }
  resolveCodex(input: CodexQuery) {
    return this.request('/codex/resolve', codexResult, 'POST', codexQuery.parse(input))
  }
  runModule(input: z.input<typeof moduleRun>) {
    return this.request('/modules/run', record, 'POST', moduleRun.parse(input))
  }
  addInventory(input: z.input<typeof inventoryAdd>, idempotencyKey?: string) {
    return this.request(
      '/inventory/items',
      inventoryAdded,
      'POST',
      inventoryAdd.parse(input),
      undefined,
      idempotencyKey,
    )
  }
  readMealPhoto(file: File, kind: string, visionRevision?: string) {
    const data = new FormData()
    data.set('file', file)
    const query = new URLSearchParams({ kind })
    if (visionRevision) query.set('visionRevision', visionRevision)
    return this.request('/nutrition/photo?' + query, mealDraft, 'POST', data)
  }
  readInventoryPhoto(file: File, mode: PhotoMode = 'contents', kind?: string) {
    const data = new FormData()
    data.set('file', file)
    return this.request(
      '/inventory/photo?mode=' + mode + (kind ? '&kind=' + encodeURIComponent(kind) : ''),
      photoDraft,
      'POST',
      data,
    )
  }
  lookupBarcode(code: string, kind?: string) {
    return this.request('/inventory/barcode', barcodeProduct, 'POST', { code, kind })
  }
  create(data: Input, idempotencyKey?: string) {
    return this.request('/records', record, 'POST', data, undefined, idempotencyKey)
  }
  update(id: string, data: Patch) {
    return this.request(`/records/${id}`, record, 'PATCH', data)
  }
  trash(id: string) {
    return this.request(`/records/${id}`, record, 'DELETE')
  }
  objects() {
    return this.request('/objects', z.array(definition))
  }
  define(d: Definition) {
    return this.request('/objects', definition, 'POST', d)
  }
  query(q: Pick<View, 'kind' | 'filters' | 'sort' | 'desc'>) {
    return this.request('/query', z.array(record), 'POST', q)
  }
  search(q: string, semantic = true) {
    return this.request('/search', z.array(hit), 'POST', { q, semantic })
  }
  ask(prompt: string, context?: string) {
    return this.request('/ask', answer, 'POST', { prompt, context })
  }
  history(id?: string) {
    return this.request(
      '/activity' + (id ? `?id=${id}` : ''),
      z.array(history.extend({ seq: z.number() })),
    )
  }
  restoreRevision(id: string, seq: number, version: number) {
    return this.request(`/records/${id}/revisions/${seq}`, record, 'POST', { version })
  }
  duplicate(id: string) {
    return this.request(`/records/${id}/duplicate`, record, 'POST')
  }
  daily(date: string, kind?: string) {
    return this.request('/daily', record, 'POST', { date, kind })
  }
  bulk(changes: { id: string; patch: Patch }[]) {
    return this.request('/records/bulk', z.array(record), 'POST', changes)
  }
  saveRule(value: Rule) {
    return this.request('/rules', z.unknown(), 'PUT', value)
  }
  deleteRule(id: string) {
    return this.request('/rules/' + id, z.unknown(), 'DELETE')
  }
  saveView(value: View) {
    return this.request('/views', z.unknown(), 'PUT', value)
  }
  deleteView(id: string) {
    return this.request('/views/' + id, z.unknown(), 'DELETE')
  }
  settings(value: Settings) {
    return this.request('/settings', z.unknown(), 'PUT', settings.parse(value))
  }
  configure(value: z.infer<typeof settingsPatch>) {
    return this.request('/settings', z.unknown(), 'PATCH', value)
  }
  status() {
    return this.request(
      '/status',
      z.object({
        pending: z.number(),
        failed: z.number(),
        chat: z.string(),
        vision: z.string().default(''),
        visionRevision: z.string().default(''),
        protected: z.boolean(),
        embeddingName: z.string(),
        productLookup: z.boolean().default(false),
      }),
    )
  }
  reindex() {
    return this.request('/reindex', z.unknown(), 'POST')
  }
  providers() {
    return this.request('/ai/providers', aiProfiles)
  }
  models(input: ConnectionInput) {
    return this.request('/ai/providers/models', aiModels, 'POST', input)
  }
  testProvider(input: ConnectionInput) {
    return this.request('/ai/providers/test', aiProbe, 'POST', input)
  }
  saveProvider(input: ConnectionInput) {
    return this.request('/ai/providers', aiProfiles, 'PUT', input)
  }
  resetProvider(purpose: Purpose) {
    return this.request(`/ai/providers/${purpose}`, aiProfiles, 'DELETE')
  }
  files() {
    return this.request(
      '/files',
      z.array(z.object({ id: z.uuid(), name: z.string(), mime: z.string() })),
    )
  }
  keys() {
    return this.request('/keys', z.array(keyInfo))
  }
  permissions() {
    return this.request('/permissions', policyDirectory)
  }
  saveProfile(data: z.input<typeof profileEdit>) {
    return this.request('/permissions', profile, 'POST', data)
  }
  versions(id: string) {
    return this.request(`/permissions/${id}/versions`, z.array(profile))
  }
  assign(data: z.input<typeof assignment>) {
    return this.request('/permissions/assign', result, 'POST', data)
  }
  inspect(data: z.input<typeof inspection>) {
    return this.request('/permissions/inspect', decision, 'POST', data)
  }
  clientPolicy(data: z.input<typeof clientRule>) {
    return this.request('/permissions/clients', result, 'PUT', data)
  }
  service(data: z.input<typeof serviceInput>) {
    return this.request(
      '/permissions/services',
      z.object({ secret: z.string(), principal: z.string() }),
      'POST',
      data,
    )
  }
  serviceStatus(data: z.input<typeof serviceStatus>) {
    return this.request('/permissions/services', result, 'PUT', data)
  }
  mapTeam(data: z.input<typeof oidcTeam>) {
    return this.request('/permissions/oidc', result, 'PUT', data)
  }
  audit() {
    return this.request('/permissions/events', z.array(auditEvent))
  }
  editKey(id: string, data: z.input<typeof editCredential>) {
    return this.request(`/keys/${id}`, result, 'PATCH', data)
  }
  changes() {
    return this.request('/changes', z.array(changeSet))
  }
  stage(data: z.input<typeof blueprint>) {
    return this.request('/changes', z.object({ id: z.uuid() }), 'POST', data)
  }
  review(id: string, accept: boolean) {
    return this.request('/changes/' + id, result, 'POST', { accept })
  }
  schemaVersions(slug: string) {
    return this.request(`/objects/${slug}/versions`, z.array(schemaVersion))
  }
  agents() {
    return this.request('/agents', z.array(agent))
  }
  saveAgent(data: z.input<typeof agentConfig> & { id?: string }) {
    return this.request('/agents', agent, 'PUT', data)
  }
  deleteAgent(id: string) {
    return this.request('/agents/' + id, result, 'DELETE')
  }
  agentHistory(id: string) {
    return this.request(`/agents/${id}/history`, z.array(agentRun))
  }
  runAgent(id: string, prompt: string, context?: string) {
    return this.request('/agents/' + id, agentAnswer, 'POST', { prompt, context })
  }
  applyProposal(id: string, data: z.input<typeof proposal>) {
    return this.request('/agents/' + id + '/apply', result, 'POST', data)
  }
  createKey(data: z.input<typeof keyInput>) {
    return this.request('/keys', z.object({ secret: z.string() }), 'POST', data)
  }
  rotateKey(hash: string) {
    return this.request(`/keys/${hash}/rotate`, z.object({ secret: z.string() }), 'POST')
  }
  revokeKey(hash: string) {
    return this.request(`/keys/${hash}`, z.unknown(), 'DELETE')
  }
  sessions() {
    return this.request(
      '/sessions',
      z.array(z.object({ id: z.uuid(), agent: z.string(), expires: z.string(), current: z.boolean() })),
    )
  }
  revokeSession(id: string) {
    return this.request(`/sessions/${id}`, z.unknown(), 'DELETE')
  }
  install(data: z.input<typeof moduleSchema>) {
    return this.request('/modules', moduleSchema, 'POST', moduleSchema.parse(data))
  }
  setModuleEnabled(id: string, enabled: boolean) {
    return this.request('/modules/' + encodeURIComponent(id), result, 'PATCH', { enabled })
  }
  feed(data: { format: 'ics' | 'vcf'; text: string; kind?: string | undefined }) {
    return this.request('/import/feed', z.object({ count: z.number() }), 'POST', data)
  }
  notion(id: string, kind?: string) {
    return this.request('/notion', z.object({ count: z.number() }), 'POST', { id, kind })
  }
  preview(w: Workspace, replace = false) {
    return this.request('/import/preview', z.object({ count: z.number() }), 'POST', {
      workspace: w,
      replace,
    })
  }
  import(w: Workspace, replace = false) {
    return this.request('/import', z.object({ count: z.number() }), 'POST', { workspace: w, replace })
  }
  async upload(file: File, id?: string) {
    const data = new FormData()
    data.set('file', file)
    const result = await this.request(
      '/files' + (id ? `?id=${id}` : ''),
      z.object({ id: z.uuid() }),
      'POST',
      data,
    )
    return `${this.url}/files/${result.id}`
  }
}
