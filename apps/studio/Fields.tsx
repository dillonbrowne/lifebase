import {
  DatePicker,
  Select,
  SearchPicker,
  Option,
  Checkbox,
  Action,
  TextLink,
  FilePicker,
  finePointer,
  MediaPicker,
  Rating,
  type MediaShape,
  Textarea,
  Input,
  Form,
  Disclosure,
  DisclosureTitle,
  Button,
  Menu,
  Item,
  IconButton,
} from '../../packages/ui'
import { useState, useEffect, useRef, useCallback } from 'react'
import { displayValue } from './records/summary'
import { isFinancial, recipeOf } from '../../packages/contracts/features'
import { MealPhoto } from './Nutrition'
import { lazy, Suspense } from 'react'
const RecipeEditor = lazy(() => import('./Recipes').then((m) => ({ default: m.RecipeEditor })))
const ScanField = lazy(() => import('./Recipes').then((m) => ({ default: m.ScanField })))
const TrainingBuilder = lazy(() => import('./training/Builder'))
import { Rows } from './Groups'
import { FolderField } from './Hierarchy'
import { keepCapture } from './Captures'
import { isGroup, valueText } from '../../packages/contracts/structured'
import { useCapabilities } from './Capabilities'
import { useDirectory } from './Sharing'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowUp, ArrowDown, Camera, Mic, Plus, Trash2, X, Check, ChevronDown } from 'lucide-react'
import {
  definition,
  fieldTypes,
  folderPath,
  hierarchyEnabled,
  day,
  kinds,
  layouts,
  enabledLayouts,
  slug,
  type Definition,
  type Entry,
  type Field,
  type Value,
} from '../../packages/contracts'
import { property, object } from '../../packages/module-sdk'
import {
  run,
  useWorkspace,
  sortedObjects,
  everydayObjects,
  active,
  activeById,
  api,
  add,
  close,
  Icon,
  icons,
  refresh,
  go,
  openRecord,
  problem,
} from './store'

