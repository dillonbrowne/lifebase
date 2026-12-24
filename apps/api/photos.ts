import { z } from '@hono/zod-openapi'
import { bodyLimit } from 'hono/body-limit'
import { key } from '../../packages/contracts'
import { maxPhoto, photoDraft, photoMode } from '../../packages/contracts/inventory'
import { mealDraft } from '../../packages/contracts/nutrition'
import { readMealPhoto, readPhoto } from '../../packages/ai/photos'
import { Problem } from '../../packages/core/service'
import { app, route, base, ok, fail } from './http'

// Bound multipart parsing as well as the actual file. Allow room for framing.
for (const path of ['/nutrition/photo', '/inventory/photo']) {
  app.use(
    base + path,
    bodyLimit({
      maxSize: maxPhoto + 64 * 1024,
      onError: (c) => fail(c, 413, 'Choose a photo up to 5 MiB'),
    }),
  )
}
const photoBody = {
  required: true,
  content: {
    'multipart/form-data': {
      schema: z.object({
        file: z.instanceof(File).openapi({ type: 'string', format: 'binary' }),
      }),
    },
  },
}
async function photoBytes(file: File) {
  if (file.size > maxPhoto) throw new Problem('Choose a photo up to 5 MiB')
  return new Uint8Array(await file.arrayBuffer())
}
app.openapi(
  route('readMealPhoto', 'Nutrition', 'Estimate portions and macros per 100 g without saving', 'owner', {
    method: 'post',
    path: base + '/nutrition/photo',
    request: {
      query: z.object({
        kind: key,
        visionRevision: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .optional(),
      }),
      body: photoBody,
    },
    responses: ok(mealDraft),
  }),
  async (c) => {
    const { kind, visionRevision } = c.req.valid('query')
    return c.json(
      await readMealPhoto(await photoBytes(c.req.valid('form').file), kind, visionRevision),
      200,
    )
  },
)
app.openapi(
  route(
    'readInventoryPhoto',
    'Inventory',
    'Draft inventory items from a photo without saving',
    'owner',
    {
      method: 'post',
      path: base + '/inventory/photo',
      request: {
        query: z.object({ mode: photoMode.default('contents'), kind: key.optional() }),
        body: photoBody,
      },
      responses: ok(photoDraft),
    },
  ),
  async (c) => {
    const { mode, kind } = c.req.valid('query')
    return c.json(await readPhoto(await photoBytes(c.req.valid('form').file), mode, kind), 200)
  },
)
