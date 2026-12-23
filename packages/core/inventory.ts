import type { z } from 'zod'
import { definitions } from '../db/repository'
import { canReadAllFields, requireAction } from '../permissions/policy'
import {
  barcodeProduct,
  inventoryData,
  productCode,
  type inventoryAdd,
  type InventoryItem,
} from '../contracts/inventory'
import { hierarchyEnabled } from '../contracts'
import { selectFeature } from '../contracts/features'
import { createBatch, get, Problem } from './service'

/** Every inventory tool needs the installed module and permission to create in it. */
export async function requireInventory(
  kind?: string,
  tool: 'assets' | 'recognition' | 'either' = 'assets',
) {
  const objects = await definitions()
  const d =
    tool === 'either'
      ? (selectFeature(objects, 'assets', kind) ?? selectFeature(objects, 'recognition', kind))
      : selectFeature(objects, tool, kind)
  if (!d) throw new Problem('Enable or update Home inventory in Settings → Modules first.', 409)
  if (!canReadAllFields(d.slug)) throw new Problem('Inventory unavailable', 403)
  requireAction('schema.read', d.slug)
  requireAction('records.read', d.slug)
  requireAction('records.create', d.slug)
  return d
}
export async function addInventory(input: z.infer<typeof inventoryAdd>, actor: string, key?: string) {
  const d = await requireInventory(input.kind, 'either')
  const parent = input.parent ? await get(input.parent) : undefined
  if (parent && (parent.kind !== d.slug || parent.trashed))
    throw new Problem('Choose a place, box or item from your inventory.')
  // Records only nest in the outline when they share their parent's folder.
  const folder = hierarchyEnabled(d) && parent?.folderPath ? { folderPath: parent.folderPath } : {}
  const entry = (item: InventoryItem) => ({
    kind: d.slug,
    title: item.title,
    body: item.notes ?? '',
    data: inventoryData(d, item),
    parent: input.parent,
    ...folder,
  })
  const records = await createBatch(
    [...(input.container ? [input.container] : []), ...input.items].map(entry),
    actor,
    { key, nest: !!input.container },
  )
  return { records }
}

export const productLookup = () => process.env['LIFEBASE_PRODUCT_LOOKUP'] === 'upcitemdb'
/** Sends one checked product number and nothing else. Asset tags never leave the server. */
export async function lookupBarcode(code: string, kind?: string) {
  await requireInventory(kind)
  if (!productLookup()) throw new Problem('Product lookup is off on this server.', 409)
  if (!productCode(code)) return { product: null }
  const response = await fetch('https://api.upcitemdb.com/prod/trial/lookup?upc=' + code, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw new Problem('Product lookup is unavailable. Enter the details yourself.', 503)
  })
  if (response.status === 404 || response.status === 400) return { product: null }
  if (response.status === 429)
    throw new Problem('The product lookup limit was reached. Enter the details yourself.', 503)
  if (!response.ok) throw new Problem('Product lookup failed. Enter the details yourself.', 503)
  const value: unknown = await response.json().catch(() => null)
  const items =
    value && typeof value === 'object' && 'items' in value && Array.isArray(value.items)
      ? value.items
      : []
  const found: unknown = items[0]
  if (!found || typeof found !== 'object') return { product: null }
  const text = (key: string) => {
    const field: unknown = Reflect.get(found, key)
    return typeof field === 'string' && field.trim() ? field.trim().slice(0, 300) : undefined
  }
  return (
    barcodeProduct.safeParse({
      product: { title: text('title'), brand: text('brand'), model: text('model') },
    }).data ?? { product: null }
  )
}
