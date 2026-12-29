import { z } from 'zod'
import { recipeSchema, recipeError } from './recipes'
import { groupValue, structuredSchema, money, timezone, type RowType } from './structured'

export const id = z.uuid()
export const name = z.string().trim().min(1).max(300)
export const key = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,62}$/)
  .refine(
    (k) => !['constructor', 'prototype', 'title', 'kind', 'id', 'updated', 'created'].includes(k),
    'Reserved key',
  )
export const kinds = [
  'text',
  'long text',
  'email',
  'phone',
  'url',
  'number',
  'currency',
  'percentage',
  'rating',
  'date',
  'datetime',
  'checkbox',
  'select',
  'multi-select',
  'relation',
  'formula',
  'rollup',
  'file',
  'location',
  'duration',
  'progress',
  'time',
  'status',
  'address',
  'rich text',
  'steps',
  'ingredients',
  'nutrition',
  'prescription',
  'performance',
  'cycle',
  'checklist',
  'contacts',
  'addresses',
  'measurements',
  'coordinates',
  'money',
  'timezone',
  'photo',
] as const
export const field = z.strictObject({
  key,
  label: name,
  type: z.enum(kinds),
  options: z.array(name).default([]),
  required: z.boolean().default(false),
  target: z.string().default(''),
  expression: z.string().default(''),
})
export type Field = z.infer<typeof field>
export const layouts = [
  'Table',
  'List',
  'Board',
  'Calendar',
  'Gallery',
  'Timeline',
  'Graph',
  'Canvas',
] as const
export type Layout = (typeof layouts)[number]
export const moduleBinding = z.strictObject({
  id: key,
  version: z.int().positive(),
  source: key,
  fields: z.record(key, key),
})
export const sections = [
  'Properties',
  'Content',
  'Relations',
  'Children',
  'Backlinks',
  'Mentions',
  'Outline',
  'Related',
] as const
export const pageLayout = z.object({
  highlights: z.array(key).max(100).optional(),
  order: z.array(z.enum(sections)).default([...sections]),
  hidden: z.array(z.enum(sections)).default([]),
  wide: z.boolean().default(false),
  sidebar: z.boolean().default(false),
})
export const hexColor = z.string().regex(/^#[0-9a-f]{6}$/i)
export const definition = z
  .strictObject({
    slug: key,
    label: name,
    singular: name,
    icon: z.string().max(60),
    color: hexColor,
    fields: z.array(field).max(100),
    enabled: z.boolean().default(true),
    template: z.string().default(''),
    layout: z.enum(layouts).default('Table'),
    hierarchy: z.boolean().optional(),
    enabledLayouts: z.array(z.enum(layouts)).min(1).max(layouts.length).optional(),
    module: moduleBinding.optional(),
    recipe: recipeSchema(key).optional(),
    page: pageLayout.prefault({}),
  })
  .superRefine((d, ctx) => {
    const message = recipeError(d)
    if (message) ctx.addIssue({ code: 'custom', message, path: ['recipe'] })
    for (const [k, v] of Object.entries(d.recipe?.defaults ?? {})) {
      const f = d.fields.find((f) => f.key === k)
      if (!f || !fieldSchema(f).safeParse(v).success)
        ctx.addIssue({
          code: 'custom',
          message: `Invalid default for ${k}`,
          path: ['recipe', 'defaults', k],
        })
    }
  })
  .refine(
    (d) =>
      !d.enabledLayouts ||
      (d.enabledLayouts.includes(d.layout) &&
        new Set(d.enabledLayouts).size === d.enabledLayouts.length),
    'Enable the default layout and list each layout once',
  )
  .refine(
    (d) => new Set(d.fields.map((f) => f.key)).size === d.fields.length,
    'Field keys must be unique',
  )
  .refine(
    (d) =>
      !d.page.highlights ||
      (new Set(d.page.highlights).size === d.page.highlights.length &&
        d.page.highlights.every((k) => d.fields.some((f) => f.key === k))),
    'Choose unique properties to highlight',
  )
export type Definition = z.infer<typeof definition>
// An omitted preference follows the collection's original identity, even when
// a module is bound to a differently named object. False always wins.
const hierarchical = new Set([
  'notes',
  'projects',
  'tasks',
  'bookmarks',
  'books',
  'recipes',
  'people',
  'contacts',
  'inventory',
  'standards',
  'snippets',
  'checklist_templates',
])
export function hierarchyEnabled(d: Definition) {
  return d.hierarchy ?? hierarchical.has(d.module?.source ?? d.slug)
}
// Virtual folders are scoped to an object, not filesystem paths or ACL parents.
export const folderPath = z
  .string()
  .max(1024)
  .refine((path) => {
    if (!path) return true
    const parts = path.split('/')
    return (
      parts.length <= 24 &&
      parts.every(
        (part) =>
          part.length > 0 &&
          part.length <= 100 &&
          part === part.trim() &&
          part !== '.' &&
          part !== '..' &&
          !part.includes('\\') &&
          !/\p{Cc}/u.test(part),
      )
    )
  }, 'Use up to 24 folder names separated by /, without empty names or surrounding spaces')
// Missing allowlists are schema-22 definitions, which offered all layouts.
export function enabledLayouts(d: Definition): readonly Layout[] {
  return d.enabledLayouts ?? layouts
}
export function viewEnabled(objects: readonly Definition[], v: Pick<View, 'kind' | 'layout'>) {
  const d = objects.find((x) => x.slug === v.kind)
  return !!d?.enabled && enabledLayouts(d).includes(v.layout)
}
export const scalar = z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), groupValue])
export type Value = z.infer<typeof scalar>
export const edge = z.strictObject({
  to: id,
  label: name,
  fromDate: z.iso.date().optional(),
  toDate: z.iso.date().optional(),
})
export const create = z.strictObject({
  kind: key,
  title: name,
  body: z.string().max(4000000).default(''),
  doc: z.record(z.string(), z.unknown()).nullable().default(null),
  data: z.record(key, scalar).default({}),
  tags: z.array(name).default([]),
  links: z.array(edge).default([]),
  parent: id.nullable().default(null),
  folderPath: folderPath.optional(),
  favorite: z.boolean().default(false),
  trashed: z.boolean().default(false),
  cover: z.string().default(''),
})
export const record = create.extend({
  id,
  version: z.number().int().positive(),
  updated: z.string(),
  created: z.string(),
})
// Zod 4 applies defaults even inside optional fields. A PATCH must preserve omitted values.
export const patch = z.strictObject({
  kind: key.optional(),
  title: name.optional(),
  body: create.shape.body.removeDefault().optional(),
  doc: create.shape.doc.removeDefault().optional(),
  data: create.shape.data.removeDefault().optional(),
  tags: create.shape.tags.removeDefault().optional(),
  links: create.shape.links.removeDefault().optional(),
  parent: create.shape.parent.removeDefault().optional(),
  folderPath: folderPath.optional(),
  favorite: z.boolean().optional(),
  trashed: z.boolean().optional(),
  cover: z.string().optional(),
  version: z.number().int().positive().optional(),
})
export type Entry = z.infer<typeof record>
export type Input = z.input<typeof create>
export type Patch = z.infer<typeof patch>
export const filter = z.object({
  field: z.string(),
  op: z.enum(['is', 'is not', 'contains', 'before', 'after', 'empty', 'not empty']),
  value: z.string(),
})
export const view = z.object({
  id,
  label: name,
  kind: key,
  layout: z.enum(layouts),
  hierarchy: z.boolean().optional(),
  filters: z.array(filter),
  sort: z.string(),
  desc: z.boolean(),
  group: z.string(),
  columns: z.array(z.string()).default([]),
})
export type View = z.infer<typeof view>
export const rule = z.object({
  id,
  profile: id.optional(),
  label: name,
  kind: key,
  event: z.enum(['created', 'updated', 'daily']),
  filter: filter.nullable(),
  action: z.enum(['tag', 'task', 'set']),
  destination: key.optional(),
  value: name,
  field: z.string(),
  enabled: z.boolean(),
})
export type Rule = z.infer<typeof rule>
export const studioMode = z.enum(['user', 'studio'])
export type StudioMode = z.infer<typeof studioMode>
export const preferences = z.object({
  desktopMode: studioMode.optional(),
  name,
  theme: z.enum(['Light', 'Dark', 'System']),
  density: z.enum(['Compact', 'Comfortable', 'Spacious']).default('Comfortable'),
  accent: z.enum(['Forest', 'Mono', 'Indigo', 'Clay']).default('Forest'),
  accentColor: hexColor.optional(),
  coloredIcons: z.boolean().optional(),
  typeface: z.enum(['Sans', 'Serif']).default('Sans'),
  order: z.array(z.string()),
  shortcutsHome: z
    .array(key)
    .max(12)
    .refine((items) => new Set(items).size === items.length, 'Duplicate shortcut')
    .optional(),
  hideShortcuts: z.boolean().optional(),
  widgets: z.array(z.string()),
  fullWidth: z.array(z.string()).default(['Recent']),
  landscape: z.boolean().default(true),
  instructions: z.string().max(4000),
  positions: z.record(z.string(), z.tuple([z.number(), z.number()])).default({}),
  shortcuts: z
    .object({
      search: z.string().length(1).default('k'),
      capture: z.string().length(1).default('j'),
      sidebar: z.string().length(1).default('\\'),
    })
    .prefault({}),
})
export const settings = z.object({ prefs: preferences, views: z.array(view), rules: z.array(rule) })
export const presentation = preferences.pick({
  desktopMode: true,
  shortcutsHome: true,
  hideShortcuts: true,
})
export const settingsPatch = settings.partial().extend(presentation.shape).strict()
export type Settings = z.infer<typeof settings>
export const workspace = settings.extend({ objects: z.array(definition), records: z.array(record) })
export type Workspace = z.infer<typeof workspace>
export const search = z.object({ q: name, semantic: z.boolean().default(true), kind: key.optional() })
export const hit = z.object({ id, excerpt: z.string(), score: z.number() })
export const history = z.object({ snapshot: record, actor: z.string(), event: z.string() })
export const query = view.pick({ kind: true, filters: true, sort: true, desc: true }).extend({
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).default(0),
})
export const ask = z.object({ prompt: z.string().trim().min(1).max(8000), context: id.optional() })
export const answer = z.object({
  text: z.string(),
  sources: z.array(hit),
  suggestions: z.array(create),
  objects: z.array(definition),
  changes: z.array(z.object({ id, patch })).default([]),
  views: z.array(view).default([]),
})
export type Answer = z.infer<typeof answer>
export function slug(s: string) {
  const normalized = s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[_0-9]+/, '')
  // Normalization collapses all separators to a single underscore.
  return normalized.replace(/_$/, '').slice(0, 52)
}

