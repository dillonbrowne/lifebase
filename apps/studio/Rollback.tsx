import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Camera, ChevronLeft, Pause, Play, Undo2 } from 'lucide-react'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  Option,
  Select,
  confirmAction,
} from '../../packages/ui'
import type { RollbackPreview, SnapshotInfo } from '../../packages/contracts/snapshots'
import { api, client, run } from './store'

type Result = Awaited<ReturnType<typeof api.rollBack>>
const pages = (n: number) => (n === 1 ? '1 page' : `${n.toLocaleString()} pages`)
function title(s: SnapshotInfo) {
  if (s.reason === 'agent') return `Before changes by ${s.label}`
  if (s.reason === 'rollback') return 'Before a rollback'
  return s.reason === 'daily' ? 'Daily snapshot' : `Taken by ${s.label}`
}
const time = (s: SnapshotInfo) =>
  new Date(s.created).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

export function Rollback() {
  const { data, error } = useQuery({
    queryKey: ['snapshots', api.namespace],
    queryFn: () => api.snapshots(),
  })
  const [selected, select] = useState('')
  const [result, finish] = useState<Result>()
  const [busy, set] = useState(false)
  if (!data) return <p>{error?.message ?? 'Loading snapshots…'}</p>
  const snapshot = data.snapshots.find((s) => s.id === selected)
  if (snapshot)
    return (
      <Review
        key={snapshot.id}
        snapshot={snapshot}
        close={() => select('')}
        done={(r) => {
          finish(r)
          select('')
        }}
      />
    )
  async function take() {
    set(true)
    try {
      await api.takeSnapshot()
      await client.invalidateQueries({ queryKey: ['snapshots'] })
    } finally {
      set(false)
    }
  }
  return (
    <div className="stack">
      <h3>Rollback</h3>
      <p>
        Undo what an agent changed, or go back to an earlier point. Lifebase takes a snapshot before an
        agent’s first change, every hour while it keeps working, and once a day.
      </p>
      {data.backups === false && (
        <div className="panel stack" role="note">
          <strong>This server has no scheduled backup</strong>
          <span>
            Snapshots are stored in the same database, so losing the database loses them too. Add a
            schedule under Backups.
          </span>
        </div>
      )}
      <div role="status">
        {result && (
          <div className="panel stack">
            <strong>Rolled back</strong>
            <Counts {...result} />
            <Button className="self-start" variant="outline" onClick={() => select(result.undo)}>
              <Undo2 />
              Undo this rollback
            </Button>
          </div>
        )}
      </div>
      <div className="row wrap">
        <h3 className="grow">Snapshots</h3>
        <Button variant="outline" disabled={busy} onClick={() => run(take())}>
          <Camera />
          Take a snapshot
        </Button>
      </div>
      <small>Kept for {data.days === 1 ? '1 day' : `${data.days} days`}.</small>
      {!data.snapshots.length && <small>No snapshots yet.</small>}
      {data.snapshots.map((s) => (
        <div key={s.id} className="fieldCard row wrap">
          <div className="grow min-w-0">
            <strong className="block break-words">{title(s)}</strong>
            <small>
              {time(s)} · {pages(s.records)}
            </small>
          </div>
          <Button
            size="sm"
            variant="outline"
            aria-label={`Review ${title(s)}, ${time(s)}`}
            onClick={() => select(s.id)}
          >
            Review
          </Button>
        </div>
      ))}
    </div>
  )
}
function Counts({ revert, restore, trash }: { revert: number; restore: number; trash: number }) {
  if (!revert && !restore && !trash) return <span>No pages to undo.</span>
  return (
    <ul className="list-disc pl-5">
      {revert > 0 && <li>{pages(revert)} back to an earlier version</li>}
      {restore > 0 && <li>{pages(restore)} out of Trash</li>}
      {trash > 0 && <li>{pages(trash)} into Trash</li>}
    </ul>
  )
}
const actions = { revert: 'Earlier version', restore: 'Out of Trash', trash: 'Into Trash' }
function Review({
  snapshot,
  close,
  done,
}: {
  snapshot: SnapshotInfo
  close: () => void
  done: (result: Result) => void
}) {
  const [agent, choose] = useState(snapshot.agent ?? '')
  const [later, includeLater] = useState(false)
  // Lifebase does not record who changed these, so leave them alone when undoing one agent.
  const [settings, includeSettings] = useState(!snapshot.agent)
  const [busy, set] = useState(false)
  const options = { ...(agent ? { agent } : {}), later: !!agent && later, settings }
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['snapshots', api.namespace, snapshot.id, options],
    queryFn: () => api.previewRollback(snapshot.id, options),
    placeholderData: (previous) => previous,
    gcTime: 0,
  })
  async function submit(preview: RollbackPreview) {
    const approved = await confirmAction(
      'Roll back?',
      'Lifebase takes a snapshot of how things are now, so you can undo this.',
      'Roll back',
    )
    if (!approved) return
    set(true)
    try {
      const result = await api.rollBack(snapshot.id, { ...options, digest: preview.digest })
      done(result)
      await client.invalidateQueries()
    } catch (err) {
      await refetch()
      throw err
    } finally {
      set(false)
    }
  }
  const nothing =
    !!data &&
    !data.changes.length &&
    !data.structure.length &&
    !(settings && Object.values(data.settings).some(Boolean))
  return (
    <div className="stack">
      <Button variant="ghost" className="-ml-2.5 self-start" autoFocus onClick={close}>
        <ChevronLeft />
        All snapshots
      </Button>
      <div>
        <h3 className="break-words">{title(snapshot)}</h3>
        <small>{time(snapshot)}</small>
      </div>
      {!data && <p>{error?.message ?? 'Comparing with the workspace…'}</p>}
      {data && (
        <>
          <Agents agents={data.agents} reload={() => refetch()} />
          <label>
            What to undo
            <Select
              aria-label="What to undo"
              value={agent}
              disabled={busy}
              onValueChange={(id) => {
                choose(id)
                includeLater(false)
                includeSettings(!id)
              }}
            >
              <Option value="">Everything since this snapshot</Option>
              {snapshot.agent && !data.agents.some((a) => a.id === snapshot.agent) && (
                <Option value={snapshot.agent}>{`Only changes by ${snapshot.label}`}</Option>
              )}
              {data.agents.map((a) => (
                <Option key={a.id} value={a.id}>{`Only changes by ${a.label}`}</Option>
              ))}
            </Select>
          </label>
          {!!agent && (data.later > 0 || later) && (
            <label className="row">
              <Checkbox
                checked={later}
                disabled={busy}
                onChange={(e) => includeLater(e.target.checked)}
              />
              Also undo what someone else edited after the agent
            </label>
          )}
          <label className="row">
            <Checkbox
              checked={settings}
              disabled={busy}
              onChange={(e) => includeSettings(e.target.checked)}
            />
            Also restore my views and dashboard, and the workspace’s automations
          </label>
          <div className="panel stack" aria-busy={isFetching} role="status">
            <strong>{nothing ? 'Nothing to roll back' : 'This will change'}</strong>
            <Counts {...data} />
            {data.structure.length > 0 && (
              <ul className="list-disc pl-5">
                {data.structure.map((s) => (
                  <li key={s.label}>
                    {s.action === 'hide'
                      ? `Turn off the new ${s.label} collection`
                      : `Restore the setup of ${s.label}`}
                  </li>
                ))}
              </ul>
            )}
            {settings && <Personal {...data.settings} />}
          </div>
          {data.changes.length > 0 && (
            <Disclosure>
              <DisclosureTitle>Show pages</DisclosureTitle>
              <ul className="stack mt-3">
                {data.changes.map((c) => (
                  <li key={c.id} className="row wrap">
                    <span className="grow min-w-0 break-words">{c.title}</span>
                    <small>
                      {c.kind} · {actions[c.action]}
                    </small>
                  </li>
                ))}
                <More shown={data.changes.length} total={data.revert + data.restore + data.trash} />
              </ul>
            </Disclosure>
          )}
          {data.kept.length > 0 && (
            <Disclosure>
              <DisclosureTitle>Staying as they are ({data.keptCount.toLocaleString()})</DisclosureTitle>
              <ul className="stack mt-3">
                {data.kept.map((k, i) => (
                  <li key={i}>
                    <span className="block break-words">{k.title}</span>
                    <small>{k.reason}</small>
                  </li>
                ))}
                <More shown={data.kept.length} total={data.keptCount} />
              </ul>
            </Disclosure>
          )}
          <small>
            Posted transactions, sent emails and webhooks, sharing and members always stay as they are.
          </small>
          <Button
            className="self-start"
            disabled={busy || isFetching || nothing}
            onClick={() => run(submit(data))}
          >
            <Undo2 />
            {busy ? 'Rolling back…' : 'Roll back'}
          </Button>
        </>
      )}
    </div>
  )
}
function More({ shown, total }: { shown: number; total: number }) {
  return total > shown ? <li>And {(total - shown).toLocaleString()} more</li> : null
}
function Personal({ views, dashboard, automations }: RollbackPreview['settings']) {
  if (!views && !dashboard && !automations) return null
  return (
    <ul className="list-disc pl-5">
      {views > 0 && <li>Restore {views === 1 ? '1 view' : `${views} views`}</li>}
      {dashboard && <li>Restore your dashboard</li>}
      {automations > 0 && (
        <li>Restore {automations === 1 ? '1 automation' : `${automations} automations`}</li>
      )}
    </ul>
  )
}
function Agents({
  agents,
  reload,
}: {
  agents: RollbackPreview['agents']
  reload: () => Promise<unknown>
}) {
  if (!agents.length) return null
  return (
    <div className="stack">
      <strong>Agents, apps and devices that changed things since then</strong>
      {agents.map((a) => (
        <div key={a.id} className="fieldCard row wrap">
          <div className="grow min-w-0">
            <span className="block break-words">{a.label}</span>
            <small>
              {a.changes === 1 ? '1 item' : `${a.changes.toLocaleString()} items`}
              {a.paused && ' · Paused'}
            </small>
          </div>
          {a.paused !== null && (!a.paused || a.own) && (
            <Button
              size="sm"
              variant="outline"
              aria-label={`${a.paused ? 'Resume' : 'Pause'} ${a.label}`}
              onClick={() => run(api.pauseAgent(a.id, !a.paused).then(reload))}
            >
              {a.paused ? <Play /> : <Pause />}
              {a.paused ? 'Resume' : 'Pause'}
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
