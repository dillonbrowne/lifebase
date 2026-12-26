import { useLayoutEffect, useRef, useState } from 'react'
import { deviceStorage } from '../../packages/ui/storage'
import { z } from 'zod'
import { findFeature } from '../../packages/contracts/features'
import type { Entry } from '../../packages/contracts'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Button, Checkbox, DataTable, Action, confirmAction, useCompact } from '../../packages/ui'
import { fieldTypes, type Definition, type View } from '../../packages/contracts'
import { api, run, refresh, change, openRecord, Glyph, show } from './store'
import { FieldInput, FieldValue, assign, photoShape } from './Fields'
import { RecordSummary } from './records/RecordSummary'
import { TaskCheck, Actions } from './Home'
import { useCapabilities } from './Capabilities'
import { useReactTable, getCoreRowModel, flexRender, type ColumnDef } from '@tanstack/react-table'
const columnSizes = z.record(z.string(), z.number().positive())
export function Grid({
  d,
  rows,
  v,
  rawRows,
}: {
  d: Definition
  rows: Entry[]
  v: View
  rawRows: Map<string, Entry>
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const can = useCapabilities()
  const selectable = can.allow(d.slug, 'records.bulk') ? rows.filter((r) => can.edit(r.id)) : []
  const [selection, select] = useState<string[]>([])
  const compact = useCompact()
  // Height of the page above the table.
  const [above, offset] = useState(0)
  const [choosing, choose] = useState(false)
  // Phones show the checkboxes on request, which leaves the width to the names.
  const boxes = !compact || choosing
  const selected = selectable.filter((r) => selection.includes(r.id))
  const key = `${api.namespace}grid:${d.slug}:${location.hash.includes('/view/') ? v.id : 'default'}`
  const [sizes, resize] = useState<Record<string, number>>(
    () => deviceStorage.access((s) => columnSizes.parse(JSON.parse(s.getItem(key) ?? '{}'))) ?? {},
  )
  function apply(patch: { trashed?: boolean; favorite?: boolean }) {
    run(
      api
        .bulk(selected.map((r) => ({ id: r.id, patch: { version: r.version, ...patch } })))
        .then(refresh)
        .then(() => select([])),
    )
  }
  const cols: ColumnDef<Entry>[] = [
    {
      id: 'title',
      size: 338,
      minSize: 240,
      header: () => (
        <div className="row">
          {boxes && selectable.length > 0 && (
            <Checkbox
              aria-label={
                selectable.length > 100 ? 'Select first 100 records' : 'Select visible records'
              }
              checked={selectable.slice(0, 100).every((r) => selection.includes(r.id))}
              onChange={(e) => select(e.target.checked ? selectable.slice(0, 100).map((r) => r.id) : [])}
            />
          )}
          Name
          {compact && selectable.length > 0 && (
            <Button
              className="ml-auto"
              size="sm"
              variant="ghost"
              onClick={() => {
                choose(!choosing)
                select([])
              }}
            >
              {choosing ? 'Done' : 'Select'}
            </Button>
          )}
        </div>
      ),
      cell: ({ row: { original } }) => {
        const r = rawRows.get(original.id) ?? original
        return (
          <div className="row">
            {boxes && can.edit(r.id) && can.allow(d.slug, 'records.bulk') && (
              <Checkbox
                aria-label={'Select ' + r.title}
                checked={selection.includes(r.id)}
                disabled={selected.length >= 100 && !selection.includes(r.id)}
                onChange={(e) =>
                  select(e.target.checked ? [...selection, r.id] : selection.filter((id) => id !== r.id))
                }
              />
            )}
            {findFeature(d, 'completion') ? <TaskCheck r={r} /> : <Glyph record={r} />}
            <div className="recordHeading">
              <Action className="growText" onClick={() => openRecord(r.id)}>
                {r.title}
              </Action>
              <span className="compactSummary">
                <RecordSummary d={d} r={r} />
              </span>
            </div>
            <Actions r={r} />
          </div>
        )
      },
    },
  ]
  for (const f of d.fields.filter((f) => !v.columns.length || v.columns.includes(f.key))) {
    cols.push({
      id: f.key,
      size: f.type === 'date' ? 155 : f.type === 'relation' ? 185 : 132,
      minSize: 120,
      header: f.label,
      cell: ({ row: { original: r } }) => {
        const raw = rawRows.get(r.id)
        if (fieldTypes[f.type].editor === 'group') {
          const v = r.data[f.key]
          return (
            <Action onClick={() => openRecord(r.id)}>
              {v && typeof v === 'object' && 'rows' in v ? `${v.rows.length} entries` : 'Open page'}
            </Action>
          )
        }
        if (
          !can.edit(r.id) ||
          !can.field(r.kind, f.key) ||
          (fieldTypes[f.type].editor === 'file' && !can.allow(r.kind, 'files.upload'))
        )
          return (
            <FieldValue
              shape={photoShape(d)}
              download={can.download(r.kind)}
              f={f}
              value={r.data[f.key]}
            />
          )
        return (
          raw && (
            <FieldInput
              shape={photoShape(d)}
              download={can.download(r.kind)}
              key={r.version}
              f={f}
              value={r.data[f.key]}
              set={(next) => change(raw, { data: assign(raw.data, f, next) })}
              inline
            />
          )
        )
      },
    })
  }
  // oxlint-disable-next-line react/incompatible-library -- TanStack Table owns the table instance; the React compiler is not enabled.
  const table = useReactTable({
    data: rows,
    columns: cols,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (r) => r.id,
    state: { columnSizing: sizes },
    onColumnSizingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sizes) : updater
      resize(next)
      deviceStorage.set(key, JSON.stringify(next))
    },
  })
  // oxlint-disable-next-line react/incompatible-library -- TanStack Virtual measures the rows in this scroll region.
  const virtual = useVirtualizer({
    count: rows.length,
    // On a phone the whole page scrolls. A long table isn't a second scrolling box inside it.
    getScrollElement: () =>
      compact ? (viewport.current?.closest<HTMLElement>('main') ?? null) : viewport.current,
    scrollMargin: compact ? above : 0,
    estimateSize: () => 48,
    overscan: 8,
    enabled: rows.length > 80,
  })
  const model = table.getRowModel().rows
  const items = virtual.getVirtualItems()
  const visible = rows.length > 80 ? items.flatMap((i) => model[i.index] ?? []) : model
  const margin = virtual.options.scrollMargin
  const before = items.length ? (items[0]?.start ?? 0) - margin : 0
  const after = items.length ? virtual.getTotalSize() - ((items.at(-1)?.end ?? 0) - margin) : 0
  useLayoutEffect(() => {
    const box = viewport.current
    const main = compact ? box?.closest('main') : undefined
    if (!box || !main) return
    const measure = () =>
      offset(
        Math.round(box.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop),
      )
    measure()
    // Filters and other tools open above the table.
    const watch = new ResizeObserver(measure)
    for (const part of main.children) watch.observe(part)
    return () => watch.disconnect()
  }, [compact])
  return (
    <>
      {!!selected.length && (
        <div className="row wrap bulkBar">
          <strong>{selected.length} selected</strong>
          <Button size="sm" variant="outline" onClick={() => apply({ favorite: true })}>
            Favorite
          </Button>
          <Button size="sm" variant="outline" onClick={() => apply({ favorite: false })}>
            Unfavorite
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={!can.allow(d.slug, 'records.archive')}
            onClick={() =>
              run(
                confirmAction(
                  'Move to trash?',
                  `Move ${selected.length} records to trash.`,
                  'Move to trash',
                ).then((ok) => {
                  if (ok) apply({ trashed: true })
                }),
              )
            }
          >
            Trash
          </Button>
          <Button size="sm" variant="ghost" onClick={() => select([])}>
            Clear
          </Button>
        </div>
      )}
      <div
        className="tableWrap gridScroll"
        data-long={rows.length > 80}
        ref={viewport}
        onKeyDown={(e) => {
          if (!e.altKey || !e.key.startsWith('Arrow') || !(e.target instanceof HTMLElement)) return
          const cell = e.target.closest('td')
          const row = cell?.parentElement
          if (!row || !cell) return
          const next =
            e.key === 'ArrowRight'
              ? cell.nextElementSibling
              : e.key === 'ArrowLeft'
                ? cell.previousElementSibling
                : (e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling)?.children[
                    cell.cellIndex
                  ]
          e.preventDefault()
          next
            ?.querySelector<HTMLElement>(
              'button:not(:disabled),input:not([type=hidden]):not(:disabled),textarea',
            )
            ?.focus()
        }}
      >
        <DataTable style={{ width: table.getTotalSize(), minWidth: '100%' }} aria-label={d.label}>
          <thead>
            <tr>
              {table.getFlatHeaders().map((h) => (
                <th style={{ width: h.getSize() }} key={h.id}>
                  {flexRender(h.column.columnDef.header, h.getContext())}
                  <Action
                    className="columnSizer"
                    aria-label={'Resize ' + h.id}
                    onMouseDown={h.getResizeHandler()}
                    onTouchStart={h.getResizeHandler()}
                    onDoubleClick={() => h.column.resetSize()}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                        table.setColumnSizing({
                          ...sizes,
                          [h.id]: Math.max(120, h.getSize() + (e.key === 'ArrowRight' ? 16 : -16)),
                        })
                    }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {before > 0 && (
              <tr aria-hidden>
                <td colSpan={cols.length} style={{ height: before }} />
              </tr>
            )}
            {visible.map((r) => (
              <tr
                key={r.original.id}
                data-index={r.index}
                ref={rows.length > 80 ? virtual.measureElement : undefined}
                data-selected={selection.includes(r.id)}
              >
                {r.getVisibleCells().map((c) => (
                  <td key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                ))}
              </tr>
            ))}
            {after > 0 && (
              <tr aria-hidden>
                <td colSpan={cols.length} style={{ height: after }} />
              </tr>
            )}
          </tbody>
        </DataTable>
      </div>
      <div className="row between mt-2">
        {can.createKind(d.slug) && (
          <Button variant="ghost" onClick={() => show('create', d.slug)}>
            + Add {d.singular.toLowerCase()}
          </Button>
        )}
        <small className="gridHint">Alt + arrows to move between cells</small>
      </div>
    </>
  )
}
