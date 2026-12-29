import {
  DatePicker,
  confirmAction,
  Disclosure,
  DisclosureTitle,
  Input,
  Textarea,
  TextLink,
  Form,
  SearchPicker,
  Action,
  Button,
  Item,
  Menu,
  IconButton,
} from '../../packages/ui'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useDirectory } from './Sharing'
import { useCapabilities } from './Capabilities'
import { ChevronDown, Plus, Link2, X, Settings2, Check, PanelRight, ExternalLink } from 'lucide-react'
import {
  edge,
  hierarchyEnabled,
  folderPath,
  mentions,
  related,
  type Entry,
  type Patch,
} from '../../packages/contracts'
import { descendants } from '../../packages/contracts/hierarchy'
import { FolderField, Location } from './Hierarchy'
import { compute } from '../../packages/core/query'
import {
  api,
  active,
  activeById,
  useWorkspace,
  refresh,
  problem,
  unreachable,
  Glyph,
  show,
  openRecord,
  icons,
  Icon,
  run,
} from './store'
import { Properties, FieldValue } from './Fields'
import { Productivity } from './Productivity'
import { readField } from '../../packages/contracts/productivity'
import { useFeature } from '../../packages/contracts/features'
import type { Definition } from '../../packages/contracts'
import { RecordList, RecordRow } from './Home'
import { EditorArea } from './Editor'
import { ApiError } from '@lifebase/sdk'
import { currentDraft, draftStored, forgetDraft, recoverDraft, saveDraft } from './drafts'
import { acceptRecord } from './store'
import { patch as patchSchema, record as recordSchema } from '../../packages/contracts'
import { z } from 'zod'

