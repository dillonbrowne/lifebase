import { expect, it } from 'vitest'
import { definition } from '../packages/contracts'
import { destination, scope, selectFeature } from '../packages/contracts/features'
import { exchangeKind } from '../packages/contracts/sync'
import { mappingError, syncMapping } from '../packages/contracts/sync-mappings'
import { initial } from '../packages/core/seed'
import { updateComponent, property } from '../packages/module-sdk'
import { library, moduleFor } from '../packages/module-sdk/library'
import { suggestedTasks } from '../packages/contracts/sync'
import {
  attachFeature,
  copyModule,
  dependencies,
  extractComponent,
  feature,
  insertComponent,
  moduleSchema,
  object,
  planModule,
  recipeOf,
  spec,
  type FeatureType,
} from '../packages/module-sdk'

const original = initial(false).objects
const fields = Object.fromEntries(
  original.map((d) => [d.slug, Object.fromEntries(d.fields.map((p) => [p.key, `my_${p.key}`]))]),
)
const manifest = copyModule('Independent', 'independent', original, {}, fields)
const copies = planModule(moduleSchema.parse(JSON.parse(JSON.stringify(manifest))), original)
const workspace = [...original.map((o) => ({ ...o, enabled: false })), ...copies]

it('edits one repeated instance without breaking component membership or its sibling', () => {
  const d = object('Inspections', 'Inspection', 'Box', '#123456', [property('Backup', 'steps')])
  const pair = attachFeature(attachFeature(d, 'steps', {}), 'steps', {})
  const grouped = definition.parse({
    ...pair,
    recipe: {
      ...pair.recipe,
      components: [
        { id: 'checks', name: 'Checks', version: 1, fields: [], features: ['steps', 'steps_2'] },
      ],
    },
  })
  const result = attachFeature(grouped, 'steps', { steps: 'backup' }, undefined, 'Alternate', 'steps_2')
  expect(result.recipe?.features[0]).toEqual(pair.recipe?.features[0])
  expect(result.recipe?.features[1]).toMatchObject({
    id: 'steps_2',
    fields: { steps: 'backup' },
    label: 'Alternate',
  })
  expect(extractComponent(result, 'checks').fields.map((p) => p.key)).toEqual(['backup', 'steps'])
  expect(() => attachFeature(grouped, 'steps', { unknown: 'backup' })).toThrow(/Unknown/)
})

