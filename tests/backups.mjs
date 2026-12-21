// Run against a disposable instance configured with its own config, storage
// and snapshot folders, and a throwaway S3 bucket. Never reuse a live prefix.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { chromium } from 'playwright'
import { AxeBuilder } from '@axe-core/playwright'
import postgres from 'postgres'

const {
  LIFEBASE_TEST_URL: url,
  TEST_DATABASE_URL: database,
  TEST_S3_ENDPOINT: endpoint,
  TEST_S3_BUCKET: bucket,
  TEST_S3_ACCESS: accessKey,
  TEST_S3_SECRET: secret,
} = process.env
if (
  !url ||
  !database ||
  !new URL(database).pathname.endsWith('_backup') ||
  !endpoint ||
  !bucket ||
  !accessKey ||
  !secret
)
  throw Error('Set isolated backup test variables')
const sql = postgres(database, { max: 1 })
const client = new S3Client({
  endpoint,
  region: 'us-east-1',
  credentials: { accessKeyId: accessKey, secretAccessKey: secret },
  forcePathStyle: true,
})
const key = randomBytes(32).toString('hex')
const prefix = 'test-' + randomUUID() + '/'
const api = async (path, data, status = 200, token) => {
  const form = data instanceof FormData
  const res = await fetch(url + '/api/v1/' + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      origin: url,
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(!form && data ? { 'content-type': 'application/json' } : {}),
    },
    body: form ? data : JSON.stringify(data),
  })
  const text = await res.text()
  assert(text, `${path} ${data?.action ?? 'GET'} returned no body (${res.status})`)
  const result = JSON.parse(text)
  assert.equal(
    res.status,
    status,
    `${path} ${res.status}: ${result.error?.message ?? 'Unexpected response'}`,
  )
  return result
}
const browser = await chromium.launch({ channel: 'chrome' })
let restored
try {
  const context = await browser.newContext({ baseURL: url, viewport: { width: 1360, height: 900 } })
  const page = await context.newPage()
  page.on('pageerror', (error) => console.error(error.message))
  page.on('response', (r) => {
    if (r.url().endsWith('/backups')) console.log(r.request().method(), 'backups', r.status())
  })
  page.setDefaultTimeout(60000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await page.locator('aside').getByRole('button', { name: 'Settings', exact: true }).click()
  await button('Backups').click()
  await page.getByText('Storage, schedule & retention').click()
  await page.getByLabel('Backup destination', { exact: true }).click()
  await page.getByRole('option', { name: 'Local + encrypted S3' }).click()
  for (const [name, v] of Object.entries({
    'S3 endpoint': endpoint,
    Bucket: bucket,
    Region: 'us-east-1',
    'Folder prefix': prefix,
    'Access key ID': accessKey,
    'Secret access key': secret,
    'Recovery key': key,
    'Schedule (cron, server time)': '13 4 * * *',
    Newest: '2',
  }))
    await page.getByLabel(name, { exact: true }).fill(v)
  await button('Test storage').click()
  await page.getByText('Storage connection verified').waitFor()
  await button('Save backup settings').click()
  await page.getByText('Backup settings saved').waitFor()
  const status = await api('backups')
  assert.equal(status.settings.prefix, prefix)
  assert.equal(status.encrypted, true)
  assert(!JSON.stringify(status).includes(secret) && !JSON.stringify(status).includes(key))
  assert.equal((await sql`select cron from pgboss.schedule where name='backup'`)[0].cron, '13 4 * * *')
  const { secret: token } = await api('keys', { scope: 'schema', label: 'Backup access test' })
  await api('backups', undefined, 403, token)
  await api('system-health', undefined, 403, token)
  await api('backups', { action: 'create' }, 403, token)
  console.log('Browser configuration, live schedule, masked credentials, schema-key denial passed')
  const blob = randomBytes(9 * 1024 * 1024)
  const checksum = createHash('sha256').update(blob).digest('hex')
  const data = new FormData()
  data.set('file', new File([blob], 'fixture.bin'))
  const file = await api('files', data)
  const note = await api('records', {
    kind: 'notes',
    title: 'Recovery drill ' + randomUUID(),
    body: `[attachment](/api/v1/files/${file.id})`,
  })
  assert.equal((await sql`select count(*)::int n from records where id=${note.id}`)[0].n, 1)
  const recovery = randomUUID()
  await sql`insert into account_recovery values(${recovery},'fixture',now()+interval '1 day')`
  await sql`insert into sync_devices(tenant,principal,label) select tenant,principal,'fixture' from members where principal='local' limit 1`
  await sql`insert into push_targets(tenant,principal,endpoint,keys,include_native)
    select tenant,principal,'https://web.push.apple.com/fixture','{}',false from members where principal='local' limit 1`
  await sql`insert into sync_connections(tenant,principal,label,protocol,kind,write,digest,restrictions)
    select tenant,principal,'fixture','carddav','people',false,${recovery},'{}' from members where principal='local' limit 1`
  assert.equal(
    (await sql`select count(*)::int n from sync_connections where digest=${recovery}`)[0].n,
    1,
  )
  await page.getByText('Storage, schedule & retention').click()
  await button('Back up now').click()
  await page.getByText(/^Created lifebase-/).waitFor()
  const { local, remote } = await api('backups')
  const name = remote[0]
  const partial = `${prefix}lifebase-2099-01-01T00-00-00-000Z/workspace.dump`
  await client.send(
    new PutObjectCommand({ Bucket: bucket, Key: partial, Body: Buffer.from('interrupted') }),
  )
  assert.deepEqual((await api('backups')).remote, remote)
  assert.equal(local[0].name, name)
  const object = (file) => ({ Bucket: bucket, Key: `${prefix}${name}/${file}` })
  const bytes = async (file) =>
    Buffer.from(
      await (await client.send(new GetObjectCommand(object(file)))).Body.transformToByteArray(),
    )
  assert(!(await bytes('workspace.dump')).subarray(0, 5).equals(Buffer.from('PGDMP')))
  const encrypted = await bytes(checksum)
  assert.equal(encrypted.length, blob.length + 28)
  assert(!encrypted.includes(blob.subarray(0, 64)))
  await api('backups', { action: 'verify', name, source: 'local' })
  await button('S3').click()
  await button('Verify restore').first().click()
  await page.getByText(/^Restore drill passed/).waitFor()
  const health = await api('system-health')
  for (const field of ['s3', 'local', 's3Drill', 'localDrill', 'bytes', 'lastSuccess'])
    assert(health.backup[field] > 0, field)
  assert.equal(health.backup.scheduled, true)
  assert(!JSON.stringify(health).includes(secret) && !JSON.stringify(health).includes(key))
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  assert.deepEqual(
    violations.map((x) => x.id),
    [],
  )
  await page.screenshot({ path: 'test-results/backup-s3-verified.png' })
  console.log('Local and encrypted S3 restore drills, multipart file and accessibility passed')
  const damaged = Buffer.from(encrypted)
  damaged[100] ^= 1
  await client.send(new PutObjectCommand({ ...object(checksum), Body: damaged }))
  await api('backups', { action: 'verify', name, source: 's3' }, 503)
  assert.equal((await api('system-health')).backup.s3Drill, health.backup.s3Drill)
  assert((await api('system-health')).backup.s3DrillFailure > health.backup.s3Drill)
  await client.send(new PutObjectCommand({ ...object(checksum), Body: encrypted }))
  const { database: copy, recoveryPoint } = await api('backups', {
    action: 'restore',
    name,
    source: 's3',
  })
  assert.match(copy, /^lifebase_recovery_[0-9a-f]{32}$/)
  restored = copy
  const destination = new URL(database)
  destination.pathname = '/' + copy
  const restoredSql = postgres(destination.href, { max: 1 })
  try {
    const [proof] =
      await restoredSql`select (select value->>'title' from records where id=${note.id}) as title,
      (select count(*)::int from sessions) as sessions,(select count(*)::int from api_keys where not suspended) as active,
      (select count(*)::int from outbox) as queue, (select checksum from attachments where id=${file.id}) as checksum`
    assert.deepEqual({ ...proof }, { title: note.title, sessions: 0, active: 0, queue: 0, checksum })
    assert.equal((await restoredSql`select count(*)::int n from account_recovery`)[0].n, 0)
    assert.equal((await restoredSql`select count(*)::int n from sync_connections`)[0].n, 0)
    assert.equal((await restoredSql`select count(*)::int n from sync_devices`)[0].n, 0)
    assert.equal((await restoredSql`select count(*)::int n from push_targets`)[0].n, 0)
  } finally {
    await restoredSql.end()
  }
  assert((await api('backups')).remote.includes(recoveryPoint))
  await api('backups', { action: 'create' })
  const pruned = await api('backups')
  assert.equal(pruned.remote.length, 2)
  assert(!pruned.remote.includes(name))
  assert.equal(pruned.local.length, 2)
  console.log(
    'Tampering rejected, restored database isolated, credentials suspended, pre-restore snapshot retained, retention passed',
  )
  assert(pruned.selection, 'Backup rehearsal requires the recovery supervisor')
  {
    const original = new URL(database).pathname.slice(1)
    assert.equal(pruned.selection.active, original)
    assert.equal(pruned.selection.candidate, copy)
    const marker = await api('records', { kind: 'notes', title: 'Written after restoration' })
    await api('backups', { action: 'activate', database: 'postgres' }, 409)
    const switchTo = async (action, target, expected = target) => {
      const [before] =
        await sql`select max(backend_start) as started from pg_stat_activity where datname=current_database()`
      await api('backups', { action, database: target })
      await assert.doesNotReject(async () => {
        const until = Date.now() + 60000
        while (Date.now() < until) {
          const response = await fetch(url + '/ready').catch(() => null)
          if (response?.ok && (await api('backups').catch(() => null))?.selection.active === expected) {
            if (expected === target) return
            const [after] =
              await sql`select min(backend_start) as started from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()`
            if (after.started > before.started) return
          }
          await new Promise((resolve) => setTimeout(resolve, 300))
        }
        throw Error('Server did not resume on ' + target)
      })
    }
    // Pass preflight but reject a future schema at startup. The supervisor
    // must reopen the original database before the staged copy is retried.
    const future = postgres(destination.href, { max: 1 })
    try {
      await future`insert into schema_migrations(version) values(9999)`
      await switchTo('activate', copy, original)
      assert.equal((await api('system-health')).backup.lastSwitch.event, 'fallback')
      assert.equal((await api('records/' + marker.id)).title, marker.title)
      await future`delete from schema_migrations where version=9999`
    } finally {
      await future.end()
    }
    console.log('Failed trial returned to the original database')
    await switchTo('activate', copy)
    assert.equal((await api('system-health')).backup.lastSwitch.event, 'activated')
    assert.equal((await api('backups')).selection.previous, original)
    assert(!(await api('workspace')).records.some((r) => r.id === marker.id))
    assert.equal((await api('records/' + note.id)).title, note.title)
    await switchTo('rollback', original)
    assert.equal((await api('system-health')).backup.lastSwitch.event, 'rollback')
    assert.equal((await api('system-health')).backup.s3Drill, health.backup.s3Drill)
    assert.equal((await api('records/' + marker.id)).title, marker.title)
    console.log('Interrupted publication ignored, owner-only activation and live rollback passed')
  }
} finally {
  if (
    restored &&
    (await api('backups').catch(() => null))?.selection?.active === new URL(database).pathname.slice(1)
  )
    await sql`drop database ${sql(restored)}`
  await sql.end()
  await browser.close()
  client.destroy()
}
