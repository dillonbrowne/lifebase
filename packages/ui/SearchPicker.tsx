import { useId, useRef, useState, type ReactElement } from 'react'
import { Popover } from 'radix-ui'
import { Check, ChevronDown } from 'lucide-react'
import { Action, Button, Input } from './index'

type Choice = { id: string; title: string }
type Props = {
  label: string
  items: readonly Choice[]
  selected: readonly string[]
  onSelect: (id: string) => void
  trigger?: ReactElement
  placeholder?: string
  clearLabel?: string
  name?: string
  multiple?: boolean
}

// Mount the search and its results only while open, even in large editable grids.
export function SearchPicker({ trigger, name, ...props }: Props) {
  const [open, toggle] = useState(false)
  const value = props.selected[0] ?? ''
  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      {name && <Input type="hidden" name={name} value={value} />}
      <Popover.Trigger asChild>{trigger ?? defaultTrigger(props, value)}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={props.label}
          className="pickerMenu"
          align="start"
          sideOffset={5}
          collisionPadding={8}
        >
          <Results
            {...props}
            onSelect={(id) => {
              props.onSelect(id)
              toggle(false)
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function defaultTrigger({ items, placeholder, clearLabel, label }: Props, value: string) {
  const text = value
    ? (items.find((x) => x.id === value)?.title ?? 'Unavailable')
    : (placeholder ?? clearLabel ?? label)
  return (
    <Action className="selectTrigger" aria-label={text === label ? label : `${label}: ${text}`}>
      <span>{text}</span>
      <ChevronDown size={15} />
    </Action>
  )
}

function Results({ label, items, selected, onSelect, clearLabel, multiple }: Props) {
  const list = useId()
  const input = useRef<HTMLInputElement>(null)
  const [query, search] = useState('')
  const [index, highlight] = useState(0)
  const [limit, expand] = useState(40)
  const term = query.trim().toLowerCase()
  const rows: Choice[] = []
  if (clearLabel && !term) rows.push({ id: '', title: clearLabel })
  for (const item of items) {
    if (!term || item.title.toLowerCase().includes(term)) rows.push(item)
    if (rows.length > limit) break
  }
  const more = rows.length > limit
  if (more) rows.pop()
  const current = Math.min(index, rows.length - 1)
  function move(next: number) {
    highlight(next)
    document.getElementById(`${list}-${next}`)?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <>
      <Input
        ref={input}
        role="combobox"
        aria-label={`Search ${label}`}
        aria-expanded
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={current >= 0 ? `${list}-${current}` : undefined}
        placeholder="Search…"
        value={query}
        onChange={(e) => {
          search(e.target.value)
          highlight(0)
          expand(40)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            const row = rows[current]
            if (row) onSelect(row.id)
          } else if (rows.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            move((current + rows.length + (e.key === 'ArrowDown' ? 1 : -1)) % rows.length)
          }
        }}
      />
      <div key={query} role="listbox" id={list} aria-label={label} aria-multiselectable={multiple}>
        {rows.map((row, i) => {
          const checked = selected.includes(row.id)
          return (
            <div
              key={row.id}
              role="option"
              id={`${list}-${i}`}
              aria-selected={checked}
              className="selectOption"
              data-highlighted={i === current || undefined}
              onPointerMove={() => highlight(i)}
              onClick={() => onSelect(row.id)}
            >
              {row.title}
              {checked && <Check size={15} />}
            </div>
          )
        })}
      </div>
      {!rows.length && <small role="status">No matches</small>}
      {more && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            expand(limit + 40)
            input.current?.focus()
            requestAnimationFrame(() => move(limit))
          }}
        >
          Show more
        </Button>
      )}
    </>
  )
}
