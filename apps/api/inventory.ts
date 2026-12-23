import { z } from '@hono/zod-openapi'
import { key } from '../../packages/contracts'
import { app, route, base, ok, body } from './http'
import {
  barcodeProduct,
  barcodeQuery,
  inventoryAdd,
  inventoryAdded,
  maxPhoto,
  photoDraft,
  photoMode,
} from '../../packages/contracts/inventory'
import { addInventory, lookupBarcode } from '../../packages/core/inventory'
import { readPhoto } from '../../packages/ai/inventory'
import { Problem } from '../../packages/core/service'

app.openapi(
  route('addInventory', 'Inventory', 'Add a box, its contents or up to 50 items together', 'write', {
    method: 'post',
    path: base + '/inventory/items',
    request: {
      ...body(inventoryAdd),
      headers: z.object({
        'idempotency-key': z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe('Retry the same request safely for 24 hours.'),
      }),
    },
    responses: ok(inventoryAdded),
  }),
  async (c) =>
    c.json(
      await addInventory(c.req.valid('json'), c.var.actor, c.req.valid('header')['idempotency-key']),
      200,
    ),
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
        body: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: z.object({
                file: z.instanceof(File).openapi({ type: 'string', format: 'binary' }),
              }),
            },
          },
        },
      },
      responses: ok(photoDraft),
    },
  ),
  async (c) => {
    const { file } = c.req.valid('form')
    if (file.size > maxPhoto) throw new Problem('Choose a photo under 5 MiB')
    return c.json(
      await readPhoto(
        new Uint8Array(await file.arrayBuffer()),
        c.req.valid('query').mode,
        c.req.valid('query').kind,
      ),
      200,
    )
  },
)
app.openapi(
  route('lookupBarcode', 'Inventory', 'Look up a product number when the server allows it', 'write', {
    method: 'post',
    path: base + '/inventory/barcode',
    request: body(barcodeQuery),
    responses: ok(barcodeProduct),
  }),
  async (c) => c.json(await lookupBarcode(c.req.valid('json').code, c.req.valid('json').kind), 200),
)
