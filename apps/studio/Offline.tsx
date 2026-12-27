import { useState, lazy, Suspense } from 'react'
import { isFinancial } from '../../packages/contracts/features'
import { useQuery } from '@tanstack/react-query'
import { Button, Checkbox, Form, Input, Textarea, confirmAction } from '../../packages/ui'
import { acceptRecord, api, run, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'
import {
  unlock,
  reconcile,
  hasOffline,
  clearOffline,
  type Snapshot,
  type OfflineItem,
} from './offline-vault'
import { toast } from 'sonner'
const WorkoutRecovery = lazy(() => import('./training/Player').then((m) => ({ default: m.Recovery })))

export function OfflineSettings() {
  const w = useWorkspace()
  const can = useCapabilities()
  const [kinds, set] = useState<string[]>([])
  const options = w.objects.filter(
    (d) =>
      d.enabled &&
      can.global('records.export') &&
      can.fullRead(d.slug) &&
      can.allow(d.slug, 'schema.read') &&
      can.allow(d.slug, 'records.read') &&
      d.recipe?.offline !== false &&
      !isFinancial(d),
  )
  const initial = (): Snapshot => ({
    principal: api.principal,
    tenant: api.tenant,
    at: Date.now(),
    kinds,
    rows: w.records
      .filter((r) => !r.trashed && kinds.includes(r.kind) && options.some((d) => d.slug === r.kind))
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        version: r.version,
        editable:
          !r.doc &&
          can.edit(r.id) &&
          can.allow(r.kind, 'records.update') &&
          can.field(r.kind, '$body') &&
          can.field(r.kind, '$title'),
      })),
  })
  return (
    <div className="stack">
      <h3>Offline collections</h3>
      <p>
        Save titles and text on this browser. Choose a separate local passphrase. Open this panel to
        review queued edits when you reconnect.
      </p>
      <OfflineReader
        initial={initial}
        choices={options.map((d) => (
          <label className="row" key={d.slug}>
            <Checkbox
              checked={kinds.includes(d.slug)}
              onChange={(e) =>
                set(e.target.checked ? [...kinds, d.slug] : kinds.filter((x) => x !== d.slug))
              }
            />
            {d.label}
          </label>
        ))}
      />
    </div>
  )
}

