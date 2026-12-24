import { z } from 'zod'

const text = z.string().trim().min(1).max(4000)
const fraction = z.string().regex(/^(?:(?:\d{1,7} )?\d{1,7}\/[1-9]\d{0,6}|\d{1,7}(?:\.\d{1,6})?)$/)
export const timezone = z
  .string()
  .max(100)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone })
      return !/^[+-]/.test(zone)
    } catch {
      return false
    }
  }, 'Use an IANA time zone, such as Europe/London')
export const money = z
  .string()
  .regex(/^[A-Z]{3} -?(?:0|[1-9]\d{0,14})(?:\.\d{1,4})?$/)
  .refine((v) => {
    const currency = v.slice(0, 3)
    if (!Intl.supportedValuesOf('currency').includes(currency)) return false
    const precision =
      new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
        .maximumFractionDigits ?? 2
    return (v.split('.')[1]?.length ?? 0) <= precision
  }, 'Use a currency and exact amount, such as USD 19.95')

const nutrient = z.number().min(0).max(100)
export const rowSchemas = {
  nutrition: z
    .strictObject({
      ingredient: text,
      grams: z.number().positive().max(100000),
      protein: nutrient,
      carbs: nutrient,
      fat: nutrient,
    })
    .refine((r) => r.protein + r.carbs + r.fat <= 101, {
      message: 'Check the values per 100 g. Their sum exceeds 100 g, even allowing for rounding.',
      path: ['protein'],
    }),
  steps: z.strictObject({
    instruction: text,
    minutes: z.int().positive().max(10080).optional(),
    section: text.optional(),
  }),
  ingredients: z.strictObject({
    ingredient: text,
    quantity: fraction.optional(),
    unit: text.optional(),
    section: text.optional(),
  }),
  checklist: z.strictObject({
    item: text,
    quantity: z.int().positive().optional(),
    section: text.optional(),
    optional: z.boolean().optional(),
    condition: text.optional(),
    done: z.boolean().optional(),
  }),
  contacts: z.strictObject({ label: text, value: text }),
  addresses: z.strictObject({
    label: text,
    street: text.optional(),
    city: text.optional(),
    region: text.optional(),
    postal: text.optional(),
    country: text.optional(),
  }),
  measurements: z.strictObject({ amount: z.number(), unit: text, date: z.iso.date().optional() }),
  coordinates: z.strictObject({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
}
export type RowType = keyof typeof rowSchemas
export function structuredSchema<T extends RowType>(type: T) {
  return z.strictObject({
    rows: z
      .array(rowSchemas[type])
      .min(1)
      .max(type === 'coordinates' ? 1 : 1000),
  })
}
export const groupValue = z.strictObject({
  rows: z
    .array(
      z.record(
        z.string().regex(/^[a-z][a-z_]{0,40}$/),
        z.union([z.string().max(4000), z.number(), z.boolean()]),
      ),
    )
    .min(1)
    .max(1000),
})
export type Group = z.infer<typeof groupValue>
export type Row = Group['rows'][number]
export function isGroup(value: unknown): value is Group {
  return typeof value === 'object' && value !== null && 'rows' in value && Array.isArray(value.rows)
}
export function valueText(value: string | number | boolean | string[] | Group | undefined) {
  return isGroup(value)
    ? value.rows.map((r) => Object.values(r).join(' ')).join('; ')
    : String(value ?? '')
}
