import { z } from '@hono/zod-openapi'
import { eq } from 'drizzle-orm'
import { db, files } from '../../packages/db'
import { id, key, workspace } from '../../packages/contracts'
import { restore, Problem } from '@lifebase/core/service'
import { importFeed, importEmail, mail, notion } from '../../packages/core/integrations'
import { app, base, body, ok, count, params, route } from './http'
import { metadataFiles, store, streamFile } from '../../packages/storage'
import { exportArchive, ingest } from '../../packages/portability'

const binary = z.instanceof(File).openapi({ type: 'string', format: 'binary' })
app.openapi(
  route('exportArchive', 'Import', 'Download a portable workspace ZIP', 'owner', {
    method: 'get',
    path: `${base}/export/archive`,
    responses: {
      200: {
        description: 'ZIP including attachments and checksums',
        content: { 'application/zip': { schema: { type: 'string', format: 'binary' } } },
      },
    },
  }),
  async (c) =>
    c.body(Buffer.from(await exportArchive()), 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="lifebase.zip"',
    }),
)
app.openapi(
  route(
    'importArchive',
    'Import',
    'Preview, merge or restore Markdown, CSV, JSON and ZIP files',
    'owner',
    {
      method: 'post',
      path: `${base}/import/archive`,
      request: {
        query: z.object({ mode: z.enum(['preview', 'merge', 'replace']).default('preview') }),
        body: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: z.object({ files: z.union([binary, z.array(binary).min(1).max(500)]) }),
            },
          },
        },
      },
      responses: ok(z.object({ count: z.number(), replace: z.boolean(), attachments: z.number() })),
    },
  ),
  async (c) => {
    const input = c.req.valid('form').files
    const mode = c.req.valid('query').mode
    return c.json(
      await ingest(Array.isArray(input) ? input : [input], mode === 'preview', mode === 'replace'),
      200,
    )
  },
)

const transfer = z.object({ workspace, replace: z.boolean().default(false) })
app.openapi(
  route('importWorkspace', 'Import', 'Merge or replace a workspace', 'owner', {
    method: 'post',
    path: `${base}/import`,
    request: body(transfer),
    responses: ok(count),
  }),
  async (c) => {
    const p = c.req.valid('json')
    return c.json({ count: await restore(p.workspace, p.replace) }, 200)
  },
)
app.openapi(
  route('previewImport', 'Import', 'Validate a workspace without writing', 'owner', {
    method: 'post',
    path: `${base}/import/preview`,
    request: body(transfer),
    responses: ok(count),
  }),
  async (c) => {
    const p = c.req.valid('json')
    return c.json({ count: await restore(p.workspace, p.replace, true) }, 200)
  },
)
app.openapi(
  route('importFeed', 'Import', 'Sync an iCalendar or vCard feed', 'owner', {
    method: 'post',
    path: `${base}/import/feed`,
    request: body(z.object({ format: z.enum(['ics', 'vcf']), text: z.string(), kind: key.optional() })),
    responses: ok(count),
  }),
  async (c) => {
    const { format, text, kind } = c.req.valid('json')
    return c.json({ count: await importFeed(format, text, kind) }, 200)
  },
)
app.openapi(
  route('importNotion', 'Import', 'Sync a Notion page by ID', 'owner', {
    method: 'post',
    path: `${base}/notion`,
    request: body(
      z.object({
        id: z.string().regex(/^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i),
        kind: key.optional(),
      }),
    ),
    responses: ok(count),
  }),
  async (c) =>
    c.json(
      {
        count: await notion(
          c.req.valid('json').id.replaceAll('-', '').toLowerCase(),
          c.req.valid('json').kind,
        ),
      },
      200,
    ),
)
app.openapi(
  route('importEmail', 'Import', 'Capture an email into the inbox', 'write', {
    method: 'post',
    path: `${base}/email`,
    request: body(mail),
    responses: ok(count),
  }),
  async (c) => c.json({ count: await importEmail(c.req.valid('json')) }, 200),
)
const fileSchema = z.object({
  id,
  name: z.string(),
  mime: z.string(),
  checksum: z.string().nullable(),
  bytes: z.number().nullable(),
})
app.openapi(
  route('uploadFile', 'Files', 'Upload an attachment up to 20 MiB', 'write', {
    method: 'post',
    path: `${base}/files`,
    request: {
      query: z.object({ id: id.optional() }),
      body: {
        required: true,
        content: {
          'multipart/form-data': {
            schema: z.object({ file: z.instanceof(File).openapi({ type: 'string', format: 'binary' }) }),
          },
        },
      },
    },
    responses: ok(params),
  }),
  async (c) => {
    const { file } = c.req.valid('form')
    if (file.size > 20 * 1024 * 1024) throw new Problem('Choose a file under 20 MiB')
    const key = c.req.valid('query').id ?? crypto.randomUUID()
    const bytes = new Uint8Array(await file.arrayBuffer())
    await db.transaction((tx) => store(tx, { id: key, name: file.name, mime: file.type, bytes }))
    return c.json({ id: key }, 200)
  },
)
app.openapi(
  route('listFiles', 'Files', 'List attachment metadata', 'read', {
    method: 'get',
    path: `${base}/files`,
    responses: ok(z.array(fileSchema)),
  }),
  async (c) => c.json(await metadataFiles(), 200),
)
app.openapi(
  route('downloadFile', 'Files', 'Download an attachment', 'read', {
    method: 'get',
    path: `${base}/files/{id}`,
    request: { params },
    responses: {
      200: {
        description: 'File bytes',
        content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
      },
    },
  }),
  async (c) => {
    const [file] = await db
      .select()
      .from(files)
      .where(eq(files.id, c.req.valid('param').id))
    if (!file) throw new Problem('Missing attachment', 404)
    const inline = /^image\/(jpeg|png|webp|gif|avif)$/.test(file.mime)
    return c.body(await streamFile(file), 200, {
      'Content-Type': inline ? file.mime : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    })
  },
)
