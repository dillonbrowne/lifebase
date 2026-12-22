import { createServer, type TLSSocket } from 'node:tls'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { parser, type ParsedAttribute } from 'imap-handler'
import { z } from 'zod'
import { connected, loginThrottle } from './sync'
import { appendNote, mailbox, noteWire, type Message } from '../../packages/core/mailbox'
import { Problem, save } from '../../packages/core/service'

const cap = 'IMAP4rev1 AUTH=PLAIN UIDPLUS'
const throttle = loginThrottle('imap')
const value = (node?: ParsedAttribute) => (!node || Array.isArray(node) ? '' : node.value)
const list = (node?: ParsedAttribute) => (Array.isArray(node) ? node : node ? [node] : [])
const limit = 4 * 1024 * 1024
function matches(set: string, max: number) {
  if (
    !/^(\*|[1-9]\d{0,9})(:(\*|[1-9]\d{0,9}))?(,(\*|[1-9]\d{0,9})(:(\*|[1-9]\d{0,9}))?)*$/.test(set) ||
    set.length > 1024
  )
    throw Error()
  const ranges = set.split(',').map((x) => x.split(':').map((n) => (n === '*' ? max : Number(n))))
  return (n: number) => ranges.some((r) => Math.min(...r) <= n && Math.max(...r) >= n)
}
function fetchParts(message: Message, attrs: ParsedAttribute[], flags: string) {
  const { headers, subject, mid, date, body, raw } = noteWire(message)
  const fields = [`UID ${message.uid}`]
  const address = '((NIL NIL "notes" "lifebase.invalid"))'
  for (const attr of attrs) {
    if (!attr || Array.isArray(attr)) throw Error()
    const k = attr.value.toUpperCase()
    if (k === 'UID') continue
    if (k === 'FLAGS') fields.push(flags)
    else if (k === 'RFC822.SIZE') fields.push(`${k} ${raw.length}`)
    else if (k === 'ENVELOPE')
      fields.push(
        `ENVELOPE ("${date}" "${subject}" ${address} ${address} ${address} NIL NIL NIL NIL "${mid}")`,
      )
    else if (k === 'INTERNALDATE')
      fields.push(`INTERNALDATE "${date.slice(5, 16).replaceAll(' ', '-')} ${date.slice(17, 25)} +0000"`)
    else if ((k === 'BODY' && !attr.section) || k === 'BODYSTRUCTURE')
      fields.push(
        `${k} ("TEXT" "HTML" ("CHARSET" "UTF-8") NIL NIL "BASE64" ${body.length} ${body.split('\r\n').length - 1})`,
      )
    else if (['BODY', 'BODY.PEEK', 'RFC822', 'RFC822.HEADER', 'RFC822.TEXT'].includes(k)) {
      const section = value(attr.section?.[0]).toUpperCase()
      let part = raw,
        label = section
      if (section === 'HEADER.FIELDS' || section === 'HEADER.FIELDS.NOT') {
        const keys = list(attr.section?.[1]).map((x) => value(x).toUpperCase())
        if (!keys.every((key) => /^[A-Z0-9-]+$/.test(key))) throw Error()
        label += ` (${keys.join(' ')})`
        part =
          headers
            .filter(
              (line) =>
                keys.includes(line.slice(0, line.indexOf(':')).toUpperCase()) !==
                section.endsWith('.NOT'),
            )
            .join('\r\n') + '\r\n\r\n'
      } else if (section === 'HEADER' || k === 'RFC822.HEADER') part = headers.join('\r\n') + '\r\n\r\n'
      else if (section === 'TEXT' || section === '1' || k === 'RFC822.TEXT') part = body
      else if (section) throw Error()
      const [offset = 0, size = part.length] = attr.partial ?? []
      part = part.slice(offset, offset + size)
      fields.push(
        `${k.startsWith('BODY') ? `BODY[${label}]` : k}${attr.partial ? `<${offset}>` : ''} {${part.length}}\r\n${part}`,
      )
    } else throw Error()
  }
  return fields.join(' ')
}

