import { simpleParser } from 'mailparser'
import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { name, type Entry } from '../contracts'
import type { connectionInfo } from '../contracts/sync'
import { Problem, save } from './service'
import { createHash } from 'node:crypto'
import { eligible, favorite, members, projectEntry, type Projection } from './sync/projection'

type Grant = z.infer<typeof connectionInfo>
export type Message = { entry: Entry; uid: number; external: string }
export async function mailbox(g: Grant, projection?: Projection) {
  // Each record revision is an immutable IMAP message. Never reuse the UID
  // of an old revision when an editor replaces a note via APPEND + EXPUNGE.
  await db.execute(sql`insert into sync_mailboxes(connection) values(${g.id}) on conflict do nothing`)
  await db.execute(sql`select next_uid from sync_mailboxes where connection=${g.id} for update`)
  if (g.protocol === 'capture') return { messages: [], next: await nextUid(g) }
  // A filtered mailbox must not allocate UIDs for hidden records. Otherwise
  // UIDNEXT discloses excluded changes and later arrivals can have stale UIDs.
  const selected =
    projection && (projection.mapping.filters.length || projection.mapping.fields?.title)
      ? (await members(projection)).versions
      : undefined
  const visible = sql`r.kind=${g.kind} and r.value->>'trashed'='false'
    and (${g.folder}::text is null or coalesce(r.value->>'folderPath','')=${g.folder})
    ${selected ? sql`and r.id=any(${'{' + [...selected.keys()].join(',') + '}'}::uuid[])` : sql``}`
  await db.execute(sql`with added as (insert into sync_messages(connection,uid,record,version,external)
    select ${g.id},b.next_uid-1+row_number() over(order by r.id),r.id,(r.value->>'version')::int,coalesce((select external from sync_messages where
    connection=${g.id} and record=r.id order by uid desc limit 1),r.id) from records r
    cross join sync_mailboxes b where b.connection=${g.id} and ${visible} and not exists(select from sync_messages m where m.connection=${g.id} and m.record=r.id and m.version=(r.value->>'version')::int)
    returning uid)
    update sync_mailboxes set next_uid=(select max(uid)+1 from added) where connection=${g.id} and exists(select from added)`)
  const messages = [
    ...(await db.execute<Message>(sql`select ${projection ? sql`r.value || jsonb_build_object('favorite',${favorite})` : sql`r.value`} as entry,m.uid,m.external from records r join sync_messages m
    on r.id=m.record and (r.value->>'version')::int=m.version where m.connection=${g.id} and ${visible} order by m.uid`)),
  ]
  return {
    messages: projection
      ? messages
          .filter((m) => eligible(projection, m.entry))
          .map((m) => ({ ...m, entry: projectEntry(projection, m.entry) }))
      : messages,
    next: await nextUid(g),
  }
}
async function nextUid(g: Grant) {
  const [row] = await db.execute(sql`select next_uid from sync_mailboxes where connection=${g.id}`)
  return z.int().positive().parse(row?.['next_uid'])
}

const base64 = (value: string) => Buffer.from(value).toString('base64')
export function noteWire({ entry, external }: Message) {
  const subject = `=?UTF-8?B?${base64(entry.title)}?=`
  const date = new Date(entry.updated).toUTCString()
  const mid = `<${entry.id}.${entry.version}@lifebase.invalid>`
  const headers = [
    `Subject: ${subject}`,
    `Date: ${date}`,
    `Message-ID: ${mid}`,
    'From: Lifebase <notes@lifebase.invalid>',
    'X-Uniform-Type-Identifier: com.apple.mail-note',
    `X-Universally-Unique-Identifier: ${external}`,
    `X-Lifebase-Version: ${entry.version}`,
    `X-Mail-Created-Date: ${new Date(entry.created).toUTCString()}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ]
  const html = entry.body
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\r?\n/g, '<br>')
  const body =
    base64(`<div>${html}</div>`)
      .match(/.{1,76}/g)
      ?.join('\r\n') + '\r\n'
  return { subject, date, mid, headers, body, raw: headers.join('\r\n') + '\r\n\r\n' + body }
}

export async function appendNote(g: Grant, messages: Message[], bytes: Buffer) {
  if (!g.write) throw new Problem('Read only', 403)
  const source = createHash('sha256').update(bytes).digest('hex')
  const [known] = await db.execute<{ uid: number }>(
    sql`select uid from sync_messages where connection=${g.id} and source=${source}`,
  )
  if (known) return known.uid
  const mail = await simpleParser(bytes, {
    skipImageLinks: true,
    skipTextToHtml: true,
    maxHtmlLengthToParse: 2_000_000,
  })
  const header = (key: string) => z.string().optional().parse(mail.headers.get(key))
  if (
    mail.attachments.length ||
    header('x-uniform-type-identifier') !== 'com.apple.mail-note' ||
    mail.text === undefined
  )
    throw new Problem('Only text notes are supported', 409)
  const external = z
    .uuid()
    .parse(header('x-universally-unique-identifier') ?? crypto.randomUUID())
    .toLowerCase()
  const prior = messages.find((x) => x.external === external)?.entry
  const version = header('x-lifebase-version')
  if (prior ? prior.doc || version !== String(prior.version) : version !== undefined)
    throw new Problem('Conflicting or rich note', 409)
  if (
    !prior &&
    (
      await db.execute(
        sql`select 1 from sync_messages where connection=${g.id} and external=${external} limit 1`,
      )
    ).length
  )
    throw new Problem('Note already exists', 409)
  const entry = await save(
    {
      title: name.parse(mail.subject || 'Note'),
      body: mail.text,
      ...(prior
        ? { version: prior.version }
        : { kind: g.kind, ...(g.folder ? { folderPath: g.folder } : {}) }),
    },
    'Notes',
    prior?.id,
  )
  const [created] = await db.execute<{
    uid: number
  }>(sql`with assigned as (update sync_mailboxes set next_uid=next_uid+1 where connection=${g.id} returning next_uid-1 as uid)
    insert into sync_messages(connection,uid,record,version,external,source)
    select ${g.id},uid,${entry.id},${entry.version},${external},${source} from assigned returning uid`)
  if (!created) throw new Problem('Note unavailable')
  return created.uid
}