type Data = Entry['data']
export function photoShape(d: Definition): MediaShape {
  return recipeOf(d).photo ?? 'product'
}
export function fileUrl(value: Value | undefined) {
  return typeof value === 'string' && /^\/api\/v1\/files\/[a-f0-9-]{36}$/.test(value) ? value : undefined
}
export function assign(data: Data, f: Field, value: Value) {
  const next = { ...data }
  if (value === '' || (Array.isArray(value) && !value.length)) delete next[f.key]
  else next[f.key] = value
  return next
}
export function FieldInput({
  f,
  value,
  set,
  inline = false,
  shape = 'product',
  pending,
  kind,
  download = true,
}: {
  f: Field
  value: Value | undefined
  set: (v: Value) => void
  inline?: boolean
  shape?: MediaShape
  pending?: ((busy: boolean) => void) | undefined
  kind?: string
  download?: boolean
}) {
  const w = useWorkspace()
  const text = valueText(value)
  const editor = fieldTypes[f.type].editor
  const spec = fieldTypes[f.type]
  if (!inline && (f.type === 'prescription' || f.type === 'cycle' || f.type === 'performance'))
    return (
      <Suspense>
        <TrainingBuilder kind={kind} type={f.type} value={value} set={set} pending={pending} />
      </Suspense>
    )
  if (spec.editor === 'group')
    return inline ? (
      <span>{valueText(value)}</span>
    ) : (
      <Rows
        label={f.label}
        type={spec.type}
        value={value}
        set={set}
        pending={spec.type === 'nutrition' ? pending : undefined}
        source={kind ? { kind, field: f.key } : undefined}
      />
    )
  const numeric = editor === 'number'
  if (editor === 'computed') return <span>{text || '—'}</span>
  if (editor === 'date')
    return <DatePicker label={f.label} time={f.type === 'datetime'} value={text} onValueChange={set} />
  if (editor === 'time')
    return (
      <Input
        aria-label={f.label}
        placeholder="HH:MM"
        pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
        defaultValue={text}
        onBlur={(e) => {
          if (!e.currentTarget.validity.valid) {
            problem('Enter a time in 24-hour format, such as 09:30.')
            e.currentTarget.value = text
          } else if (e.target.value !== text) set(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
      />
    )
  if (editor === 'checkbox')
    return (
      <Checkbox
        aria-label={f.label}

        checked={!!value}
        onChange={(e) => set(e.target.checked)}
      />
    )
  if (editor === 'choice')
    return (
      <Select
        className={inline && text ? 'cellChoice choice-' + (f.options.indexOf(text) % 5) : ''}
        aria-label={f.label}
        value={text}
        onValueChange={(choice) => set(choice)}
      >
        <Option value="">—</Option>
        {f.options.map((o) => (
          <Option key={o}>{o}</Option>
        ))}
      </Select>
    )
  if (editor === 'many') {
    const ids = Array.isArray(value) ? value : []
    const opts =
      f.type === 'relation' ? active(w, f.target) : f.options.map((o) => ({ id: o, title: o }))
    return (
      <div className={inline ? 'row wrap cellRelations' : 'row wrap'}>
        {ids.map((v) => {
          const related = f.type === 'relation' && activeById(w, v, f.target)
          return (
            <span className="pill row" key={v}>
              {related ? (
                <Action onClick={() => openRecord(v)}>{related.title}</Action>
              ) : (
                <span>{f.type === 'relation' ? 'Unavailable record' : v}</span>
              )}
              <Action type="button" aria-label="Remove" onClick={() => set(ids.filter((x) => x !== v))}>
                <X size={13} />
              </Action>
            </span>
          )
        })}
        <SearchPicker
          label={f.label}
          multiple
          items={opts}
          selected={ids}
          onSelect={(id) => set(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])}
          trigger={
            <Button
              type="button"
              aria-label={'Add ' + f.label}
              size={inline ? 'icon' : 'sm'}
              variant={inline ? 'ghost' : 'outline'}
            >
              {inline ? (
                <Plus size={14} />
              ) : (
                <>
                  Add <ChevronDown />
                </>
              )}
            </Button>
          }
        />
      </div>
    )
  }
  if (editor === 'file')
    return (
      <MediaPicker
        shape={f.type === 'photo' ? shape : 'file'}
        label={f.label}
        src={download ? fileUrl(value) : undefined}
        attached={!!fileUrl(value)}
        inline={inline}
        upload={(file) => api.upload(file)}
        set={set}
        pending={pending}
      />
    )
  if (f.type === 'rating' && !inline)
    return <Rating label={f.label} value={typeof value === 'number' ? value : undefined} set={set} />
  if (editor === 'long' && !inline)
    return <Textarea aria-label={f.label} value={text} onChange={(e) => set(e.target.value)} />
  const type = numeric
    ? 'number'
    : f.type === 'phone'
      ? 'tel'
      : ['url', 'email'].includes(f.type)
        ? f.type
        : // The time wheel beats typing HH:MM on a phone.
          f.type === 'time' && !finePointer()
          ? 'time'
          : 'text'
  function commit(v: string) {
    set(numeric && v ? Number(v) : v)
  }
  return (
    <Input
      aria-label={f.label}
      type={type}
      step={type === 'time' ? 60 : f.type === 'rating' ? 1 : 'any'}
      placeholder={
        f.type === 'money'
          ? 'USD 19.95'
          : f.type === 'timezone'
            ? 'Europe/London'
            : f.type === 'duration'
              ? 'Minutes'
              : f.type === 'url'
                ? 'https://…'
                : inline
                  ? '—'
                  : `Add ${f.label.toLowerCase()}`
      }
      {...(inline
        ? {
            defaultValue: text,
            onBlur: (e) => {
              if (e.target.value !== text) commit(e.target.value)
            },
            onKeyDown: (e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            },
          }
        : { value: text, onChange: (e) => commit(e.target.value) })}
    />
  )
}
export function FieldValue({
  f,
  value,
  download = true,
  shape = 'product',
}: {
  f: Field
  value: Value | undefined
  download?: boolean
  shape?: MediaShape
}) {
  const w = useWorkspace()
  const spec = fieldTypes[f.type]
  if (spec.editor === 'group' && isGroup(value))
    return <Rows label={f.label} type={spec.type} value={value} />
  const url = fileUrl(value)
  if (f.type === 'photo' && value)
    return download && url ? (
      <img alt={f.label} src={url} className="photoValue" data-shape={shape} />
    ) : (
      <span>Photo</span>
    )
  if (f.type === 'relation' && Array.isArray(value)) {
    return (
      <div className="row wrap">
        {value.map((id) => {
          const record = activeById(w, id, f.target)
          return (
            record && (
              <Action key={id} className="pill" onClick={() => openRecord(id)}>
                {record.title}
              </Action>
            )
          )
        })}
      </div>
    )
  }
  if (f.type === 'file' && value)
    return download && url ? <TextLink href={url}>Download</TextLink> : <span>Attachment</span>
  if (f.type === 'rating' && typeof value === 'number') return <Rating label={f.label} value={value} />
  if (['duration', 'percentage', 'progress', 'date'].includes(f.type))
    return <span>{displayValue(f, value)}</span>
  return (
    <span>
      {Array.isArray(value)
        ? value.join(', ')
        : typeof value === 'boolean'
          ? value
            ? 'Yes'
            : 'No'
          : valueText(value)}
    </span>
  )
}
export function Properties({
  d,
  data,
  set,
  pending,
}: {
  d: Definition
  data: Data
  set?: (data: Data) => void
  pending?: (busy: boolean) => void
}) {
  const can = useCapabilities()
  const recipe = recipeOf(d)
  const order = recipe.order ?? []
  const rank = (f: Field) => (order.includes(f.key) ? order.indexOf(f.key) : order.length)
  return (
    <div className={recipe.brief?.length ? 'properties recipeFields' : 'properties'}>
      {d.fields
        .filter((f) => set || data[f.key] !== undefined)
        .sort((a, b) => rank(a) - rank(b))
        .map((f) => (
          <div
            key={f.key}
            className={
              'property' +
              (fieldTypes[f.type].editor === 'group' || f.type === 'photo' ? ' structured' : '') +
              (recipe.brief?.includes(f.key) ? ' brief' : '')
            }
          >
            <span>
              {f.label}
              {f.required ? ' *' : ''}
            </span>
            {set &&
            can.field(d.slug, f.key) &&
            (fieldTypes[f.type].editor !== 'file' || can.allow(d.slug, 'files.upload')) ? (
              <>
                <FieldInput
                  kind={d.slug}
                  shape={photoShape(d)}
                  pending={pending}
                  download={can.download(d.slug)}
                  f={f}
                  value={data[f.key]}
                  set={(v) => set(assign(data, f, v))}
                />
                {recipe.features.some((x) => x.type === 'macros' && x.fields['ingredients'] === f.key) &&
                  !isFinancial(d) &&
                  can.global('ai.ask') &&
                  can.allow(d.slug, 'schema.read') &&
                  can.fullRead(d.slug) &&
                  can.allow(d.slug, 'records.read') &&
                  can.createKind(d.slug) && (
                    <MealPhoto
                      kind={d.slug}
                      value={data[f.key]}
                      set={(v) => set(assign(data, f, v))}
                      pending={pending}
                    />
                  )}
                {recipe.features.some((x) => x.type === 'barcode' && x.fields['barcode'] === f.key) && (
                  <Suspense>
                    <ScanField label={f.label} set={(v) => set(assign(data, f, v))} />
                  </Suspense>
                )}
              </>
            ) : (
              <FieldValue
                shape={photoShape(d)}
                download={can.download(d.slug)}
                f={f}
                value={data[f.key]}
              />
            )}
          </div>
        ))}
    </div>
  )
}
function starting(d: Definition): Data {
  const data: Data = {}
  for (const { type, fields } of recipeOf(d).features) {
    if (type === 'completion' || type === 'recurrence') {
      data[fields['status'] ?? 'status'] = 'To do'
      data[fields['due'] ?? 'due'] = day()
    }
    if (type === 'projects') {
      data[fields['status'] ?? 'status'] = 'Active'
      data[fields['progress'] ?? 'progress'] = 0
    }
    if (type === 'daily' || type === 'macros') data[fields['date'] ?? 'date'] = day()
  }
  return { ...data, ...recipeOf(d).defaults }
}
function CaptureMedia({
  attach,
  onBusy,
}: {
  attach: (link: string) => void
  onBusy: (busy: boolean) => void
}) {
  const recorder = useRef<MediaRecorder | null>(null)
  const mounted = useRef(false)
  const [recording, record] = useState(false)
  const [saving, save] = useState(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      onBusy(false)
      const r = recorder.current
      if (r) {
        r.onstop = null
        r.stream.getTracks().forEach((t) => t.stop())
      }
      recorder.current = null
    }
  }, [onBusy])
  async function upload(file: File) {
    save(true)
    onBusy(true)
    try {
      const url = await api.upload(file)
      if (!mounted.current) return
      attach(file.type.startsWith('image/') ? `![Photo](${url})` : `[Voice memo](${url})`)
      toast.success('Attached')
    } finally {
      if (mounted.current) {
        save(false)
        onBusy(false)
      }
    }
  }
  async function voice() {
    if (recording) {
      if (recorder.current?.state === 'recording') recorder.current.stop()
      return
    }
    save(true)
    onBusy(true)
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const r = new MediaRecorder(stream)
      recorder.current = r
      const chunks: Blob[] = []
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop())
        record(false)
        recorder.current = null
        run(
          upload(
            new File(chunks, r.mimeType.includes('mp4') ? 'memo.m4a' : 'memo.webm', {
              type: r.mimeType.split(';')[0] ?? 'audio/webm',
            }),
          ),
        )
      }
      r.start()
      save(false)
      record(true)
      setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 180000)
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop())
      if (mounted.current) {
        save(false)
        onBusy(false)
      }
      throw error
    }
  }
  return (
    <div className="row wrap captureMedia">
      <label>
        <span>Camera</span>
        <FilePicker
          disabled={saving || recording}
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) run(upload(file))
          }}
        >
          {finePointer() ? undefined : (
            <>
              <Camera size={17} />
              Take photo
            </>
          )}
        </FilePicker>
      </label>
      {'MediaRecorder' in window && navigator.mediaDevices && (
        <Button disabled={saving} variant="outline" type="button" onClick={() => run(voice())}>
          <Mic size={17} />
          {recording ? 'Stop and attach' : 'Record voice memo'}
        </Button>
      )}
    </div>
  )
}
// A stray tap or swipe closes the form. Keep what was typed until it is saved or cancelled.
type Unfinished = { slug: string; path: string; title: string; data: Data; body: string }
const unfinished = new Map<string, Unfinished>()
export function Create({ kind, capture }: { kind: string; capture: boolean }) {
  const can = useCapabilities()
  const { data: directory } = useDirectory()
  const [audience, shareWith] = useState('private')
  const [people, pick] = useState<string[]>([])
  const [editable, allowEdit] = useState(false)
  const w = useWorkspace()
  const [slug, parent, field, initial, folder] = kind.split(':')
  const draftKey = [api.namespace, capture, kind].join()
  const [draft] = useState(() => {
    const saved = unfinished.get(draftKey)
    return saved && can.createKind(saved.slug) ? saved : undefined
  })
  const [resumed, resume] = useState(!!draft)
  const [path, setPath] = useState(
    () =>
      draft?.path ??
      (folder
        ? decodeURIComponent(folder)
        : (w.records.find((x) => x.id === parent && x.kind === slug)?.folderPath ?? '')),
  )
  const [d, select] = useState(
    w.objects.find((x) => x.enabled && x.slug === (draft?.slug ?? slug) && can.createKind(x.slug)) ??
      w.objects.find((x) => x.enabled && can.createKind(x.slug)),
  )
  const [title, setTitle] = useState(draft?.title ?? '')
  function initialData(def: Definition) {
    const values = starting(def)
    const f = def.slug === slug && def.fields.find((f) => f.key === field)
    return f ? assign(values, f, decodeURIComponent(initial ?? '')) : values
  }
  const [data, set] = useState<Data>(() =>
    !d ? {} : draft?.slug === d.slug ? draft.data : initialData(d),
  )
  const [body, write] = useState(draft?.body ?? d?.template ?? '')
  const [details, expand] = useState(false)
  const [media, setMedia] = useState(false)
  const [uploads, count] = useState(0)
  const pending = useCallback((active: boolean) => count((n) => n + (active ? 1 : -1)), [])
  const [saving, load] = useState(false)
  const busy = saving || uploads > 0
  const typed =
    !!title.trim() ||
    body.trim() !== (d?.template ?? '').trim() ||
    !!d?.fields.some(
      (f) =>
        ['nutrition', 'prescription', 'cycle', 'performance'].includes(f.type) && isGroup(data[f.key]),
    )
  useEffect(() => {
    if (typed && d) unfinished.set(draftKey, { slug: d.slug, path, title, data, body })
    else unfinished.delete(draftKey)
  }, [typed, draftKey, d, path, title, data, body])
  if (!d) return null
  const selected = d
  const canShare =
    !parent &&
    !!directory &&
    can.allow(d.slug, 'sharing.manage') &&
    can.allow(d.slug, 'records.read') &&
    can.fullRead(d.slug)
  const members = directory?.members.filter((m) => m.id !== directory.id) ?? []
  const targets = audience === 'everyone' ? ['everyone'] : people.map((id) => 'user:' + id)
  const sharing = canShare && audience !== 'private'
  const location = !capture && hierarchyEnabled(d) && can.field(d.slug, '$parent')
  function submit(local = false) {
    if (media || busy || (sharing && (!targets.length || local))) return
    load(true)
    const input = {
      kind: selected.slug,
      title: title.trim(),
      body: can.field(selected.slug, '$body') ? body : '',
      data: Object.fromEntries(Object.entries(data).filter(([k]) => can.field(selected.slug, k))),
      parent: (can.field(selected.slug, '$parent') && parent) || null,
      ...(location && path ? { folderPath: path } : {}),
      tags: capture && can.field(selected.slug, '$tags') ? ['inbox'] : [],
    }
    void (
      local
        ? keepCapture(input)
        : add(
            input,
            !capture,
            undefined,
            sharing ? { targets, level: editable ? 'edit' : 'view' } : undefined,
          )
    )
      .then(() => unfinished.delete(draftKey))
      .catch((err) => {
        problem(err)
        load(false)
      })
  }
  const choices = (can.studio ? sortedObjects(w) : everydayObjects(w)).filter(
    (x) => x.enabled && can.createKind(x.slug),
  )
  function choose(choice: string) {
    const next = choices.find((x) => x.slug === choice)
    if (next) {
      select(next)
      setPath('')
      set(starting(next))
      if (body === selected.template) write(next.template)
      shareWith('private')
      pick([])
      allowEdit(false)
    }
  }
  return (
    <Form
      className="stack recordForm"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {resumed && (
        <div className="row between resumed">
          <span role="status">Picked up where you left off.</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              resume(false)
              setTitle('')
              write(d.template)
              set(initialData(d))
            }}
          >
            Start over
          </Button>
        </div>
      )}
      {directory && (
        <small>
          Saving in {directory.workspaces.find((s) => s.id === directory.tenant)?.name}
          {parent ? ' · Inherits page sharing' : ''}
        </small>
      )}
      {!can.studio && !media && !busy ? (
        <SearchPicker
          label="collection"
          selected={[d.slug]}
          items={choices.map((x) => ({ id: x.slug, title: x.singular }))}
          onSelect={choose}
        />
      ) : (
        <Select aria-label="Object type" disabled={media || busy} value={d.slug} onValueChange={choose}>
          {choices.map((x) => (
            <Option key={x.slug} value={x.slug}>
              {x.singular}
            </Option>
          ))}
        </Select>
      )}
      <Input
        autoFocus={!capture || finePointer()}
        className="titleField"
        required
        aria-label="Title"
        enterKeyHint="done"
        placeholder={capture ? 'What’s on your mind?' : `${d.singular} title`}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {location && (
        <div>
          <span className="muted">Folder path</span>
          <FolderField value={path} rows={active(w, d.slug)} set={setPath} />
        </div>
      )}
      {capture && !!d.fields.length && !d.fields.some((x) => x.required) && (
        <Button variant="ghost" type="button" onClick={() => expand(!details)}>
          {details ? 'Hide properties' : 'Add properties'}
        </Button>
      )}
      {(!capture || details || d.fields.some((x) => x.required)) && (
        <Properties key={d.slug} d={d} data={data} set={set} pending={pending} />
      )}
      <Textarea
        rows={4}
        value={body}
        placeholder="Add notes or [[link a page]]…"
        disabled={!can.field(d.slug, '$body')}
        onChange={(e) => write(e.target.value)}
      />
      {capture &&
        can.field(d.slug, '$body') &&
        can.allow(d.slug, 'files.upload') &&
        can.allow(d.slug, 'files.read') && (
          <CaptureMedia
            key={d.slug}
            onBusy={setMedia}
            attach={(link) => write((text) => [text, link].filter(Boolean).join('\n'))}
          />
        )}
      {canShare && members.length > 0 && (
        <div className="stack">
          <span className="muted">Who can access this?</span>
          <Select
            aria-label="Who can access this?"
            value={audience}
            onValueChange={(v) => {
              shareWith(v)
              allowEdit(false)
            }}
          >
            <Option value="private">Only you</Option>
            <Option value="everyone">Everyone except guests</Option>
            <Option value="people">Choose people</Option>
          </Select>
          {audience === 'people' && (
            <>
              <SearchPicker
                label="Share with"
                selected={people}
                multiple
                items={members.map((m) => ({ id: m.id, title: m.name }))}
                onSelect={(id) =>
                  pick(people.includes(id) ? people.filter((p) => p !== id) : [...people, id])
                }
                trigger={
                  <Button type="button" variant="outline">
                    Select members ({people.length})
                  </Button>
                }
              />
              <small>
                {members
                  .filter((m) => people.includes(m.id))
                  .map((m) => m.name)
                  .join(', ')}
              </small>
            </>
          )}
          {sharing && (
            <label className="row">
              <Checkbox checked={editable} onChange={(e) => allowEdit(e.target.checked)} />
              Allow editing for members who can write
            </label>
          )}
        </div>
      )}
      {capture && can.captureLocally(d) && !sharing && (
        <small>Save on device keeps a draft in this browser. Save to inbox sends it to Lifebase.</small>
      )}
      <div className="row wrap end formFooter">
        {capture && can.captureLocally(d) && !sharing && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || media || !title.trim()}
            onClick={() => submit(true)}
          >
            Save on device
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            unfinished.delete(draftKey)
            close()
          }}
        >
          Cancel
        </Button>
        <Button
          disabled={
            busy ||
            media ||
            !title.trim() ||
            (sharing && !targets.length) ||
            (location && !folderPath.safeParse(path).success)
          }
        >
          {capture ? 'Save to inbox' : `Create ${d.singular.toLowerCase()}`}
        </Button>
      </div>
    </Form>
  )
}
const colors = ['#33866e', '#4381be', '#be8540', '#bd644c', '#8361a7', '#337f8c', '#626979']
export function Schema({ kind }: { kind: string }) {
  const can = useCapabilities()
  const versions = useQuery({
    queryKey: ['schemaVersions', kind],
    queryFn: () => api.schemaVersions(kind),
    enabled: !!kind && can.admin,
  })
  const w = useWorkspace(),
    existing = w.objects.find((x) => x.slug === kind)
  const [d, set] = useState(existing ?? object('New objects', 'Object', 'Box', '#33866e'))
  function edit(i: number, p: Partial<Field>) {
    set({ ...d, fields: d.fields.map((f, idx) => (i === idx ? { ...f, ...p } : f)) })
  }
  const nextSlug = existing?.slug ?? slug(d.label)
  const enabled = enabledLayouts(d)
  const manageLayouts = !existing || can.allow(kind, 'layouts.manage')
  function save(review = false) {
    if (!existing && w.objects.some((x) => x.slug === nextSlug)) {
      problem('Object already exists')
      return
    }
    const fields = d.fields.map((f) => ({
      ...f,
      key: f.key || slug(f.label),
      options: f.options.map((s) => s.trim()).filter(Boolean),
    }))
    const validated = definition.safeParse({ ...d, fields, slug: nextSlug })
    if (!validated.success) {
      problem(
        validated.error.issues.find((i) => i.path[0] === 'recipe')?.message ??
          'Choose unique field names, valid keys and a name for this object.',
      )
      return
    }
    if (review) {
      run(
        api.stage({ name: `Update ${validated.data.label}`, objects: [validated.data] }).then(() => {
          toast.success('Submitted for review')
          close()
        }),
      )
      return
    }
    run(
      api
        .define(validated.data)
        .then(refresh)
        .then(() => {
          close()
          if (!existing) go('object/' + nextSlug)
        }),
    )
  }
  return (
    <Form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="row">
        <label className="grow">
          Object name
          <Input
            autoFocus={!existing || finePointer()}
            required
            onFocus={(e) => e.target.select()}
            value={d.label}
            onChange={(e) =>
              set({
                ...d,
                label: e.target.value,
                singular: existing ? d.singular : e.target.value.replace(/s$/, ''),
              })
            }
          />
        </label>
        <label>
          Singular
          <Input required value={d.singular} onChange={(e) => set({ ...d, singular: e.target.value })} />
        </label>
      </div>
      <div className="row wrap">
        <Menu
          align="start"
          trigger={
            <Button type="button" variant="outline">
              <Icon name={d.icon} color={d.color} />
              Icon
              <ChevronDown />
            </Button>
          }
        >
          {Object.keys(icons).map((icon) => (
            <Item key={icon} onClick={() => set({ ...d, icon })}>
              <Icon name={icon} />
              {icon}
            </Item>
          ))}
        </Menu>
        {colors.map((color) => (
          <Action
            aria-label={color}
            type="button"
            className="swatch"
            key={color}
            style={{ background: color }}
            onClick={() => set({ ...d, color })}
          >
            {d.color === color && <Check />}
          </Action>
        ))}
      </div>
      <label>
        Default content
        <Textarea
          rows={2}
          placeholder="Markdown template for new pages"
          value={d.template}
          onChange={(e) => set({ ...d, template: e.target.value })}
        />
      </label>
      {can.admin && (
        <Suspense>
          <RecipeEditor
            d={{ ...d, slug: nextSlug }}
            set={set}
            objects={w.objects}
            creating={!existing}
          />
        </Suspense>
      )}
      <div className="structureSetting">
        <label className="row">
          <Checkbox
            checked={hierarchyEnabled({ ...d, slug: nextSlug })}
            disabled={!manageLayouts}
            onChange={(e) => set({ ...d, hierarchy: e.target.checked })}
          />
          Enable hierarchy
        </label>
        <small>
          Group {d.label.toLowerCase()} in folders and nest records. Turning this off keeps existing
          paths and parent links.
        </small>
      </div>
      <Disclosure>
        <DisclosureTitle>Views & page layout</DisclosureTitle>
        <label>
          Default collection
          <Select
            value={d.layout}
            disabled={!manageLayouts}
            onValueChange={(choice) => set({ ...d, layout: choice as Definition['layout'] })}
          >
            {enabled.map((l) => (
              <Option key={l}>{l}</Option>
            ))}
          </Select>
        </label>
        <strong className="block mt-4">Enabled views</strong>
        <small className="block mb-2">
          Disabled views keep their settings. Choose a new default before disabling the current one.
        </small>
        {[...enabled, ...layouts.filter((l) => !enabled.includes(l))].map((layout, i) => {
          const checked = enabled.includes(layout)
          function move(by: number) {
            const order = [...enabled]
            order.splice(i, 1)
            order.splice(i + by, 0, layout)
            set({ ...d, enabledLayouts: order })
          }
          return (
            <div className="row" key={layout}>
              <label className="row grow">
                <Checkbox
                  checked={checked}
                  disabled={!manageLayouts || d.layout === layout}
                  onChange={() =>
                    set({
                      ...d,
                      enabledLayouts: checked
                        ? enabled.filter((x) => x !== layout)
                        : [...enabled, layout],
                    })
                  }
                />
                {layout}
              </label>
              {checked && (
                <>
                  <IconButton
                    type="button"
                    title={`Move ${layout} up`}
                    disabled={!manageLayouts || !i}
                    onClick={() => move(-1)}
                  >
                    <ArrowUp />
                  </IconButton>
                  <IconButton
                    type="button"
                    title={`Move ${layout} down`}
                    disabled={!manageLayouts || i === enabled.length - 1}
                    onClick={() => move(1)}
                  >
                    <ArrowDown />
                  </IconButton>
                </>
              )}
            </div>
          )
        })}
        <div className="row my-3">
          <label className="row">
            <Checkbox
              checked={d.page.wide}
              onChange={(e) => set({ ...d, page: { ...d.page, wide: e.target.checked } })}
            />
            Full width
          </label>
          <label className="row">
            <Checkbox
              checked={d.page.sidebar}
              onChange={(e) => set({ ...d, page: { ...d.page, sidebar: e.target.checked } })}
            />
            Properties in side panel
          </label>
        </div>
        <strong className="block mt-4">Page highlights</strong>
        <small className="block mb-2">
          Show selected properties above the page, in the order you choose.
        </small>
        {d.fields
          .filter((f) => f.key)
          .map((f) => {
            const pins = d.page.highlights ?? []
            return (
              <label className="row" key={f.key}>
                <Checkbox
                  disabled={!manageLayouts}
                  checked={pins.includes(f.key)}
                  onChange={(e) =>
                    set({
                      ...d,
                      page: {
                        ...d.page,
                        highlights: e.target.checked
                          ? [...pins, f.key]
                          : pins.filter((k) => k !== f.key),
                      },
                    })
                  }
                />
                {f.label}
              </label>
            )
          })}
        <strong className="block mt-4">Page sections</strong>
        {d.page.order.map((name, i) => {
          const move = (by: number) => {
            const order = [...d.page.order]
            order.splice(i, 1)
            order.splice(i + by, 0, name)
            set({ ...d, page: { ...d.page, order } })
          }
          return (
            <div className="row" key={name}>
              <label className="row grow">
                <Checkbox
                  disabled={name === 'Content'}
                  checked={!d.page.hidden.includes(name)}
                  onChange={(e) =>
                    set({
                      ...d,
                      page: {
                        ...d.page,
                        hidden: e.target.checked
                          ? d.page.hidden.filter((x) => x !== name)
                          : [...d.page.hidden, name],
                      },
                    })
                  }
                />
                {name}
              </label>
              <IconButton disabled={!i} title="Move section up" onClick={() => move(-1)}>
                <ArrowUp />
              </IconButton>
              <IconButton
                disabled={i === d.page.order.length - 1}
                title="Move section down"
                onClick={() => move(1)}
              >
                <ArrowDown />
              </IconButton>
            </div>
          )
        })}
      </Disclosure>
      <h3>Properties</h3>
      {d.fields.map((f, i) => {
        const original = existing?.fields.some((x) => x.key === f.key)
        const move = (by: number) => {
          const fields = [...d.fields]
          fields.splice(i, 1)
          fields.splice(i + by, 0, f)
          set({ ...d, fields })
        }
        return (
          <div key={i} className="fieldCard stack">
            <div className="row fieldTitle">
              <Input
                required
                aria-label="Property label"
                value={f.label}
                placeholder="Property name"
                onChange={(e) => edit(i, { label: e.target.value })}
              />
              <Select
                aria-label="Property type"
                disabled={original}
                value={f.type}
                onValueChange={(choice) =>
                  edit(i, { type: kinds.find((k) => k === choice) ?? 'text', required: false })
                }
              >
                {kinds.map((k) => (
                  <Option key={k}>{k}</Option>
                ))}
              </Select>
              <IconButton disabled={!i} title="Move up" onClick={() => move(-1)}>
                <ArrowUp />
              </IconButton>
              <IconButton disabled={i === d.fields.length - 1} title="Move down" onClick={() => move(1)}>
                <ArrowDown />
              </IconButton>
              <IconButton
                title="Remove property"
                disabled={
                  (!!d.module && Object.values(d.module.fields).includes(f.key)) ||
                  !!d.recipe?.features.some((feature) =>
                    Object.values(feature.fields).includes(f.key),
                  ) ||
                  !!d.recipe?.components?.some((component) => component.fields.includes(f.key))
                }
                onClick={() =>
                  set({
                    ...d,
                    fields: d.fields.filter((x) => x !== f),
                    ...(d.recipe
                      ? {
                          recipe: {
                            ...d.recipe,
                            defaults:
                              d.recipe.defaults &&
                              Object.fromEntries(
                                Object.entries(d.recipe.defaults).filter(([k]) => k !== f.key),
                              ),
                            summary: d.recipe.summary?.filter((k) => k !== f.key),
                            order: d.recipe.order?.filter((k) => k !== f.key),
                            brief: d.recipe.brief?.filter((k) => k !== f.key),
                          },
                        }
                      : {}),
                    page: { ...d.page, highlights: d.page.highlights?.filter((k) => k !== f.key) },
                  })
                }
              >
                <Trash2 />
              </IconButton>
            </div>
            <div className="row">
              <small>{f.key || slug(f.label)}</small>
              {!['formula', 'rollup'].includes(f.type) && (
                <label className="row">
                  <Checkbox
                    checked={f.required}
                    onChange={(e) => edit(i, { required: e.target.checked })}
                  />
                  Required
                </label>
              )}
            </div>
            {(f.type.includes('select') || f.type === 'status') && (
              <Input
                required
                placeholder="Options separated by commas"
                value={f.options.join(',')}
                onChange={(e) => edit(i, { options: e.target.value.split(',') })}
              />
            )}
            {f.type === 'relation' && (
              <SearchPicker
                label="Relation target"
                clearLabel="Any object"
                items={w.objects.map((x) => ({ id: x.slug, title: x.label }))}
                selected={[f.target]}
                onSelect={(target) => edit(i, { target })}
              />
            )}
            {['formula', 'rollup'].includes(f.type) && (
              <Input
                required
                value={f.expression}
                onChange={(e) => edit(i, { expression: e.target.value })}
                placeholder={
                  f.type === 'formula'
                    ? 'price * quantity'
                    : 'count, sum price, average rating or lookup email'
                }
              />
            )}
          </div>
        )
      })}
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          set({ ...d, fields: [...d.fields, { ...property('Property'), label: '', key: '' }] })
        }
      >
        <Plus />
        Add property
      </Button>
      {versions.data && versions.data.length > 1 && (
        <Disclosure>
          <DisclosureTitle>Definition history</DisclosureTitle>
          {versions.data.map((v) => (
            <div key={v.version} className="row wrap">
              <strong>
                v{v.version} · {v.value.label}
              </strong>
              <small className="grow">
                {new Date(v.created).toLocaleString()} · {v.actor}
              </small>
              <Button type="button" size="sm" variant="outline" onClick={() => set(v.value)}>
                Load version {v.version}
              </Button>
            </div>
          ))}
          <small>
            Loading a version only updates this form. Save or submit for review to publish a new
            revision.
          </small>
        </Disclosure>
      )}
      <div className="row end wrap">
        {existing && (
          <Button type="button" variant="outline" onClick={() => save(true)}>
            Submit for review
          </Button>
        )}
        <Button>{existing ? 'Save object' : 'Create object'}</Button>
      </div>
    </Form>
  )
}
