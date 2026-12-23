import { useState } from 'react'
import { isFinancial } from '../../packages/contracts/features'
import { z } from 'zod'
import { toast } from 'sonner'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  Form,
  Input,
  Option,
  Select,
} from '../../packages/ui'
import type { Definition, View } from '../../packages/contracts'
import {
  defaultTypes,
  destinations,
  mappingError,
  mappings,
  properties,
  simpleField,
  suggestFields,
  syncMapping,
  writable,
  type Destination,
  type SyncMapping,
} from '../../packages/contracts/sync-mappings'
import type { SyncProtocol } from '../../packages/contracts/sync'
import { Filter } from './records/Filter'
import { api, run, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'

type Connection = Awaited<ReturnType<typeof api.connections>>[number]
type Props = {
  objects: Definition[]
  existing?: Connection
  connections: Connection[]
  busy: boolean
  issue: (input: Parameters<typeof api.issueConnection>[0]) => Promise<void>
  save?: (input: Parameters<typeof api.manageSync>[0]) => Promise<void>
  notes: boolean
}
const label = (service: Destination) => (service === 'Tasks' ? 'Reminders' : service)
const separate = { Calendar: 'caldav', Contacts: 'carddav', Tasks: 'reminders', Notes: 'notes' } as const
const labels: Record<string, string> = {
  date: 'Start date',
  start: 'Start time',
  end: 'End time',
  body: 'Description',
  status: 'Completion field',
  private: 'Private event',
}
function current(existing: Connection | undefined, objects: Definition[]): SyncMapping[] {
  if (!existing) return []
  if (existing.mappings)
    return existing.mappings.map((m) =>
      existing.write ? m : { ...m, update: false, create: false, trash: false },
    )
  return (existing.services ?? []).map((s) =>
    syncMapping.parse({
      kind: s.kind,
      service: s.service,
      folderId: String(defaultTypes[s.service]),
      name: (objects.find((d) => d.slug === s.kind)?.label ?? s.kind)
        .replace(/[/\\\p{Cc}]/gu, '-')
        .slice(0, 100),
      update: existing.write && s.write,
      create: existing.write && s.write,
      trash: existing.write && s.trash,
    }),
  )
}
type Draft = {
  kind: string
  service: Destination
  name: string
  fields?: Record<string, string | undefined> | undefined
  open?: string | undefined
  done?: string | undefined
  priorities?: string[] | undefined
  summary?: string[] | undefined
  link?: boolean | undefined
  folderId?: string | undefined
  filters: View['filters']
  view?: string | undefined
  paused: boolean
  create: boolean
  update: boolean
  trash: boolean
}
function draft(d: Definition, service: Destination): Draft {
  const fields = suggestFields(d, service)
  const status = d.fields.find((f) => f.key === fields['status'])
  const choices = status?.options ?? []
  return {
    kind: d.slug,
    name: d.label.slice(0, 100),
    service,
    fields,
    filters: [],
    paused: false,
    create: false,
    update: false,
    trash: false,
    ...(service === 'Tasks' && choices.length
      ? {
          open: choices.find((x) => x !== 'Done'),
          done: choices.includes('Done') ? 'Done' : choices.at(-1),
        }
      : {}),
  }
}
export function MappingSetup({ objects, existing, connections, busy, issue, save, notes }: Props) {
  const can = useCapabilities()
  const available = objects.filter((d) => !isFinancial(d))
  const [rows, setRows] = useState(() => current(existing, objects))
  const [edit, setEdit] = useState<number>()
  const [name, rename] = useState('')
  const [expires, expire] = useState('')
  const [channel, choose] = useState('exchange')
  const first = rows[0]
  const separateAllowed =
    !existing &&
    rows.length === 1 &&
    first &&
    !writable(first) &&
    !first.paused &&
    (first.service !== 'Notes' || notes)
  const protocol: SyncProtocol =
    separateAllowed && channel === 'separate'
      ? separate[first.service]
      : separateAllowed && channel === 'subscription' && first.service === 'Calendar'
        ? 'subscription'
        : 'exchange'
  const parsed = mappings.safeParse(rows)
  async function submit() {
    if (!parsed.success || !first || busy || edit !== undefined) return
    if (existing && save) {
      await save({
        action: 'mappings',
        id: existing.id,
        revision: existing.revision,
        mappings: parsed.data,
      })
      toast.success('Collections saved. Refresh the account on your phone.')
    } else
      await issue({
        protocol,
        kind: first.kind,
        label: name,
        mappings: parsed.data,
        ...(expires ? { expires: new Date(expires).toISOString() } : {}),
      })
  }
  const change = (next: SyncMapping[]) => {
    setRows(next)
    choose('exchange')
  }
  const start = available[0]
  return (
    <div className="stack syncMap">
      <small>
        Custom folders are in preview. Which folders appear depends on your phone. Removing a folder
        keeps its records in Lifebase.
      </small>
      {edit !== undefined && start ? (
        <Editor
          objects={available}
          initial={rows[edit] ?? draft(start, 'Notes')}
          cancel={() => setEdit(undefined)}
          apply={(m) => {
            const next = rows.slice()
            next[edit] = m
            change(next)
            setEdit(undefined)
          }}
        />
      ) : (
        <>
          {rows.map((m, i) => {
            const d = available.find((d) => d.slug === m.kind)
            const problem = d ? mappingError(d, m) : 'Collection unavailable'
            const progress = existing?.progress?.find((p) => p.folderId === m.folderId)
            const overlap = connections.some(
              (c) =>
                c.id !== existing?.id &&
                !c.suspended &&
                (c.mappings?.some((x) => x.kind === m.kind && x.service === m.service && !x.paused) ||
                  c.services?.some((x) => x.kind === m.kind && x.service === m.service) ||
                  (c.kind === m.kind && c.protocol === separate[m.service])),
            )
            return (
              <div key={m.folderId ?? i} className="stack fieldCard">
                <strong>
                  {m.name} · {label(m.service)}
                </strong>
                <small>
                  {d?.label ?? m.kind} ·{' '}
                  {m.paused
                    ? 'Paused'
                    : !writable(m)
                      ? 'Read only'
                      : ['Read', m.create && 'create', m.update && 'edit', m.trash && 'trash']
                          .filter(Boolean)
                          .join(', ')}
                </small>
                {problem && <small role="alert">{problem}</small>}
                {progress && !m.paused && (
                  <small>
                    {progress.records} on last sync · {new Date(progress.synced).toLocaleString()}
                  </small>
                )}
                {overlap && (
                  <small>
                    Another connection syncs this collection. Using both on one phone may show
                    duplicates.
                  </small>
                )}
                <div className="row">
                  {d && (
                    <Button variant="outline" onClick={() => setEdit(i)}>
                      Edit
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      change(rows.map((r, j) => (i === j ? { ...r, paused: !r.paused } : r)))
                    }
                  >
                    {m.paused ? 'Resume' : 'Pause'}
                  </Button>
                  <Button variant="ghost" onClick={() => change(rows.filter((_, j) => i !== j))}>
                    Remove
                  </Button>
                </div>
              </div>
            )
          })}
          <Button
            variant="outline"
            disabled={!start || rows.length >= 32}
            onClick={() => setEdit(rows.length)}
          >
            Add collection
          </Button>
          {rows.length > 0 && !parsed.success && (
            <small role="alert">{parsed.error.issues[0]?.message}</small>
          )}
          {first && (
            <Form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                run(submit())
              }}
            >
              {separateAllowed && (
                <label>
                  Connection type
                  <Select aria-label="Connection type" value={channel} onValueChange={choose}>
                    <Option value="exchange">Exchange ActiveSync</Option>
                    <Option value="separate">
                      {first.service === 'Notes'
                        ? 'IMAP'
                        : first.service === 'Contacts'
                          ? 'CardDAV'
                          : 'CalDAV'}
                    </Option>
                    {first.service === 'Calendar' && can.subscribe(first.kind) && (
                      <Option value="subscription">Calendar subscription link</Option>
                    )}
                  </Select>
                </label>
              )}
              {protocol === 'subscription' && (
                <small>
                  Anyone with the link can see mapped titles, times and locations of non-private events
                  you manage. Descriptions are omitted.
                </small>
              )}
              {!existing && (
                <>
                  <label>
                    Device name
                    <Input
                      required
                      maxLength={300}
                      placeholder="My iPhone"
                      value={name}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  <label>
                    Expires (optional)
                    <Input
                      type="datetime-local"
                      value={expires}
                      onChange={(e) => expire(e.target.value)}
                    />
                  </label>
                </>
              )}
              <Button
                disabled={
                  busy || !parsed.success || (!existing && (!name.trim() || rows.every((m) => m.paused)))
                }
              >
                {existing
                  ? 'Save collections'
                  : protocol === 'exchange'
                    ? 'Create iPhone account'
                    : 'Create connection'}
              </Button>
            </Form>
          )}
        </>
      )}
    </div>
  )
}

