import { Grid } from './Grid'
import { RecordSummary } from './records/RecordSummary'
import { excerpt } from './records/summary'
import { Codex } from './Productivity'
import { Hierarchy, hierarchyKey } from './Hierarchy'
import { valueText } from '../../packages/contracts/structured'
import { useCapabilities } from './Capabilities'
import { NetworkView } from './NetworkView'
export { NetworkView } from './NetworkView'
import { Calendar, Timeline } from './Calendar'
import { Select, Option, Input, Checkbox, Action, Button, IconButton } from '../../packages/ui'
import { useState } from 'react'
import {
  Plus,
  SlidersHorizontal,
  Trash2,
  Settings2,
  BookmarkPlus,
  FolderTree,
  ArrowDown,
  ArrowUp,
  X,
} from 'lucide-react'
import {
  enabledLayouts,
  hierarchyEnabled,
  fieldTypes,
  type Definition,
  type Entry,
  type View,
} from '../../packages/contracts'
import { computeRows, select } from '../../packages/core/query'
import { useWorkspace, active, change, show, openRecord, Glyph, go, api, refresh, run } from './store'
import { assign, fileUrl, photoShape } from './Fields'
import { RecordList, TaskCheck } from './Home'

export function Filter({
  d,
  f,
  set,
}: {
  d: Definition
  f: View['filters'][number]
  set: (v: View['filters'][number]) => void
}) {
  return (
    <div className="row filter">
      <Select
        aria-label="Filter property"
        value={f.field}
        onValueChange={(choice) => set({ ...f, field: choice })}
      >
        <Option value="title">Title</Option>
        <Option value="tags">Tags</Option>
        <Option value="favorite">Favorite</Option>
        {d.fields.map((x) => (
          <Option key={x.key} value={x.key}>
            {x.label}
          </Option>
        ))}
      </Select>
      <Select
        aria-label="Operator"
        value={f.op}
        onValueChange={(choice) => set({ ...f, op: choice as typeof f.op })}
      >
        {['is', 'is not', 'contains', 'before', 'after', 'empty', 'not empty'].map((x) => (
          <Option key={x}>{x}</Option>
        ))}
      </Select>
      {!f.op.includes('empty') && (
        <Input
          placeholder="Value or @today"
          value={f.value}
          onChange={(e) => set({ ...f, value: e.target.value })}
        />
      )}
    </div>
  )
}
export function defaultView(d: Definition): View {
  return {
    id: crypto.randomUUID(),
    kind: d.slug,
    label: d.label,
    layout: d.layout,
    sort: '',
    desc: false,
    columns: [],
    group: d.fields.find((x) => fieldTypes[x.type].editor === 'choice')?.key ?? '',
    filters: [],
  }
}
export function Collection({ d, saved }: { d: Definition; saved: View | undefined }) {
  const can = useCapabilities()
  const w = useWorkspace()
  const [current, set] = useState(() => saved ?? defaultView(d))
  const v = enabledLayouts(d).includes(current.layout) ? current : { ...current, layout: d.layout }
  const [filter, expand] = useState(false)
  const treeKey = hierarchyKey(d.slug)
  const [tree, setTree] = useState(() =>
    saved ? !!saved.hierarchy : sessionStorage.getItem(treeKey) === '1',
  )
  function browse(next: boolean) {
    setTree(next)
    if (!saved) sessionStorage.setItem(treeKey, next ? '1' : '0')
  }
  const hierarchical = hierarchyEnabled(d)
  const showTree = hierarchical && tree
  const [saving, save] = useState(false)
  const rows = active(w, d.slug)
  const count = v.filters.length ? select(computeRows(rows, d, w.records), v).length : rows.length
  function store(copy = false) {
    const next = {
      ...v,
      id: copy ? crypto.randomUUID() : v.id,
      hierarchy: hierarchical ? tree : v.hierarchy,
    }
    run(
      api
        .saveView(next)
        .then(refresh)
        .then(() => {
          save(false)
          go('view/' + next.id)
        }),
    )
  }
  return (
    <div className="content collection">
      <div className="row wrap">
        <Glyph tile def={d} size={23} />
        <h1 className="grow">{saved?.label ?? d.label}</h1>
        {can.design(d.slug) && (
          <IconButton title="Customize object" onClick={() => show('schema', d.slug)}>
            <Settings2 />
          </IconButton>
        )}
        {can.createKind(d.slug) && (
          <Button onClick={() => show('create', d.slug)}>
            <Plus />
            New {d.singular.toLowerCase()}
          </Button>
        )}
      </div>
      {d.module?.id === 'codex' && d.module.source === 'standards' && <Codex />}
      <div className="row wrap tools">
        <Select
          aria-label="Layout"
          value={v.layout}
          onValueChange={(choice) => {
            browse(false)
            set({ ...v, layout: choice as View['layout'] })
          }}
        >
          {enabledLayouts(d).map((l) => (
            <Option key={l}>{l}</Option>
          ))}
        </Select>
        {hierarchical && (
          <Button variant="outline" aria-pressed={showTree} onClick={() => browse(!tree)}>
            <FolderTree /> Hierarchy
          </Button>
        )}
        <Button variant="outline" onClick={() => expand(!filter)}>
          <SlidersHorizontal />
          Filter & sort{v.filters.length > 0 && ` (${v.filters.length})`}
        </Button>
        <Button
          variant="ghost"
          disabled={
            !can.allow(d.slug, 'views.create') &&
            !(saved && (can.allow(d.slug, 'views.update') || can.allow(d.slug, 'views.delete')))
          }
          onClick={() => save(!saving)}
        >
          <BookmarkPlus />
          Save view
        </Button>
        <small className="ml-auto">
          {count !== rows.length ? `${count} of ` : ''}
          {rows.length} {rows.length === 1 ? 'record' : 'records'}
        </small>
      </div>
      {filter && (
        <div className="stack panel mb-4">
          {v.filters.map((f, i) => (
            <div className="row" key={i}>
              <Filter
                d={d}
                f={f}
                set={(next) => set({ ...v, filters: v.filters.map((x, j) => (i === j ? next : x)) })}
              />
              <IconButton
                title="Remove filter"
                onClick={() => set({ ...v, filters: v.filters.filter((x) => x !== f) })}
              >
                <X />
              </IconButton>
            </div>
          ))}
          <div className="row tools wrap">
            <Button
              variant="outline"
              onClick={() =>
                set({ ...v, filters: [...v.filters, { field: 'title', op: 'contains', value: '' }] })
              }
            >
              <Plus />
              Filter
            </Button>
            <Select
              aria-label="Sort"
              value={v.sort}
              onValueChange={(choice) => set({ ...v, sort: choice })}
            >
              <Option value="">Sort by</Option>
              {['title', 'created', 'updated', ...d.fields.map((f) => f.key)].map((k) => (
                <Option key={k}>{k}</Option>
              ))}
            </Select>
            <IconButton title="Reverse order" onClick={() => set({ ...v, desc: !v.desc })}>
              {v.desc ? <ArrowDown /> : <ArrowUp />}
            </IconButton>
            <Select
              aria-label="Group by"
              value={v.group}
              onValueChange={(choice) => set({ ...v, group: choice })}
            >
              <Option value="">Group by</Option>
              {d.fields.map((f) => (
                <Option value={f.key} key={f.key}>
                  {f.label}
                </Option>
              ))}
            </Select>
          </div>
          {!showTree && v.layout === 'Table' && (
            <div className="row wrap">
              Columns{' '}
              {d.fields.map((f) => (
                <label key={f.key} className="row">
                  <Checkbox
                    checked={!v.columns.length || v.columns.includes(f.key)}
                    onChange={(e) =>
                      set({
                        ...v,
                        columns: e.target.checked
                          ? [...v.columns, f.key]
                          : (v.columns.length
                              ? v.columns
                              : ['title', ...d.fields.map((x) => x.key)]
                            ).filter((x) => x !== f.key),
                      })
                    }
                  />
                  {f.label}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
      {saving && (
        <div className="row mb-4 wrap">
          <Input
            style={{ maxWidth: '18em' }}
            aria-label="View name"
            value={v.label}
            onChange={(e) => set({ ...v, label: e.target.value })}
          />
          <Button
            disabled={!can.allow(d.slug, saved ? 'views.update' : 'views.create')}
            onClick={() => store()}
          >
            Save
          </Button>
          {saved && (
            <>
              <Button
                variant="outline"
                disabled={!can.allow(d.slug, 'views.create')}
                onClick={() => store(true)}
              >
                Save a copy
              </Button>
              <IconButton
                title="Delete view"
                disabled={!can.allow(d.slug, 'views.delete')}
                onClick={() => {
                  run(
                    api
                      .deleteView(v.id)
                      .then(refresh)
                      .then(() => go('object/' + d.slug)),
                  )
                }}
              >
                <Trash2 />
              </IconButton>
            </>
          )}
        </div>
      )}
      <DataView d={d} v={v} hierarchy={showTree} />
    </div>
  )
}
export function DataView({ d, v, hierarchy = false }: { d: Definition; v: View; hierarchy?: boolean }) {
  const can = useCapabilities()
  const w = useWorkspace()
  if (d.slug !== v.kind || !enabledLayouts(d).includes(v.layout)) return <p>View unavailable.</p>
  const source = active(w, d.slug)
  const filtered = select(computeRows(source, d, w.records), v)
  // Computed values are read-only. Row actions must work from the stored record.
  const rawRows = new Map(source.map((r) => [r.id, r]))
  if (hierarchy) return <Hierarchy d={d} rows={filtered.map((row) => rawRows.get(row.id) ?? row)} />
  const rows = v.layout === 'Table' ? filtered : filtered.map((row) => rawRows.get(row.id) ?? row)
  if (!rows.length)
    return (
      <div className="empty">
        No matching records.
        {can.createKind(d.slug) && (
          <Button size="sm" variant="outline" onClick={() => show('create', d.slug)}>
            <Plus />
            Add {d.singular.toLowerCase()}
          </Button>
        )}
      </div>
    )
  const Renderer = viewRegistry[v.layout]
  return <Renderer d={d} v={v} rows={rows} rawRows={rawRows} filtered={filtered} />
}
type ViewProps = {
  d: Definition
  v: View
  rows: Entry[]
  rawRows: Map<string, Entry>
  filtered: Entry[]
}
const viewRegistry = {
  Table: Grid,
  List: ({ rows, d }: ViewProps) => <RecordList rows={rows} definition={d} />,
  Graph: ({ rows }: ViewProps) => <NetworkView rows={rows} />,
  Canvas: ({ rows }: ViewProps) => <NetworkView rows={rows} canvas />,
  Calendar: DatedView,
  Timeline: DatedView,
  Board,
  Gallery,
} satisfies Record<View['layout'], (p: ViewProps) => React.ReactNode>
function DatedView({ d, v, rows }: ViewProps) {
  const group = d.fields.find((f) => f.key === v.group)
  const date = d.fields.find((f) => f.type === 'date')
  const field = group?.type === 'date' ? group : date
  if (!field) return <p>Add a date property to use this view.</p>
  if (v.layout === 'Calendar') return <Calendar rows={rows} field={field.key} />
  return <Timeline rows={rows} field={field} />
}
function Board({ d, v, rawRows, filtered }: ViewProps) {
  const can = useCapabilities()
  const group = d.fields.find((f) => f.key === v.group)
  const choice = group && fieldTypes[group.type].editor === 'choice' ? group : undefined
  const [drop, preview] = useState<string | null>(null)
  const buckets = new Map<string, Entry[]>((choice?.options ?? []).map((o) => [o, []]))
  for (const r of filtered) {
    const key = valueText(r.data[v.group])
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key)?.push(r)
  }
  return (
    <div className="board">
      {Array.from(buckets, ([key, cards]) => (
        <section
          key={key}
          className={drop === key ? 'dropTarget' : ''}
          onDragOver={(e) => {
            e.preventDefault()
            preview(key)
          }}
          onDragLeave={() => preview(null)}
          onDrop={(e) => {
            preview(null)
            const r = rawRows.get(e.dataTransfer.getData('text/plain'))
            if (r && choice && can.edit(r.id) && can.field(r.kind, choice.key))
              change(r, { data: assign(r.data, choice, key) })
          }}
        >
          <div className="row between">
            <h2>
              {key || 'Unassigned'} <small>{cards.length}</small>
            </h2>
            {choice && can.createKind(d.slug) && (
              <IconButton
                title={'Add to ' + (key || 'Unassigned')}
                onClick={() =>
                  show('create', d.slug + '::' + choice.key + ':' + encodeURIComponent(key))
                }
              >
                <Plus />
              </IconButton>
            )}
          </div>
          {cards.map((r) => (
            <div
              draggable={!!choice && can.edit(r.id) && can.field(r.kind, choice.key)}
              key={r.id}
              className="boardCard stack"
              onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)}
              onDragEnd={() => preview(null)}
            >
              <div className="row">
                {r.kind === 'tasks' ? <TaskCheck r={rawRows.get(r.id) ?? r} /> : <Glyph record={r} />}
                <Action className="growText" onClick={() => openRecord(r.id)}>
                  {r.title}
                </Action>
              </div>
              <RecordSummary d={d} r={r} />
              {choice && can.edit(r.id) && can.field(r.kind, choice.key) && (
                <Select
                  aria-label={'Move ' + r.title}
                  value={key}
                  onValueChange={(value) => {
                    const raw = rawRows.get(r.id)
                    if (raw) change(raw, { data: assign(raw.data, choice, value) })
                  }}
                >
                  {!choice.required && <Option value="">Unassigned</Option>}
                  {choice.options.map((x) => (
                    <Option key={x}>{x}</Option>
                  ))}
                </Select>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
function Gallery({ rows, d }: ViewProps) {
  const can = useCapabilities()
  const photo = d.fields.find((x) => x.type === 'photo')
  const thumbnail = (r: Entry) =>
    photo && can.download(r.kind) ? fileUrl(r.data[photo.key]) : undefined
  return (
    <div className="gallery">
      {rows.map((r) => (
        <Action key={r.id} className="panel stack" onClick={() => openRecord(r.id)}>
          {thumbnail(r) ? (
            <img
              alt=""
              loading="lazy"
              className="photoValue"
              data-shape={photoShape(d)}
              src={thumbnail(r)}
            />
          ) : (
            <Glyph record={r} tile size={22} />
          )}
          <strong>{r.title}</strong>
          {r.body && <small className="excerpt">{excerpt(r.body)}</small>}
          <RecordSummary d={d} r={r} />
        </Action>
      ))}
    </div>
  )
}
