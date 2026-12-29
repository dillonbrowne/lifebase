import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { registerHooks } from 'node:module'
import { clientID, connector, signedClient } from './cimd-transport.mjs'
import { serve } from '@hono/node-server'
import postgres from 'postgres'
import { oidcFixture } from './oidc.mjs'
import { mailbox } from './recovery.mjs'
const url = new URL(process.env.TEST_DATABASE_URL)
assert(url.pathname.endsWith('_integration'))
const admin = postgres(url.href, { max: 1 })
const temp = 'lifebase_acl_' + crypto.randomUUID().replaceAll('-', '')
await admin`create database ${admin(temp)}`
url.pathname = '/' + temp
const port = Number(process.env.ACCESS_PORT || 44000 + (process.pid % 15000))
const origin = `http://localhost:${port}`
const oidcOnly = process.argv.includes('--oidc-only')
const mail = await mailbox()
for (const name of Object.keys(process.env))
  if (name !== 'LIFEBASE_SECRETS_DIR' && (name.startsWith('LIFEBASE_') || name.startsWith('OPENAI_')))
    delete process.env[name]
Object.assign(process.env, {
  DATABASE_URL: url.href,
  PORT: String(port),
  LIFEBASE_URL: origin,
  LIFEBASE_SAMPLE: 'true',
  LIFEBASE_PASSWORD: 'initial-secret',
  LIFEBASE_PASSWORD_LOGIN: 'true',
  LIFEBASE_OIDC_PROVIDERS: JSON.stringify({
    managed: {
      enabled: false,
      name: 'Company',
      issuer: 'https://id.example.org',
      clientId: 'external',
      clientSecret: 'mounted-only',
      groupMapping: {},
    },
  }),
  LIFEBASE_STORAGE: 'postgres',
  LIFEBASE_SMTP_URL: mail.url,
  ...(oidcOnly
    ? {
        LIFEBASE_PASSWORD_LOGIN: 'false',
        LIFEBASE_OIDC_OWNER_EMAIL: 'verified@example.net',
        LIFEBASE_REGISTRATION: 'disabled',
        LIFEBASE_MCP_DCR: 'false',
      }
    : {}),
})
const { openControl, closeControl } = await import('../packages/db/cluster.ts')
const bind = await openControl()
const { migrate, rootDB } = await import('../packages/db/index.ts')
const transport = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === '@better-auth/cimd/node')
      return { shortCircuit: true, url: new URL('./cimd-transport.mjs', import.meta.url).href }
    return next(specifier, ctx)
  },
})
const { default: app } = await import('../apps/api/app.ts')
transport.deregister()
const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' })
await once(server, 'listening')
function browser() {
  let cookie = ''
  async function call(path, body, status = 200, headers = {}, method = body ? 'POST' : 'GET') {
    const res = await fetch(path.startsWith('http') ? path : origin + path, {
      method,
      headers: {
        origin,
        cookie,
        ...(body && !(body instanceof FormData)
          ? {
              'content-type':
                body instanceof URLSearchParams
                  ? 'application/x-www-form-urlencoded'
                  : 'application/json',
            }
          : {}),
        ...headers,
      },
      body: body instanceof URLSearchParams || body instanceof FormData ? body : JSON.stringify(body),
      redirect: 'manual',
    })
    const text = await res.text()
    assert.equal(res.status, status, `${path}: received ${res.status} ${text.slice(0, 230)}`)
    const token = res.headers.getSetCookie().find((s) => s.startsWith('better-auth.session_token='))
    if (token) cookie = token.split(';')[0]
    if (status === 302) return new URL(res.headers.get('location'), origin)
    return text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text
  }
  return Object.assign((path, ...args) => call('/api/v1/' + path, ...args), {
    call,
    cookie: () => cookie,
  })
}
const alice = browser(),
  bob = browser(),
  client = browser()
