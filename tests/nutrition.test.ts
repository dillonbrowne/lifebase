import { describe, expect, it } from 'vitest'
import { compileObjectSchema, record } from '../packages/contracts'
import { findFeature } from '../packages/contracts/features'
import {
  dailyMacros,
  macroTotals,
  mealDraft,
  portions,
  recentFoods,
} from '../packages/contracts/nutrition'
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
      { calories: -5 },
      { calories: 1200 },
      { serving: 0 },
      { serving: 12 },
      { estimated: 'yes' },
    ]) {
      const group = { rows: [{ ...yogurt, ...invalid }] }
      expect(mealDraft.safeParse(group).success).toBe(false)
      expect(schema.safeParse({ foods: group }).success).toBe(false)
    }
    expect(mealDraft.parse({ rows: [] })).toEqual({ rows: [] })
    expect(mealDraft.safeParse({ rows: Array(51).fill(yogurt) }).success).toBe(false)
    expect(schema.safeParse({ foods: { rows: [yogurt] } }).success).toBe(true)
  })
  it('mixes label servings with per-100-g food and keeps explicit zero calories', () => {
    const label = { ...yogurt, grams: 45, serving: 30, calories: 80 }
    const rows = portions({ rows: [label, yogurt] })
    expect(macroTotals(rows)).toEqual({ protein: 30, carbs: 12, fat: 6, calories: 231 })
    expect(macroTotals([{ ...label, calories: 0 }]).calories).toBe(0)
    for (const extra of [{ serving: 80 }, { calories: 100 }, { estimated: false }])
      expect(mealDraft.safeParse({ rows: [{ ...yogurt, ...extra }] }).success).toBe(false)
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
    const totals = dailyMacros(feature, rows, today)
    expect(totals.entries.map((e) => e.id)).toEqual(rows.slice(0, 2).map((r) => r.id))
    expect(totals).toMatchObject({
      protein: 30,
      carbs: 12,
      fat: 6,
      calories: 222,
    })
    expect(dailyMacros(feature, rows, '2026-12-23').calories).toBe(111)
    expect(dailyMacros(feature, rows, '2026-12-25').entries).toEqual([])
    expect(dailyMacros(feature, rows.slice(1), today).calories).toBe(111)
  })
  it('reuses only visible ingredients from the requested field, preferring the newest match', () => {
    const entry = (ingredient: string, grams = 1) =>
      record.parse({
        id: crypto.randomUUID(),
        title: 'Meal',
        kind: 'meals',
        version: 1,
        created: '',
        updated: '',
        data: { foods: { rows: [{ ...yogurt, ingredient, grams }] } },
      })
    const rows = [
      entry('Yogurt', 125),
      entry('YOGURT', 50),
      { ...entry('Old'), trashed: true },
      { ...entry('Hidden'), data: {} },
      { ...entry('Other'), kind: 'snacks' },
    ]
    expect([...recentFoods(rows, 'meals', 'foods').values()]).toEqual([{ ...yogurt, grams: 125 }])
    expect(recentFoods(rows, 'meals', 'ingredients').size).toBe(0)
  })
})