it.each(original)('round-trips $label with an independent identity and remapped fields', (d) => {
  const copy = copies.find((o) => o.slug === `independent_${d.slug}`)
  if (!copy?.recipe || !d.recipe) throw Error('Missing recipe')
  expect(copy.module?.id).toBe('independent')
  expect(dependencies(copy, workspace)).toBeUndefined()
  expect(copy.recipe.summary).toEqual(d.recipe.summary?.map((k) => `my_${k}`))
  expect(copy.recipe.features.map((f) => f.type)).toEqual(d.recipe.features.map((f) => f.type))
  expect(exchangeKind(copy)).toBe(exchangeKind(d))
  for (const f of copy.recipe.features) {
    expect(Object.values(f.fields).every((k) => k.startsWith('my_'))).toBe(true)
    const required = spec(f.type).target
    if (required) {
      expect(f.target).toMatch(/^independent_/)
      expect(destination(workspace, scope(copy, f), required as FeatureType)?.slug).toBe(f.target)
    }
  }
  for (const f of copy.fields) if (f.target) expect(f.target).toMatch(/^independent_/)
})
it('pins nested component instances independently and rejects circular nesting', () => {
  const empty = object('Vehicles', 'Vehicle', 'Car', '#123456')
  const source = attachFeature(attachFeature(empty, 'steps', {}), 'barcode', {})
  const data = definition.parse({
    ...source,
    recipe: {
      ...recipeOf(source),
      components: [
        { id: 'inspection', name: 'Inspection', version: 2, features: ['steps'], fields: [] },
        { id: 'tag', name: 'Tag', parent: 'inspection', version: 1, features: ['barcode'], fields: [] },
      ],
    },
  })
  const part = extractComponent(data, 'inspection')
  const result = insertComponent(insertComponent(empty, part, 'annual'), part, 'weekly')
  expect(result.fields.map((p) => p.key)).toEqual([
    'annual_steps',
    'annual_barcode',
    'weekly_steps',
    'weekly_barcode',
  ])
  expect(result.recipe?.components?.[1]?.parent).toBe('annual_inspection')
  expect(result.recipe?.components?.[2]?.version).toBe(2)
  expect(() => insertComponent(result, part, 'annual')).toThrow()
  expect(() =>
    definition.parse({
      ...result,
      recipe: {
        ...result.recipe,
        components: result.recipe?.components?.map((c) => ({ ...c, parent: c.id })),
      },
    }),
  ).toThrow(/nesting/)
})
it('refuses a mismatched feature, unknown feature versions and ambiguous bindings', () => {
  const d = object('Bookcase', 'Shelf', 'Box', '#123456')
  for (const f of [
    feature('steps'),
    { ...feature('labels'), version: 2 },
    { ...feature('labels'), type: 'script' },
  ]) {
    expect(definition.safeParse({ ...d, recipe: { version: 1, features: [f] } }).success).toBe(false)
  }
  const custom = attachFeature(d, 'assets', {})
  expect(selectFeature([custom, { ...custom, slug: 'other' }], 'assets')).toBeUndefined()
  expect(selectFeature([custom, { ...custom, slug: 'other' }], 'assets', 'other')?.slug).toBe('other')
})
it('keeps financial exclusions when the template identity is removed', () => {
  const d = selectFeature(workspace, 'transactions')
  if (!d) throw Error('Missing transaction feature')
  expect(
    mappingError(d, syncMapping.parse({ kind: d.slug, service: 'Notes', name: 'Invoices', fields: {} })),
  ).toBe('Unavailable collection')
})
it('updates one component additively, preserving instance defaults, labels and the other copy', () => {
  const empty = object('Work orders', 'Order', 'Box', '#123456')
  const part = (version: number, required = false) =>
    definition.parse({
      ...empty,
      fields: [
        property('Count', 'number'),
        ...(version > 1 ? [{ ...property('Inspector'), required }] : []),
      ],
      recipe: {
        version: 1,
        features: [],
        defaults: { count: 1 },
        components: [
          {
            id: 'audit',
            name: 'Audit',
            version,
            fields: version === 1 ? ['count'] : ['count', 'inspector'],
            features: [],
          },
        ],
      },
    })
  const pinned = insertComponent(insertComponent(empty, part(1), 'annual'), part(1), 'daily')
  const customized = definition.parse({
    ...pinned,
    fields: pinned.fields.map((f) => (f.key === 'annual_count' ? { ...f, label: 'Items' } : f)),
    recipe: { ...pinned.recipe, defaults: { annual_count: 3, daily_count: 1 } },
  })
  const result = updateComponent(customized, part(2), 'annual')
  expect(result.recipe?.defaults).toEqual({ annual_count: 3, daily_count: 1 })
  expect(result.fields.map((f) => f.key)).toEqual(['annual_count', 'daily_count', 'annual_inspector'])
  expect(result.fields[0]?.label).toBe('Items')
  expect(result.recipe?.components?.find((c) => c.id === 'daily_audit')?.version).toBe(1)
  expect(() => updateComponent(result, part(2), 'annual')).toThrow(/newer/)
  expect(() => updateComponent(customized, part(2, true), 'annual')).toThrow(/optional/)
  expect(
    definition.safeParse({ ...pinned, recipe: { ...pinned.recipe, defaults: { annual_count: 'bad' } } })
      .success,
  ).toBe(false)
})
it('exposes portable manifests, maintains legacy behavior and permits a standalone itinerary', () => {
  expect(library.every((k) => k.manifest.objects.every((o) => !!o.recipe))).toBe(true)
  for (const d of original) {
    const legacy = { ...d, recipe: undefined }
    expect(recipeOf(legacy)).toEqual(d.recipe)
  }
  const travel = library.find((k) => k.id === 'travel')
  if (!travel) throw Error('Missing travel kit')
  const alone = planModule(moduleFor(travel, []), [])
  expect(alone.every((d) => !dependencies(d, alone))).toBe(true)
  const tasks = selectFeature(workspace, 'completion')
  if (!tasks) throw Error('Missing tasks')
  expect(suggestedTasks(tasks)).toMatchObject({
    status: 'my_status',
    priority: 'my_priority',
    due: 'my_due',
    time: 'my_due_time',
    zone: 'my_time_zone',
    repeat: 'my_repeat',
  })
})
it('rewrites formula operands and remote rollup properties in different namespaces', () => {
  const price = object('Prices', 'Price', 'Box', '#123456', [property('Cost', 'number')])
  const order = object('Orders', 'Order', 'Box', '#123456', [
    property('Cost', 'number'),
    { ...property('Total', 'formula'), expression: 'cost * 2' },
    { ...property('Sum', 'rollup'), expression: 'sum cost prices' },
  ])
  const m = copyModule(
    'Service',
    'service',
    [price, order],
    {},
    { prices: { cost: 'wholesale' }, orders: { cost: 'retail' } },
  )
  expect(m.objects[1]?.fields.map((f) => f.expression)).toEqual([
    '',
    'retail * 2',
    'sum wholesale service_prices',
  ])
})
it('keeps explicit bindings and carries transitive calculations through an additive revision', () => {
  const source = object('Measurements', 'Measurement', 'Box', '#123456', [
    property('Length', 'number'),
    { ...property('Double', 'formula'), expression: 'length * 2' },
    { ...property('Total', 'formula'), expression: 'double + length' },
  ])
  const part = (version: number) =>
    extractComponent(
      definition.parse({
        ...source,
        recipe: {
          version: 1,
          features: [],
          components: [{ id: 'sizes', name: 'Sizes', version, fields: ['total'], features: [] }],
        },
      }),
      'sizes',
    )
  const dest = object('Packages', 'Package', 'Box', '#123456', [property('Width', 'number')])
  const bound = insertComponent(dest, part(1), 'box', { length: 'width' })
  expect(bound.fields.map((f) => f.expression)).toEqual(['', 'width * 2', 'box_double + width'])
  expect(() => updateComponent(bound, part(2), 'box')).toThrow(/Incompatible/)
  expect(updateComponent(bound, part(2), 'box', { length: 'width' }).fields).toEqual(bound.fields)
  expect(() => insertComponent(dest, part(1), 'box', { unknown: 'width' })).toThrow(/Unknown/)
})
it('rejects a same-ID feature redirected by an upgrade, while preserving local labels', () => {
  const d = attachFeature(
    object('Operations', 'Operation', 'Box', '#123456', [property('Extra', 'steps')]),
    'steps',
    {},
    undefined,
    'Run locally',
  )
  const manifest = copyModule('Lab', 'lab', [d])
  const installed = planModule(manifest, [])
  const next = moduleSchema.parse({
    ...manifest,
    package: {
      id: 'lab',
      revision: 2,
      bindings: { lab_operations: { target: 'lab_operations', from: 1 } },
    },
  })
  const guide = next.objects[0]?.recipe?.features[0]
  if (!guide) throw Error('Missing guide')
  guide.label = 'Run remotely'
  expect(planModule(next, installed)[0]?.recipe?.features[0]?.label).toBe('Run locally')
  guide.fields['steps'] = 'extra'
  expect(() => planModule(next, installed)).toThrow(/Conflicting feature/)
})
it('binds optional packing to one custom checklist destination without guessing among copies', () => {
  const travel = library.find((k) => k.id === 'travel')
  if (!travel) throw Error('Missing travel kit')
  const list = selectFeature(workspace, 'checklist')
  if (!list) throw Error('Missing checklist')
  const packing = (destinations: typeof copies) =>
    moduleFor(travel, destinations)
      .objects.flatMap((o) => o.recipe?.features ?? [])
      .find((f) => f.type === 'packing')
  expect(packing([list])?.target).toBe(list.slug)
  expect(packing([list, { ...list, slug: 'another' }])).toBeUndefined()
})