// A title can be temporarily empty mid-edit; the API still requires a saved title.
const draftSchema = patchSchema.extend({ title: z.string().optional() })
// A saver with unsent changes outlives its page and keeps trying. Coming back picks up the same one.
const savers = new Map<string, ReturnType<typeof autosaver>>()
type Watcher = { status: (s: string) => void; replace: (r: Entry) => void }
function autosaver(key: string, r: Entry) {
  let watcher: Watcher | undefined
  const draft = currentDraft(key)
  let state = draft ? 'Not saved · Retry' : 'Saved'
  const status = (s: string) => {
    state = s
    watcher?.status(s)
  }
  const replace = (r: Entry) => watcher?.replace(r)
  // Unsent edits wait for the person and workspace they were made in.
  const owner = api.namespace
  let inFlight: Patch = {}
  let edited = false
  let conflict = false
  let warned = false
  const persistDraft = async (offline = false) => {
    const changes = { ...inFlight, ...pending }
    if (!Object.keys(changes).length) {
      warned = false
      await forgetDraft(key).catch(problem)
      return
    }
    const result = await saveDraft(key, { base: current, changes })
    if (result === 'superseded') return
    if (result === 'failed' && !warned)
      problem('Can’t save a draft on this device. Keep this tab open until the page says Saved.')
    warned = result === 'failed'
    if (offline && !saving) status(result === 'stored' ? 'Saved on this device' : 'Not saved · Retry')
  }
  let pending: Patch = draft?.changes ?? {},
    current = draft?.base ?? r,
    timer: ReturnType<typeof setTimeout> | undefined,
    saving = false
  async function send(patch: Patch) {
    try {
      return await api.update(current.id, { ...patch, version: current.version })
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409)) throw error
      const remote = await api.get(current.id)
      acceptRecord(remote)
      const keys = Object.keys({ ...patch, ...pending }) as (keyof Patch)[]
      if (
        remote.trashed ||
        remote.kind !== current.kind ||
        keys.some((k) => JSON.stringify(remote[k]) !== JSON.stringify(current[k]))
      )
        throw error
      // A change to another property (e.g. favoriting while typing) can be rebased.
      return api.update(current.id, { ...patch, version: remote.version })
    }
  }
  async function flush() {
    if (saving || conflict || !Object.keys(pending).length || api.namespace !== owner) return
    clearTimeout(timer)
    const patch = pending
    inFlight = patch
    pending = {}
    saving = true
    try {
      const before = current
      current = await send(patch)
      inFlight = {}
      void persistDraft()
      if (current.version > before.version + 1 && !Object.keys(pending).length) replace(current)
      acceptRecord(current)
      saving = false
      if (Object.keys(pending).length) await flush()
      else {
        status('Saved')
        if (!watcher) savers.delete(key)
      }
    } catch (err) {
      pending = { ...patch, ...pending }
      inFlight = {}
      saving = false
      if (unreachable(err)) {
        // A failed request changes neither the base nor the queued edits.
        // Retry unavailable storage without rewriting a saved draft every five seconds.
        if (draftStored(key)) status('Saved on this device')
        else void persistDraft(true)
        clearTimeout(timer)
        timer = setTimeout(() => void flush(), 5000)
        return
      }
      conflict = err instanceof ApiError && err.status === 409
      status(conflict ? 'Conflicting edits' : 'Not saved · Retry')
      problem(err)
    }
  }
  function schedule(p: Patch) {
    edited = true
    pending = { ...pending, ...p }
    void persistDraft()
    if (conflict) return
    status('Saving…')
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), 500)
  }
  function leave(e: BeforeUnloadEvent) {
    if (saving || Object.keys(pending).length) {
      e.preventDefault()
      void flush()
    }
  }
  function discard() {
    clearTimeout(timer)
    pending = {}
    conflict = false
    edited = true
    void persistDraft()
  }
  return {
    schedule,
    flush,
    leave,
    state: () => state,
    /** Reports to the open page. Returns the way to let go of it. */
    watch(next: Watcher) {
      watcher = next
      savers.set(key, this)
      return () => {
        watcher = undefined
        if (!saving && (conflict || !Object.keys(pending).length)) savers.delete(key)
      }
    },
    discard,
    async recover() {
      if (edited || saving) return
      const saved = await recoverDraft(key)
      if (!saved || edited || saving) return
      const base = recordSchema.parse(saved.base)
      if (base.id !== r.id) return
      const changes = draftSchema.parse(saved.changes)
      if (
        Object.entries(changes).every(
          ([k, v]) => JSON.stringify(r[k as keyof Entry]) === JSON.stringify(v),
        )
      ) {
        discard()
        current = r
        replace(r)
        status('Saved')
        return
      }
      conflict = r.version !== base.version || r.updated !== base.updated
      current = base
      pending = changes
      replace({ ...base, ...changes } as Entry)
      status(conflict ? 'Conflicting edits' : 'Recovered draft · Save')
    },
    sync(next: Entry) {
      if (
        !saving &&
        !Object.keys(pending).length &&
        (next.version !== current.version || next.updated !== current.updated)
      ) {
        current = next
        return true
      }
      return false
    },
  }
}
function Highlights({ r, d }: { r: Entry; d: Definition }) {
  const can = useCapabilities()
  const w = useWorkspace()
  const data = compute(r, d, w.records).data
  const chosen = (d.page.highlights ?? []).flatMap((k) =>
    d.fields.filter(
      (f) =>
        f.key === k &&
        data[k] !== undefined &&
        (f.type !== 'photo' || d.page.hidden.includes('Properties')),
    ),
  )
  if (!chosen.length) return null
  return (
    <div className="row wrap highlights">
      {chosen.map((f) => (
        <div key={f.key}>
          <small className="block">{f.label}</small>
          <FieldValue download={can.download(r.kind)} f={f} value={data[f.key]} />
        </div>
      ))}
    </div>
  )
}
function Visibility({ r }: { r: Entry }) {
  const { data: d } = useDirectory()
  const { data: a } = useQuery({
    queryKey: ['access', r.id, r.kind],
    queryFn: () => api.access(r.id),
    enabled: !!d,
    refetchInterval: 10000,
  })
  if (!a || !d) return null
  const targets = a.audience?.filter((t) => t !== 'user:' + a.owner)
  const names = targets?.map(
    (t) =>
      d.members.find((m) => 'user:' + m.id === t)?.name ??
      d.groups.find((g) => 'group:' + g.id === t)?.name ??
      'another workspace',
  )
  const text = a.links.length
    ? 'Anyone with the link'
    : targets?.includes('everyone')
      ? 'All workspace members except guests'
      : names?.length
        ? `Shared with ${names.length <= 2 ? names.join(' and ') : `${names.length} people or groups`}`
        : a.owner !== d.id
          ? 'Shared with you'
          : targets
            ? 'Only you'
            : 'Check sharing details'
  return <small>{text}</small>
}
export default function Page({ r }: { r: Entry }) {
  const w = useWorkspace()
  const can = useCapabilities()
  const d = w.objects.find((x) => x.slug === r.kind)
  const { data } = useDirectory()
  const shared = api.account && (!data || !data.owned.includes(r.id))
  const access = useQuery({
    queryKey: ['access', r.id, r.kind],
    queryFn: () => api.access(r.id),
    enabled: shared,
    refetchInterval: 10000,
  })
  if (shared && (access.error || !access.data))
    return <p className="content">{access.error?.message ?? 'Opening shared page…'}</p>
  // A Manage grant can authorize sharing without authorizing content edits.
  const tx = useFeature(d, 'transactions'),
    standard = useFeature(d, 'standards')
  if (
    (standard &&
      readField(standard, r, 'status') === 'Approved' &&
      !can.allow(standard.slug, 'codex.approve')) ||
    (tx && readField(tx, r, 'status') === 'Posted') ||
    (api.account &&
      (!data ||
        !can.allow(r.kind, 'records.update') ||
        !can.edit(r.id) ||
        (shared && (access.data?.level ?? 0) < 3)))
  )
    return (
      <article className="content page stack">
        <small>{access.data?.level === 2 ? 'Can comment' : 'Read only'}</small>
        <h1>{r.title}</h1>
        {api.account && <Visibility r={r} />}
        {d && hierarchyEnabled(d) && <Location entry={r} />}
        {d && <Highlights r={r} d={d} />}
        {d && <Productivity r={r} d={d} />}
        {d && <Properties d={d} data={compute(r, d, w.records).data} />}
        <EditorArea key={r.version} entry={r} readOnly edit={() => {}} />
      </article>
    )
  const draftKey =
    'draft:' + api.namespace + r.id + (data?.policy ? ':' + JSON.stringify(data.policy) : '')
  return (
    <EditablePage
      key={draftKey}
      draftKey={draftKey}
      r={r}
      manage={!shared || (access.data?.level ?? 0) >= 4}
    />
  )
}
function PageFolder({ entry, rows, edit }: { entry: Entry; rows: Entry[]; edit: (p: Patch) => void }) {
  const [path, set] = useState(entry.folderPath ?? '')
  // Keep unfinished paths (for example "Dinner/") out of the autosave queue.
  return (
    <FolderField
      rows={rows}
      value={path}
      set={(value) => {
        set(value)
        if (folderPath.safeParse(value).success) edit({ folderPath: value })
      }}
    />
  )
}
function EditablePage({ r, manage, draftKey: key }: { r: Entry; manage: boolean; draftKey: string }) {
  const w = useWorkspace()
  const can = useCapabilities()
  const [target, chooseTarget] = useState('')
  const [linking, link] = useState(false),
    [rev, reset] = useState(0)
  const [entry, set] = useState<Entry>(() => ({ ...r, ...currentDraft(key)?.changes }) as Entry)
  const [queue] = useState(() => savers.get(key) ?? autosaver(key, r))
  const [status, report] = useState(queue.state)
  useEffect(() => {
    const release = queue.watch({
      status: report,
      replace(next) {
        set(next)
        reset((n) => n + 1)
      },
    })
    run(queue.recover())
    const retry = () => run(queue.flush())
    window.addEventListener('online', retry)
    window.addEventListener('beforeunload', queue.leave)
    return () => {
      window.removeEventListener('online', retry)
      window.removeEventListener('beforeunload', queue.leave)
      void queue.flush()
      release()
    }
  }, [queue])
  useEffect(() => {
    if (queue.sync(r)) {
      // oxlint-disable-next-line react/set-state-in-effect -- reconcile clean edits with the external workspace.
      set(r)
      reset((n) => n + 1)
    }
  }, [r, queue])
  const all = useMemo(() => active(w).filter((x) => x.id !== entry.id), [w, entry.id])
  const blocked = useMemo(() => descendants(all, entry.id), [all, entry.id])
  const { backlinks, unlinked, children } = useMemo(() => {
    const backlinks: Entry[] = [],
      children: Entry[] = [],
      unlinked: Entry[] = []
    const title = entry.title.toLowerCase()
    const types = new Map(w.objects.map((d) => [d.slug, d]))
    for (const x of all) {
      if (x.parent === entry.id) children.push(x)
      const def = types.get(x.kind)
      if (mentions(x.body).includes(title) || (def && related(x, def).includes(entry.id)))
        backlinks.push(x)
      else if (title && x.body.toLowerCase().includes(title)) unlinked.push(x)
    }
    return { backlinks, unlinked, children }
  }, [all, entry.id, entry.title, w.objects])
  const d = w.objects.find((x) => x.slug === entry.kind)
  if (!d) return null
  const destinations = manage ? w.objects.filter((x) => x.enabled && can.convert(d.slug, x.slug)) : []
  function edit(p: Patch) {
    set((prev) => ({ ...prev, ...p }) as Entry)
    queue.schedule(p)
  }
  const parent = entry.parent && activeById(w, entry.parent)
  const hierarchy = hierarchyEnabled(d)
  const move = manage && can.move(r.kind, r.id) && d.hierarchy !== false
  const sections = {
    Properties: (
      <>
        <Disclosure open={Object.keys(entry.data).length > 0 || d.page.sidebar}>
          <DisclosureTitle>Properties</DisclosureTitle>
          <Properties
            d={d}
            data={compute(entry, d, w.records).data}
            set={(next) => {
              for (const field of d.fields)
                if (['rollup', 'formula'].includes(field.type)) delete next[field.key]
              edit({ data: next })
            }}
          />
          <div className="property">
            <span>Tags</span>
            <Input
              key={rev}
              aria-label="Tags"
              readOnly={!can.field(r.kind, '$tags')}
              defaultValue={entry.tags.join(', ')}
              onBlur={(e) => {
                const tags = e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean)
                if (String(tags) !== String(entry.tags)) edit({ tags })
              }}
              placeholder="Comma-separated tags"
            />
          </div>
          {hierarchy && move && (
            <div className="property">
              <span>Folder</span>
              <PageFolder key={rev} entry={entry} rows={active(w, d.slug)} edit={edit} />
            </div>
          )}
          {move && (
            <div className="property">
              <span>Parent page</span>
              <SearchPicker
                label="Parent page"
                items={all.filter((x) => !blocked.has(x.id) && can.edit(x.id))}
                selected={[entry.parent ?? '']}
                onSelect={(id) => {
                  const target = activeById(w, id)
                  edit({
                    parent: id || null,
                    ...(hierarchy && target?.kind === entry.kind
                      ? { folderPath: target.folderPath ?? '' }
                      : {}),
                  })
                  if (hierarchy && target?.kind === entry.kind) reset((n) => n + 1)
                }}
                clearLabel="No parent"
              />
            </div>
          )}
        </Disclosure>
        {entry.tags.length > 0 && (
          <div className="row wrap tags">
            {entry.tags.map((t) => (
              <span className="pill" key={t}>
                #{t}
              </span>
            ))}
          </div>
        )}
        {typeof entry.data['url'] === 'string' && /^https?:\/\//.test(entry.data['url']) && (
          <TextLink className="row" href={entry.data['url']} target="_blank" rel="noreferrer">
            <ExternalLink />
            Open website
          </TextLink>
        )}
      </>
    ),
    Content: <EditorArea entry={entry} key={rev} edit={edit} readOnly={!can.field(r.kind, '$body')} />,
    Relations: (
      <>
        <div className="row wrap">
          <Button
            variant="outline"
            size="sm"
            disabled={!can.field(r.kind, '$links')}
            onClick={() => {
              chooseTarget('')
              link(!linking)
            }}
          >
            <Link2 />
            Add relation
          </Button>
          <Button
            disabled={!can.global('ai.ask')}
            variant="ghost"
            size="sm"
            onClick={() => show('assistant', r.id)}
          >
            Ask about this page
          </Button>
        </div>
        {linking && (
          <Form
            className="panel stack mt-3"
            onSubmit={(e) => {
              e.preventDefault()
              const data = Object.fromEntries(new FormData(e.currentTarget))
              const result = edge.safeParse(
                Object.fromEntries(Object.entries(data).filter(([, v]) => v)),
              )
              if (!result.success) {
                problem('Select a page and enter a relationship')
                return
              }
              edit({ links: [...entry.links, result.data] })
              link(false)
            }}
          >
            <label>
              Relationship
              <Input name="label" required placeholder="Works at" />
            </label>
            <SearchPicker
              name="to"
              label="Related record"
              items={all}
              selected={[target]}
              onSelect={chooseTarget}
            />
            <div className="row wrap">
              <label>
                From
                <DatePicker name="fromDate" label="From date" />
              </label>
              <label>
                Until
                <DatePicker name="toDate" label="To date" />
              </label>
            </div>
            <Button>Link page</Button>
          </Form>
        )}
        {entry.links.map((l, i) => (
          <div key={i} className="row listRow">
            <span>{l.label}</span>
            <Action onClick={() => openRecord(l.to)}>
              {activeById(w, l.to)?.title ?? 'Trashed page'}
            </Action>
            <small>
              {l.fromDate} {l.toDate && `– ${l.toDate}`}
            </small>
            <IconButton
              title="Unlink"
              disabled={!can.field(r.kind, '$links')}
              onClick={() => edit({ links: entry.links.filter((x) => x !== l) })}
            >
              <X />
            </IconButton>
          </div>
        ))}
      </>
    ),
    Children: (
      <>
        {hierarchy &&
          d.slug !== can.capture &&
          can.createKind(d.slug) &&
          can.field(d.slug, '$parent') && (
            <Button variant="ghost" size="sm" onClick={() => show('create', `${d.slug}:${r.id}`)}>
              <Plus /> Child {d.singular.toLowerCase()}
            </Button>
          )}
        {d.hierarchy !== false && can.capture && (
          <Button
            className="mt-2"
            disabled={!can.field(can.capture, '$parent')}
            variant="ghost"
            size="sm"
            onClick={() => show('create', can.capture + ':' + r.id)}
          >
            <Plus />
            Child page
          </Button>
        )}
        <RecordList rows={children} split />
      </>
    ),
    Backlinks: (
      <Disclosure open>
        <DisclosureTitle>Backlinks · {backlinks.length}</DisclosureTitle>
        <RecordList rows={backlinks} split />
      </Disclosure>
    ),
    Mentions: (
      <Disclosure>
        <DisclosureTitle>Unlinked mentions · {unlinked.length}</DisclosureTitle>
        <RecordList rows={unlinked} split />
      </Disclosure>
    ),
    Outline: (
      <Disclosure>
        <DisclosureTitle>Outline</DisclosureTitle>
        {entry.body
          .split('\n')
          .filter((line) => /^#{1,6} /.test(line))
          .map((line, i) => (
            <Action
              key={i}
              className="row"
              onClick={(e) =>
                Array.from(
                  e.currentTarget
                    .closest('article')
                    ?.querySelectorAll('.tiptap :is(h1,h2,h3,h4,h5,h6)') ?? [],
                )[i]?.scrollIntoView()
              }
            >
              <PanelRight />
              {line.replace(/^#+ /, '')}
            </Action>
          ))}
      </Disclosure>
    ),
    Related: can.any('search.read') ? <Related r={r} /> : null,
  }
  return (
    <article className={'content page' + (d.page.wide || d.page.sidebar ? ' fullPage' : '')}>
      <h1 className="sr-only">{entry.title || 'Untitled'}</h1>
      {api.account && <Visibility r={r} />}
      <div className="row wrap">
        <Menu
          align="start"
          trigger={
            <Action disabled={!can.field(r.kind, '$cover')} aria-label="Page icon">
              <Glyph record={entry} tile size={23} />
            </Action>
          }
        >
          {Object.keys(icons).map((icon) => (
            <Item key={icon} onClick={() => edit({ cover: icon })}>
              <Icon name={icon} />
              {icon}
            </Item>
          ))}
        </Menu>
        {destinations.length > 0 ? (
          <Menu
            align="start"
            label="Convert record"
            trigger={
              <Button variant="ghost" size="sm">
                {d.singular}
                <ChevronDown />
              </Button>
            }
          >
            {destinations.map((x) => (
              <Item
                key={x.slug}
                onClick={async () => {
                  if (
                    Object.keys(entry.data).length &&
                    !(await confirmAction(
                      'Convert to ' + x.singular + '?',
                      'Replace existing properties with those of the new type?',
                      'Convert',
                    ))
                  )
                    return
                  edit({ kind: x.slug, data: {} })
                }}
              >
                Convert to {x.singular}
              </Item>
            ))}
          </Menu>
        ) : (
          <small>{d.singular}</small>
        )}
        {hierarchy ? (
          <Location entry={entry} />
        ) : (
          parent && <Action onClick={() => openRecord(parent.id)}> / {parent.title}</Action>
        )}
        <Action
          className="row muted ml-auto"
          onClick={() => run(queue.flush())}
          disabled={status === 'Conflicting edits'}
        >
          {status === 'Saved' && <Check size={15} />}
          {status}
        </Action>
        {can.design(d.slug) && (
          <IconButton title="Edit properties" onClick={() => show('schema', d.slug)}>
            <Settings2 />
          </IconButton>
        )}
      </div>
      {status === 'Conflicting edits' && (
        <div role="alert" className="panel stack">
          <strong>This page was edited elsewhere.</strong>
          <p>Your draft is below. Save a separate copy or reload the latest version.</p>
          <Disclosure>
            <DisclosureTitle>Compare with saved page</DisclosureTitle>
            <h3>{r.title}</h3>
            <div className="response">{r.body}</div>
          </Disclosure>
          <div className="row wrap">
            <Button
              onClick={() =>
                run(
                  api
                    .create({
                      title: entry.title.slice(0, 291) + ' (draft)',
                      kind: entry.kind,
                      body: entry.body,
                      doc: entry.doc,
                      data: entry.data,
                      tags: entry.tags,
                      links: entry.links,
                      parent: entry.parent,
                      ...(hierarchy && entry.folderPath ? { folderPath: entry.folderPath } : {}),
                      cover: entry.cover,
                    })
                    .then(async (saved) => {
                      queue.discard()
                      await refresh()
                      openRecord(saved.id)
                    }),
                )
              }
            >
              Save as a copy
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                run(
                  api.get(r.id).then((remote) => {
                    queue.discard()
                    queue.sync(remote)
                    set(remote)
                    reset((n) => n + 1)
                    report('Saved')
                    return refresh()
                  }),
                )
              }
            >
              Discard draft
            </Button>
          </div>
        </div>
      )}
      <Textarea
        rows={1}
        aria-label="Page title"
        readOnly={!can.field(r.kind, '$title')}
        className="pageTitle"
        value={entry.title}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        onChange={(e) => edit({ title: e.target.value.replace(/[\r\n]+/g, ' ') })}
        placeholder="Untitled"
      />
      <Highlights r={entry} d={d} />
      <Productivity r={{ ...entry, version: r.version }} d={d} edit={edit} ready={status === 'Saved'} />
      <div className={d.page.sidebar ? 'withSide' : ''}>
        {d.page.order
          .filter((key) => !d.page.hidden.includes(key))
          .map((key) => (
            <div key={key} className={`part ${key}`}>
              {sections[key]}
            </div>
          ))}
      </div>
    </article>
  )
}
function Related({ r }: { r: Entry }) {
  const w = useWorkspace()
  const [open, set] = useState(false)
  const { data, isFetching } = useQuery({
    queryKey: ['related', api.namespace, r.id, r.version],
    enabled: open,
    queryFn: () => api.search((r.title + ' ' + r.body).slice(0, 300)),
  })
  const rows = (data ?? [])
    .filter((x) => x.id !== r.id)
    .flatMap((item) => activeById(w, item.id) ?? [])
    .slice(0, 6)
  return (
    <Disclosure onToggle={(e) => set(e.currentTarget.open)}>
      <DisclosureTitle>Related by meaning</DisclosureTitle>
      {rows.map((x) => (
        <RecordRow r={x} key={x.id} split />
      ))}
      {!rows.length && <small>{isFetching ? 'Searching…' : 'No related pages yet.'}</small>}
    </Disclosure>
  )
}
