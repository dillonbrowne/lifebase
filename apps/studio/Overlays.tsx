import {
  Input,
  Select,
  Option,
  Checkbox,
  Action,
  Form,
  Disclosure,
  DisclosureTitle,
  Dialog,
  Button,
  finePointer,
} from '../../packages/ui'
import { useEffect, useState, lazy, Suspense } from 'react'
import { useCapabilities } from './Capabilities'
import { RequestButton } from './ModeSwitch'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, Check, Search, Plus, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import type { Answer, Entry } from '../../packages/contracts'
import {
  api,
  close,
  active,
  activeById,
  add,
  openRecord,
  show,
  run,
  refresh,
  useStudio,
  useWorkspace,
  useStatus,
  Glyph,
  problem,
  ago,
  daily,
  go,
} from './store'
import { Create, Schema } from './Fields'
import { Layout, RecordRow } from './Home'
import { Reporter } from './Feedback'
import { Inventory, inventoryTitle } from './Inventory'
const Settings = lazy(() => import('./Settings'))
function SearchPanel() {
  const can = useCapabilities()
  const w = useWorkspace(),
    [text, set] = useState(''),
    [q, search] = useState(''),
    [semantic, toggle] = useState(true),
    [index, choose] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => search(text.trim()), 180)
    return () => clearTimeout(t)
  }, [text])
  const commands = text.trimStart().startsWith('>')
  const [touch] = useState(() => !finePointer())
  const { data, isFetching } = useQuery({
    queryKey: ['search', q, semantic],
    queryFn: () => api.search(q, semantic),
    enabled: !!q && !commands && can.any('search.read'),
  })
  const all = active(w)
  const term = text.trim().toLowerCase()
  const rows: Entry[] = []
  if (!commands) {
    for (const row of all) {
      if (!term || (can.allow(row.kind, 'search.read') && row.title.toLowerCase().includes(term)))
        rows.push(row)
      if (rows.length === 50) break
    }
    if (data && q === text.trim()) {
      for (const hit of data) {
        const row = activeById(w, hit.id)
        if (row && can.allow(row.kind, 'search.read')) rows.push(row)
      }
    }
  }
  const actions = [
    ...(can.create
      ? [
          { title: 'Quick capture', fn: () => show('capture', can.capture ?? '') },
          ...(can.dailyNote
            ? [
                {
                  title: 'Open daily note',
                  fn: () => {
                    close()
                    daily(w)
                  },
                },
              ]
            : []),
        ]
      : []),
    ...(can.global('ai.ask') ? [{ title: 'Ask AI', fn: () => show('assistant') }] : []),
    ...(can.design('') ? [{ title: 'New object', fn: () => show('schema') }] : []),
    { title: 'Open settings', fn: () => show('settings') },
    { title: 'Help & feedback', fn: () => show('settings', 'Help & feedback') },
    { title: 'Report a bug', fn: () => show('bug') },
    { title: 'Request a feature', fn: () => show('feature') },
    ...(can.studio && can.instanceOwner
      ? [{ title: 'System health', fn: () => show('settings', 'System health') }]
      : []),
    ...(can.studio && can.global('dashboards.manage')
      ? [{ title: 'Customize home', fn: () => show('layout') }]
      : []),
    ...(can.studio ? [{ title: 'Open graph view', fn: () => go('graph') }] : []),
    ...w.objects
      .filter((d) => d.enabled)
      .flatMap((d) => [
        ...(can.createKind(d.slug)
          ? [{ title: 'New ' + d.singular, fn: () => show('create', d.slug) }]
          : []),
        { title: 'Open ' + d.label, fn: () => go('object/' + d.slug) },
      ]),
    ...w.views.map((v) => ({ title: 'Open ' + v.label, fn: () => go('view/' + v.id) })),
  ]
  const unique: { title: string; fn: () => void; record?: Entry }[] = commands
    ? actions.filter((x) => x.title.toLowerCase().includes(text.trim().slice(1).trim().toLowerCase()))
    : [
        ...(!can.studio && term
          ? w.objects
              .filter((d) => d.enabled && d.label.toLowerCase().includes(term))
              .map((d) => ({ title: `Open ${d.label}`, fn: () => go('object/' + d.slug) }))
          : []),
        ...Array.from(new Set(rows)).map((x) => ({
          title: x.title,
          fn: () => openRecord(x.id),
          record: x,
        })),
      ]
  return (
    <div className="stack searchPanel">
      <div className="row">
        <Search />
        <Input
          autoFocus
          placeholder="Search pages, people, tasks…"
          enterKeyHint="go"
          autoCapitalize="none"
          value={text}
          onChange={(e) => {
            set(e.target.value)
            choose(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const next = Math.max(
                0,
                Math.min(unique.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)),
              )
              choose(next)
              document.getElementById(`result-${next}`)?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter') unique[index]?.fn()
          }}
        />
      </div>
      {commands ? (
        <small>Commands</small>
      ) : (
        <div className="row between wrap">
          {can.any('search.read') && (
            <label className="row">
              <Checkbox checked={semantic} onChange={(e) => toggle(e.target.checked)} />
              Include semantic matches {isFetching && ' · Searching…'}
            </label>
          )}
          <Action
            className="muted"
            onClick={() => {
              set('>')
              choose(0)
            }}
          >
            {touch ? 'Commands' : 'Type > for commands'}
          </Action>
        </div>
      )}
      <div className="results">
        {unique.map((x, i) => (
          <Action id={`result-${i}`} key={i} className={i === index ? 'selected' : ''} onClick={x.fn}>
            {'record' in x && <Glyph record={x.record} />}
            <span className="growText">{x.title}</span>
            <small>
              {x.record
                ? (w.objects.find((d) => d.slug === x.record?.kind)?.singular ?? x.record.kind)
                : 'Command'}
            </small>
          </Action>
        ))}
      </div>
      {!can.studio &&
        !can.admin &&
        term &&
        !commands &&
        !w.objects.some((d) => d.enabled && d.label.toLowerCase().includes(term)) && (
          <div className="row wrap">
            <small>Missing a collection? Send “{text.slice(0, 80)}” to your administrator.</small>
            <RequestButton text={text} done={close} />
          </div>
        )}
      {can.capture && text && !commands && (
        <Button
          variant="outline"
          onClick={() => can.capture && run(add({ kind: can.capture, title: text }))}
        >
          <Plus />
          Create note “{text.slice(0, 40)}”
        </Button>
      )}
    </div>
  )
}
function Assistant({ id }: { id: string }) {
  const agents = useQuery({ queryKey: ['agents'], queryFn: () => api.agents() })
  const [agent, choose] = useState('')
  const can = useCapabilities()
  const w = useWorkspace(),
    status = useStatus()
  const [text, set] = useState(''),
    [answer, respond] = useState<Answer & { runId?: string }>(),
    [busy, load] = useState(false)
  const page = w.records.find((x) => x.id === id)
  function apply(
    section: 'objects' | 'suggestions' | 'views' | 'changes',
    index: number,
    personal: () => Promise<unknown>,
  ) {
    if (!agent) return personal()
    if (!answer?.runId) return Promise.reject(Error('Run this agent again'))
    return api.applyProposal(agent, { section, index, runId: answer.runId }).then(refresh).then(close)
  }
  function ask(prompt: string) {
    load(true)
    set(prompt)
    respond(undefined)
    void (agent ? api.runAgent(agent, prompt, id || undefined) : api.ask(prompt, id || undefined))
      .then(respond)
      .catch(problem)
      .finally(() => load(false))
  }
  return (
    <div className="stack">
      <div className="row muted">
        <Sparkles />
        {status?.chat || 'Semantic search'}
        {page && ` · ${page.title}`}
      </div>
      {!!agents.data?.length && (
        <Select
          disabled={busy}
          aria-label="AI agent"
          value={agent}
          onValueChange={(v) => {
            choose(v)
            respond(undefined)
          }}
        >
          <Option value="">My access</Option>
          {agents.data
            .filter((x) => x.enabled)
            .map((x) => (
              <Option key={x.id} value={x.id}>
                {x.name}
              </Option>
            ))}
        </Select>
      )}
      {!status?.chat && (
        <p>
          Find related pages or extract tasks from checklists and “Todo:” lines.
          {can.studio && can.admin && ' Connect a chat model in Settings for generated answers.'}
        </p>
      )}
      {answer && (
        <>
          <div className="response">{answer.text}</div>
          {can.studio &&
            can.admin &&
            answer.objects.map((d, i) => (
              <Button
                key={d.slug}
                variant="outline"
                onClick={() =>
                  run(
                    apply('objects', i, () =>
                      api
                        .define(d)
                        .then(refresh)
                        .then(() => toast.success('Object saved')),
                    ),
                  )
                }
              >
                <Plus />
                Install {d.label}
              </Button>
            ))}
          {can.create &&
            answer.suggestions.map(
              (p, i) =>
                can.createKind(p.kind) && (
                  <Button
                    key={i}
                    variant="outline"
                    onClick={() => run(apply('suggestions', i, () => add(p, false)))}
                  >
                    <Plus />
                    Create: {p.title}
                  </Button>
                ),
            )}
          {answer.changes.map(
            ({ id, patch }, i) =>
              can.edit(id) && (
                <div key={i} className="stack">
                  <strong>{w.records.find((x) => x.id === id)?.title}</strong>
                  <pre className="response">{JSON.stringify(patch, null, 2)}</pre>
                  <Button
                    onClick={() =>
                      run(apply('changes', i, () => api.update(id, patch).then(refresh).then(close)))
                    }
                  >
                    Apply proposed edit
                  </Button>
                </div>
              ),
          )}
          {answer.views.map(
            (v, i) =>
              can.allow(v.kind, 'views.create') && (
                <div key={v.id} className="stack">
                  <pre className="response">{JSON.stringify(v.filters, null, 2)}</pre>
                  <Button
                    onClick={() =>
                      run(apply('views', i, () => api.saveView(v).then(refresh).then(close)))
                    }
                  >
                    Save {v.label} · {v.layout}
                  </Button>
                </div>
              ),
          )}
          <h3>Sources</h3>
          {answer.sources.map((hit) => {
            const r = w.records.find((r) => r.id === hit.id)
            return r && <RecordRow key={r.id} r={r} />
          })}
        </>
      )}
      {!answer && (
        <div className="row wrap">
          {(page
            ? ['Extract tasks', 'Find related notes']
            : ['Upcoming trips', 'Books to read', 'Design projects']
          ).map((t) => (
            <Button key={t} variant="outline" size="sm" onClick={() => ask(t)}>
              {t}
            </Button>
          ))}
        </div>
      )}
      <Form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
        }}
      >
        <Input
          autoFocus
          required
          value={text}
          onChange={(e) => set(e.target.value)}
          placeholder="Ask about your workspace…"
          enterKeyHint="send"
        />
        <Button disabled={busy} aria-label="Send">
          {busy ? 'Searching…' : <ArrowUp />}
        </Button>
      </Form>
    </div>
  )
}
function History({ id }: { id: string }) {
  const can = useCapabilities()
  const w = useWorkspace(),
    current = w.records.find((r) => r.id === id)
  const { data, error } = useQuery({
    queryKey: ['history', id],
    queryFn: () => api.history(id),
    refetchInterval: 10000,
  })
  if (!current || error) return <p>Page history is unavailable.</p>
  return (
    <div className="stack">
      {data?.map(({ snapshot: r, actor, event, seq }) => (
        <Disclosure key={r.version}>
          <DisclosureTitle>
            v{r.version} · {event} by {actor} · {ago(r.updated)}
          </DisclosureTitle>
          <h3>{r.title}</h3>
          <div className="response">
            {JSON.stringify(r.data)}
            {'\n'}
            {r.body}
          </div>
          {can.edit(id) &&
            can.allow(current.kind, 'records.history.restore') &&
            current.version !== r.version && (
              <Button
                onClick={() =>
                  run(api.restoreRevision(current.id, seq, current.version).then(refresh).then(close))
                }
              >
                <Check />
                Restore version
              </Button>
            )}
        </Disclosure>
      ))}
    </div>
  )
}
export function Overlays() {
  const { modal, arg } = useStudio()
  const can = useCapabilities()
  const w = useWorkspace()
  if (!modal) return null
  if (
    (modal === 'assistant' && !can.global('ai.ask')) ||
    (modal === 'layout' && (!can.studio || !can.global('dashboards.manage')))
  )
    return null
  if (
    (modal === 'schema' && !can.design(arg)) ||
    ((modal === 'create' || modal === 'capture') && !can.create)
  )
    return null
  const d = w.objects.find((x) => x.slug === arg.split(':')[0])
  const titles = {
    bug: 'Report a bug',
    feature: 'Request a feature',
    create: `New ${d?.singular.toLowerCase() ?? 'page'}`,
    capture: 'Quick capture',
    search: 'Search Lifebase',
    assistant: 'Ask AI',
    settings: 'Settings',
    schema: d ? `Customize ${d.label}` : 'New object',
    history: 'Page history',
    layout: 'Customize home',
    inventory: inventoryTitle(arg),
  }
  const title = titles[modal]
  const children = {
    bug: <Reporter kind="bug" key="bug" />,
    feature: <Reporter kind="feature" key="feature" />,
    create: <Create kind={arg} capture={false} />,
    capture: <Create kind={arg} capture />,
    search: <SearchPanel />,
    assistant: <Assistant id={arg} />,
    settings: (
      <Suspense fallback="Loading settings…">
        <Settings />
      </Suspense>
    ),
    schema: <Schema kind={arg} />,
    history: <History id={arg} />,
    layout: <Layout />,
    inventory: <Inventory key={arg} arg={arg} />,
  }[modal]
  return (
    <Dialog
      title={title}
      close={() => show(null)}
      wide={['schema', 'settings', 'assistant'].includes(modal)}
      guard={['schema', 'layout', 'inventory', 'bug', 'feature'].includes(modal)}
    >
      {children}
    </Dialog>
  )
}