const owner = { email: 'owner@example.com', name: 'Alice', password: 'example-password-1' }
const editor = { email: 'bob@example.com', name: 'Bob', password: 'example-password-2' }
try {
  await migrate()
  await bind()
  if (oidcOnly) {
    await oidcFixture(null, origin)
    await alice.call('/api/auth/lifebase/passwordless', { action: 'email', email: owner.email }, 403)
    await alice.call('/api/auth/lifebase/passwordless', { action: 'recover', code: '0'.repeat(32) }, 403)
    await alice.call('/api/auth/passkey/generate-authenticate-options', undefined, 403)
    await alice('account/setup', { ...owner, bootstrap: 'initial-secret' }, 403)
    await alice.call('/api/auth/sign-up/email', owner, 403)
    const spec = await client.call('/.well-known/oauth-authorization-server/api/auth')
    assert(spec.client_id_metadata_document_supported)
    const denied = await fetch(spec.registration_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Unregistered app',
        redirect_uris: ['http://127.0.0.1:36092/callback'],
        token_endpoint_auth_method: 'none',
      }),
    })
    assert([401, 403].includes(denied.status), `Registration status ${denied.status}`)
    console.log('OIDC-only bootstrap, disabled registration and restricted OAuth registration passed')
  } else {
    await alice('account/setup', { ...owner, bootstrap: 'initial-secret' })
    await alice.call('/api/auth/sign-in/email', owner)
    const settings = await alice('account/auth-settings')
    assert(!JSON.stringify(settings).includes('mounted-only'))
    assert.equal((await rootDB.$client`select from identity_sources where id='managed'`).length, 0)
    await alice(
      'account/auth-settings',
      { action: 'policy', revision: settings.revision, values: { passwordLogin: false } },
      403,
    )
    await alice(
      'account/auth-settings',
      { action: 'save', revision: settings.revision, id: 'managed', values: { enabled: true } },
      403,
    )
    await alice('collaboration', { action: 'deleteProvider', id: 'managed' }, 403)
    await alice('permissions/oidc', { provider: 'managed', claim: 'staff', team: null }, 403, {}, 'PUT')
    const edited = await alice('account/auth-settings', {
      action: 'save',
      revision: settings.revision,
      id: 'managed',
      values: { scopes: ['groups'] },
    })
    assert.equal(edited.providers[0].sources.scopes, 'studio')
    assert.equal(
      (await rootDB.$client`select secret from identity_sources where id='managed'`)[0].secret,
      null,
    )
    await alice.call('/api/login', { password: 'initial-secret' }, 401)
    const a = await alice('collaboration')
    const invitation = await alice('collaboration', {
      action: 'invite',
      email: editor.email,
      role: 'editor',
    })
    const token = new URL(invitation.url).searchParams.get('invite')
    await alice(
      'collaboration',
      { action: 'invite', email: editor.email.toUpperCase(), role: 'viewer' },
      409,
    )
    await alice('account/invitation', { token }, 400)
    await bob.call('/api/auth/sign-up/email', editor, 403)
    await bob.call('/api/auth/sign-up/email', editor, 200, { 'x-invitation': token })
    const b = await bob('collaboration')
    const preview = await bob('account/invitation', { token })
    assert.equal(preview.role, 'editor')
    assert.equal(preview.sharedOnly, false)
    assert.equal(preview.inviter, owner.name)
    assert.notEqual(a.tenant, b.tenant)
    assert.equal((await bob('workspace')).records.length, 0)
    const modules = async (user) => (await user('objects')).filter((d) => d.module)
    const personal = await modules(bob)
    assert.equal(new Set(personal.map((d) => d.module.id)).size, 15)
    assert(personal.every((d) => d.enabled))
    await bob('modules/inventory', { enabled: false }, 200, {}, 'PATCH')
    assert.deepEqual(
      await modules(bob),
      personal.map((d) => (d.module.id === 'inventory' ? { ...d, enabled: false } : d)),
    )
    assert((await modules(alice)).every((d) => d.enabled))
    const dailyProfile = await bob('permissions', {
      name: 'Daily tagging',
      policy: {
        objects: [{ kind: 'notes', allow: ['records.read', 'records.update'], writeFields: ['$tags'] }],
      },
    })
    const dailyRule = {
      id: crypto.randomUUID(),
      label: 'Tag daily',
      kind: 'notes',
      event: 'daily',
      action: 'tag',
      field: '',
      value: 'processed',
      filter: null,
      enabled: true,
      profile: dailyProfile.id,
    }
    await bob('rules', dailyRule, 200, {}, 'PUT')
    const dailyPage = await bob('records', { kind: 'notes', title: 'Daily fixture' })
    const { scoped } = await import('../packages/db/index.ts')
    const { runDaily } = await import('../packages/core/service.ts')
    const runBobDaily = () => scoped({ id: b.id, tenant: b.tenant, role: 'owner' }, runDaily)
    await runBobDaily()
    assert.deepEqual((await bob('records/' + dailyPage.id)).tags, ['processed'])
    const snapshotBefore = await bob('workspace')
    await bob('import', {
      replace: true,
      workspace: { ...snapshotBefore, records: [], rules: [{ ...dailyRule, event: 'created' }] },
    })
    // A restored definition with the same slug is not the object this rule was granted.
    const restored = await bob('records', { kind: 'notes', title: 'Restored fixture' })
    assert.deepEqual(restored.tags, [])
    await bob('import', { replace: true, workspace: { ...snapshotBefore, records: [], rules: [] } })
    console.log('Daily rule grant and fail-closed replacement import passed')
    await bob('collaboration', { action: 'accept', token })
    await bob('account/invitation', { token }, 400)
    const privateAccess = { action: 'personal', user: b.id, enabled: false }
    await bob('collaboration', { action: 'switch', tenant: b.tenant })
    const savedPrivate = await bob('records', { kind: 'notes', title: 'Private note' })
    const privateLink = await bob('collaboration/' + savedPrivate.id, {
      action: 'link',
      expires: new Date(Date.now() + 3600000).toISOString(),
    })
    const privateToken = { token: new URL(privateLink.url).searchParams.get('shared') }
    await client('shared', privateToken)
    const privateKey = await bob('keys', { label: 'Private', scope: 'read' })
    const privateAuth = { Authorization: 'Bearer ' + privateKey.secret }
    await client('workspace', undefined, 200, privateAuth)
    await bob(
      'collaboration',
      { action: 'invite', role: 'editor', email: 'member@example.com', sharedOnly: true },
      403,
    )
    await alice('collaboration', privateAccess)
    const sharedOnly = await bob('collaboration')
    assert.equal(sharedOnly.tenant, a.tenant)
    assert.equal(sharedOnly.personalEnabled, false)
    assert.equal(sharedOnly.workspaces.length, 1)
    assert(sharedOnly.members.every((m) => m.personalEnabled === undefined))
    await bob('collaboration', { ...privateAccess, enabled: true }, 403)
    await bob('collaboration', { action: 'switch', tenant: b.tenant }, 403)
    await client('workspace', undefined, 403, privateAuth)
    await client('shared', privateToken, 404)
    await alice('collaboration', { ...privateAccess, enabled: true })
    await bob('collaboration', { action: 'switch', tenant: b.tenant })
    assert.equal((await bob('records/' + savedPrivate.id)).title, savedPrivate.title)
    await client('workspace', undefined, 200, privateAuth)
    await client('shared', privateToken)
    console.log('Owner-only shared access, fallback, private key suspension and restoration passed')
    const secondPerson = await bob('collaboration', {
      action: 'invite',
      email: owner.email,
      role: 'viewer',
    })
    await alice('account/join', { token: new URL(secondPerson.url).searchParams.get('invite') })
    await alice('collaboration', { action: 'switch', tenant: a.tenant })
    await alice('collaboration', privateAccess)
    assert.equal((await bob('collaboration')).tenant, b.tenant)
    await client('workspace', undefined, 200, privateAuth)
    await bob('collaboration', { action: 'member', user: a.id, role: null })
    assert.equal((await bob('collaboration')).tenant, a.tenant)
    await client('workspace', undefined, 403, privateAuth)
    await client('shared', privateToken, 404)
    await alice('collaboration', { ...privateAccess, enabled: true })
    await client('workspace', undefined, 200, privateAuth)
    console.log('Removing the last other person re-applied private workspace limits immediately')
    await bob('system-health', undefined, 403)
    const ownerPrefs = (await alice('workspace')).prefs
    const editorPrefs = (await bob('workspace')).prefs
    const custom = { ...editorPrefs, accentColor: '#7149db', theme: 'Dark' }
    await bob('settings', { prefs: custom }, 200, {}, 'PATCH')
    assert.deepEqual((await bob('workspace')).prefs, custom)
    assert.deepEqual((await alice('workspace')).prefs, ownerPrefs)
    await bob('settings', { prefs: editorPrefs }, 200, {}, 'PATCH')
    await bob('settings', { desktopMode: 'studio' }, 200, {}, 'PATCH')
    await bob('settings', { prefs: custom }, 200, {}, 'PATCH')
    assert.deepEqual((await bob('workspace')).prefs, { ...custom, desktopMode: 'studio' })
    await bob('settings', { desktopMode: 'user' }, 200, {}, 'PATCH')
    assert.deepEqual((await bob('workspace')).prefs, { ...custom, desktopMode: 'user' })
    await bob('settings', { shortcutsHome: ['tasks', 'notes'], hideShortcuts: true }, 200, {}, 'PATCH')
    await bob('settings', { prefs: custom }, 200, {}, 'PATCH')
    assert.deepEqual((await bob('workspace')).prefs, {
      ...custom,
      desktopMode: 'user',
      shortcutsHome: ['tasks', 'notes'],
      hideShortcuts: true,
    })
    await bob('settings', { hideShortcuts: false }, 200, {}, 'PATCH')
    assert.deepEqual((await bob('workspace')).prefs.shortcutsHome, ['tasks', 'notes'])
    assert.deepEqual((await alice('workspace')).prefs, ownerPrefs)
    await bob('settings', { prefs: editorPrefs }, 200, {}, 'PATCH')
    console.log('Editor saved a personal accent and mode independently of the workspace owner')
    await bob('collaboration', { action: 'requestCollection', description: 'Household notes' })
    const [request] = (await alice('collaboration')).requests
    assert.equal(request.author, b.id)
    const fulfill = { action: 'fulfill', id: request.id, collection: 'notes' }
    await bob('collaboration', fulfill, 403)
    await alice('collaboration', fulfill)
    await alice('collaboration', fulfill, 409)
    assert.equal((await bob('collaboration')).requests[0].collection, 'notes')
    await bob('collaboration', { action: 'acknowledge', id: request.id })
    assert.deepEqual((await bob('collaboration')).requests, [])
    const sharedInput = {
      input: { kind: 'notes', title: 'Household shopping instructions' },
      level: 'view',
      targets: ['user:' + b.id],
    }
    await alice('account/shared-record', { ...sharedInput, targets: ['user:missing'] }, 400)
    assert(!(await alice('workspace')).records.some((x) => x.title === sharedInput.input.title))
    const shopping = await alice('account/shared-record', sharedInput)
    assert.equal((await bob('records/' + shopping.id)).title, sharedInput.input.title)
    const audience = await alice('collaboration/' + shopping.id)
    assert.deepEqual(audience.audience, sharedInput.targets)
    await alice('collaboration/' + shopping.id, { action: 'revoke', id: audience.grants[0].id })
    await bob('records/' + shopping.id, undefined, 404)
    console.log('Household requests, scoped preferences and atomic creation with sharing passed')
    const r = await alice('records', {
      kind: 'notes',
      title: 'Shared budget',
      body: 'Shared running total',
    })
    const child = await alice('records', { kind: 'notes', title: 'Child', parent: r.id })
    const hidden = await alice('records', {
      kind: 'notes',
      title: 'Hidden payroll',
      body: 'uniquelyprivate',
    })
    const form = new FormData()
    form.set('file', new File(['private bytes'], 'private.txt'))
    const file = await alice('files', form)
    const second = await bob('files', form)
    assert.notEqual(file.id, second.id)
    const [storage] =
      await rootDB.$client`select count(*)::int blobs from blob_registry where storage='postgres'`
    assert.equal(storage.blobs, 1)
    const { collectBlobs } = await import('../packages/storage/index.ts')
    await rootDB.$client`update blob_registry set created=now()-interval '8 days'`
    await rootDB.$client`insert into blob_registry values(${createHash('sha256').update('orphan').digest('hex')},'postgres','',now()-interval '8 days')`
    assert.equal(await collectBlobs(), 1)
    assert.equal(await collectBlobs(), 0)
    await bob('files/' + file.id, undefined, 404)
    await alice(
      'records/' + r.id,
      { body: `[attachment](/api/v1/files/${file.id})`, links: [{ to: hidden.id, label: 'Private' }] },
      200,
      {},
      'PATCH',
    )
    assert.equal((await bob('workspace')).records.length, 0)
    await bob('records/' + r.id, undefined, 404)
    await bob('files/' + file.id, undefined, 404)
    const collaboration = 'collaboration/' + r.id
    const linkRequest = { action: 'link', expires: new Date(Date.now() + 60000).toISOString() }
    for (const partial of [true, false]) {
      const label = partial ? 'Title only' : 'Full reader'
      const allow = [
        'records.read',
        'files.read',
        'sharing.links',
        'sharing.manage',
        'sharing.transfer',
        'records.move',
        'comments.create',
      ]
      const permissions = {
        policy: {
          objects: [
            { kind: 'notes', allow, ...(partial ? { readFields: ['$title'] } : { writeFields: [] }) },
          ],
        },
      }
      const issued = await alice('keys', { label, scope: 'custom', permissions })
      const headers = { authorization: 'Bearer ' + issued.secret }
      const credential = (await alice('keys')).find((k) => k.label === label).id
      const inspect = (action, extra = {}) =>
        alice('permissions/inspect', {
          subject: a.id,
          credential,
          kind: 'notes',
          action,
          ...extra,
        })
      const check = async (action, path, body, expected) => {
        const result = await inspect(action, { record: r.id })
        const response = await client(path, body, expected, headers)
        assert.equal(result.allowed, expected === 200, `${label}: ${action} returned HTTP ${expected}`)
        if (!result.allowed)
          assert.deepEqual(
            result.checks.filter((x) => !x.passed),
            [{ label: 'Full field visibility', passed: false }],
          )
        return response
      }
      const bytes = await check('files.read', 'files/' + file.id, undefined, partial ? 404 : 200)
      if (!partial) assert.equal(bytes, 'private bytes')
      assert.equal((await inspect('files.read', { field: '$title' })).allowed, !partial)
      await check('sharing.links', collaboration, linkRequest, partial ? 403 : 200)
      if (partial) {
        await check(
          'sharing.manage',
          collaboration,
          {
            action: 'grant',
            targets: ['user:' + b.id],
            level: 'view',
            children: false,
            expires: null,
          },
          403,
        )
        await check('sharing.transfer', collaboration, { action: 'transfer', user: b.id }, 403)
        await check('records.move', collaboration, { action: 'move', space: null, inherit: false }, 403)
        const page = await check('records.read', 'records/' + r.id, undefined, 200)
        assert.equal(page.title, r.title)
        assert.equal(page.body, '')
        await check(
          'comments.create',
          collaboration,
          {
            action: 'comment',
            body: 'Title reviewed',
            mentions: [],
            assigned: null,
          },
          200,
        )
      } else {
        const [link] = (await alice(collaboration)).links
        await alice(collaboration, { action: 'unlink', id: link.id })
      }
    }
    console.log(
      'Inspector matched enforced downloads, sharing, moves, reads and comments for scoped keys',
    )
    const conversion = await alice('records', { kind: 'notes', title: 'Conversion fixture' })
    const inspectConversion = {
      subject: a.id,
      kind: 'notes',
      action: 'records.convert',
      record: conversion.id,
    }
    const source = { kind: 'notes', allow: ['records.read', 'records.update', 'records.convert'] }
    const destination = { kind: 'tasks', allow: ['records.read', 'records.create'] }
    const cases = /** @type {const} */ ([
      ['Source title only', { readFields: ['$title'] }, {}, 'Source field access'],
      ['Source write restriction', { writeFields: [] }, {}, 'Source field access'],
      ['Destination title only', {}, { readFields: ['$title'] }, 'Destination field access'],
      ['Destination write restriction', {}, { writeFields: ['$title'] }, 'Destination field access'],
      ['Missing update', { allow: ['records.read', 'records.convert'] }, {}, 'Update source records'],
      [
        'Missing conversion',
        { allow: ['records.read', 'records.update'] },
        {},
        'Convert source records',
      ],
      ['Missing creation', {}, { allow: ['records.read'] }, 'Create destination records'],
      ['Missing destination read', {}, { allow: ['records.create'] }, 'Read destination records'],
      ['Full conversion', {}, {}, null],
    ])
    for (const [label, from, to, failure] of cases) {
      const issued = await alice('keys', {
        label,
        scope: 'custom',
        permissions: {
          policy: {
            objects: [
              { ...source, ...from },
              { ...destination, ...to },
            ],
          },
        },
      })
      const credential = (await alice('keys')).find((k) => k.label === label).id
      const result = await alice('permissions/inspect', {
        ...inspectConversion,
        credential,
        destination: 'tasks',
      })
      const status = failure ? 403 : 200
      const response = await client(
        'records/' + conversion.id,
        {
          kind: 'tasks',
          data: {},
          version: conversion.version,
        },
        status,
        { authorization: 'Bearer ' + issued.secret },
        'PATCH',
      )
      assert.equal(result.allowed, status === 200, `${label}: conversion returned HTTP ${status}`)
      assert.deepEqual(
        result.checks.filter((c) => !c.passed).map((c) => c.label),
        failure ? [failure] : [],
        label,
      )
      if (!failure) {
        assert.equal(response.kind, 'tasks')
        const saved = await alice('records/' + conversion.id)
        assert.equal(saved.kind, 'tasks')
        assert.equal(saved.title, conversion.title)
        assert.equal(saved.version, conversion.version + 1)
        const workspace = await client('workspace', undefined, 200, {
          authorization: 'Bearer ' + issued.secret,
        })
        assert.deepEqual(workspace.objects, [])
      }
    }
    for (const destination of [undefined, 'notes', 'missing_object']) {
      const result = await alice('permissions/inspect', {
        subject: a.id,
        kind: 'notes',
        action: 'records.convert',
        destination,
      })
      assert.equal(result.allowed, false, `Invalid conversion destination: ${destination}`)
    }
    console.log(
      'Inspector matched conversion requests for source and destination field restrictions, capabilities and full access',
    )
    await alice('collaboration', { action: 'directory', kind: 'group', name: 'Finance' })
    await alice('collaboration', { action: 'directory', kind: 'space', name: 'Private space' })
    const {
      groups: [group],
      spaces: [space],
    } = await alice('collaboration')
    await alice('collaboration', { action: 'group', id: group.id, user: b.id, add: true })
    const grant = {
      action: 'grant',
      targets: ['group:' + group.id],
      level: 'edit',
      children: true,
      expires: null,
    }
    await alice('collaboration/' + r.id, grant)
    const snapshot = await bob('workspace')
    assert.deepEqual(new Set(snapshot.records.map((x) => x.id)), new Set([r.id, child.id]))
    assert(!JSON.stringify(snapshot).includes(hidden.id))
    const editOnly = await alice('permissions/inspect', {
      ...inspectConversion,
      subject: b.id,
      record: r.id,
      destination: 'tasks',
    })
    assert.equal(editOnly.allowed, false)
    assert.deepEqual(
      editOnly.checks.filter((check) => !check.passed),
      [{ label: 'Record sharing and space', passed: false }],
    )
    await bob('records/' + r.id, { kind: 'tasks', data: {} }, 403, {}, 'PATCH')
    assert(!(await bob('collaboration')).manageableShared.includes(r.id))
    await bob('records/' + r.id, { folderPath: 'Private' }, 403, {}, 'PATCH')
    await bob('records/' + r.id, { title: 'Reviewed budget' }, 200, {}, 'PATCH')
    assert.equal((await alice('records/' + r.id)).links[0].to, hidden.id)
    await bob('records/' + r.id, { title: r.title }, 200, {}, 'PATCH')
    assert.equal(await bob('files/' + file.id), 'private bytes')
    await bob('records/' + hidden.id, { title: 'illegal' }, 404, {}, 'PATCH')
    await bob('records/' + child.id, { title: 'Edited by Bob' }, 200, {}, 'PATCH')
    const key = await bob('keys', { label: 'Editor API', scope: 'write' })
    const bearer = { authorization: 'Bearer ' + key.secret }
    await alice('collaboration', { action: 'member', user: b.id, role: 'viewer' })
    const viewerKey = await bob('keys', {
      label: 'Viewer ceiling',
      scope: 'custom',
      permissions: {
        policy: { objects: [{ kind: 'notes', allow: ['records.read', 'records.update'] }] },
      },
    })
    await bob('keys', { label: 'Viewer legacy', scope: 'write' }, 403)
    await client('records/' + child.id, { title: 'Downgraded' }, 403, bearer, 'PATCH')
    await bob('collaboration/' + child.id, grant, 403)
    await alice('collaboration', { action: 'member', user: b.id, role: 'editor' })
    await client(
      'records/' + child.id,
      { title: 'Unexpected promotion' },
      403,
      { authorization: 'Bearer ' + viewerKey.secret },
      'PATCH',
    )
    const scopedKey = await alice('keys', {
      label: 'Space writer',
      scope: 'custom',
      permissions: {
        policy: {
          objects: [{ kind: 'notes', allow: ['records.read', 'records.create'] }],
          spaces: [space.id],
          records: 'created',
        },
      },
    })
    const scopedHeaders = { authorization: 'Bearer ' + scopedKey.secret }
    const scopedRecord = await client(
      'records',
      { kind: 'notes', title: 'Space-bound page' },
      200,
      scopedHeaders,
    )
    assert.equal((await alice('collaboration/' + scopedRecord.id)).space, space.id)
    await client('records/' + child.id, undefined, 404, scopedHeaders)
    assert.deepEqual(
      (await client('workspace', undefined, 200, scopedHeaders)).records.map((x) => x.id),
      [scopedRecord.id],
    )
    await alice('collaboration/' + scopedRecord.id, { action: 'move', space: null, inherit: false })
    await client('records/' + scopedRecord.id, undefined, 404, scopedHeaders)
    await bob('collaboration', { action: 'switch', tenant: b.tenant })
    assert.equal((await client('records/' + child.id, undefined, 200, bearer)).title, 'Edited by Bob')
    await client('workspace', undefined, 409, { ...bearer, 'x-lifebase-workspace': b.tenant })
    await bob('collaboration', { action: 'switch', tenant: a.tenant })
    const privateNote = await bob('records', {
      kind: 'notes',
      title: 'Members private note',
      data: { folder: 'test' },
    })
    const notes = (await bob('objects')).find((o) => o.slug === 'notes')
    await bob('objects', notes, 403)
    await bob('modules/inventory', { enabled: false }, 403, {}, 'PATCH')
    await alice('records/' + privateNote.id, undefined, 404)
    const retyped = {
      ...notes,
      fields: notes.fields.map((f) => (f.key === 'folder' ? { ...f, type: 'number' } : f)),
    }
    await alice('objects', retyped, 400)
    // Even after unbinding the text-only slot, Bob's private record must block retyping.
    await alice(
      'objects',
      {
        ...retyped,
        recipe: { ...notes.recipe, features: notes.recipe.features.map((f) => ({ ...f, fields: {} })) },
      },
      409,
    )
    await alice('collaboration/' + child.id, { action: 'move', space: null, inherit: false })
    await bob('records/' + child.id, undefined, 404)
    await alice('collaboration/' + child.id, { action: 'move', space: null, inherit: true })
    assert.equal((await alice('records/' + child.id)).title, 'Edited by Bob')
    await bob('records/' + child.id, { favorite: true }, 200, {}, 'PATCH')
    assert.equal((await bob('records/' + child.id)).favorite, true)
    assert.equal((await alice('records/' + child.id)).favorite, false)
    await bob('collaboration/' + r.id, {
      action: 'comment',
      body: 'Approved',
      mentions: ['local'],
      assigned: 'local',
    })
    assert.equal((await alice('collaboration')).notices[0].record, r.id)
    const assignedKey = await alice('keys', {
      label: 'Assigned work',
      scope: 'custom',
      permissions: {
        policy: { objects: [{ kind: 'notes', allow: ['records.read'] }], records: 'assigned' },
      },
    })
    const assignedHeaders = { authorization: 'Bearer ' + assignedKey.secret }
    assert.equal((await client('records/' + r.id, undefined, 200, assignedHeaders)).id, r.id)
    await client('records/' + child.id, undefined, 404, assignedHeaders)
    const smallKey = await alice('keys', {
      label: 'Small batches',
      scope: 'custom',
      permissions: {
        policy: {
          objects: [{ kind: 'notes', allow: ['records.read', 'records.update', 'records.bulk'] }],
        },
        bulk: 1,
        rate: 2,
      },
    })
    const smallHeaders = { authorization: 'Bearer ' + smallKey.secret }
    await client(
      'records/bulk',
      [r, child].map(({ id }) => ({ id, patch: { title: 'Oversized' } })),
      403,
      smallHeaders,
    )
    assert.equal((await client('records/' + r.id, undefined, 200, smallHeaders)).title, r.title)
    // Straddling a minute boundary can refill the bucket once.
    const statuses = []
    for (let i = 0; i < 3; i++) {
      const res = await fetch(origin + '/api/v1/records/' + child.id, { headers: smallHeaders })
      statuses.push(res.status)
      await res.text()
    }
    assert(statuses.includes(429) && statuses.every((x) => x === 200 || x === 429))
    console.log('Assigned records, bulk limits and per-credential rate limits passed')
    const reader = await alice('permissions', {
      name: 'Shared project reviewer',
      policy: {
        objects: [
          {
            kind: 'notes',
            allow: ['records.read', 'schema.read', 'files.read'],
            readFields: ['$title'],
          },
        ],
        global: ['records.export'],
      },
    })
    await alice('permissions/assign', { target: 'group', subject: group.id, profile: reader.id })
    const fileAccess = await alice('permissions/inspect', {
      subject: b.id,
      kind: 'notes',
      action: 'files.read',
      record: r.id,
    })
    assert.equal(fileAccess.allowed, false)
    await bob('files/' + file.id, undefined, 404)
    await client('export/archive', undefined, 403, bearer)
    assert.equal((await bob('records/' + child.id)).body, '')
    await bob('records/' + child.id, { title: 'Denied by object profile' }, 403, {}, 'PATCH')
    const editorPolicy = await alice('permissions', {
      name: 'Task editor',
      policy: { objects: [{ kind: 'tasks', allow: ['records.read', 'records.update'] }] },
    })
    await alice('permissions/assign', { target: 'user', subject: b.id, profile: editorPolicy.id })
    assert.equal((await bob('records/' + child.id)).title, 'Edited by Bob')
    await alice('permissions', {
      id: editorPolicy.id,
      name: editorPolicy.name,
      version: 1,
      policy: {
        objects: [...editorPolicy.policy.objects, { kind: 'notes', allow: [], deny: ['records.read'] }],
      },
    })
    await bob('records/' + child.id, undefined, 404)
    await alice('permissions/assign', { target: 'group', subject: group.id, profile: null })
    await bob('records/' + child.id, undefined, 404)
    await alice('permissions/assign', { target: 'user', subject: b.id, profile: null })
    assert.equal((await bob('workspace')).records.length, 0)
    const sharingOnly = await alice('permissions', {
      name: 'Sharing manager',
      policy: { objects: [{ kind: 'notes', allow: ['records.read', 'sharing.manage'] }] },
    })
    const converter = await alice('permissions', {
      name: 'Shared note converter',
      policy: { objects: [source, destination] },
    })
    const prepareSharedNote = async (subject) => {
      const note = await alice('records', {
        kind: 'notes',
        title: 'Shared action item',
        body: 'Review this action item.',
      })
      await alice('permissions/assign', { target: 'user', subject, profile: sharingOnly.id })
      await alice('collaboration/' + note.id, {
        ...grant,
        targets: ['user:' + subject],
        level: 'manage',
        children: false,
      })
      return note
    }
    const enableConversion = (subject) =>
      alice('permissions/assign', { target: 'user', subject, profile: converter.id })
    const sharedNote = await prepareSharedNote(b.id)
    const sharedAccess = 'collaboration/' + sharedNote.id
    const managerDirectory = await bob('collaboration')
    assert(managerDirectory.shared.includes(sharedNote.id))
    assert(!managerDirectory.editableShared.includes(sharedNote.id))
    assert.equal((await bob(sharedAccess)).level, 4)
    const managerCheck = (action) =>
      alice('permissions/inspect', {
        subject: b.id,
        kind: sharedNote.kind,
        record: sharedNote.id,
        action,
      })
    assert.equal((await managerCheck('records.update')).allowed, false)
    assert.equal((await managerCheck('sharing.manage')).allowed, true)
    await bob('records/' + sharedNote.id, { title: 'Forbidden title' }, 403, {}, 'PATCH')
    await bob('records/' + sharedNote.id, { body: 'Forbidden body' }, 403, {}, 'PATCH')
    await bob(sharedAccess, { ...grant, level: 'view', children: false })
    const added = (await alice(sharedAccess)).grants.find((g) => g.target === 'group:' + group.id)
    assert(added)
    await bob(sharedAccess, { action: 'revoke', id: added.id })
    assert.deepEqual(await alice('records/' + sharedNote.id), sharedNote)
    console.log('Sharing-only manager granted and revoked access; title and body edits returned 403')
    await enableConversion(b.id)
    assert((await bob('collaboration')).editableShared.includes(sharedNote.id))
    const inspectShared = () =>
      alice('permissions/inspect', {
        ...inspectConversion,
        subject: b.id,
        record: sharedNote.id,
        destination: 'tasks',
      })
    assert.equal((await bob(collaboration)).level, 3, 'Edit grant stays below Manage')
    await bob('records/' + r.id, { kind: 'tasks', data: {} }, 403, {}, 'PATCH')
    await alice(sharedAccess, { action: 'link', expires: new Date(Date.now() + 60000).toISOString() })
    const ownerAccess = await alice(sharedAccess)
    assert.equal(ownerAccess.links.length, 1)
    assert.equal(ownerAccess.grants.length, 1)
    assert.equal((await inspectShared()).allowed, true)
    const access = await bob(sharedAccess)
    assert.equal(access.level, 4, 'Manage grant permits conversion without sharing or move rights')
    assert.deepEqual(access.grants, [])
    assert.deepEqual(access.links, [])
    assert.deepEqual(access.paths, [])
    await bob(sharedAccess, { ...grant, children: false }, 403)
    await bob(sharedAccess, { action: 'unlink', id: ownerAccess.links[0].id }, 403)
    await bob(sharedAccess, { action: 'move', space: space.id, inherit: false }, 403)
    const converted = await bob(
      'records/' + sharedNote.id,
      {
        kind: 'tasks',
        data: {},
        version: sharedNote.version,
      },
      200,
      {},
      'PATCH',
    )
    assert.equal(converted.kind, 'tasks')
    assert.equal((await alice('records/' + sharedNote.id)).kind, 'tasks')
    assert.equal((await bob(sharedAccess)).level, 1, 'Destination has read but no update rights')
    const afterConversion = await alice(sharedAccess)
    assert.deepEqual(afterConversion.grants, ownerAccess.grants)
    assert.deepEqual(afterConversion.links, ownerAccess.links)
    await alice(sharedAccess, { action: 'revoke', id: ownerAccess.grants[0].id })
    await alice(sharedAccess, { action: 'unlink', id: ownerAccess.links[0].id })
    console.log(
      'Shared Manage grant allowed conversion without exposing grants, links or move permissions',
    )
    await alice('permissions/assign', {
      target: 'user',
      subject: b.id,
      profile: null,
      restoreRole: true,
    })
    console.log(
      'Group and direct profiles, field projection, fail-closed removal and role restoration passed',
    )
    await alice('collaboration/' + r.id, { action: 'placement', space: space.id, add: true })
    await alice('collaboration', { action: 'group', id: group.id, user: b.id, add: false })
    assert.deepEqual(
      (await bob('workspace')).records.map((x) => x.id),
      [privateNote.id],
    )
    assert((await bob('activity')).every((x) => x.id === privateNote.id))
    await bob('files/' + file.id, undefined, 404)
    assert.deepEqual(await bob('search', { q: 'uniquelyprivate', semantic: false }), [])
    await alice('collaboration/' + space.id, { ...grant, targets: ['user:' + b.id], level: 'view' })
    await alice('collaboration/' + r.id, { action: 'move', space: space.id, inherit: true })
    await bob('records/' + child.id)
    await bob('records/' + child.id, { title: 'Denied' }, 403, {}, 'PATCH')
    const [spaceAccess] = (await alice('collaboration/' + space.id)).grants
    await alice('collaboration/' + space.id, { action: 'revoke', id: spaceAccess.id })
    await alice('collaboration/' + child.id, {
      ...grant,
      targets: ['user:' + b.id],
      level: 'view',
      expires: new Date(Date.now() + 3600000).toISOString(),
    })
    const snapshotResponse = await fetch(origin + '/api/v1/workspace', {
      headers: { cookie: bob.cookie() },
    })
    assert.equal(snapshotResponse.status, 200)
    const tag = snapshotResponse.headers.get('etag')
    await rootDB.$client`update grants set expires=now()-interval '1 second' where resource=${child.id}`
    assert.equal((await bob('workspace/changes?since=' + tag.replaceAll('"', ''))).reset, true)
    await bob('records/' + child.id, undefined, 404)
    const publicLink = await alice('collaboration/' + r.id, {
      action: 'link',
      expires: new Date(Date.now() + 3600000).toISOString(),
    })
    const link = { token: new URL(publicLink.url).searchParams.get('shared') }
    assert.equal((await client('shared', link)).title, r.title)
    await alice('collaboration/' + r.id, {
      action: 'unlink',
      id: (await alice('collaboration/' + r.id)).links[0].id,
    })
    await client('shared', link, 404)
    await alice('collaboration', { action: 'create', name: 'Studio' })
    const studio = await alice('collaboration')
    assert.equal((await alice('workspace')).records.length, 0)
    await alice('collaboration', { action: 'switch', tenant: a.tenant })
    await alice('collaboration/' + r.id, {
      ...grant,
      targets: ['workspace:' + studio.tenant],
      level: 'view',
      children: false,
    })
    await alice('collaboration', { action: 'switch', tenant: studio.tenant })
    assert.equal((await alice('external/' + r.id)).title, r.title)
    const original = await alice('external/' + r.id)
    const edit = { version: original.version, title: 'Mapped update', body: original.body }
    await alice('external/' + r.id, edit, 403, {}, 'PATCH')
    await alice('records/' + r.id, undefined, 404)
    await alice('collaboration', { action: 'switch', tenant: a.tenant })
    await alice(
      'collaboration/' + r.id,
      { ...grant, targets: ['workspace:' + studio.tenant], level: 'edit', children: false },
      400,
    )
    await alice('collaboration/' + r.id, {
      ...grant,
      targets: ['workspace:' + studio.tenant],
      level: 'edit',
      children: false,
      mapping: { source: 'notes', destination: 'notes' },
    })
    await alice('collaboration', { action: 'switch', tenant: studio.tenant })
    await alice('external/' + r.id, edit, 200, {}, 'PATCH')
    await alice('external/' + r.id, edit, 409, {}, 'PATCH')
    const duplicate = { kind: 'notes', title: 'Cache example', body: 'Same text for indexing.' }
    await alice('records', duplicate)
    await alice('collaboration', { action: 'switch', tenant: a.tenant })
    await alice('records', duplicate)
    await alice('records', duplicate)
    const { eachTenant } = await import('../packages/permissions/index.ts')
    const { indexBatch, disposeModel } = await import('../packages/ai/index.ts')
    try {
      for (let i = 0; i < 5; i++) if ((await eachTenant(indexBatch)).every((n) => n === 0)) break
      const [cache] =
        await rootDB.$client`select count(*)::int chunks,count(distinct (tenant,model,digest))::int vectors from chunks where excerpt like 'Cache example%'`
      assert.deepEqual(cache, { chunks: 3, vectors: 2 })
      const results = await bob('search', { q: 'uniquelyprivate', semantic: true })
      assert(results.every((x) => x.id === privateNote.id))
    } finally {
      await disposeModel()
    }
    assert.equal((await alice('records/' + r.id)).title, edit.title)
    const at = new Date(Date.now() + 86400000).toISOString()
    await alice('collaboration/' + r.id, { action: 'remind', at })
    assert.equal(new Date((await alice('collaboration/' + r.id)).reminder).toISOString(), at)
    assert(!(await alice('collaboration')).notices.some((x) => x.message === 'Reminder'))
    const past = new Date(Date.now() - 3600000).toISOString()
    const repeat = { action: 'remind', at: past, repeat: 'Daily', zone: 'America/Los_Angeles' }
    await alice('collaboration/' + r.id, repeat)
    const due = async () =>
      (await alice('collaboration')).notices.find(
        (x) => x.record === r.id && x.message === 'Reminder' && !x.seen,
      )
    const notice = (await due()).id
    await alice('collaboration/' + r.id, { action: 'snooze', notice, minutes: 60 })
    assert.equal(await due(), undefined)
    await alice('collaboration/' + r.id, { action: 'snooze', notice, minutes: 60 }, 409)
    await alice('collaboration/' + r.id, repeat)
    await alice('collaboration', { action: 'seen', id: (await due()).id })
    assert.equal(await due(), undefined)
    const next = await alice('collaboration/' + r.id)
    assert.equal(next.repeat, 'Daily')
    assert(Date.parse(next.reminder) > Date.now())
    console.log(
      'Mapped editing, conflict checks, link revocation, expiration, shared blob and personal reminder passed',
    )
    const [{ n }] = await rootDB.$client`select count(*)::int n from records where id=${r.id}`
    assert.equal(n, 1)
    console.log(
      'Two accounts: invitations, private data, group inheritance, space grants, edits, personal stars, notifications, revocation and files passed',
    )
    const challenge = await fetch(origin + '/api/v1/mcp', { method: 'POST' })
    assert.equal(challenge.status, 401)
    const metadata = await client.call(
      /resource_metadata="([^"]+)"/.exec(challenge.headers.get('www-authenticate'))[1],
    )
    const spec = await client.call('/.well-known/oauth-authorization-server/api/auth')
    assert.equal(metadata.resource, origin + '/api/v1/mcp')
    assert.equal(metadata.authorization_servers[0], spec.issuer)
    assert(spec.client_id_metadata_document_supported)
    assert.equal(spec.registration_endpoint, origin + '/api/auth/oauth2/register')
    assert(spec.code_challenge_methods_supported.includes('S256'))
    assert(spec.token_endpoint_auth_methods_supported.includes('none'))
    assert(spec.token_endpoint_auth_methods_supported.includes('private_key_jwt'))
    assert(spec.authorization_response_iss_parameter_supported)
    const mcp = async (token, params, status = 200) =>
      (
        await client(
          'mcp',
          {
            jsonrpc: '2.0',
            id: 1,
            method: params ? 'tools/call' : 'tools/list',
            params: params ?? {},
          },
          status,
          {
            authorization: 'Bearer ' + token,
            accept: 'application/json, text/event-stream',
          },
        )
      ).result
    const tools = (token, status) => mcp(token, undefined, status)
    const redirect_uri = 'http://127.0.0.1:35100/callback',
      scope = 'records:read search:read offline_access'
    const preset = {
      client_name: 'Desktop assistant',
      application_type: 'native',
      redirect_uris: [redirect_uri],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: scope + ' records:write records:archive',
    }
    const registered = await alice.call('/api/auth/oauth2/create-client', preset, 201)
    assert(registered.client_id)
    const { client_id } = await client.call(
      spec.registration_endpoint,
      {
        client_name: 'Desktop test',
        redirect_uris: [redirect_uri],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope,
      },
      201,
    )
    const code_verifier = randomBytes(48).toString('base64url')
    const code_challenge = createHash('sha256').update(code_verifier).digest('base64url')
    const resource = metadata.resource
    const params = {
      client_id,
      redirect_uri,
      scope,
      resource,
      response_type: 'code',
      state: crypto.randomUUID(),
      code_challenge,
      code_challenge_method: 'S256',
    }
    for (const invalid of [
      { code_challenge_method: 'plain' },
      { resource: origin + '/other-resource' },
    ]) {
      const response = await fetch(
        spec.authorization_endpoint + '?' + new URLSearchParams({ ...params, ...invalid }),
        {
          headers: { cookie: alice.cookie(), accept: 'text/html' },
          redirect: 'manual',
        },
      )
      if (response.status === 302) {
        const redirect = new URL(response.headers.get('location'), origin)
        assert(redirect.searchParams.has('error'), redirect.pathname)
        assert(!redirect.searchParams.has('code'))
      } else assert.equal(response.status, 400)
    }
    const discovered = await alice.call(
      spec.authorization_endpoint + '?' + new URLSearchParams({ ...params, client_id: clientID }),
      undefined,
      302,
      { accept: 'text/html' },
    )
    assert.equal(
      discovered.pathname,
      '/consent',
      discovered.searchParams.get('error_description') ?? discovered.pathname,
    )
    const identified = await alice('account/consent', { query: discovered.search.slice(1) })
    assert.equal(identified.client, clientID)

    // A signed CIMD client supplies a URL, not a DCR-issued client ID.
    const web = {
      ...params,
      client_id: connector.client_id,
      redirect_uri: connector.redirect_uris[0],
      scope: 'records:read records:write schema:read search:read offline_access',
      state: crypto.randomUUID(),
    }
    const approval = await alice.call(
      spec.authorization_endpoint + '?' + new URLSearchParams(web),
      undefined,
      302,
      { accept: 'text/html' },
    )
    assert.equal(approval.pathname, '/consent', approval.searchParams.get('error_description'))
    const approved = await alice.call('/api/auth/oauth2/consent', {
      oauth_query: approval.search.slice(1),
      accept: true,
      scope: web.scope,
      permissions: {
        policy: {
          objects: [
            {
              kind: 'notes',
              allow: [
                'schema.read',
                'search.read',
                'records.read',
                'records.create',
                'records.update',
                'records.archive',
              ],
            },
          ],
        },
        interfaces: ['mcp'],
      },
    })
    const redirect = new URL(approved.url ?? approved.redirect_uri)
    assert.equal(redirect.origin + redirect.pathname, web.redirect_uri)
    assert.equal(redirect.searchParams.get('iss'), spec.issuer)
    assert.equal(redirect.searchParams.get('state'), web.state)
    const signed = await client.call(
      spec.token_endpoint,
      new URLSearchParams({
        ...(await signedClient(spec.token_endpoint)),
        grant_type: 'authorization_code',
        code: redirect.searchParams.get('code'),
        redirect_uri: web.redirect_uri,
        resource,
        code_verifier,
      }),
    )
    const listed = (await tools(signed.access_token)).tools
    const lookup = (name) => listed.find((t) => t.name === name)
    assert(lookup('get_record').annotations.readOnlyHint)
    assert(!lookup('create_record').annotations.destructiveHint)
    assert(lookup('update_record').annotations.destructiveHint)
    assert(!lookup('define_object'))
    assert.deepEqual(lookup('list_objects').securitySchemes[0].scopes, ['schema:read'])
    assert.deepEqual(lookup('update_record').securitySchemes[0].scopes, [
      'records:read',
      'records:write',
    ])
    const created = await mcp(signed.access_token, {
      name: 'create_record',
      arguments: { record: { kind: 'notes', title: 'Connector note' } },
    })
    const note = JSON.parse(created.content[0].text)
    assert.equal(note.title, 'Connector note')
    const updated = await mcp(signed.access_token, {
      name: 'update_record',
      arguments: { id: note.id, changes: { version: note.version, title: 'Updated note' } },
    })
    assert.equal(JSON.parse(updated.content[0].text).title, 'Updated note')
    const archive = await mcp(signed.access_token, {
      name: 'update_record',
      arguments: { id: note.id, changes: { trashed: true } },
    })
    assert(archive.isError)
    const [reauthorize] = archive._meta['mcp/www_authenticate']
    assert(reauthorize.includes('error="insufficient_scope"'))
    assert(reauthorize.includes('records:delete'))
    assert(reauthorize.includes('records:write'))
    assert(reauthorize.includes('/.well-known/oauth-protected-resource/api/v1/mcp'))
    assert.equal((await alice('records/' + note.id)).trashed, false)
    const renewed = await client.call(
      spec.token_endpoint,
      new URLSearchParams({
        ...(await signedClient(spec.token_endpoint)),
        grant_type: 'refresh_token',
        refresh_token: signed.refresh_token,
        resource,
      }),
    )
    assert.notEqual(renewed.refresh_token, signed.refresh_token)
    await tools(renewed.access_token)
    await alice('collaboration', { action: 'disconnect', client: web.client_id })
    await tools(renewed.access_token, 401)
    console.log(
      'ChatGPT-style CIMD, private_key_jwt, scoped writes, reauthorization, refresh and disconnect passed',
    )

    const consent = await alice.call(
      spec.authorization_endpoint + '?' + new URLSearchParams(params),
      undefined,
      302,
      { accept: 'text/html' },
    )
    assert.equal(consent.pathname, '/consent', consent.toString())
    const oauth_query = consent.search.slice(1)
    await alice('account/consent', { query: oauth_query })
    await alice.call('/api/auth/oauth2/consent', { oauth_query, accept: true, scope }, 409, {
      'x-lifebase-workspace': studio.tenant,
    })
    const setClient = (policy, blocked = false) =>
      alice('permissions/clients', { client: client_id, policy, blocked }, 200, {}, 'PUT')
    await setClient({ objects: [{ kind: 'notes', allow: ['records.read'] }] })
    for (const allow of [[], ['records.create']]) {
      await alice.call(
        '/api/auth/oauth2/consent',
        {
          oauth_query,
          accept: true,
          scope,
          permissions: { policy: { objects: [{ kind: 'notes', allow }] }, interfaces: ['mcp'] },
        },
        400,
      )
    }
    const accepted = await alice.call('/api/auth/oauth2/consent', {
      oauth_query,
      accept: true,
      scope,
      kinds: ['notes'],
      space: space.id,
      permissions: {
        policy: {
          objects: [{ kind: 'notes', allow: ['records.read', 'search.read'], readFields: ['$title'] }],
        },
        interfaces: ['mcp'],
      },
    })
    const callback = new URL(accepted.url ?? accepted.redirect_uri)
    assert.equal(callback.searchParams.get('state'), params.state)
    assert.equal(callback.searchParams.get('iss'), spec.issuer)
    const exchange = new URLSearchParams({
      client_id,
      redirect_uri,
      grant_type: 'authorization_code',
      code_verifier,
      resource,
      code: callback.searchParams.get('code'),
    })
    const issued = await client.call(spec.token_endpoint, exchange)
    assert(issued.refresh_token)
    const readTools = (await tools(issued.access_token)).tools
    assert(readTools.every((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint))
    const available = readTools.map((t) => t.name)
    assert(available.includes('get_record') && !available.includes('create_record'))
    assert(!available.includes('search_records'))
    await setClient(null)
    assert(!(await tools(issued.access_token)).tools.some((t) => t.name === 'search_records'))
    await setClient(null, true)
    await tools(issued.access_token, 403)
    await setClient(null)
    console.log('OAuth client ceiling survived expansion; immediate blocking and resumption passed')
    const getRecord = (id) => mcp(issued.access_token, { name: 'get_record', arguments: { id } })
    assert.equal(JSON.parse((await getRecord(r.id)).content[0].text).title, edit.title)
    assert.equal(JSON.parse((await getRecord(r.id)).content[0].text).body, '')
    const denied = await getRecord(hidden.id)
    assert.equal(denied.isError, true)
    assert(!denied._meta?.['mcp/www_authenticate'])
    const task = await alice('records', { kind: 'tasks', title: 'Outside kind' })
    await alice('collaboration/' + task.id, { action: 'move', space: space.id, inherit: true })
    assert.equal((await getRecord(task.id)).isError, true)
    await client('workspace', undefined, 401, { authorization: 'Bearer ' + issued.access_token })
    const rotated = await client.call(
      spec.token_endpoint,
      new URLSearchParams({
        grant_type: 'refresh_token',
        client_id,
        refresh_token: issued.refresh_token,
        resource,
      }),
    )
    assert.notEqual(rotated.refresh_token, issued.refresh_token)
    await tools(rotated.access_token)
    await client.call(
      spec.revocation_endpoint,
      new URLSearchParams({ client_id, token: issued.access_token, token_type_hint: 'access_token' }),
    )
    await tools(issued.access_token, 401)
    const again = await alice.call(
      spec.authorization_endpoint +
        '?' +
        new URLSearchParams({ ...params, state: crypto.randomUUID(), prompt: 'consent' }),
      undefined,
      302,
      { accept: 'text/html' },
    )
    const query = again.search.slice(1)
    const permissions = {
      policy: { objects: [{ kind: 'tasks', allow: ['records.read', 'search.read'] }] },
      interfaces: ['mcp'],
    }
    const later = await alice('records', { kind: 'tasks', title: 'Outside selection' })
    const choices = await alice('account/preview', { query, permissions, filter: 'Outside', offset: 0 })
    assert(choices.items.some((x) => x.id === task.id))
    assert(choices.items.every((x) => x.kind === 'tasks' && !('body' in x)))
    const protectedPreview = await alice('account/preview', {
      query,
      permissions: {
        ...permissions,
        policy: { objects: [{ kind: 'tasks', allow: ['records.read'], readFields: ['$body'] }] },
      },
      selected: [task.id],
      filter: '',
      offset: 0,
    })
    assert.deepEqual(protectedPreview.items, [{ id: task.id, kind: 'tasks', title: 'Restricted' }])
    const selection = { name: 'Single task', ids: [task.id] }
    await alice('collaboration', { action: 'saveSelection', ...selection })
    const pending = await alice('account/consent', { query })
    assert.deepEqual(pending.selections, [selection])
    assert(pending.replacing)
    assert(!pending.records)
    assert(!('template' in pending.objects[0]))
    await alice('collaboration', { action: 'forgetSelection', name: selection.name })
    assert.deepEqual((await alice('account/consent', { query })).selections, [])
    await alice.call(
      '/api/auth/oauth2/consent',
      { oauth_query: query, scope, accept: true, permissions, limits: { recordIds: [r.id] } },
      400,
    )
    const reconsent = await alice.call('/api/auth/oauth2/consent', {
      oauth_query: again.search.slice(1),
      scope,
      accept: true,
      permissions: {
        ...permissions,
        policy: { objects: [...permissions.policy.objects, { kind: 'notes', allow: ['records.read'] }] },
      },
      limits: { recordIds: [task.id, later.id], until: new Date(Date.now() + 3600000).toISOString() },
    })
    exchange.set('code', new URL(reconsent.url ?? reconsent.redirect_uri).searchParams.get('code'))
    const replacement = await client.call(spec.token_endpoint, exchange)
    const appRow = (await alice('collaboration')).connections.find((x) => x.client === client_id)
    assert.equal(appRow.used, null)
    await alice(
      'collaboration',
      { action: 'disconnect', client: client_id, binding: crypto.randomUUID() },
      409,
    )
    const reviewPath = 'account/connections/' + appRow.binding
    await bob(reviewPath, undefined, 404)
    assert.deepEqual(
      (await alice(reviewPath)).policy.objects.map((row) => row.kind),
      ['tasks'],
    )
    assert((await tools(replacement.access_token)).tools.some((t) => t.name === 'search_records'))
    const readSelected = (id) => mcp(replacement.access_token, { name: 'get_record', arguments: { id } })
    assert.equal(JSON.parse((await readSelected(task.id)).content[0].text).title, task.title)
    assert.equal(JSON.parse((await readSelected(later.id)).content[0].text).title, later.title)
    const futureTask = await alice('records', { kind: 'tasks', title: 'Future task' })
    assert((await readSelected(futureTask.id)).isError)
    const restrictIds = {
      action: 'reduceConnection',
      binding: appRow.binding,
      policy: permissions.policy,
      recordIds: [task.id],
    }
    await alice('collaboration', restrictIds)
    await alice('collaboration', { ...restrictIds, recordIds: [task.id, later.id] }, 403)
    assert((await readSelected(later.id)).isError)
    const receipt = await alice(reviewPath)
    assert.deepEqual(receipt.limits.recordIds, [task.id])
    assert.deepEqual(receipt.selected, [{ id: task.id, title: task.title, kind: 'tasks' }])
    assert(receipt.activity.some((x) => x.operation === 'records.get'))
    const pause = { action: 'pauseConnection', binding: appRow.binding, paused: true }
    await bob('collaboration', pause, 404)
    await alice('collaboration', pause)
    await tools(replacement.access_token, 401)
    await alice('collaboration', { ...pause, paused: false })
    const reduce = {
      action: 'reduceConnection',
      binding: appRow.binding,
      policy: { objects: [{ kind: 'tasks', allow: ['records.read', 'records.update'] }] },
    }
    await alice('collaboration', reduce)
    await alice('collaboration', { ...reduce, policy: permissions.policy })
    assert.deepEqual((await alice(reviewPath)).policy.objects[0].allow, ['records.read'])
    assert(!(await tools(replacement.access_token)).tools.some((t) => t.name === 'search_records'))
    assert((await readSelected(later.id)).isError)
    console.log(
      'Record selection, effective preview, pause, activity and irreversible access reductions passed',
    )
    // An administrator can pause someone else's app and undo what it did, within their own access.
    const [{ binding, tenant }] = await rootDB.$client`
      select binding,tenant from app_access where client=${client_id}`
    const { save } = await import('../packages/core/service.ts')
    const secret = await alice('records', { kind: 'notes', title: 'Secret plan', body: 'v1' })
    const open = await alice('records', { kind: 'notes', title: 'Open plan', body: 'v1' })
    await alice('collaboration/' + open.id, { ...grant, targets: ['user:' + b.id], children: false })
    await bob('snapshots', undefined, 403)
    await bob('snapshots', {}, 403)
    await alice('collaboration', { action: 'member', user: b.id, role: 'admin' })
    const point = await bob('snapshots', {})
    const app = { id: a.id, tenant, role: 'owner', credential: binding }
    for (const { id, version } of [secret, open])
      await scoped(app, () => save({ version, body: 'Rewritten' }, 'Desktop test', id))
    const path = 'snapshots/' + point.id
    const seen = await bob(path + '/preview', { agent: binding })
    assert.deepEqual(
      seen.agents.map((x) => [x.label, x.changes, x.paused, x.own]),
      [['Desktop test', 1, false, false]],
    )
    assert.deepEqual(
      [seen.changes, seen.kept],
      [[], [{ title: 'Open plan', reason: 'You cannot change this page.' }]],
    )
    await bob('snapshots/agents/' + binding, { paused: true }, 200, {}, 'PATCH')
    await tools(replacement.access_token, 401)
    await bob('snapshots/agents/' + binding, { paused: false }, 404, {}, 'PATCH')
    await alice('snapshots/agents/' + binding, { paused: false }, 200, {}, 'PATCH')
    await tools(replacement.access_token)
    const undo = await alice(path + '/preview', { agent: binding })
    assert.equal(undo.revert, 2)
    await alice(path + '/rollback', { agent: binding, digest: undo.digest })
    for (const { id } of [secret, open]) assert.equal((await alice('records/' + id)).body, 'v1')
    await alice('collaboration', { action: 'member', user: b.id, role: 'editor' })
    console.log('Rollback and pausing kept to each administrator’s own access')
    await tools(rotated.access_token, 401)
    const obsolete = await client.call(
      spec.token_endpoint,
      new URLSearchParams({
        grant_type: 'refresh_token',
        client_id,
        refresh_token: rotated.refresh_token,
        resource,
      }),
    )
    await tools(obsolete.access_token, 401)
    await client.call(
      spec.token_endpoint,
      new URLSearchParams({
        grant_type: 'refresh_token',
        client_id,
        refresh_token: issued.refresh_token,
        resource,
      }),
      400,
    )
    await rootDB.$client`update app_access set restrictions=jsonb_set(restrictions,'{limits,until}','"2001-01-01T00:00:00Z"') where binding=${binding}`
    await tools(replacement.access_token, 401)
    assert.equal(
      (await alice('collaboration')).connections.find((x) => x.client === client_id).status,
      'Expired',
    )
    await alice('collaboration', { action: 'disconnect', client: client_id })
    await tools(replacement.access_token, 401)
    await tools(rotated.access_token, 401)
    console.log(
      'MCP discovery, CIMD fixture, dynamic registration, PKCE, consent, scoped tools, audience, rotation and revocation passed',
    )
    await oidcFixture(alice, origin)
    if (process.env.ACCOUNT_BROWSER === 'true') {
      const email = 'casey@example.com'
      const invite = await alice('collaboration', { action: 'invite', email, role: 'viewer' })
      await alice('collaboration/' + r.id, {
        ...grant,
        targets: ['everyone'],
        children: false,
        level: 'comment',
      })
      await (
        await import('./account-ui.mjs')
      ).checkAccounts(
        origin,
        owner,
        {
          endpoint: spec.authorization_endpoint,
          params: {
            ...params,
            scope: preset.scope,
            client_id: registered.client_id,
            state: crypto.randomUUID(),
          },
        },
        { ...invite, email },
        async (id, allow) => {
          if (allow) {
            await alice('collaboration', { action: 'member', user: id, role: 'editor' })
            await alice('collaboration/' + r.id, { ...grant, targets: ['user:' + id], children: false })
          } else {
            const info = await alice('collaboration/' + r.id)
            for (const g of info.grants.filter((g) => ['everyone', 'user:' + id].includes(g.target)))
              await alice('collaboration/' + r.id, { action: 'revoke', id: g.id })
          }
        },
        { prepareSharedNote, enableConversion, mail },
      )
    }
    await alice('collaboration', { action: 'member', user: b.id, role: null })
    await client('workspace', undefined, 401, bearer)
    assert.equal((await bob('collaboration')).tenant, b.tenant)
    assert.equal((await bob('workspace')).prefs.desktopMode, undefined)
    // The browser and HTTP fixtures share the same loopback sign-in quota.
    // The integration pass tests email reset; Chrome tests recovery codes.
    if (process.env.ACCOUNT_BROWSER !== 'true') await mail.check(origin, bob, editor)
  }
} finally {
  mail.close()
  server.close()
  await (await import('../apps/api/identity.ts')).closeIdentity()
  await rootDB.$client.end()
  await closeControl()
  await admin`drop database ${admin(temp)} with (force)`
  await admin.end()
}
