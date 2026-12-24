import { z } from '@hono/zod-openapi'
import { app, route, base, ok, body } from './http'
import {
  barcodeProduct,
  barcodeQuery,
  inventoryAdd,
  inventoryAdded,
} from '../../packages/contracts/inventory'
import { addInventory, lookupBarcode } from '../../packages/core/inventory'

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
  route('lookupBarcode', 'Inventory', 'Look up a product number when the server allows it', 'write', {
    method: 'post',
    path: base + '/inventory/barcode',
    request: body(barcodeQuery),
    responses: ok(barcodeProduct),
  }),
  async (c) => c.json(await lookupBarcode(c.req.valid('json').code, c.req.valid('json').kind), 200),
)
