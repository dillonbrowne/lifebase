import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate'
import { parse, stringify } from 'yaml'
import Papa from 'papaparse'
import { z } from 'zod'
import { state, restore, Problem, metadata as workspaceMetadata } from '../core/service'
import { attachmentBytes, metadataFiles, store, checksum, type Attachment } from '../storage'
import { record, scalar, slug, workspace, type Workspace, type Entry } from '../contracts'
import { object, property } from '../module-sdk'
import { selectFeature, findFeature } from '../contracts/features'

const active = (w: Workspace) => w.records.filter((x) => !x.trashed)
const safe = (s: string) =>
  s
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 160) || 'Untitled'
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const manifest = '.lifebase/workspace.json'
export async function exportArchive() {
  const w = await state()
  const zip: Record<string, Uint8Array> = {}
  const files = await metadataFiles()
  const attachment = (f: (typeof files)[number]) => `Attachments/${f.id}-${safe(f.name)}`
  for (const f of files) {
    zip[attachment(f)] = await attachmentBytes(f.id)
  }
  zip['.lifebase/files.json'] = strToU8(
    JSON.stringify(files.map((x) => ({ ...x, path: attachment(x) }))),
  )
  zip[manifest] = strToU8(JSON.stringify(w, null, 2))
  for (const d of w.objects) {
    const rows = active(w).filter((r) => r.kind === d.slug)
    const folder = safe(d.label)
    if (rows.length)
      zip[`${folder}/records.csv`] = strToU8(
        Papa.unparse(
          rows.map((r) => ({
            title: r.title,
            ...Object.fromEntries(d.fields.map((f) => [f.label, r.data[f.key]])),
            tags: r.tags.join(', '),
          })),
          { escapeFormulae: true },
        ),
      )
    for (const r of rows) {
      let body = r.body
      for (const f of files)
        body = body.replaceAll(`/api/v1/files/${f.id}`, `../${encodeURI(attachment(f))}`)
      const path = `${folder}/${safe(r.title)}`
      const markdown = `---\n${stringify({ id: r.id, type: r.kind, title: r.title, tags: r.tags, data: r.data, links: r.links, parent: r.parent, folderPath: r.folderPath })}---\n\n${body}`
      zip[zip[path + '.md'] ? `${path}-${r.id}.md` : path + '.md'] = strToU8(markdown)
    }
  }
  zip['index.html'] = strToU8(
    `<!doctype html><meta charset="utf-8"><title>Lifebase</title>${active(w)
      .map((r) => `<h1>${escape(r.title)}</h1><pre>${escape(r.body)}</pre>`)
      .join('')}`,
  )
  return zipSync(zip)
}
const clean = (n: string) =>
  n
    .split('/')
    .pop()
    ?.replace(/\.[^.]+$/, '')
    .replace(/ [a-f0-9]{32}$/i, '') ?? n
