import { z } from 'zod'
import type { Entry } from './index'
import type { Feature } from './recipes'
import { rowSchemas, structuredSchema } from './structured'

export const mealDraft = z.strictObject({ rows: z.array(rowSchemas.nutrition).max(50) })
export type Ingredient = z.infer<typeof rowSchemas.nutrition>
const nutrition = structuredSchema('nutrition')
export function portions(value: unknown) {
  return nutrition.safeParse(value).data?.rows ?? []
}

/** Nutrients are grams per 100 g. Round only for presentation, after aggregation. */
export function macroTotals(rows: readonly Ingredient[]) {
  let protein = 0,
    carbs = 0,
    fat = 0
  for (const row of rows) {
    protein += (row.protein * row.grams) / 100
    carbs += (row.carbs * row.grams) / 100
    fat += (row.fat * row.grams) / 100
  }
  return { calories: 4 * (protein + carbs) + 9 * fat, protein, carbs, fat }
}

/** Callers supply the visible records in the current view. Never count undated or empty entries. */
export function dailyMacros(feature: Feature, records: readonly Entry[], date: string) {
  const { date: when, ingredients } = feature.fields
  const rows = records.flatMap((r) =>
    when && ingredients && !r.trashed && date && r.data[when] === date
      ? portions(r.data[ingredients])
      : [],
  )
  return { count: rows.length, ...macroTotals(rows) }
}
