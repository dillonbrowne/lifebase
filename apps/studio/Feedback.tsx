import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bug, Lightbulb, ArrowUpRight, Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  Button,
  Checkbox,
  Input,
  Textarea,
  TextLink,
  Disclosure,
  DisclosureTitle,
} from '../../packages/ui'
import { ago, api, close, run, show, useStudio } from './store'
import { diagnostics, issue, repository, type Kind } from './issues'

const external = { target: '_blank', rel: 'noopener noreferrer' }
function useDetails() {
  const { data } = useQuery({
    queryKey: ['release'],
    queryFn: () => api.releaseInfo(),
    staleTime: Infinity,
  })
  const { theme, accent } = document.documentElement.dataset
  const reference = useStudio((s) => s.arg)
  return {
    technical: diagnostics(data, navigator.userAgent, theme ?? 'System', accent ?? 'Forest', reference),
    source:
      data?.source ??
      `${repository}/tree/${data?.revision && data.revision !== 'dev' ? data.revision : 'main'}`,
  }
}
function copy(text: string) {
  run(
    navigator.clipboard.writeText(text).then(() => {
      toast.success('Copied to clipboard')
    }),
  )
}
export function Help() {
  const { technical, source } = useDetails()
  return (
    <div className="stack">
      <h3>Help &amp; feedback</h3>
      <div className="row wrap">
        <Button onClick={() => show('bug')}>
          <Bug />
          Report a bug
        </Button>
        <Button variant="outline" onClick={() => show('feature')}>
          <Lightbulb />
          Request a feature
        </Button>
      </div>
      <div className="healthList">
        <TextLink href={source} {...external} className="row between">
          Source code · Self-hosting license <ArrowUpRight size={16} />
        </TextLink>
        {Object.entries({
          'Browse existing issues': '/issues',
          Documentation: '#readme',
          'Release notes': '/releases',
          'Report a security issue privately': '/security/advisories/new',
        }).map(([label, path]) => (
          <TextLink key={path} href={repository + path} {...external} className="row between">
            {label}
            <ArrowUpRight size={16} />
          </TextLink>
        ))}
      </div>
      <pre className="response">{technical}</pre>
      <div>
        <Button variant="outline" onClick={() => copy(technical)}>
          <Copy />
          Copy diagnostics
        </Button>
      </div>
    </div>
  )
}
export function Reporter({ kind }: { kind: Kind }) {
  const { technical } = useDetails()
  const bug = kind === 'bug'
  const [title, setTitle] = useState(''),
    [problem, setProblem] = useState(''),
    [expectation, setExpectation] = useState(''),
    [steps, setSteps] = useState(''),
    [include, setInclude] = useState(false)
  const {
    report,
    url,
    copy: long,
  } = issue(kind, title, problem, expectation, steps, include ? technical : '')
  return (
    <div className="stack issueDraft">
      <p>
        GitHub issues are public. Remove personal details and secrets.{' '}
        <TextLink href={repository + '/security/advisories/new'} {...external}>
          Report security issues privately.
        </TextLink>
      </p>
      <label>
        Title
        <Input autoFocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        {bug ? 'What went wrong?' : 'What problem are you trying to solve?'}
        <Textarea
          rows={3}
          maxLength={8000}
          value={problem}
          onChange={(e) => setProblem(e.target.value)}
        />
      </label>
      <label>
        {bug ? 'What did you expect?' : 'What would you like to change?'}
        <Textarea
          rows={2}
          maxLength={8000}
          value={expectation}
          onChange={(e) => setExpectation(e.target.value)}
        />
      </label>
      <label>
        {bug ? 'Steps to reproduce' : 'Current workaround'}
        <Textarea rows={2} maxLength={8000} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </label>
      <label className="row">
        <Checkbox checked={include} onChange={(e) => setInclude(e.target.checked)} />
        Include technical details
      </label>
      {include && <pre className="response">{technical}</pre>}
      <Disclosure>
        <DisclosureTitle>Preview report</DisclosureTitle>
        <pre className="response">{report}</pre>
      </Disclosure>
      <small>
        {long
          ? 'Copy this longer report, then paste it into the GitHub form.'
          : 'Opens a draft on GitHub. The text will be in the URL. Review it before submitting.'}
      </small>
      <div className="row wrap">
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button variant="outline" disabled={!report} onClick={() => copy(report)}>
          Copy report
        </Button>
        <Button
          disabled={!title.trim() || !problem.trim()}
          onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
        >
          Open GitHub issue <ArrowUpRight />
        </Button>
      </div>
    </div>
  )
}
export function SystemHealth() {
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ['system-health', api.namespace],
    queryFn: () => api.health(),
    refetchInterval: 30000,
    retry: false,
  })
  if (error || !data) return <p>{error ? 'System health unavailable.' : 'Checking system health…'}</p>
  const { backup: b } = data
  const when = (time: number) => (time ? ago(time) : 'Not recorded')
  const drill = (ok: number, failed: number) =>
    failed > ok ? `Failed ${when(failed)} · Last pass: ${when(ok)}` : when(ok)
  const size = (n: number) =>
    `${(n / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 })} MiB`
  const rows = (entries: Record<string, string>) => (
    <dl className="healthList">
      {Object.entries(entries).map(([k, v]) => (
        <div className="row wrap between" key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
  return (
    <div className="stack">
      <div className="row between wrap">
        <h3>System health</h3>
        <Button variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}>
          <RefreshCw />
          Refresh
        </Button>
      </div>
      {rows({
        Lifebase: `${data.release.version} · ${data.release.revision}`,
        Database: `PostgreSQL ${data.postgres} · ${data.connections}/${data.limit} connections`,
        'Background jobs': `${data.running ? 'Running' : 'Stopped'} · ${data.jobs} pending`,
        'Search index': `${data.pending} pending · ${data.failed} retrying`,
        'Webhook backlog': String(data.webhooks),
        Attachments: size(data.storage),
      })}
      <h3>Backup &amp; recovery</h3>
      {rows({
        Schedule: b.overdue ? 'Overdue' : b.scheduled ? 'On schedule' : 'Manual only',
        'Last backup run':
          b.lastFailure > b.lastSuccess ? 'Failed · ' + when(b.lastFailure) : when(b.lastSuccess),
        ...(!data.replicas && {
          'Local snapshot': when(b.local),
          'Local restore drill': drill(b.localDrill, b.localDrillFailure),
        }),
        'Snapshot size': size(b.bytes),
        ...(b.lastSwitch
          ? {
              'Last database switch': `${{ activated: 'Restored copy activated', rollback: 'Rolled back', fallback: 'Activation failed, previous database reopened' }[b.lastSwitch.event]} · ${when(b.lastSwitch.at)}`,
            }
          : {}),
        ...(b.destination === 's3'
          ? { 'Encrypted S3 copy': when(b.s3), 'S3 restore drill': drill(b.s3Drill, b.s3DrillFailure) }
          : {}),
      })}
      <h3>Performance</h3>
      {rows({
        ...(data.replicas && {
          'API / worker replicas': `${data.replicas.apis} / ${data.replicas.workers}`,
        }),
        'API · p95': `${data.httpP95} ms`,
        'Search · p95': data.searchP95 ? `${data.searchP95} ms` : 'No samples',
        'Active requests': String(data.requests),
        Memory: size(data.memory),
      })}
      <small>Latency uses up to 512 recent samples from this worker.</small>
      {data.cache && (
        <>
          <h3>Cache</h3>
          {rows({
            ...(data.cache.mode && { Mode: data.cache.mode }),
            ...(data.cache.memoryBytes !== undefined && {
              'Local cache': size(data.cache.memoryBytes),
              'Local hits': String(data.cache.memoryHits ?? 0),
            }),
            ...(data.cache.coalesced !== undefined && {
              'Combined requests': String(data.cache.coalesced),
            }),
            Status: {
              disabled: 'Disabled',
              connected: 'Connected',
              degraded: 'Degraded · using fallback',
            }[data.cache.status],
            ...(data.cache.status !== 'disabled'
              ? {
                  'Hits / misses': `${data.cache.hits} / ${data.cache.misses}`,
                  'Bypassed reads': String(data.cache.bypasses),
                  ...(data.cache.bytes !== undefined ? { 'Server memory': size(data.cache.bytes) } : {}),
                  ...(data.cache.evicted !== undefined
                    ? { 'Server evictions': String(data.cache.evicted) }
                    : {}),
                }
              : {}),
          })}
        </>
      )}
      <h3>Telemetry configuration</h3>
      {rows({
        Metrics: data.exporters.metrics,
        Logs: data.exporters.logs === 'none' ? 'stdout' : 'stdout + OTLP',
        Traces: data.exporters.traces,
        Studio: data.release.browser ? 'Enabled' : 'Off',
        'Telemetry errors since startup': String(data.telemetryErrors),
      })}
      <div className="row wrap">
        {data.grafana && (
          <Button asChild>
            <TextLink href={data.grafana} {...external}>
              Open Grafana <ArrowUpRight />
            </TextLink>
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() =>
            copy(
              JSON.stringify(
                {
                  version: data.release.version,
                  revision: data.release.revision,
                  exporters: data.exporters,
                },
                null,
                2,
              ),
            )
          }
        >
          <Copy />
          Copy diagnostics
        </Button>
      </div>
    </div>
  )
}