// One fixed Notes mailbox per credential. Only successful, committed work
// may write bytes to the client; authorization is repeated for every command.
async function session(socket: TLSSocket) {
  const peer = socket.remoteAddress ?? 'local'
  let user = '',
    token = '',
    selected = '',
    authTag = '',
    readOnly = false
  let selectedIds: number[] = []
  const removed = new Set<number>()
  const write = async (line: string) => {
    if (!socket.write(line + '\r\n', 'latin1')) await once(socket, 'drain')
  }
  await write(`* OK [CAPABILITY ${cap}] Lifebase Notes`)
  async function command(line: string) {
    const {
      tag,
      command,
      attributes: a = [],
    } = authTag ? { tag: authTag, command: 'PLAIN' } : parser(line)
    const cmd = command.toUpperCase()
    const verb = cmd.replace(/^UID /, '')
    const uid = cmd.startsWith('UID ')
    authTag = ''
    if (cmd === 'LOGOUT') {
      await write('* BYE')
      socket.end(`${tag} OK Logout\r\n`)
      return
    }
    if (cmd === 'CAPABILITY') await write('* CAPABILITY ' + cap)
    else if (!user) {
      if (await throttle.blocked(peer)) {
        socket.end('* BYE Too many login attempts\r\n')
        return
      }
      if (cmd === 'AUTHENTICATE PLAIN') {
        authTag = tag
        return write('+ ')
      }
      const [, id, secret] =
        cmd === 'PLAIN'
          ? Buffer.from(line, 'base64').toString().split('\0')
          : cmd === 'LOGIN'
            ? ['', value(a[0]), value(a[1])]
            : []
      try {
        if (!id || !secret) throw Error()
        await connected(secret, id, 'LOGIN', async () => true, 'imap')
        user = id
        token = secret
      } catch {
        await throttle.reject(peer)
        socket.end(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n`)
        return
      }
    } else {
      try {
        const result = await connected(
          token,
          user,
          verb,
          async (definition, grant) => {
            const box = value(a[0]).toUpperCase()
            const out: string[] = []
            if (['LIST', 'LSUB'].includes(cmd)) {
              const pattern = value(a[1]).toUpperCase()
              for (const name of ['INBOX', 'Notes'])
                if (['*', '%', name.toUpperCase()].includes(pattern))
                  out.push(`* ${cmd} (\\HasNoChildren) "/" "${name}"`)
              if (!pattern) out.push(`* ${cmd} (\\Noselect) "/" ""`)
              return out
            }
            if (cmd === 'SUBSCRIBE' && box === 'NOTES') return out
            const { messages, next } = await mailbox(grant, definition.projection)
            const validity = Number.parseInt(user.slice(0, 7), 16) + 1
            if (['SELECT', 'EXAMINE', 'STATUS'].includes(cmd)) {
              if (!['NOTES', 'INBOX'].includes(box)) throw Error()
              const visible = box === 'NOTES' ? messages : []
              if (cmd === 'STATUS')
                return [
                  `* STATUS "${box}" (MESSAGES ${visible.length} RECENT 0 UIDNEXT ${box === 'NOTES' ? next : 1} UIDVALIDITY ${validity} UNSEEN 0)`,
                ]
              selected = box
              selectedIds = visible.map((m) => m.uid)
              readOnly = cmd === 'EXAMINE' || !grant.write || box !== 'NOTES'
              removed.clear()
              return [
                '* FLAGS (\\Seen \\Deleted)',
                `* ${visible.length} EXISTS`,
                '* 0 RECENT',
                `* OK [UIDVALIDITY ${validity}] Stable`,
                `* OK [UIDNEXT ${box === 'NOTES' ? next : 1}] Next`,
              ]
            }
            if (cmd === 'APPEND' && box === 'NOTES') {
              const literal = a.at(-1)
              if (!literal || Array.isArray(literal) || literal.type !== 'LITERAL') throw Error()
              const added = await appendNote(grant, messages, Buffer.from(literal.value, 'latin1'))
              if (selected === 'NOTES' && grant.protocol !== 'capture' && added >= next) {
                selectedIds.push(added)
                out.push(`* ${selectedIds.length} EXISTS`)
              }
              return [...out, `${tag} OK [APPENDUID ${validity} ${added}] Saved`]
            }
            if (!selected && cmd === 'NOOP') return out
            if (!selected) throw Error()
            const current = selected === 'NOTES' ? messages : []
            const byId = new Map(current.map((m) => [m.uid, m]))
            if (cmd === 'NOOP' || cmd === 'CHECK') {
              for (const [i, id] of [...selectedIds.entries()].reverse())
                if (!byId.has(id)) out.push(`* ${i + 1} EXPUNGE`)
              selectedIds = current.map((m) => m.uid)
              out.push(`* ${selectedIds.length} EXISTS`)
              return out
            }
            if (verb === 'EXPUNGE' || cmd === 'CLOSE') {
              const includes = uid ? matches(value(a[0]), selectedIds.at(-1) ?? 0) : () => true
              for (const [i, id] of [...selectedIds.entries()].reverse()) {
                if (!removed.has(id) || !includes(id)) continue
                const item = byId.get(id)
                if (item) {
                  if (readOnly || !grant.write || !grant.trash || item.entry.doc) throw Error()
                  await save({ trashed: true, version: item.entry.version }, 'Notes', item.entry.id)
                }
                if (cmd !== 'CLOSE') out.push(`* ${i + 1} EXPUNGE`)
              }
              selectedIds = selectedIds.filter((id) => !removed.has(id) || !includes(id))
              if (cmd === 'CLOSE') selected = ''
              return out
            }
            if (!['FETCH', 'STORE', 'SEARCH'].includes(verb)) throw Error()
            const search = verb === 'SEARCH'
            const criteria = a.map((x) => value(x).toUpperCase())
            if (search && !['ALL', 'DELETED', 'UNDELETED', 'UID'].includes(criteria[0] ?? ''))
              throw Error()
            const includes =
              search && criteria[0] !== 'UID'
                ? () => true
                : matches(
                    value(a[search ? 1 : 0]),
                    uid || search ? (selectedIds.at(-1) ?? 0) : selectedIds.length,
                  )
            const found: number[] = []
            let size = 0
            for (const [i, id] of selectedIds.entries()) {
              if (!includes(uid || search ? id : i + 1)) continue
              const item = byId.get(id)
              if (!item) continue
              if (search) {
                if (
                  criteria[0] === 'DELETED'
                    ? !removed.has(id)
                    : criteria[0] === 'UNDELETED' && removed.has(id)
                )
                  continue
                found.push(uid ? id : i + 1)
                continue
              }
              if (verb === 'STORE') {
                if (!grant.write || readOnly) throw Error()
                const mode = value(a[1]).toUpperCase()
                if (!/^[+-]?FLAGS(\.SILENT)?$/.test(mode)) throw Error()
                if (list(a[2]).some((x) => value(x).toUpperCase() === '\\DELETED')) {
                  if (mode.startsWith('-')) removed.delete(id)
                  else removed.add(id)
                } else if (mode.startsWith('F')) removed.delete(id)
                if (mode.endsWith('.SILENT')) continue
              }
              const flags = `FLAGS (\\Seen${removed.has(id) ? ' \\Deleted' : ''})`
              const data = verb === 'STORE' ? `UID ${id} ${flags}` : fetchParts(item, list(a[1]), flags)
              size += data.length
              if (size > 24 * 1024 * 1024) throw Error()
              out.push(`* ${i + 1} FETCH (${data})`)
            }
            if (search) out.push(('* SEARCH ' + found.join(' ')).trim())
            return out
          },
          'imap',
        )
        for (const row of result) await write(row)
        if (result.at(-1)?.startsWith(tag + ' OK ')) return
      } catch (error) {
        if (error instanceof Problem && [401, 403].includes(error.status)) {
          socket.end('* BYE Access unavailable\r\n')
          return
        }
        return write(`${tag} NO Operation unsupported or conflicting`)
      }
    }
    await write(
      `${tag} OK ${['SELECT', 'EXAMINE'].includes(cmd) ? (readOnly ? '[READ-ONLY] ' : '[READ-WRITE] ') : ''}Completed`,
    )
  }
  let buffer = '',
    literal = 0
  socket.setTimeout(120000, () => socket.destroy())
  for await (const chunk of socket) {
    buffer += z.instanceof(Buffer).parse(chunk).toString('latin1')
    if (buffer.length > limit + 65536) throw Error()
    for (;;) {
      const end = buffer.indexOf('\r\n', literal)
      if (end < 0) {
        if (!literal && buffer.length > 16384) throw Error()
        break
      }
      const line = buffer.slice(0, end)
      const length = !literal && line.match(/ \{(\d+)\}$/)?.[1]
      if (length) {
        if (!user || !/^\S+ APPEND /i.test(line) || Number(length) > limit) throw Error()
        literal = end + 2 + Number(length)
        await write('+ Ready')
        continue
      }
      if (literal && end !== literal) throw Error()
      literal = 0
      buffer = buffer.slice(end + 2)
      await command(line)
      if (socket.writableEnded) return
    }
  }
}

export async function startNotes() {
  const env = process.env
  if (!env['LIFEBASE_IMAP_PORT']) return () => {}
  const port = z.coerce.number().int().positive().max(65535).parse(env['LIFEBASE_IMAP_PORT'])
  const sockets = new Set<TLSSocket>()
  const server = createServer(
    {
      minVersion: 'TLSv1.2',
      key: await readFile(z.string().parse(env['LIFEBASE_IMAP_KEY'])),
      cert: await readFile(z.string().parse(env['LIFEBASE_IMAP_CERT'])),
    },
    (socket) => {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
      socket.on('error', () => socket.destroy())
      void session(socket).catch(() => socket.destroy())
    },
  )
  server.maxConnections = 64
  server.listen(port, env['LIFEBASE_IMAP_HOST'] ?? '127.0.0.1')
  await once(server, 'listening')
  return () => {
    server.close()
    for (const s of sockets) s.destroy()
  }
}
