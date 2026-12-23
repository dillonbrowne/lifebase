import { z } from 'zod'
import { id, key, name, record, type Definition, type Entry } from './index'
import { findFeature, selectFeature } from './features'
import { mapped, readField } from './productivity'

export const placeTypes = ['Place', 'Box', 'Item'] as const
/** The module revision that introduced types, barcodes and quantities. */
export const inventoryRevision = 2
export const maxPhoto = 5 * 1024 * 1024
export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'] as const

const detail = z.string().trim().min(1).max(300)
export const inventoryItem = z.strictObject({
  title: name,
  type: z.enum(placeTypes).default('Item'),
  barcode: detail.optional(),
  quantity: z.int().min(1).max(1000000).optional(),
  category: detail.optional(),
  brand: detail.optional(),
  model: detail.optional(),
  serial: detail.optional(),
  notes: z.string().trim().max(4000).optional(),
  photo: z
    .string()
    .regex(/^\/api\/v1\/files\/[a-f0-9-]{36}$/)
    .optional(),
})
export const inventoryAdd = z
  .strictObject({
    kind: key.optional(),
    parent: id.nullable().default(null),
    // Created first. Every item in the same request goes inside it.
    container: inventoryItem.optional(),
    items: z.array(inventoryItem).max(50).default([]),
  })
  .refine((x) => x.container || x.items.length, 'Add at least one item')
export const inventoryAdded = z.object({ records: z.array(record) })
export const photoMode = z.enum(['contents', 'item'])
export const photoDraft = z.object({
  items: z
    .array(
      inventoryItem.pick({
        title: true,
        quantity: true,
        category: true,
        brand: true,
        model: true,
        serial: true,
        notes: true,
      }),
    )
    .max(50),
})
export const barcodeQuery = z.strictObject({
  kind: key.optional(),
  code: z.string().regex(/^\d{8,14}$/),
})
export const barcodeProduct = z.object({
  product: inventoryItem.pick({ title: true, brand: true, model: true }).nullable(),
})
export type InventoryItem = z.infer<typeof inventoryItem>
export type InventoryDraft = z.input<typeof inventoryItem>
export type PhotoDraft = z.infer<typeof photoDraft>
export type PhotoMode = z.infer<typeof photoMode>

// GS1 check digit, counted from the right so every GTIN length works.
export function productCode(code: string) {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false
  const sum = Array.from(code.slice(0, -1))
    .reverse()
    .reduce((n, digit, i) => n + Number(digit) * (i % 2 ? 1 : 3), 0)
  return (10 - (sum % 10)) % 10 === Number(code.at(-1))
}
/** Equal for the UPC-A, EAN-13 and GTIN-14 forms of one product. Asset tags compare as text. */
export function barcodeKey(code: string) {
  const text = code.trim()
  return productCode(text) ? text.padStart(14, '0') : text.toLowerCase()
}
export type Scan = { record: string } | { code: string }
/** A label opens a record only on this site. Other links and text are never followed. */
export function parseScan(input: string, origin: string): Scan | null {
  // Scanners may send a prefix or suffix such as Tab, or the GS1 group separator.
  const text = input.replace(/\p{Cc}/gu, '').trim()
  if (!text || text.length > 300) return null
  if (URL.canParse(text)) {
    const url = new URL(text)
    const match = /^#\/page\/([^/?#]+)$/.exec(url.hash)
    if (
      url.origin === origin &&
      url.pathname === '/' &&
      !url.search &&
      !url.username &&
      !url.password &&
      id.safeParse(match?.[1]).success
    )
      return { record: match?.[1] ?? '' }
  }
  return { code: text }
}
export const labelURL = (origin: string, record: string) => `${origin}/#/page/${record}`

export function inventoryObject(objects: readonly Definition[], kind?: string) {
  return selectFeature(objects, 'assets', kind)
}
export function isInventory(d: Definition) {
  return !!(
    findFeature(d, 'assets') ||
    findFeature(d, 'labels') ||
    findFeature(d, 'recognition') ||
    findFeature(d, 'containers')
  )
}
export function placeType(d: Definition, r: Entry) {
  return placeTypes.find((t) => t === readField(d, r, 'type')) ?? 'Item'
}
export function matchBarcode(d: Definition, rows: readonly Entry[], code: string) {
  const key = barcodeKey(code)
  return rows.filter((r) => {
    const value = readField(d, r, 'barcode')
    return !!value && barcodeKey(value) === key
  })
}
/** Translate friendly names to the property keys this workspace chose at installation. */
export function inventoryData(d: Definition, item: InventoryItem, previous: Entry['data'] = {}) {
  const data = { ...previous }
  const values = {
    type: item.type,
    barcode: item.barcode,
    quantity: item.quantity,
    category: item.category,
    brand: item.brand,
    model: item.model,
    serial_number: item.serial,
  }
  // A submitted form replaces its editable fields, including values cleared by the user.
  for (const [key, value] of Object.entries(values)) {
    const field = mapped(d, key)
    if (value === undefined) delete data[field]
    else data[field] = value
  }
  // A photo may be used just for suggestions. Only replace a saved one on explicit upload.
  if (item.photo) data[mapped(d, 'photo')] = item.photo
  return data
}
