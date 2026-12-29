import { RecordSummary } from './records/RecordSummary'
import { tabStorage } from '../../packages/ui/storage'
import { excerpt } from './records/summary'
import { Codex } from './Productivity'
import { findFeature } from '../../packages/contracts/features'
import { InventoryActions } from './Inventory'
import { DailyMacros } from './Nutrition'
import { TrainingSurface } from './training/Surface'
import { isInventory } from '../../packages/contracts/inventory'
import { Hierarchy, hierarchyKey } from './Hierarchy'
import { valueText } from '../../packages/contracts/structured'
import { useCapabilities } from './Capabilities'
import { NetworkView } from './NetworkView'
export { NetworkView } from './NetworkView'
import { Calendar, Timeline } from './Calendar'
import { Select, Option, Input, Checkbox, Action, Button, IconButton } from '../../packages/ui'
import { lazy, Suspense, useState } from 'react'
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
import { Filter } from './records/Filter'
import { defaultView, missingRelation, newFilter, viewRows } from './records/view'
import {
  useWorkspace,
  active,
  activeById,
  change,
  show,
  openRecord,
  daily,
  Glyph,
  go,
  api,
  refresh,
  run,
} from './store'
import { useKept } from './navigation'
import { assign, fileUrl, photoShape } from './Fields'
import { RecordList, TaskCheck, savePins } from './Home'

