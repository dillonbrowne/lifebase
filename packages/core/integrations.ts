import ICAL from 'ical.js'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { catalog } from '../module-sdk'
import { define, Problem, syncSource } from './service'
import { definitions } from '../db/repository'
import { importData } from './dav'
import { type Input, name, key } from '../contracts'
import { selectFeature, findFeature } from '../contracts/features'

export function calendarEntries(text: string): Input[] {
  const calendar = new ICAL.Component(ICAL.parse(text))
  return calendar.getAllSubcomponents('vevent').map((c) => {
    const e = new ICAL.Event(c)
    return {
      kind: 'meetings',
      title: e.summary || 'Calendar event',
      data: { date: e.startDate.toString().slice(0, 10) },
      tags: ['calendar', source('ics', e.uid || `${e.summary} ${e.startDate.toString()}`)],
      body: [e.startDate.toString(), e.location, e.description].filter(Boolean).join('\n\n'),
    }
  })
}
function source(kind: string, id: string) {
  return `${kind}:${createHash('sha256').update(id).digest('hex').slice(0, 24)}`
}
export function contactEntries(text: string): Input[] {
  return text
    .replace(/\r?\n[ \t]/g, '')
    .split(/BEGIN:VCARD/i)
    .slice(1)
    .flatMap((card) => {
      const field = (k: string) =>
        new RegExp(`^${k}(?:;[^:\\r\\n]*)?:(.+)$`, 'im').exec(card)?.[1]?.trim()
      const title = field('FN') ?? field('N')?.split(';').reverse().join(' ').trim()
      if (!title) return []
      const email = field('EMAIL'),
        phone = field('TEL')
      return [
        {
          kind: 'people',
          title,
          tags: ['contacts', source('vcf', field('UID') ?? email ?? title)],
          data: {
            ...(email && z.email().safeParse(email).success ? { email } : {}),
            ...(phone ? { phone } : {}),
          },
          body: field('NOTE') ?? '',
        },
      ]
    })
}
export const mail = z.object({
  kind: key.optional(),
  subject: name,
  from: name,
  text: z.string().max(1000000),
  messageId: name.optional(),
})
export function emailEntry(p: z.infer<typeof mail>): Input {
  const kind = p.kind ?? 'notes'
  const identity = p.messageId ?? p.from + p.subject + p.text
  return {
    kind,
    title: p.subject,
    body: `From: ${p.from}\n\n${p.text}`,
    tags: [
      'inbox',
      'email',
      source('mail', kind === 'notes' ? identity : JSON.stringify([kind, identity])),
    ],
  }
}
export async function sync(rows: Input[]) {
  if (
    rows.some((r) => r.kind === 'meetings') &&
    !(await definitions()).some((x) => x.slug === 'meetings')
  ) {
    const meeting = catalog.find((x) => x.slug === 'meetings')
    if (meeting) await define(meeting)
  }
  let count = 0
  for (const row of rows) {
    const tag = row.tags?.at(-1)
    if (!tag) continue
    count += await syncSource(tag, row)
  }
  return count
}
export async function importFeed(format: 'ics' | 'vcf', text: string, kind?: string) {
  const target = format === 'ics' ? 'calendar' : 'contacts'
  const objects = await definitions()
  const d = selectFeature(objects, target, kind)
  if (d) return importData(d, text)
  if (
    kind ||
    objects.some(
      (o) =>
        findFeature(o, target) || (o.recipe && o.slug === (format === 'ics' ? 'meetings' : 'people')),
    )
  )
    throw new Problem('Choose an enabled import destination', 409)
  return sync(format === 'ics' ? calendarEntries(text) : contactEntries(text))
}
async function captureTarget(kind?: string) {
  const d = selectFeature(await definitions(), 'capture', kind)
  if (!d) throw new Problem('Choose an enabled capture destination', 409)
  return d.slug
}
export async function importEmail(p: z.infer<typeof mail>) {
  return sync([emailEntry({ ...p, kind: await captureTarget(p.kind) })])
}
export async function notion(id: string, destination?: string) {
  const kind = await captureTarget(destination)
  const key = process.env['LIFEBASE_NOTION_TOKEN']
  if (!key) throw new Problem('Configure LIFEBASE_NOTION_TOKEN on the server')
  const headers = { Authorization: `Bearer ${key}`, 'Notion-Version': '2026-12-01' }
  const url = `https://api.notion.com/v1/pages/${id}`
  const [meta, body] = await Promise.all(
    [url, url + '/markdown'].map((path) => fetch(path, { headers, signal: AbortSignal.timeout(30000) })),
  )
  if (!meta?.ok || !body?.ok)
    throw new Problem('Could not retrieve this Notion page. Check its ID and integration access.')
  const props = z
    .object({
      properties: z.record(
        z.string(),
        z.object({ title: z.array(z.object({ plain_text: z.string() })).optional() }),
      ),
    })
    .parse(await meta.json()).properties
  const title =
    Object.values(props)
      .find((p) => p.title)
      ?.title?.map((x) => x.plain_text)
      .join('') || 'Notion page'
  const result = z
    .object({ markdown: z.string(), truncated: z.boolean().optional() })
    .parse(await body.json())
  if (result.truncated)
    throw new Problem('Page too large for a single Notion request. Use a Markdown export instead.')
  return sync([
    {
      title,
      kind,
      body: result.markdown,
      tags: ['notion', source('notion', kind === 'notes' ? id : `${kind}:${id}`)],
    },
  ])
}