function Editor({
  objects,
  initial,
  cancel,
  apply,
}: {
  objects: Definition[]
  initial: Draft
  cancel: () => void
  apply: (m: SyncMapping) => void
}) {
  const [m, set] = useState(initial)
  const [preview, show] = useState<{ source: Draft; text: string }>()
  const [pending, wait] = useState(false)
  const can = useCapabilities()
  const views = useWorkspace().views.filter((v) => v.kind === m.kind)
  const d = objects.find((x) => x.slug === m.kind)
  if (!d) return <Button onClick={cancel}>Collection unavailable · Cancel</Button>
  const fields = m.fields
  const status = d.fields.find((f) => f.key === fields?.['status'])
  const priority = d.fields.find((f) => f.key === fields?.['priority'])
  const parsed = syncMapping.safeParse(m)
  const problem = parsed.success
    ? mappingError(d, parsed.data)
    : m.service === 'Calendar' && !fields?.['date']
      ? 'Choose a start date field.'
      : parsed.error.issues[0]?.message
  const update = (patch: Partial<Draft>) => set({ ...m, ...patch })
  function slot(k: string, v: string) {
    const next = { ...fields }
    if (v) next[k] = v
    else delete next[k]
    if (k === 'status') {
      const options = d?.fields.find((f) => f.key === v)?.options ?? []
      update({ fields: next, open: options[0], done: options.at(-1) })
    } else if (k === 'priority') update({ fields: next, priorities: undefined })
    else update({ fields: next })
  }
  async function check() {
    if (!parsed.success) return
    wait(true)
    try {
      const { preview: p } = await api.manageSync({ action: 'preview', mapping: parsed.data })
      if (p)
        show({
          source: m,
          text: `${p.count} matching · ${p.skipped} skipped${p.titles.length ? ' · ' + p.titles.join(', ') : ''}`,
        })
    } finally {
      wait(false)
    }
  }
  const generated = !!m.summary?.length || m.link
  return (
    <Form
      className="stack fieldCard"
      onSubmit={(e) => {
        e.preventDefault()
        if (parsed.success && !problem) apply(parsed.data)
      }}
    >
      <label>
        Object
        <Select
          aria-label="Object"
          disabled={!!m.folderId}
          value={d.slug}
          onValueChange={(v) => set(draft(objects.find((x) => x.slug === v) ?? d, m.service))}
        >
          {objects.map((x) => (
            <Option key={x.slug} value={x.slug}>
              {x.label}
            </Option>
          ))}
        </Select>
      </label>
      <label>
        Expose as
        <Select
          aria-label="Expose as"
          disabled={!!m.folderId}
          value={m.service}
          onValueChange={(v) => set(draft(d, z.enum(destinations).parse(v)))}
        >
          {destinations.map((x) => (
            <Option key={x} value={x}>
              {label(x)}
            </Option>
          ))}
        </Select>
      </label>
      <label>
        Folder name
        <Input
          required
          maxLength={100}
          value={m.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className="row">
        <strong>{fields ? 'Field mapping' : 'Standard fields'}</strong>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            const suggested = draft(d, m.service)
            set({ ...m, ...suggested, name: m.name, filters: m.filters, paused: m.paused })
          }}
        >
          {fields ? 'Auto-map' : 'Customize fields'}
        </Button>
      </div>
      {fields && (
        <>
          {Object.entries(properties[m.service]).map(([key, types]) => {
            const title = labels[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replaceAll('_', ' ')
            const choices = d.fields.filter((f) => types.includes(f.type))
            if (!choices.length && !['title', 'body', 'date'].includes(key) && !fields[key]) return null
            return (
              <label key={key} className="exchangeGrant">
                {title}
                <Select aria-label={title} value={fields[key] ?? ''} onValueChange={(v) => slot(key, v)}>
                  <Option value="">
                    {key === 'title'
                      ? 'Record title'
                      : key === 'date'
                        ? 'Choose a date'
                        : 'Not included'}
                  </Option>
                  {key === 'body' && <Option value="$body">Record body</Option>}
                  {choices.map((f) => (
                    <Option key={f.key} value={f.key}>
                      {f.label}
                    </Option>
                  ))}
                </Select>
              </label>
            )
          })}
          {status &&
            status.type !== 'checkbox' &&
            (['open', 'done'] as const).map((k) => (
              <label className="exchangeGrant" key={k}>
                {k === 'done' ? 'Completed' : 'Reopened'}
                <Select
                  aria-label={k === 'done' ? 'Completed' : 'Reopened'}
                  value={m[k] ?? ''}
                  onValueChange={(v) => update({ [k]: v })}
                >
                  {status.options.map((o) => (
                    <Option key={o}>{o}</Option>
                  ))}
                </Select>
              </label>
            ))}
          {priority &&
            ['Low', 'Medium', 'High'].map((level, i) => (
              <label key={level} className="exchangeGrant">
                {level} priority
                <Select
                  aria-label={level + ' priority'}
                  value={m.priorities?.[i] ?? level}
                  onValueChange={(v) => {
                    const values = [...(m.priorities ?? ['Low', 'Medium', 'High'])]
                    values[i] = v
                    update({ priorities: values })
                  }}
                >
                  {priority.options.map((o) => (
                    <Option key={o}>{o}</Option>
                  ))}
                </Select>
              </label>
            ))}
          {m.service === 'Notes' && (
            <Disclosure>
              <DisclosureTitle>Include a read-only summary</DisclosureTitle>
              {d.fields.filter(simpleField).map((f) => (
                <label className="row" key={f.key}>
                  <Checkbox
                    checked={m.summary?.includes(f.key) ?? false}
                    onChange={(e) =>
                      update({
                        summary: e.target.checked
                          ? [...(m.summary ?? []), f.key]
                          : m.summary?.filter((k) => k !== f.key),
                        create: false,
                        update: false,
                        trash: false,
                      })
                    }
                  />
                  {f.label}
                </label>
              ))}
              <label className="row">
                <Checkbox
                  checked={m.link ?? false}
                  onChange={(e) =>
                    update({ link: e.target.checked, create: false, update: false, trash: false })
                  }
                />
                Link to Lifebase
              </label>
            </Disclosure>
          )}
          <label>
            Records
            <Select
              aria-label="Records"
              value={m.view ?? (m.filters.length ? 'filter' : 'all')}
              onValueChange={(v) => {
                const view = views.find((x) => x.id === v)
                update({
                  view: view?.id,
                  filters:
                    view?.filters ??
                    (v === 'filter' ? [{ field: 'title', op: 'contains', value: '' }] : []),
                })
              }}
            >
              <Option value="all">All accessible records</Option>
              <Option value="filter">Matching filters</Option>
              {views.map((v) => (
                <Option key={v.id} value={v.id}>{`View: ${v.label}`}</Option>
              ))}
            </Select>
          </label>
          {m.view ? (
            <small>Changes to this view require review before syncing again.</small>
          ) : (
            m.filters.map((f, i) => (
              <div className="stack" key={i}>
                <Filter
                  d={{ ...d, fields: d.fields.filter(simpleField) }}
                  f={f}
                  set={(next) => update({ filters: m.filters.map((x, j) => (i === j ? next : x)) })}
                />
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => update({ filters: m.filters.filter((_, j) => j !== i) })}
                >
                  Remove filter
                </Button>
              </div>
            ))
          )}
          {!m.view && m.filters.length > 0 && m.filters.length < 20 && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                update({ filters: [...m.filters, { field: 'title', op: 'contains', value: '' }] })
              }
            >
              Add filter
            </Button>
          )}
        </>
      )}
      <strong>Access</strong>
      {generated ? (
        <small>Generated summaries are read only.</small>
      ) : (
        <div className="row">
          {(['create', 'update', 'trash'] as const).map((k) => (
            <label className="row" key={k}>
              <Checkbox
                checked={m[k]}
                disabled={
                  !m[k] &&
                  !can.deviceWrite(
                    d.slug,
                    k === 'trash'
                      ? 'records.archive'
                      : k === 'update'
                        ? 'records.update'
                        : 'records.create',
                  )
                }
                onChange={(e) => update({ [k]: e.target.checked })}
              />
              {k === 'trash' ? 'Move to trash' : k === 'create' ? 'Create' : 'Edit'}
            </label>
          ))}
        </div>
      )}
      {m.trash && <small>Deleting on your phone moves the original record to Lifebase trash.</small>}
      <small role="status">
        {problem ??
          (preview?.source === m ? preview.text : 'Preview the record count and first three titles.')}
      </small>
      <div className="row">
        <Button type="button" variant="ghost" onClick={cancel}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!!problem || pending}
          onClick={() => run(check())}
        >
          {pending ? 'Checking…' : 'Preview'}
        </Button>
        <Button disabled={!!problem}>Use collection</Button>
      </div>
    </Form>
  )
}