export function Collection({ d, saved }: { d: Definition; saved: View | undefined }) {
  const can = useCapabilities()
  const w = useWorkspace()
  const [current, set] = useKept('view', () => saved ?? defaultView(d))
  const v = enabledLayouts(d).includes(current.layout) ? current : { ...current, layout: d.layout }
  const [filter, expand] = useState(false)
  const treeKey = hierarchyKey(d.slug)
  const [tree, setTree] = useState(() => (saved ? !!saved.hierarchy : tabStorage.get(treeKey) === '1'))
  function browse(next: boolean) {
    setTree(next)
    if (!saved) tabStorage.set(treeKey, next ? '1' : '0')
  }
  const hierarchical = hierarchyEnabled(d)
  const showTree = hierarchical && tree
  const [saving, save] = useState(false)
  const rows = active(w, d.slug)
  const pins = w.prefs.shortcutsHome ?? []
  const pinned = pins.includes(d.slug)
  const result = viewRows(rows, d, v, w.records)
  const count = result.filtered.length
  const macros = findFeature(d, 'macros')
  const [macroDate, selectDate] = useKept(macros && `macros:${d.slug}`, () => '')
  const dateKey = macros?.fields['date']
  const createKind =
    macroDate && dateKey && can.field(d.slug, dateKey) ? `${d.slug}::${dateKey}:${macroDate}` : d.slug
  const incomplete = v.filters.some((f) => missingRelation(d, f))
  const dated = v.layout === 'Calendar' || v.layout === 'Timeline'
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
          <Button onClick={() => show('create', createKind)}>
            <Plus />
            New {d.singular.toLowerCase()}
          </Button>
        )}
      </div>
      {findFeature(d, 'standards') && <Codex kind={d.slug} />}
      {findFeature(d, 'daily') && can.createKind(d.slug) && (
        <Button variant="outline" onClick={() => daily(w, d.slug)}>
          Open today
        </Button>
      )}
      {isInventory(d) && <InventoryActions d={d} />}
      <TrainingSurface d={d} rows={result.filtered} />
      {macros && (
        <DailyMacros
          feature={macros}
          records={result.filtered}
          selected={macroDate}
          select={selectDate}
        />
      )}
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
        <Button variant="outline" aria-expanded={filter} onClick={() => expand(!filter)}>
          <SlidersHorizontal />
          Filter & sort{v.filters.length > 0 && ` (${v.filters.length})`}
        </Button>
        <Button
          variant="ghost"
          aria-expanded={saving}
          disabled={
            !can.allow(d.slug, 'views.create') &&
            !(saved && (can.allow(d.slug, 'views.update') || can.allow(d.slug, 'views.delete')))
          }
          onClick={() => save(!saving)}
        >
          <BookmarkPlus />
          Save view
        </Button>
        {!can.studio && !w.prefs.hideShortcuts && (
          <Button
            variant="ghost"
            disabled={!pinned && pins.length >= 12}
            onClick={() => savePins(pinned ? pins.filter((s) => s !== d.slug) : [...pins, d.slug])}
          >
            {pinned ? 'Unpin from Home' : 'Pin to Home'}
          </Button>
        )}
        <small className="ml-auto">
          {count !== rows.length ? `${count} of ` : ''}
          {rows.length} {rows.length === 1 ? 'record' : 'records'}
        </small>
      </div>
      {filter && (
        <div className="stack panel viewOptions mb-4">
          {v.filters.map((f, i) => (
            <div className="row filterRow" key={i}>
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
          {incomplete && (
            <small role="status">Choose a linked record or remove the filter before saving.</small>
          )}
          <div className="row viewActions wrap">
            <Button
              variant="outline"
              onClick={() => set({ ...v, filters: [...v.filters, newFilter()] })}
            >
              <Plus />
              Filter
            </Button>
            <div className="row sortOrder">
              <Select aria-label="Sort" value={v.sort} onValueChange={(sort) => set({ ...v, sort })}>
                <Option value="">Sort by</Option>
                <Option value="title">Title</Option>
                <Option value="created">Created</Option>
                <Option value="updated">Updated</Option>
                {d.fields.map((f) => (
                  <Option key={f.key} value={f.key}>
                    {f.label}
                  </Option>
                ))}
              </Select>
              <IconButton
                title="Reverse order"
                disabled={!v.sort}
                aria-pressed={v.desc}
                onClick={() => set({ ...v, desc: !v.desc })}
              >
                {v.desc ? <ArrowDown /> : <ArrowUp />}
              </IconButton>
            </div>
            {!showTree && (dated || v.layout === 'Board') && (
              <label className="row groupField">
                {dated ? 'Date' : 'Group by'}
                <Select
                  aria-label={dated ? 'Date field' : 'Group by'}
                  value={dated ? (dateField(d, v)?.key ?? '') : v.group}
                  onValueChange={(group) => set({ ...v, group })}
                >
                  {!dated && <Option value="">None</Option>}
                  {d.fields
                    .filter((f) => !dated || f.type === 'date')
                    .map((f) => (
                      <Option value={f.key} key={f.key}>
                        {f.label}
                      </Option>
                    ))}
                </Select>
              </label>
            )}
          </div>
          {!showTree && v.layout === 'Table' && (
            <fieldset className="viewColumns">
              <legend>Columns</legend>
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
            </fieldset>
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
            disabled={
              incomplete ||
              !v.label.trim() ||
              !can.allow(d.slug, saved ? 'views.update' : 'views.create')
            }
            onClick={() => store()}
          >
            Save
          </Button>
          {saved && (
            <>
              <Button
                variant="outline"
                disabled={incomplete || !v.label.trim() || !can.allow(d.slug, 'views.create')}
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
      <DataView d={d} v={v} hierarchy={showTree} result={result} createKind={createKind} />
    </div>
  )
}
export function DataView({
  d,
  v,
  hierarchy = false,
  result,
  createKind = d.slug,
}: {
  d: Definition
  v: View
  hierarchy?: boolean
  result?: ReturnType<typeof viewRows>
  createKind?: string
}) {
  const can = useCapabilities()
  const w = useWorkspace()
  if (d.slug !== v.kind || !enabledLayouts(d).includes(v.layout)) return <p>View unavailable.</p>
  const { filtered, stored, rawRows } = result ?? viewRows(active(w, d.slug), d, v, w.records)
  if (hierarchy) return <Hierarchy d={d} rows={stored} />
  const rows = v.layout === 'Table' ? filtered : stored
  if (!rows.length)
    return (
      <div className="empty">
        {active(w, d.slug).length
          ? 'No matching records.'
          : can.createKind(d.slug)
            ? `Add your first ${d.singular.toLowerCase()} to get started.`
            : `${d.label} shared with you will appear here.`}
        {can.createKind(d.slug) && (
          <Button size="sm" variant="outline" onClick={() => show('create', createKind)}>
            <Plus />
            Add {d.singular.toLowerCase()}
          </Button>
        )}
      </div>
    )
  const Renderer = viewRegistry[v.layout]
  return (
    <Suspense fallback={<p role="status">Loading view…</p>}>
      <Renderer d={d} v={v} rows={rows} rawRows={rawRows} filtered={filtered} />
    </Suspense>
  )
}
type ViewProps = {
  d: Definition
  v: View
  rows: Entry[]
  rawRows: Map<string, Entry>
  filtered: Entry[]
}
const viewRegistry = {
  Table: lazy(() => import('./Grid').then((m) => ({ default: m.Grid }))),
  List: ({ rows, d }: ViewProps) => <RecordList keep={'rows ' + d.slug} rows={rows} definition={d} />,
  Graph: ({ rows }: ViewProps) => <NetworkView rows={rows} />,
  Canvas: ({ rows }: ViewProps) => <NetworkView rows={rows} canvas />,
  Calendar: DatedView,
  Timeline: DatedView,
  Board,
  Gallery,
} satisfies Record<View['layout'], (p: ViewProps) => React.ReactNode>
function dateField(d: Definition, v: View) {
  const dates = d.fields.filter((f) => f.type === 'date')
  return dates.find((f) => f.key === v.group) ?? dates[0]
}
function DatedView({ d, v, rows }: ViewProps) {
  const field = dateField(d, v)
  if (!field) return <p>Add a date property to use this view.</p>
  if (v.layout === 'Calendar') return <Calendar rows={rows} field={field.key} />
  return <Timeline rows={rows} field={field} />
}
function Board({ d, v, rawRows, filtered }: ViewProps) {
  const can = useCapabilities()
  const w = useWorkspace()
  const group = d.fields.find((f) => f.key === v.group)
  function heading(key: string) {
    if (!key) return 'Unassigned'
    if (group?.type !== 'relation') return key
    return key
      .split(',')
      .map((id) => activeById(w, id, group.target)?.title ?? 'Unavailable record')
      .join(', ')
  }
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
              {heading(key)} <small>{cards.length}</small>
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
                {findFeature(d, 'completion') ? (
                  <TaskCheck r={rawRows.get(r.id) ?? r} />
                ) : (
                  <Glyph record={r} />
                )}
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
