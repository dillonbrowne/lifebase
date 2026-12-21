import { useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, Checkbox, DatePicker, IconButton, Input, Textarea } from '../../packages/ui'
import { isGroup, rowSchemas, type Row, type RowType } from '../../packages/contracts/structured'
import type { Value } from '../../packages/contracts'

const nouns = {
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
}: {
  label: string
  type: RowType
  value: Value | undefined
  set?: (v: Value) => void
}) {
  const rows = isGroup(value) ? value.rows : []
  const [draft, edit] = useState<{ index: number; row: Row } | null>(null)
  const [error, report] = useState('')
  const schema = rowSchemas[type]
  const noun = nouns[type]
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
    const parsed = schema.safeParse(draft.row)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      report(`${String(issue?.path[0])}: ${issue?.message}`)
      return
    }
    const row: Row = {}
    for (const [key, v] of Object.entries(parsed.data)) if (v !== undefined) row[key] = v
    move(draft.index, 0, row)
  }
  return (
    <div className="rowGroup stack">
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
            {Object.keys(schema.shape)
              .filter((k) => !['section', 'optional', 'done'].includes(k) && row[k] !== undefined)
              .map(
                (k) =>
                  `${k === 'condition' ? 'If ' : ''}${String(row[k])}${k === 'minutes' ? ' min' : ''}`,
              )
              .join(' · ')}
            {row['optional'] && <small> · Optional</small>}
          </span>
          {set && !draft && (
            <div className="row">
              {rows.length > 1 && (
                <>
                  <IconButton
                    type="button"
                    title={`Move ${noun} ${i + 1} up`}
                    disabled={!i}
                    onClick={() => move(i, -1, row)}
                  >
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    type="button"
                    title={`Move ${noun} ${i + 1} down`}
                    disabled={i === rows.length - 1}
                    onClick={() => move(i, 1, row)}
                  >
                    <ArrowDown />
                  </IconButton>
                </>
              )}
              <IconButton
                type="button"
                title={`Edit ${noun} ${i + 1}`}
                onClick={() => edit({ index: i, row })}
              >
                <Pencil />
              </IconButton>
              <IconButton
                type="button"
                title={`Remove ${noun} ${i + 1}`}
                onClick={() => update(rows.filter((_, j) => i !== j))}
              >
                <Trash2 />
              </IconButton>
            </div>
          )}
        </div>
      ))}
      {set &&
        (draft ? (
          <div
            className="stack panel"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
                e.preventDefault()
                apply()
              }
            }}
          >
            {Object.keys(schema.shape).map((k) => {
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
                <label key={k}>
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
            })}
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
        ) : (
          (type !== 'coordinates' || !rows.length) && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={`Add ${noun} to ${label}`}
              onClick={() => edit({ index: rows.length, row: {} })}
            >
              <Plus />
              Add {noun}
            </Button>
          )
        ))}
    </div>
  )
}
