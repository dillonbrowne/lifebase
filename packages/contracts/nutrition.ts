import { z } from 'zod'
import type { Entry } from './index'
import type { Feature } from './recipes'
import { photoIngredient, rowSchemas, structuredSchema } from './structured'

export const mealDraft = z.strictObject({ rows: z.array(photoIngredient).max(50) })
export type Ingredient = z.infer<typeof rowSchemas.nutrition>
const nutrition = structuredSchema('nutrition')
export function portions(value: unknown) {
  return nutrition.safeParse(value).data?.rows ?? []
}

/** Nutrients refer to the label serving, or 100 g when omitted. Round only for presentation. */
export function macroTotals(rows: readonly Ingredient[]) {
  let protein = 0,
    carbs = 0,
    fat = 0,
    calories = 0
  for (const row of rows) {
    const ratio = row.grams / (row.serving ?? 100)
    protein += row.protein * ratio
    carbs += row.carbs * ratio
    fat += row.fat * ratio
    calories += (row.calories ?? 4 * (row.protein + row.carbs) + 9 * row.fat) * ratio
  }
  return { calories, protein, carbs, fat }
}

/** Callers supply the visible records in the current view. Never count undated or empty entries. */
export function dailyMacros(feature: Feature, records: readonly Entry[], date: string) {
  const { date: when, ingredients } = feature.fields
  const entries = records.flatMap((r) => {
    if (!when || !ingredients || r.trashed || !date || r.data[when] !== date) return []
    const rows = portions(r.data[ingredients])
    return rows.length ? [{ id: r.id, title: r.title, rows }] : []
  })
  const rows = entries.flatMap((e) => e.rows)
  return { entries, ...macroTotals(rows) }
}

/** Only consult projected records already visible in this collection. Use the
 * latest version of a food, without changing previously logged meals. */
export function recentFoods(records: readonly Entry[], kind: string, field: string) {
  const foods = new Map<string, Ingredient>()
  // Workspace records arrive in descending update order.
  for (const r of records) {
    if (r.trashed || r.kind !== kind) continue
    for (const row of portions(r.data[field])) {
      const key = row.ingredient.trim().toLowerCase()
      if (!foods.has(key)) foods.set(key, row)
      if (foods.size === 100) return foods
    }
  }
  return foods
}
