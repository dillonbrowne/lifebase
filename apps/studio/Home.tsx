import { Action, Checkbox, Button, IconButton, Menu, Item, Select, Option } from '../../packages/ui'
import { useState } from 'react'
import {
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheckBig,
  Clock3,
  Ellipsis,
  FolderKanban,
  Plus,
  SquarePen,
  Star,
  Trash2,
  Copy,
  PanelRight,
  SunMedium,
  CalendarDays,
  SlidersHorizontal,
} from 'lucide-react'
import { day, shift, type Entry, type Definition } from '../../packages/contracts'
import { RecordSummary } from './records/RecordSummary'
import { valueText } from '../../packages/contracts/structured'
import { isGroup } from '../../packages/contracts/structured'
import { mapped } from '../../packages/contracts/productivity'
import {
  active,
  ago,
  api,
  change,
  go,
  Glyph,
  last,
  recentRecords,
  openRecord,
  refresh,
  run,
  show,
  useStudio,
  useWorkspace,
} from './store'
import { toast } from 'sonner'
import { useCapabilities } from './Capabilities'

function trash(r: Entry, undo: boolean) {
  run(
    api.trash(r.id).then(async (saved) => {
      await refresh()
      if (location.hash.includes(r.id)) go('trash')
      toast('Moved to trash', {
        ...(undo ? { action: { label: 'Undo', onClick: () => change(saved, { trashed: false }) } } : {}),
      })
    }),
  )
}
export function Actions({ r }: { r: Entry }) {
  const can = useCapabilities()
  return (
    <Menu
      trigger={
        <IconButton title={`Options for ${r.title}`}>
          <Ellipsis size={17} />
        </IconButton>
      }
    >
      <Item onClick={() => change(r, { favorite: !r.favorite })}>
        <Star />
        {r.favorite ? 'Remove from favorites' : 'Add to favorites'}
      </Item>
      <Item
        onClick={() => {
          navigator.clipboard
            .writeText(location.href.split('#')[0] + '#/page/' + r.id)
            .then(() => toast.success('Link copied'))
            .catch(() => toast.error('Clipboard unavailable'))
        }}
      >
        <Copy />
        Copy link
      </Item>
      {can.createKind(r.kind) && can.allow(r.kind, 'records.duplicate') && (
        <Item
          onClick={() =>
            run(
              api.duplicate(r.id).then(async (copy) => {
                await refresh()
                openRecord(copy.id)
              }),
            )
          }
        >
          <Copy />
          Duplicate
        </Item>
      )}
      {can.allow(r.kind, 'records.history.read') && (
        <Item onClick={() => show('history', r.id)}>
          <Clock3 />
          History
        </Item>
      )}
      {can.modify(r.id) && can.allow(r.kind, 'records.archive') && (
        <Item onClick={() => trash(r, can.allow(r.kind, 'records.restore'))}>
          <Trash2 />
          Move to trash
        </Item>
      )}
    </Menu>
  )
}
export function TaskCheck({ r }: { r: Entry }) {
  const can = useCapabilities()
  const done = r.data['status'] === 'Done'
  return (
    <Action
      className={'taskCheck' + (done ? ' done' : '')}
      aria-label={`${done ? 'Reopen' : 'Complete'} ${r.title}`}
      aria-pressed={done}
      disabled={!can.edit(r.id) || !can.field(r.kind, 'status')}
      onClick={() => change(r, { data: { ...r.data, status: done ? 'To do' : 'Done' } })}
    >
      {done && <Check size={13} strokeWidth={3} />}
    </Action>
  )
}
export function RecordRow({
  r,
  split = false,
  definition,
}: {
  r: Entry
  split?: boolean
  definition?: Definition | undefined
}) {
  const can = useCapabilities()
  return (
    <div className="row listRow">
      {r.kind === 'tasks' ? <TaskCheck r={r} /> : <Glyph record={r} />}
      <div className="recordHeading">
        <Action className="growText" onClick={() => openRecord(r.id)}>
          {r.title}
        </Action>
        {definition && <RecordSummary r={r} d={definition} />}
      </div>
      {r.trashed ? (
        <Button
          disabled={!can.modify(r.id) || !can.allow(r.kind, 'records.restore')}
          size="sm"
          variant="outline"
          onClick={() => change(r, { trashed: false })}
        >
          Restore
        </Button>
      ) : (
        <>
          <small>{ago(r.updated)}</small>
          {split && (
            <IconButton title="Open alongside" onClick={() => useStudio.setState({ split: r.id })}>
              <PanelRight />
            </IconButton>
          )}
          <Actions r={r} />
        </>
      )}
    </div>
  )
}
export function RecordList({
  rows,
  definition,
  inbox = false,
  split = false,
}: {
  rows: Entry[]
  definition?: Definition
  inbox?: boolean
  split?: boolean
}) {
  const [limit, more] = useState(80)
  const can = useCapabilities()
  return (
    <>
      {rows.slice(0, limit).map((r) =>
        inbox && can.edit(r.id) && can.field(r.kind, '$tags') ? (
          <div key={r.id} className="row">
            <IconButton
              title="Mark processed"
              onClick={() => change(r, { tags: r.tags.filter((tag) => tag !== 'inbox') })}
            >
              <Check />
            </IconButton>
            <RecordRow r={r} />
          </div>
        ) : (
          <RecordRow key={r.id} r={r} split={split} definition={definition} />
        ),
      )}
      {rows.length > limit && (
        <Button variant="outline" size="sm" onClick={() => more(limit + 80)}>
          Show more ({rows.length - limit} remaining)
        </Button>
      )}
    </>
  )
}
export function Recent() {
  const can = useCapabilities()
  const w = useWorkspace()
  const recent = recentRecords(active(w), 4)
  return (
    <section className="recent">
      <div className="sectionHead">
        <h2>
          <Clock3 />
          Recently opened
        </h2>
        <Action className="more" onClick={() => go('recent')}>
          View all <ChevronRight />
        </Action>
      </div>
      <div className="recentGrid">
        {recent.map((r) => (
          <div key={r.id} className="recentCard">
            <Action onClick={() => openRecord(r.id)}>
              <Glyph record={r} tile size={21} />
              <strong>{r.title}</strong>
              <span className="meta">
                {w.objects.find((x) => x.slug === r.kind)?.singular}
                <i /> {ago(last(r))}
              </span>
            </Action>
            <Actions r={r} />
          </div>
        ))}
      </div>
      {!recent.length && !can.create && <p className="muted">Pages shared with you will appear here.</p>}
      {!recent.length && can.create && (
        <Button variant="outline" onClick={() => show('create', 'notes')}>
          <Plus />
          Create your first page
        </Button>
      )}
    </section>
  )
}
export function Tasks() {
  const can = useCapabilities()
  const w = useWorkspace(),
    today = day()
  const [tab, set] = useState('Upcoming')
  const tasks = active(w, 'tasks')
    .filter(
      (x) =>
        (tab === 'Completed') === (x.data['status'] === 'Done') &&
        (tab !== 'Today' || x.data['due'] === today),
    )
    .sort((a, b) => valueText(a.data['due'] ?? 'z').localeCompare(valueText(b.data['due'] ?? 'z')))
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2>
          <CircleCheckBig />
          My tasks
        </h2>
        <div className="row gap-1">
          <Menu
            trigger={
              <Button variant="ghost" size="sm">
                {tab}
                <ChevronDown size={14} />
              </Button>
            }
          >
            {['Upcoming', 'Today', 'Completed'].map((label) => (
              <Item key={label} onClick={() => set(label)}>
                {label}
              </Item>
            ))}
          </Menu>
          {can.createKind('tasks') && (
            <IconButton title="New task" onClick={() => show('create', 'tasks')}>
              <Plus />
            </IconButton>
          )}
        </div>
      </div>
      {tasks.slice(0, 5).map((r) => {
        const due = valueText(r.data['due'])
        const projects = r.data['project']
        const project = active(w, 'projects').find(
          (x) => Array.isArray(projects) && projects.includes(x.id),
        )
        return (
          <div key={r.id} className="row taskLine">
            <TaskCheck r={r} />
            <Action className="growText" onClick={() => openRecord(r.id)}>
              {r.title}
            </Action>
            {project && (
              <Action className={`pill ${project.cover}`} onClick={() => openRecord(project.id)}>
                {project.title}
              </Action>
            )}
            {due && (
              <span className={'due ' + (due < today ? 'late' : due === today ? 'today' : '')}>
                <CalendarDays size={13} />
                {due === today
                  ? 'Today'
                  : due === shift(1)
                    ? 'Tomorrow'
                    : new Date(due + 'T12:00').toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
              </span>
            )}
          </div>
        )
      })}
      {!tasks.length && <p className="muted">No {tab.toLowerCase()} tasks.</p>}
      <Action className="more footerLink" onClick={() => go('object/tasks')}>
        View all tasks <ArrowUpRight />
      </Action>
    </section>
  )
}
export function Projects() {
  const can = useCapabilities()
  const w = useWorkspace()
  const rows = active(w, 'projects').filter((x) => x.data['status'] === 'Active')
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2>
          <FolderKanban />
          Active projects
        </h2>
        {can.createKind('projects') && (
          <IconButton title="New project" onClick={() => show('create', 'projects')}>
            <Plus />
          </IconButton>
        )}
      </div>
      {rows.slice(0, 3).map((r) => (
        <Action key={r.id} className="row projectLine" onClick={() => openRecord(r.id)}>
          <Glyph record={r} tile size={20} />
          <span className="grow min-w-0">
            <span className="row between">
              <strong className="truncate">{r.title}</strong>
              <small>{Number(r.data['progress'] ?? 0)}%</small>
            </span>
            <span className="track">
              <span
                style={{
                  width: `${Number(r.data['progress'] ?? 0)}%`,
                }}
              />
            </span>
          </span>
        </Action>
      ))}
      {!rows.length && <p className="muted">Set a project to Active to track its progress.</p>}
      <Action className="more footerLink" onClick={() => go('object/projects')}>
        View all projects <ArrowUpRight />
      </Action>
    </section>
  )
}
export function Home() {
  const can = useCapabilities()
  const w = useWorkspace(),
    [date] = useState(() => new Date()),
    h = date.getHours()
  const widgets = w.prefs.widgets.filter((id) =>
    ['Tasks', 'Projects', 'Goals'].includes(id)
      ? can.allow(id.toLowerCase(), 'records.read')
      : Object.hasOwn(registry, id) || w.views.some((v) => v.id === id),
  )
  const lines: string[][] = []
  for (const id of widgets) {
    const last = lines.at(-1)
    if (
      last?.length === 1 &&
      !w.prefs.fullWidth.includes(last[0] ?? '') &&
      !w.prefs.fullWidth.includes(id)
    )
      last.push(id)
    else lines.push([id])
  }
  return (
    <div className="home">
      <header className={w.prefs.landscape ? 'landscape' : 'landscape plain'}>
        <div className="row date">
          <SunMedium size={18} />
          {date.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          })}
        </div>
        <h1>
          Good {h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, {w.prefs.name.split(' ')[0]}
        </h1>
        {can.create ? (
          <Button size="sm" variant="outline" onClick={() => show('capture', 'notes')}>
            <SquarePen size={15} />
            Quick capture <kbd>⌘ {w.prefs.shortcuts.capture.toUpperCase()}</kbd>
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => go('shared')}>
            Shared with me
          </Button>
        )}
      </header>
      {lines.map((line) => (
        <div key={line.join(':')} className="columns">
          {line.map((id) => {
            const Widget = Object.hasOwn(registry, id)
              ? registry[id as keyof typeof registry]
              : undefined
            return Widget ? <Widget key={id} /> : <HomeView key={id} id={id} />
          })}
        </div>
      ))}
      <Action
        disabled={!can.global('dashboards.manage')}
        className="more customize"
        onClick={() => show('layout')}
      >
        <SlidersHorizontal /> Customize home
      </Action>
    </div>
  )
}
import { computeRows, select } from '../../packages/core/query'
function RecordWidget({ title, rows }: { title: string; rows: Entry[] }) {
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2>{title}</h2>
      </div>
      {rows.slice(0, 6).map((r) => (
        <RecordRow key={r.id} r={r} />
      ))}
      {!rows.length && <p className="muted mb-4">Nothing here yet.</p>}
    </section>
  )
}
function Favorites() {
  return <RecordWidget title="Favorites" rows={active(useWorkspace()).filter((r) => r.favorite)} />
}
function Agenda() {
  const items = active(useWorkspace()).filter(
    (r) => r.data['status'] !== 'Done' && valueText(r.data['due'] ?? r.data['date']) === day(),
  )
  return <RecordWidget title="Today’s agenda" rows={items} />
}
function Activity() {
  return <RecordWidget title="Recently updated" rows={active(useWorkspace())} />
}
function Goals() {
  return <RecordWidget title="Goals" rows={active(useWorkspace(), 'goals')} />
}
function Timeline() {
  const w = useWorkspace()
  const [offset, move] = useState(0)
  const [kind, choose] = useState('all')
  const start = shift(offset),
    end = shift(offset + 6)
  const objects = w.objects.filter(
    (d) => d.enabled && d.fields.some((f) => f.type === 'date' || f.type === 'datetime'),
  )
  const fields = new Map(
    objects
      .filter((d) => kind === 'all' || kind === d.slug)
      .map((d) => [d.slug, d.fields.filter((f) => f.type === 'date' || f.type === 'datetime')]),
  )
  const events = active(w)
    .flatMap((r) =>
      (fields.get(r.kind) ?? []).flatMap((f) => {
        const value = valueText(r.data[f.key])
        const date = value.slice(0, 10)
        return date >= start && date <= end ? [{ r, f, value }] : []
      }),
    )
    .sort((a, b) => a.value.localeCompare(b.value) || a.r.title.localeCompare(b.r.title))
  const [size, more] = useState(12)
  return (
    <section className="panel stack">
      <div className="sectionHead wrap">
        <h2>Timeline</h2>
        <Select aria-label="Timeline object" value={kind} onValueChange={choose}>
          <Option value="all">All objects</Option>
          {objects.map((d) => (
            <Option key={d.slug} value={d.slug}>
              {d.label}
            </Option>
          ))}
        </Select>
      </div>
      <div className="row wrap between">
        <Button size="sm" variant="ghost" onClick={() => move(offset - 7)}>
          Previous week
        </Button>
        <Button size="sm" variant="outline" onClick={() => move(0)}>
          Today
        </Button>
        <Button size="sm" variant="ghost" onClick={() => move(offset + 7)}>
          Next week
        </Button>
      </div>
      <small>
        {start} – {end}
      </small>
      {events.slice(0, size).map(({ r, f, value }) => (
        <Action className="row wrap" key={r.id + f.key} onClick={() => openRecord(r.id)}>
          <Glyph record={r} />
          <span className="grow truncate">{r.title}</span>
          <small>
            {f.label} · {value.replace('T', ' ')}
          </small>
        </Action>
      ))}
      {events.length > size && (
        <Button variant="ghost" onClick={() => more(size + 12)}>
          Show more dates
        </Button>
      )}
      {!events.length && <p className="muted">No dates in this week.</p>}
    </section>
  )
}
function Checklists() {
  const w = useWorkspace()
  const sets = w.objects
    .filter((d) => d.enabled && d.module?.source !== 'checklist_templates')
    .flatMap((d) => {
      const keys = d.fields.filter((f) => f.type === 'checklist')
      return keys.length
        ? active(w, d.slug).flatMap((r) =>
            keys.flatMap((f) => {
              const value = r.data[f.key]
              if (!isGroup(value)) return []
              const left = value.rows.filter((x) => !x['done']).length
              return left ? [{ r, f, left }] : []
            }),
          )
        : []
    })
  return (
    <section className="panel stack">
      <h2>Open checklists</h2>
      {sets.slice(0, 8).map(({ r, f, left }) => (
        <Action key={r.id + f.key} className="row between" onClick={() => openRecord(r.id)}>
          <span className="truncate">{r.title}</span>
          <small>{left} left</small>
        </Action>
      ))}
      {!sets.length && <p className="muted">All caught up.</p>}
    </section>
  )
}
function Renewals() {
  const w = useWorkspace()
  const due = w.objects
    .filter((d) => d.enabled)
    .flatMap((d) => {
      const keys = ['renewal', 'expires', 'payment_due', 'follow_up']
        .map((k) => mapped(d, k))
        .filter((k) => d.fields.some((f) => f.key === k && f.type === 'date'))
      return keys.length
        ? active(w, d.slug).flatMap((r) =>
            keys.flatMap((k) => {
              const date = valueText(r.data[k])
              return date && date <= shift(30) ? [{ r, k, date }] : []
            }),
          )
        : []
    })
    .sort((a, b) => a.date.localeCompare(b.date))
  return (
    <section className="panel stack">
      <h2>Renewals & follow-ups</h2>
      {due.slice(0, 8).map(({ r, k, date }) => (
        <Action className="row between" key={r.id + k} onClick={() => openRecord(r.id)}>
          <span className="truncate">{r.title}</span>
          <small>
            {date < day() ? 'Overdue · ' : ''}
            {date}
          </small>
        </Action>
      ))}
      {!due.length && <p className="muted">Nothing due in the next 30 days.</p>}
    </section>
  )
}
const registry = {
  Recent,
  Tasks,
  Projects,
  Favorites,
  Agenda,
  Activity,
  Goals,
  Timeline,
  Checklists,
  Renewals,
}
function HomeView({ id }: { id: string }) {
  const w = useWorkspace(),
    v = w.views.find((x) => x.id === id)
  const d = w.objects.find((x) => x.slug === v?.kind)
  if (!d || !v) return null
  const rows = new Map(active(w, d.slug).map((r) => [r.id, r]))
  const matches = select(computeRows([...rows.values()], d, w.records), v)
  return (
    <section className="panel">
      <div className="sectionHead">
        <h2>
          <Action onClick={() => go('view/' + id)}>{v.label}</Action>
        </h2>
      </div>
      {matches.slice(0, 8).map((r) => (
        <RecordRow key={r.id} r={rows.get(r.id) ?? r} />
      ))}
    </section>
  )
}
export function Layout() {
  const w = useWorkspace()
  const [prefs, set] = useState(w.prefs)
  const widgets = prefs.widgets
  const order = [...new Set([...widgets, ...Object.keys(registry), ...w.views.map((v) => v.id)])]
  function move(id: string, to: number) {
    const next = widgets.filter((x) => x !== id)
    next.splice(to, 0, id)
    set({ ...prefs, widgets: next })
  }
  return (
    <div className="stack">
      <label className="row">
        <Checkbox
          checked={prefs.landscape}
          onChange={(e) => set({ ...prefs, landscape: e.target.checked })}
        />
        Landscape cover
      </label>
      {order.map((id, i) => {
        const enabled = widgets.includes(id)
        const label = w.views.find((v) => v.id === id)?.label ?? id
        return (
          <div
            className="row"
            key={id}
            draggable={enabled}
            onDragStart={(e) => e.dataTransfer.setData('text/plain', id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const from = e.dataTransfer.getData('text/plain')
              if (widgets.includes(from)) move(from, i)
            }}
          >
            <GripVertical size={15} className="muted" />
            <label className="row growText">
              <Checkbox
                checked={enabled}
                onChange={(e) =>
                  set({
                    ...prefs,
                    widgets: e.target.checked ? [...widgets, id] : widgets.filter((x) => x !== id),
                  })
                }
              />
              {label}
            </label>
            {enabled && (
              <>
                <label className="row">
                  <Checkbox
                    checked={prefs.fullWidth.includes(id)}
                    onChange={(e) =>
                      set({
                        ...prefs,
                        fullWidth: e.target.checked
                          ? [...prefs.fullWidth, id]
                          : prefs.fullWidth.filter((x) => x !== id),
                      })
                    }
                  />
                  Full width
                </label>
                <IconButton
                  title={'Move ' + label + ' up'}
                  disabled={!i}
                  onClick={() => move(id, i - 1)}
                >
                  <ArrowUp />
                </IconButton>
                <IconButton
                  title={'Move ' + label + ' down'}
                  disabled={i === widgets.length - 1}
                  onClick={() => move(id, i + 1)}
                >
                  <ArrowDown />
                </IconButton>
              </>
            )}
          </div>
        )
      })}
      <Button
        onClick={() =>
          run(
            api
              .configure({ prefs })
              .then(refresh)
              .then(() => show(null)),
          )
        }
      >
        Save home
      </Button>
    </div>
  )
}
