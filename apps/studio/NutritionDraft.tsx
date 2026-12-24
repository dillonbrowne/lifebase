import { useMemo } from 'react'
import { Checkbox, Input, SearchPicker } from '../../packages/ui'
import { macroTotals, recentFoods, type Ingredient } from '../../packages/contracts/nutrition'
import { rowSchemas, storedRow, type Row } from '../../packages/contracts/structured'
import { macroText } from './records/summary'
import { active, useWorkspace } from './store'

export function RecentFood({
  kind,
  field,
  choose,
}: {
  kind: string
  field: string
  choose: (row: Row) => void
}) {
  const records = active(useWorkspace(), kind)
  const foods = useMemo(() => recentFoods(records, kind, field), [records, kind, field])
  if (!foods.size) return null
  return (
    <SearchPicker
      label="Recent ingredients"
      items={Array.from(foods, ([id, item]) => ({
        id,
        title: `${item.ingredient} · ${item.grams} g${item.estimated ? ' · Estimate' : ''}`,
      }))}
      selected={[]}
      onSelect={(id) => {
        const food = foods.get(id)
        if (food) choose(storedRow(food))
      }}
    />
  )
}

export function NutritionDraft({ row, set }: { row: Row; set: (row: Row) => void }) {
  const parsed = rowSchemas.nutrition.safeParse(row)
  function change(key: keyof Ingredient, value: Row[string]) {
    const next = { ...row }
    if (value === '' || value === false) delete next[key]
    else next[key] = value
    set(next)
  }
  function amount(
    key: Exclude<keyof Ingredient, 'ingredient' | 'estimated'>,
    title: string,
    placeholder = '',
  ) {
    return (
      <label>
        {title}
        <Input
          inputMode="decimal"
          type="number"
          min={key === 'grams' || key === 'serving' ? 0.001 : 0}
          step="any"
          placeholder={placeholder}
          value={typeof row[key] === 'number' ? row[key] : ''}
          onChange={(e) => change(key, e.target.value === '' ? '' : e.target.valueAsNumber)}
        />
      </label>
    )
  }
  return (
    <>
      <label className="wideField">
        Ingredient
        <Input
          value={String(row['ingredient'] ?? '')}
          onChange={(e) => change('ingredient', e.target.value)}
        />
      </label>
      {amount('grams', 'Amount eaten (g)')}
      {amount('serving', 'Label serving (g)', '100')}
      <small>
        Enter nutrients per {row['serving'] ?? 100} g. Leave calories blank to estimate from macros.
      </small>
      {amount('protein', 'Protein (g)')}
      {amount('carbs', 'Carbs (g)')}
      {amount('fat', 'Fat (g)')}
      {amount('calories', 'Calories (kcal)', 'Optional')}
      <label className="row wideField">
        <Checkbox checked={!!row['estimated']} onChange={(e) => change('estimated', e.target.checked)} />
        Estimated from a photo
      </label>
      {parsed.success && (
        <small aria-live="polite">Your portion · {macroText(macroTotals([parsed.data]))}</small>
      )}
    </>
  )
}