export async function readArchive(files: File[]) {
  const staged: Attachment[] = []
  const w = { ...(await workspaceMetadata()), records: [] }
  function stage(file: Attachment) {
    if (file.bytes.length > 20 * 1024 * 1024) throw new Problem('Attachment exceeds 20 MiB')
    staged.push(file)
    return '/api/v1/files/' + file.id
  }
  let expanded = 0,
    entries = 0
  const zip: Record<string, Uint8Array> = Object.create(null)
  for (const file of files) {
    const b = new Uint8Array(await file.arrayBuffer())
    if (/\.zip$/i.test(file.name))
      Object.assign(
        zip,
        unzipSync(b, {
          filter: (f) => {
            expanded += f.originalSize
            if (++entries > 10000 || expanded > 128 * 1024 * 1024)
              throw new Problem('Archive exceeds 128 MiB or 10,000 entries')
            if (f.originalSize > 60 * 1024 * 1024) throw Error('Archive entry exceeds 60 MiB: ' + f.name)
            return true
          },
        }),
      )
    else zip[file.webkitRelativePath || file.name] = b
  }
  const archive =
    zip[manifest] ??
    Object.entries(zip).find(([n]) => n.endsWith('.json') && Object.keys(zip).length === 1)?.[1]
  if (archive) {
    const input = workspace.parse(JSON.parse(strFromU8(archive)))
    if (zip['.lifebase/files.json']) {
      const attachments = z
        .array(
          z.object({
            id: z.uuid(),
            path: z.string(),
            name: z.string(),
            mime: z.string(),
            checksum: z.string().nullable().optional(),
          }),
        )
        .parse(JSON.parse(strFromU8(zip['.lifebase/files.json'])))
      for (const a of attachments) {
        const b = zip[a.path]
        if (!b) throw Error('Missing attachment: ' + a.name)
        if (a.checksum && checksum(b) !== a.checksum) throw new Problem('Checksum mismatch: ' + a.name)
        stage({ id: a.id, name: a.name, mime: a.mime, bytes: b })
      }
    }
    return { input, staged, replace: true }
  }
  const now = new Date().toISOString()
  const input: Workspace = { ...w, objects: structuredClone(w.objects), records: [] }
  const capture = selectFeature(input.objects, 'capture')
  const contacts = selectFeature(input.objects, 'contacts')
  function add(p: Partial<Entry>) {
    const r = record.parse({
      created: now,
      updated: now,
      version: 1,
      kind: capture?.slug,
      id: crypto.randomUUID(),
      ...p,
    })
    input.records.push(r)
    return r
  }
  const paths = new Map<string, Entry>()
  const attachments = new Map<string, string>()
  const basename = new Map<string, string | null>()
  function register(path: string, url: string) {
    const name = path.split('/').pop() ?? path
    basename.set(name, basename.has(name) ? null : url)
    attachments.set(path, url)
  }
  function locate(path: string, ref: string) {
    let decoded = ref
    try {
      decoded = decodeURIComponent(ref)
    } catch {
      /* Paths may contain literal percent signs. */
    }
    const parts = path.split('/').slice(0, -1)
    for (const p of decoded.split('/')) {
      if (p === '..') parts.pop()
      else if (p !== '.' && p) parts.push(p)
    }
    return attachments.get(parts.join('/')) ?? attachments.get(decoded) ?? basename.get(decoded)
  }
  for (const [path, b] of Object.entries(zip)) {
    if (!b.length || path.startsWith('.') || /\/\.|__MACOSX/.test(path)) continue
    const title = clean(path)
    if (/\.(md|markdown|txt)$/i.test(path)) {
      const text = strFromU8(b).replaceAll('\r\n', '\n')
      const m = /^---\n([\s\S]+?)\n---\n/.exec(text)
      const meta: z.infer<typeof metadata> = m ? metadata.parse(parse(m[1] ?? '')) : {}
      let body = text.slice(m?.[0].length ?? 0).trim()
      const destination = input.objects.find((d) => d.slug === meta['type']) ?? capture
      if (!destination)
        throw new Problem(
          'Choose a collection in Markdown front matter or enable a default quick capture collection.',
        )
      const kind = destination.slug
      const data = Object.fromEntries(
        Object.entries(meta).filter(
          ([k, v]) =>
            input.objects.find((d) => d.slug === kind)?.fields.some((f) => f.key === k) &&
            scalar.safeParse(v).success,
        ),
      )
      const tags = meta['tags']
      const unknown = Object.keys(meta).filter(
        (k) => !['tags', 'title', 'type', ...Object.keys(data)].includes(k),
      )
      const r = add({
        kind,
        title: typeof meta['title'] === 'string' ? meta['title'] : title,
        tags: Array.isArray(tags) ? tags.map(String) : typeof tags === 'string' ? [tags] : [],
        data: z.record(z.string(), scalar).parse(data),
        body: unknown.length ? `${m?.[0] ?? ''}\n${body}` : body,
      })
      paths.set(path.replace(/\.(md|markdown|txt)$/i, ''), r)
      const folder = findFeature(destination, 'capture')?.fields['folder']
      if (folder && path.includes('/') && !r.data[folder])
        r.data[folder] = path.slice(0, path.lastIndexOf('/'))
    } else if (/\.csv$/i.test(path)) {
      const csv = Papa.parse<Record<string, string>>(strFromU8(b), {
        header: true,
        skipEmptyLines: true,
      })
      const [first, ...columns] = csv.meta.fields ?? []
      if (!first) continue
      const d = object(
        'CSV import',
        title,
        'Table',
        '#327363',
        columns.map((label, i) => ({
          ...property(`Column ${i}`),
          label: label.trim() || `Column ${i + 2}`,
        })),
      )
      d.label = title
      d.slug = 'csv_' + (slug(title) || 'table') + '_' + input.objects.length
      input.objects.push(d)
      for (const row of csv.data)
        add({
          title: row[first] || 'Untitled',
          kind: d.slug,
          data: Object.fromEntries(columns.flatMap((c, i) => (row[c] ? [[`column_${i}`, row[c]]] : []))),
        })
    } else if (/\.vcf$/i.test(path)) {
      const legacy = input.objects.find((o) => o.enabled && o.slug === 'people' && !o.recipe)
      const kind = contacts?.slug ?? legacy?.slug
      if (!kind) throw new Problem('Choose an enabled contacts destination.')
      const keys = contacts?.instance?.fields
      for (const line of strFromU8(b).split(/BEGIN:VCARD/i)) {
        const get = (name: string) => new RegExp(`^${name}[^:]*:(.+)$`, 'im').exec(line)?.[1]?.trim()
        const full = get('FN'),
          email = get('EMAIL'),
          phone = get('TEL')
        if (full)
          add({
            kind,
            title: full,
            data: {
              ...(email ? { [keys?.['email'] ?? 'email']: email } : {}),
              ...(phone ? { [keys?.['phone'] ?? 'phone']: phone } : {}),
            },
            body: line.trim(),
          })
      }
    } else {
      const mime: Record<string, string> = {
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        webp: 'image/webp',
        gif: 'image/gif',
      }
      const filename = path.split('/').pop() ?? path
      register(
        path,
        stage({
          id: crypto.randomUUID(),
          bytes: b,
          name: filename,
          mime: mime[filename.split('.').pop()?.toLowerCase() ?? ''] ?? '',
        }),
      )
    }
  }
  for (const [path, r] of paths) {
    const dir = path.slice(0, Math.max(0, path.lastIndexOf('/')))
    if (dir) r.parent = paths.get(dir)?.id ?? null
    r.body = r.body
      .replace(
        /(!?)\[\[([^\]#|]+)(#[^\]|]+)?(?:\|([^\]]+))?\]\]/g,
        (raw: string, bang: string, target: string, anchor?: string, alias?: string) => {
          const name = target.split('/').pop() ?? target
          const url = locate(path, target)
          if (url) return `${bang}[${alias || name}](${url})`
          const key = target.replace(/\.md$/i, '')
          const note = paths.get(key) ?? paths.get(dir + '/' + key)
          return note ? `[[${note.title}${anchor ?? ''}${alias ? '|' + alias : ''}]]` : raw
        },
      )
      .replace(
        /(!?)\[([^\]]*)\]\(([^)]+)\)/g,
        (raw: string, bang: string, label: string, target: string) => {
          if (/^(?:[a-z]+:|\/|#)/i.test(target)) return raw
          const url = locate(path, target)
          if (url) return `${bang}[${label}](${url})`
          if (!/\.md(?:#.*)?$/i.test(target)) return raw
          try {
            const [name = '', anchor] = decodeURIComponent(target).split('#')
            return `[[${clean(name)}${anchor ? '#' + anchor : ''}|${label}]]`
          } catch {
            return raw
          }
        },
      )
  }
  if (!input.records.length) throw Error('No supported pages found')

  return { input, staged, replace: false }
}
const metadata = z.record(z.string(), z.unknown())
export async function ingest(files: File[], preview: boolean, replaceConfirmed: boolean) {
  const { input, staged, replace } = await readArchive(files).catch((err: unknown) => {
    if (err instanceof Problem || err instanceof z.ZodError) throw err
    throw new Problem('Unable to read archive. Check the files and frontmatter.')
  })
  if (replace && !preview && !replaceConfirmed)
    throw new Problem('Explicit replacement approval is required', 409)
  const count = await restore(input, replace, preview, async (tx) => {
    for (const file of staged) await store(tx, file)
  })
  return { count, replace, attachments: staged.length }
}