export function OfflineReader({
  initial,
  choices,
}: {
  initial?: () => Snapshot
  choices?: React.ReactNode
}) {
  const [pass, setPass] = useState('')
  const [active, select] = useState('')
  const [copy, set] = useState<Awaited<ReturnType<typeof unlock>>>()
  const [busy, wait] = useState(false)
  const [filter, search] = useState('')
  const [conflict, compare] = useState<OfflineItem>()
  const { data: exists, refetch } = useQuery({
    queryKey: ['offline'],
    queryFn: hasOffline,
    networkMode: 'always',
  })
  const item = copy?.data.rows.find((r) => r.id === active)
  const pending = copy?.data.rows.filter((r) => r.draft) ?? []
  const online = !!initial
  async function open() {
    const seed = exists ? undefined : initial?.()
    if (seed && !seed.kinds.length) throw Error('Choose one or more collections.')
    const loaded = await unlock(pass, seed)
    if (online && (loaded.data.tenant !== api.tenant || loaded.data.principal !== api.principal))
      throw Error('Switch to the original account and workspace.')
    set(loaded)
    setPass('')
    await refetch()
  }
  async function change(row: OfflineItem) {
    if (!copy) return
    const data = { ...copy.data, rows: copy.data.rows.map((r) => (r.id === row.id ? row : r)) }
    await copy.persist(data)
    compare(undefined)
    set({ ...copy, data })
    select('')
  }
  async function apply(row: OfflineItem) {
    if (!online) return
    const remote = await api.get(row.id)
    const patch = reconcile(row, remote)
    if (patch === 'conflict') {
      compare({ ...row, title: remote.title, body: remote.body, version: remote.version })
      select(row.id)
      return
    }
    if (typeof patch === 'string')
      throw Error(
        'This page changed or is no longer editable. Your draft is still here. Compare it in Studio.',
      )
    const saved = Object.keys(patch).length === 1 ? remote : await api.update(row.id, patch)
    acceptRecord(saved)
    await change({
      ...row,
      draft: undefined,
      title: saved.title,
      body: saved.body,
      version: saved.version,
    })
    toast.success('Offline edit synced')
  }
  function perform(fn: () => Promise<void>) {
    wait(true)
    run(fn().finally(() => wait(false)))
  }
  return (
    <div className="stack">
      {!online && (
        <>
          <h1>Offline</h1>
          <Button variant="outline" onClick={() => location.reload()}>
            Reconnect
          </Button>
        </>
      )}
      <Suspense>
        <WorkoutRecovery online={online} />
      </Suspense>
      {!copy ? (
        exists === false && !online ? (
          <p>No offline collection saved.</p>
        ) : (
          <Form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              perform(open)
            }}
          >
            {exists === false && choices}
            <label>
              Offline passphrase
              <Input
                type="password"
                autoComplete="off"
                required
                minLength={12}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
              />
            </label>
            <Button disabled={busy || exists === undefined}>
              {exists ? 'Unlock offline copy' : 'Save offline copy'}
            </Button>
          </Form>
        )
      ) : (
        <>
          <small>
            {copy.data.rows.length} pages · {pending.length} queued ·{' '}
            {new Date(copy.data.at).toLocaleString()}
          </small>
          {item ? (
            <Form
              key={item.id}
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                const form = new FormData(e.currentTarget)
                const title = form.get('title'),
                  body = form.get('body')
                if (typeof title === 'string' && typeof body === 'string')
                  perform(() => change({ ...(conflict ?? item), draft: { title, body } }))
              }}
            >
              {conflict && (
                <>
                  <strong role="alert">This page changed online</strong>
                  <Input aria-label="Online title" readOnly value={conflict.title} />
                  <Textarea aria-label="Online text" readOnly rows={6} value={conflict.body} />
                  <p>
                    Review the saved version above. Edit your draft below, then queue it against this
                    version. Syncing will replace any fields you leave different.
                  </p>
                </>
              )}
              <Input
                aria-label="Offline title"
                name="title"
                required
                readOnly={!item.editable}
                defaultValue={item.draft?.title ?? item.title}
              />
              <Textarea
                aria-label="Offline text"
                rows={10}
                name="body"
                readOnly={!item.editable}
                defaultValue={item.draft?.body ?? item.body}
              />
              {item.editable && (
                <Button disabled={busy}>{conflict ? 'Queue reviewed edit' : 'Queue edit'}</Button>
              )}
              {item.draft && (
                <Button
                  disabled={busy}
                  type="button"
                  variant="outline"
                  onClick={() => perform(() => change({ ...(conflict ?? item), draft: undefined }))}
                >
                  Discard edit
                </Button>
              )}
              <Button
                variant="ghost"
                type="button"
                onClick={() => {
                  compare(undefined)
                  select('')
                }}
              >
                Back
              </Button>
            </Form>
          ) : (
            <>
              <Input
                aria-label="Search offline"
                placeholder="Search saved pages"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
              {[...pending, ...copy.data.rows.filter((r) => !r.draft)]
                .filter((r) =>
                  ((r.draft ?? r).title + ' ' + (r.draft ?? r).body)
                    .toLowerCase()
                    .includes(filter.toLowerCase()),
                )
                .slice(0, 100)
                .map((r) => (
                  <div key={r.id} className="row wrap">
                    <Button className="growText" variant="ghost" onClick={() => select(r.id)}>
                      {r.draft?.title ?? r.title}
                    </Button>
                    {r.draft &&
                      (online ? (
                        <Button disabled={busy} onClick={() => perform(() => apply(r))}>
                          Sync edit
                        </Button>
                      ) : (
                        <small>Queued</small>
                      ))}
                  </div>
                ))}
            </>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              set(undefined)
              compare(undefined)
              select('')
              search('')
            }}
          >
            Lock offline copy
          </Button>
        </>
      )}
      {exists && (
        <Button
          disabled={busy}
          variant="ghost"
          onClick={() =>
            perform(async () => {
              if (
                !(await confirmAction(
                  'Clear offline copy?',
                  'This removes saved pages and queued edits from this browser.',
                  'Clear',
                ))
              )
                return
              await clearOffline()
              compare(undefined)
              set(undefined)
              select('')
              setPass('')
              await refetch()
            })
          }
        >
          Clear offline copy
        </Button>
      )}
    </div>
  )
}
