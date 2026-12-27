import { useEffect, useRef, useState } from 'react'
import { Ellipsis, Plus } from 'lucide-react'
import { Button, Checkbox, DatePicker, IconButton, Input, Textarea, Menu, Item } from '../../packages/ui'
import { macroText, rowText } from './records/summary'
import {
  isGroup,
  rowSchemas,
  storedRow,
  type Row,
  type RowType,
} from '../../packages/contracts/structured'
import type { Value } from '../../packages/contracts'
import { macroTotals, portions } from '../../packages/contracts/nutrition'
import { NutritionDraft, RecentFood } from './NutritionDraft'

const nouns = {
  prescription: 'target',
  performance: 'set',
  cycle: 'workout',
  nutrition: 'ingredient',
  ingredients: 'ingredient',
  steps: 'step',
  contacts: 'value',
  checklist: 'item',
  addresses: 'address',
  coordinates: 'location',
  measurements: 'measurement',
}
export function Rows({
  label,
  type,
  value,
  set,
  pending,
  source,
}: {
  label: string
  type: RowType
  value: Value | undefined
  set?: (v: Value) => void
  pending?: ((busy: boolean) => void) | undefined
  source?: { kind: string; field: string } | undefined
}) {
  const rows = isGroup(value) ? value.rows : []
  const [draft, edit] = useState<{ index: number; row: Row } | null>(null)
  const [error, report] = useState('')
  const editor = useRef<HTMLDivElement>(null)
  const schema = rowSchemas[type]
  const noun = nouns[type]
  const editing = !!draft
  useEffect(() => {
    if (!editing || !pending) return
    pending(true)
    return () => pending(false)
  }, [editing, pending])
  function update(next: Row[]) {
    set?.(next.length ? { rows: next } : '')
    edit(null)
    report('')
  }
  function move(i: number, by: number, row: Row) {
    const next = rows.filter((_, j) => i !== j)
    next.splice(i + by, 0, row)
    update(next)
  }
  function apply() {
    if (!draft) return
    // Incomplete numbers (e.g. "1e") have an empty DOM value. Don't treat
    // an invalid label serving or calorie override as an intentional blank.
    if (type === 'nutrition' && editor.current?.querySelector('input:invalid')) {
      report('Check the amounts. Use positive weights and nonnegative nutrition values.')
      return
    }
    const parsed = schema.safeParse(draft.row)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const key = String(issue?.path[0])
      report(
        type === 'nutrition' && issue?.code === 'invalid_type'
          ? `Enter ${key === 'grams' ? 'the amount eaten' : key === 'ingredient' ? 'an ingredient name' : key}.`
          : `${key}: ${issue?.message}`,
      )
      return
    }
    const row = storedRow(parsed.data)
    if (draft.index === -1) update([...rows, row])
    else move(draft.index, 0, row)
  }
  return (
    <div className="rowGroup stack">
      {type === 'nutrition' && !!rows.length && (
        <strong aria-live="polite">Total · {macroText(macroTotals(portions(value)))}</strong>
      )}
      {type === 'checklist' && !!rows.length && (
        <small>
          {rows.filter((r) => r['done']).length} of {rows.length} complete
        </small>
      )}
      {rows.map((row, i) => (
        <div className="row" key={i}>
          {type === 'checklist' && (
            <Checkbox
              aria-label={String(row['item'])}
              checked={!!row['done']}
              disabled={!set || !!draft}
              onChange={(e) => move(i, 0, { ...row, done: e.target.checked })}
            />
          )}
          {type === 'steps' && <strong>{i + 1}.</strong>}
          <span className="grow">
            {row['section'] && <small>{row['section']} · </small>}
            {rowText(type, row)}
            {row['optional'] && <small> · Optional</small>}
          </span>
          {set && !draft && (
            <Menu
              trigger={
                <IconButton type="button" title={`Actions for ${noun} ${i + 1}`}>
                  <Ellipsis />
                </IconButton>
              }
            >
              <Item onClick={() => edit({ index: i, row })}>Edit {noun}</Item>
              {i > 0 && <Item onClick={() => move(i, -1, row)}>Move up</Item>}
              {i < rows.length - 1 && <Item onClick={() => move(i, 1, row)}>Move down</Item>}
              <Item onClick={() => update(rows.filter((_, j) => i !== j))}>Remove {noun}</Item>
            </Menu>
          )}
        </div>
      ))}
      {set &&
        (draft ? (
          <div
            ref={editor}
            className={type === 'nutrition' ? 'rowDraft panel nutritionDraft' : 'rowDraft panel'}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                e.target instanceof HTMLInputElement &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault()
                apply()
              }
            }}
          >
            {type === 'nutrition' ? (
              <NutritionDraft
                row={draft.row}
                set={(row) => {
                  edit({ ...draft, row })
                  report('')
                }}
              />
            ) : (
              Object.keys(schema.shape).map((k) => {
                const title = k[0]?.toUpperCase() + k.slice(1)
                const text = String(draft.row[k] ?? '')
                const numeric =
                  ['minutes', 'amount', 'latitude', 'longitude'].includes(k) ||
                  (k === 'quantity' && type === 'checklist')
                const change = (v: string | boolean) => {
                  const row = { ...draft.row }
                  if (v === '') delete row[k]
                  else row[k] = numeric ? Number(v) : v
                  edit({ ...draft, row })
                  report('')
                }
                if (k === 'date')
                  return <DatePicker key={k} label={title} value={text} onValueChange={change} />
                if (k === 'optional' || k === 'done')
                  return (
                    <label key={k} className="row">
                      <Checkbox checked={!!draft.row[k]} onChange={(e) => change(e.target.checked)} />
                      {title}
                    </label>
                  )
                return (
                  <label
                    key={k}
                    className={
                      ['ingredient', 'instruction', 'item', 'street', 'section'].includes(k)
                        ? 'wideField'
                        : ''
                    }
                  >
                    {title}
                    {k === 'instruction' ? (
                      <Textarea value={text} onChange={(e) => change(e.target.value)} />
                    ) : (
                      <Input
                        value={text}
                        type={numeric ? 'number' : 'text'}
                        step="any"
                        onChange={(e) => change(e.target.value)}
                        placeholder={k === 'quantity' && !numeric ? '½ as 1/2, or 0.5' : ''}
                      />
                    )}
                  </label>
                )
              })
            )}
            {error && <small role="alert">{error}</small>}
            <div className="row wrap">
              <Button type="button" size="sm" onClick={apply}>
                Save {noun}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  edit(null)
                  report('')
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : rows.length >= 1000 ? (
          <small>Limit of 1,000 rows reached.</small>
        ) : (
          (type !== 'coordinates' || !rows.length) && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Add ${noun} to ${label}`}
                onClick={() => edit({ index: -1, row: {} })}
              >
                <Plus />
                Add {noun}
              </Button>
              {type === 'nutrition' && source && (
                <RecentFood {...source} choose={(row) => edit({ index: -1, row })} />
              )}
            </>
          )
        ))}
    </div>
  )
}
