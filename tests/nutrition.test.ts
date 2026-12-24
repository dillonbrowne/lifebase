import { describe, expect, it } from 'vitest'
import { compileObjectSchema, record } from '../packages/contracts'
import { findFeature } from '../packages/contracts/features'
import { dailyMacros, macroTotals, mealDraft } from '../packages/contracts/nutrition'
import { object, planModule } from '../packages/module-sdk'
import { library, moduleFor } from '../packages/module-sdk/library'

const yogurt = { ingredient: 'Yogurt', grams: 150, protein: 10, carbs: 4, fat: 2 }
const kit = library.find((x) => x.id === 'nutrition')
if (!kit) throw Error('Missing nutrition kit')
const existing = [object('Meals', 'Meal', 'Leaf', '#33785b')]
const [log] = planModule(
  moduleFor(kit, existing, {
    food_log: { target: 'meals', from: 0, fields: { date: 'eaten', ingredients: 'foods' } },
  }),
  existing,
)
if (!log) throw Error('Missing food log')

describe('Macro tracking', () => {
  it('scales nutrients by edible weight and sums before rounding', () => {
    expect(macroTotals([yogurt])).toEqual({ protein: 15, carbs: 6, fat: 3, calories: 111 })
    expect(
      macroTotals(Array.from({ length: 10 }, () => ({ ...yogurt, grams: 0.25 }))).protein,
    ).toBeCloseTo(0.25)
  })
  it('rejects malformed nutrition in both photo drafts and ordinary record writes', () => {
    const schema = compileObjectSchema(log)
    for (const invalid of [
      { grams: 0 },
      { fat: -1 },
      { protein: 99 },
      { carbs: '4' },
      { protein: null },
      { ingredient: ' ' },
      { fat: Infinity },
      { calories: 0 },
    ]) {
      const group = { rows: [{ ...yogurt, ...invalid }] }
      expect(mealDraft.safeParse(group).success).toBe(false)
      expect(schema.safeParse({ foods: group }).success).toBe(false)
    }
    expect(mealDraft.parse({ rows: [] })).toEqual({ rows: [] })
    expect(mealDraft.safeParse({ rows: Array(51).fill(yogurt) }).success).toBe(false)
    expect(schema.safeParse({ foods: { rows: [yogurt] } }).success).toBe(true)
  })
  it('uses only mapped fields, the chosen date and live entries for daily totals', () => {
    const feature = findFeature(log, 'macros')
    if (!feature) throw Error('Missing mapped feature')
    const today = '2026-12-24'
    const entry = (eaten: string, trashed = false) =>
      record.parse({
        kind: log.slug,
        id: crypto.randomUUID(),
        version: 1,
        created: today,
        updated: today,
        title: 'Snack',
        trashed,
        data: { eaten, foods: { rows: [yogurt] } },
      })
    const rows = [entry(today), entry(today), entry(today, true), entry('2026-12-23')]
    expect(dailyMacros(feature, rows, today)).toEqual({
      count: 2,
      protein: 30,
      carbs: 12,
      fat: 6,
      calories: 222,
    })
    expect(dailyMacros(feature, rows, '2026-12-23').calories).toBe(111)
    expect(dailyMacros(feature, rows, '2026-12-25').count).toBe(0)
  })
})
