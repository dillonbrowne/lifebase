import { describe, expect, it } from 'vitest'
import { planModule, object } from '../packages/module-sdk'
import { library, moduleFor } from '../packages/module-sdk/library'
import { imageType } from '../packages/ai/inventory'
import {
  barcodeKey,
  inventoryAdd,
  inventoryData,
  inventoryItem,
  inventoryObject,
  labelURL,
  parseScan,
  productCode,
} from '../packages/contracts/inventory'

const origin = 'https://life.example'
const id = '0b7c3f0e-52a5-4b7c-9d0a-2f3a4b5c6d7e'

describe('barcodes', () => {
  it('matches the UPC-A, EAN-13 and GTIN-14 forms of one product', () => {
    expect(barcodeKey('036000291452')).toBe(barcodeKey('0036000291452'))
    expect(barcodeKey('036000291452')).toBe(barcodeKey('00036000291452'))
    expect(barcodeKey('4006381333931')).not.toBe(barcodeKey('036000291452'))
  })
  it('compares asset tags as text and keeps leading zeros', () => {
    expect(productCode('036000291453')).toBe(false)
    expect(barcodeKey('000123')).not.toBe(barcodeKey('123'))
    expect(barcodeKey(' Asset-7 ')).toBe(barcodeKey('ASSET-7'))
  })
  it('opens only this site’s labels', () => {
    expect(parseScan(labelURL(origin, id), origin)).toEqual({ record: id })
    for (const link of [
      labelURL('https://evil.example', id),
      `https://life.example.evil.example/#/page/${id}`,
      `https://life.example@evil.example/#/page/${id}`,
      `http://life.example/#/page/${id}`,
      `${origin}/?next=evil#/page/${id}`,
      `${origin}/#/page/${id}/../../settings`,
      `${origin}/#/page/not-an-id`,
      'javascript:alert(1)',
    ])
      expect(parseScan(link, origin)).toEqual({ code: link })
  })
  it('drops scanner control characters and refuses unusable codes', () => {
    expect(parseScan('\u001d4006381333931\t\r\n', origin)).toEqual({ code: '4006381333931' })
    expect(parseScan('  ', origin)).toBeNull()
    expect(parseScan('x'.repeat(301), origin)).toBeNull()
  })
})
describe('home inventory', () => {
  const kit = library.find((x) => x.id === 'inventory')
  if (!kit) throw Error('Missing inventory kit')
  const added = ['type', 'barcode', 'quantity', 'category', 'brand', 'model']
  it('clears mapped details while preserving custom fields and the saved photo until replaced', () => {
    const existing = [object('Equipment', 'Asset', 'Box', '#123456')]
    const mapped = inventoryObject(
      planModule(
        moduleFor(kit, existing, {
          inventory: {
            target: 'equipment',
            from: 0,
            fields: { quantity: 'count', photo: 'picture', serial_number: 'asset_id' },
          },
        }),
        existing,
      ),
    )
    if (!mapped) throw Error('Missing mapped inventory')
    const previous = { count: 2, quantity: 'custom', picture: `/api/v1/files/${id}`, room: 'Office' }
    const item = inventoryItem.parse({ title: 'Printer', serial: '007' })
    const data = inventoryData(mapped, item, previous)
    expect(data).toEqual({
      type: 'Item',
      asset_id: '007',
      quantity: 'custom',
      picture: previous.picture,
      room: 'Office',
    })
    expect(previous.count).toBe(2)
    const photo = `/api/v1/files/${crypto.randomUUID()}`
    expect(inventoryData(mapped, { ...item, photo }, data)).toEqual({ ...data, picture: photo })
  })
  it('upgrades the first version without changing existing properties', () => {
    const first = {
      ...kit.manifest,
      version: '1.0.0',
      package: { id: 'inventory', revision: 1, bindings: {} },
      objects: kit.manifest.objects.map((d) => ({
        ...d,
        recipe: undefined,
        fields: d.fields.filter((f) => !added.includes(f.key)),
      })),
    }
    const installed = planModule(first, []).map((d) =>
      d.slug === 'inventory' ? { ...d, label: 'My things' } : d,
    )
    expect(inventoryObject(installed)).toBeUndefined()
    const next = planModule(moduleFor(kit, installed), installed)
    const before = installed.find((d) => d.slug === 'inventory')
    const after = inventoryObject(next)
    expect(after?.label).toBe('My things')
    expect(after?.fields.slice(0, before?.fields.length)).toEqual(before?.fields)
    expect(after?.fields.slice(before?.fields.length).map((f) => f.key)).toEqual(added)
    expect(after?.fields.some((f) => f.required)).toBe(false)
  })
  it('limits a request and requires something to add', () => {
    expect(inventoryAdd.safeParse({ items: [] }).success).toBe(false)
    expect(inventoryAdd.safeParse({ container: { title: 'Box' } }).success).toBe(true)
    expect(inventoryAdd.safeParse({ items: Array(51).fill({ title: 'x' }) }).success).toBe(false)
  })
  it('checks photo bytes instead of the declared type', () => {
    expect(imageType(new TextEncoder().encode('<svg onload="x">'))).toBeNull()
    expect(imageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
  })
})
