import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import { isolated } from './isolated.mjs'

const tmp = await mkdtemp(join(tmpdir(), 'lb-notes-'))
const key = join(tmp, 'key.pem'),
  cert = join(tmp, 'cert.pem')
const listener = createServer().listen(0, '127.0.0.1')
await once(listener, 'listening')
const port = listener.address().port
await new Promise((resolve) => listener.close(resolve))
try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-noenc',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
    ],
    { stdio: 'ignore' },
  )
  await isolated(
    async ({ origin }) => {
      const { startNotes } = await import('../apps/api/imap.ts')
      const stop = await startNotes()
      const clients = []
      try {
        const login = await fetch(origin + '/api/login', {
          method: 'POST',
          headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify({ password: 'initial-secret' }),
        })
        const cookie = login.headers.get('set-cookie').split(';')[0]
        async function api(path, data) {
          const response = await fetch(origin + '/api/v1/' + path, {
            method: data ? 'POST' : 'GET',
            headers: { origin, cookie, 'content-type': 'application/json' },
            body: JSON.stringify(data),
          })
          assert.equal(response.status, 200, path)
          return response.json()
        }
        async function connect(grant) {
          const client = new ImapFlow({
            host: '127.0.0.1',
            port,
            secure: true,
            tls: { ca: await readFile(cert), servername: 'localhost' },
            auth: { user: grant.id, pass: grant.password },
            logger: false,
            disableAutoIdle: true,
            socketTimeout: 5000,
          })
          clients.push(client)
          client.on('error', () => {})
          await client.connect()
          assert((await client.list()).some((x) => x.path === 'Notes'))
          await client.mailboxOpen('Notes')
          return client
        }
        const input = { protocol: 'notes', kind: 'notes', label: 'Tablet', folder: 'Mobile' }
        const grant = await api('sync', { ...input, write: true, trash: true })
        const dav = await fetch(origin + '/dav/', {
          method: 'PROPFIND',
          headers: {
            authorization: 'Basic ' + Buffer.from(grant.id + ':' + grant.password).toString('base64'),
          },
        })
        assert.equal(dav.status, 401)
        const c = await connect(grant)
        const id = crypto.randomUUID()
        const msg = (subject, version = '', uid = id) =>
          `Subject: ${subject}\r\nX-Uniform-Type-Identifier: com.apple.mail-note\r\nX-Universally-Unique-Identifier: ${uid}\r\n${version ? 'X-Lifebase-Version: ' + version + '\r\n' : ''}Content-Type: text/html; charset=utf-8\r\n\r\n<div>Hello &amp; world</div>`
        const sent = await c.append('Notes', msg('Mobile note'))
        assert(sent.uid)
        assert.equal((await c.append('Notes', msg('Mobile note'))).uid, sent.uid)
        await c.noop()
        const first = await c.fetchOne(
          String(sent.uid),
          { source: true, envelope: true, bodyStructure: true },
          { uid: true },
        )
        assert.match(first.source.toString(), /X-Lifebase-Version: 1/)
        assert.equal(first.envelope.subject, 'Mobile note')
        const edit = await c.append('Notes', msg('Edited', 1))
        assert(edit.uid > sent.uid)
        await assert.rejects(c.append('Notes', msg('Stale', 1)))
        const rows = (await api('workspace')).records.filter((r) => r.folderPath === 'Mobile')
        assert.equal(rows.length, 1)
        assert.equal(rows[0].title, 'Edited')
        assert.equal(rows[0].body, 'Hello & world')
        const projected = await connect(
          await api('sync', {
            label: 'Titles',
            protocol: 'notes',
            kind: 'notes',
            mappings: [
              {
                kind: 'notes',
                service: 'Notes',
                name: 'Titles',
                fields: {},
                filters: [{ field: 'title', op: 'is', value: 'Edited' }],
              },
            ],
          }),
        )
        assert.equal(projected.mailbox.exists, 1)
        assert.equal(projected.mailbox.uidNext, 2)
        await api('records', { kind: 'notes', title: 'Excluded' })
        await projected.noop()
        assert.equal((await projected.status('Notes', { uidNext: true })).uidNext, 2)
        const titleOnly = await projected.fetchOne('1', { source: true, envelope: true })
        assert.equal(titleOnly.envelope.subject, 'Edited')
        assert.doesNotMatch(
          Buffer.from(titleOnly.source.toString().split('\r\n\r\n')[1], 'base64').toString(),
          /Hello/,
        )
        await assert.rejects(projected.append('Notes', msg('Denied')))
        const reader = await connect(await api('sync', input))
        assert.equal(reader.mailbox.exists, 1)
        await assert.rejects(reader.append('Notes', msg('Forbidden', '', crypto.randomUUID())))
        const drop = await connect(await api('sync', { ...input, protocol: 'capture', write: true }))
        assert.equal(drop.mailbox.exists, 0)
        await c.noop()
        await c.messageDelete(String(edit.uid), { uid: true })
        await c.noop()
        assert.equal(c.mailbox.exists, 0)
        const reopened = await connect(grant)
        assert(reopened.mailbox.uidNext > edit.uid)
        assert((await api('records/' + rows[0].id)).trashed)
        await api('records/' + rows[0].id + '/restore', {})
        await reopened.noop()
        assert.equal(reopened.mailbox.exists, 1)
        const restored = await reopened.fetchOne('1', { uid: true })
        assert(restored.uid > edit.uid)
        await drop.append('Notes', msg('New capture', '', crypto.randomUUID()))
        await drop.noop()
        assert.equal(drop.mailbox.exists, 0)
        await api('sync/devices', { action: 'pause', id: grant.id, suspended: true })
        const disconnected = once(c, 'close', { signal: AbortSignal.timeout(5000) })
        await c.noop().catch(() => {})
        await disconnected
        assert(!c.usable)
        console.log(
          'TLS IMAP discovery, UID fetch, MIME text, deduplication, conflict, read-only, expunge, UID continuity after restore, capture and live suspension passed',
        )
      } finally {
        for (const client of clients) client.close()
        stop()
      }
    },
    { LIFEBASE_IMAP_PORT: String(port), LIFEBASE_IMAP_KEY: key, LIFEBASE_IMAP_CERT: cert },
  )
} finally {
  await rm(tmp, { recursive: true, force: true })
}