type EditorKind =
  | 'group'
  | 'number'
  | 'text'
  | 'long'
  | 'checkbox'
  | 'choice'
  | 'many'
  | 'date'
  | 'time'
  | 'file'
  | 'computed'
function property<E extends EditorKind>(editor: E, schema: (f: Field) => z.ZodType) {
  return { editor, schema }
}
const plain = property('text', () => z.string().trim().min(1))
const number = property('number', () => z.number())
const percent = property('number', () => z.number().min(0).max(100))
const choice = property('choice', (f) => z.enum(f.options))
const computed = property('computed', () => z.never())
const long = property('long', plain.schema)
const group = (type: RowType) => ({ ...property('group', () => structuredSchema(type)), type })
export const fieldTypes = {
  steps: group('steps'),
  ingredients: group('ingredients'),
  nutrition: group('nutrition'),
  prescription: group('prescription'),
  performance: group('performance'),
  cycle: group('cycle'),
  contacts: group('contacts'),
  addresses: group('addresses'),
  measurements: group('measurements'),
  coordinates: group('coordinates'),
  checklist: group('checklist'),
  money: property('text', () => money),
  timezone: property('text', () => timezone),
  photo: property('file', () =>
    z
      .string()
      .regex(/^\/api\/v1\/files\/[a-f0-9-]{36}$/)
      .refine((v) => id.safeParse(v.split('/').at(-1)).success),
  ),
  text: plain,
  phone: plain,
  location: plain,
  address: long,
  'long text': long,
  'rich text': long,
  number,
  currency: number,
  duration: number,
  percentage: percent,
  progress: percent,
  rating: property('number', () => z.int().min(0).max(5)),
  email: property('text', () => z.email()),
  url: property('text', () => z.httpUrl()),
  date: property('date', () => z.iso.date()),
  datetime: property('date', () => z.iso.datetime({ local: true, offset: true })),
  time: property('time', () => z.iso.time({ precision: -1 })),
  checkbox: property('checkbox', () => z.boolean()),
  relation: property('many', () => z.array(id)),
  'multi-select': property('many', (f) => z.array(z.enum(f.options))),
  select: choice,
  status: choice,
  formula: computed,
  rollup: computed,
  file: property('file', plain.schema),
} satisfies Record<Field['type'], { editor: EditorKind; schema: (f: Field) => z.ZodType }>
export function fieldSchema(f: Field) {
  return fieldTypes[f.type].schema(f)
}
export function numericField(f: Field) {
  return fieldTypes[f.type].editor === 'number'
}
export function compileObjectSchema(d: Definition) {
  return z.strictObject(
    Object.fromEntries(
      d.fields.map((f) => [f.key, f.required ? fieldSchema(f) : fieldSchema(f).optional()]),
    ),
  )
}
export function day(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function shift(n: number, base = new Date()) {
  const date = new Date(base)
  date.setDate(date.getDate() + n)
  return day(date)
}
export function related(r: Entry, def: Definition) {
  return [
    ...r.links.map((l) => l.to),
    ...def.fields.flatMap((f) => {
      const v = r.data[f.key]
      return f.type === 'relation' && Array.isArray(v) ? v : []
    }),
    ...(r.parent ? [r.parent] : []),
  ]
}
export function mentions(text: string) {
  // A new opening bracket ends a malformed candidate. Never rescan its tail.
  return [...text.matchAll(/\[\[([^[\]#|]+)(?:#[^[\]|]+)?(?:\|[^[\]]+)?\]\]/g)].map(
    (m) => m[1]?.trim().toLowerCase() ?? '',
  )
}
