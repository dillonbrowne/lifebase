import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, Cloud, HardDrive } from 'lucide-react'
import {
  Button,
  Disclosure,
  DisclosureTitle,
  Input,
  Option,
  Select,
  confirmAction,
} from '../../packages/ui'
import { backupSettings, retention, type BackupSettings } from '../../packages/contracts/backups'
import { api, run } from './store'

type Status = Awaited<ReturnType<typeof api.backups>>
type Action = Parameters<typeof api.manageBackups>[0]
export function Backups() {
  const { data, error, refetch } = useQuery({
    queryKey: ['backups', api.namespace],
    queryFn: () => api.backups(),
  })
  if (!data) return <p>{error?.message ?? 'Loading recovery points…'}</p>
  return (
    <Panel
      info={data}
      reload={async () => {
        await refetch()
      }}
    />
  )
}
function Panel({ info, reload }: { info: Status; reload: () => Promise<void> }) {
  const [config, set] = useState(() =>
    backupSettings.parse(info.cluster ? { ...info.settings, destination: 's3' } : info.settings),
  )
  const [busy, work] = useState('')
  const [report, show] = useState<Awaited<ReturnType<typeof api.manageBackups>>>()
  const [source, choose] = useState<'local' | 's3'>(info.cluster ? 's3' : 'local')
  const names = source === 's3' ? info.remote : info.local.map((x) => x.name)
  const pending = retention(names, config)
  const locked = info.managed || !!busy
  async function submit(input: Action) {
    if (
      'database' in input &&
      !(await confirmAction(
        'Switch the active database?',
        `All workspaces will switch to ${input.database}. Everyone will need to sign in again. The current database is kept for rollback.`,
        'Switch database',
      ))
    )
      return
    if (
      input.action === 'restore' &&
      !(await confirmAction(
        'Restore a copy of the instance?',
        'Lifebase will take a recovery point, then restore this snapshot in a separate database. Sessions and pending deliveries are cleared and API keys are suspended in the copy.',
        'Restore copy',
      ))
    )
      return
    work(input.action)
    show(undefined)
    try {
      const result = await api.manageBackups(input)
      show(result)
      if (input.action === 'save') set({ ...config, secret: '', encryptionKey: '' })
    } finally {
      work('')
      if (!('database' in input)) await reload()
    }
  }
  function field(key: keyof BackupSettings, label: string, placeholder = '', hidden = false) {
    const numeric = typeof config[key] === 'number'
    return (
      <label key={key} className="grow min-w-0">
        {label}
        <Input
          type={numeric ? 'number' : hidden ? 'password' : 'text'}
          disabled={locked}
          value={config[key]}
          placeholder={placeholder}
          autoComplete={hidden ? 'new-password' : 'off'}
          onChange={(e) => set({ ...config, [key]: numeric ? Number(e.target.value) : e.target.value })}
        />
      </label>
    )
  }
  return (
    <div className="stack">
      <h3>Backups & recovery</h3>
      <p>
        Snapshots include all workspaces, accounts, revision history and files. Keep a separate copy of
        your deployment secrets and server configuration.
      </p>
      <div className="row wrap">
        <Button
          disabled={!!busy || (!!info.cluster && !info.encrypted)}
          onClick={() => run(submit({ action: 'create' }))}
        >
          <Archive />
          Back up now
        </Button>
        <small>
          {info.settings.schedule ? `Schedule: ${info.settings.schedule}` : 'Manual backups'} ·{' '}
          {info.cluster
            ? info.encrypted
              ? 'Encrypted S3'
              : 'Configure encrypted S3 first'
            : info.settings.destination === 's3'
              ? 'Local + encrypted S3'
              : 'Local storage'}
        </small>
      </div>
      <div role="status">
        {busy
          ? 'Working…'
          : report && (
              <div className="panel stack">
                {report.message}
                {report.database && (
                  <>
                    <strong>Restored database</strong>
                    <code className="break-all">{report.database}</code>
                  </>
                )}
                {report.recoveryPoint && <small>Recovery point: {report.recoveryPoint}</small>}
              </div>
            )}
      </div>
      {info.selection && (
        <div className="stack">
          <small className="break-all">Active database: {info.selection.active}</small>
          {info.cluster && (
            <small>
              Drain the replicas and use the maintenance role to activate or roll back a database.
            </small>
          )}
          {info.selection.candidate && (
            <div className="row wrap">
              <code className="break-all">{info.selection.candidate}</code>
              {info.cluster ? (
                'Restored copy'
              ) : (
                <Button
                  disabled={!!busy}
                  onClick={() =>
                    run(submit({ action: 'activate', database: info.selection?.candidate ?? '' }))
                  }
                >
                  Activate restored copy
                </Button>
              )}
            </div>
          )}
          {info.selection.previous && (
            <div className="row wrap">
              <code className="break-all">{info.selection.previous}</code>
              {info.cluster ? (
                'Previous database'
              ) : (
                <Button
                  disabled={!!busy}
                  variant="outline"
                  onClick={() =>
                    run(submit({ action: 'rollback', database: info.selection?.previous ?? '' }))
                  }
                >
                  Roll back
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      <Disclosure>
        <DisclosureTitle>Storage, schedule & retention</DisclosureTitle>
        <div className="stack mt-3">
          {info.managed && <small>Managed through server environment variables.</small>}
          <label>
            Backup destination
            <Select
              aria-label="Backup destination"
              disabled={locked}
              value={config.destination}
              onValueChange={(v) => set({ ...config, destination: v === 's3' ? 's3' : 'local' })}
            >
              {!info.cluster && <Option value="local">Local storage</Option>}
              <Option value="s3">{info.cluster ? 'Encrypted S3' : 'Local + encrypted S3'}</Option>
            </Select>
          </label>
          {config.destination === 's3' && (
            <>
              {field('endpoint', 'S3 endpoint', 'Leave blank for AWS')}
              {field('bucket', 'Bucket')}
              {field('region', 'Region')}
              {field('prefix', 'Folder prefix', 'lifebase/')}
              {field('accessKey', 'Access key ID')}
              {field(
                'secret',
                'Secret access key',
                info.configured ? 'Saved · leave blank to keep' : '',
                true,
              )}
              {field(
                'encryptionKey',
                'Recovery key',
                info.encrypted ? 'Saved · leave blank to keep' : '64 hexadecimal characters',
                true,
              )}
              <small>
                Generate a key with <code>openssl rand -hex 32</code> and save it offline. Older
                snapshots need their original key.
              </small>
            </>
          )}
          {field('schedule', 'Schedule (cron, server time)', '0 3 * * *')}
          <small>
            Leave blank for manual backups only. Keep the newest snapshots plus one per selected day,
            week and month.
          </small>
          <div className="grid grid-cols-2 gap-3">
            {field('keep', 'Newest')}
            {field('daily', 'Daily')}
            {field('weekly', 'Weekly')}
            {field('monthly', 'Monthly')}
          </div>
          <small>
            {pending.length} {source} snapshots outside this retention policy. Cleanup runs after a
            successful backup.
          </small>
          {!info.managed && (
            <div className="row wrap">
              <Button
                variant="outline"
                disabled={locked}
                onClick={() => run(submit({ action: 'test', settings: config }))}
              >
                Test storage
              </Button>
              <Button
                disabled={locked}
                onClick={() => run(submit({ action: 'save', settings: config }))}
              >
                Save backup settings
              </Button>
            </div>
          )}
        </div>
      </Disclosure>
      <div className="row wrap">
        <h3 className="grow">Recovery points</h3>
        {!info.cluster && info.settings.destination === 's3' && (
          <>
            <Button
              size="sm"
              variant={source === 'local' ? 'outline' : 'ghost'}
              onClick={() => choose('local')}
            >
              <HardDrive />
              Local
            </Button>
            <Button
              size="sm"
              variant={source === 's3' ? 'outline' : 'ghost'}
              onClick={() => choose('s3')}
            >
              <Cloud />
              S3
            </Button>
          </>
        )}
      </div>
      {info.remoteError && (
        <p role="alert">Could not load S3 snapshots. Check the connection and bucket permissions.</p>
      )}
      {!names.length && <small>No snapshots here yet.</small>}
      {names.map((name) => {
        const meta = info.local.find((x) => x.name === name)
        return (
          <div key={name} className="fieldCard stack">
            <strong className="break-all">{name}</strong>
            {meta && (
              <small>
                {meta.records} records · {meta.revisions} revisions · {meta.attachments} files ·{' '}
                {(meta.bytes / 1048576).toFixed(1)} MiB
              </small>
            )}
            {source === 'local' && meta?.verified && (
              <small>Verified {new Date(meta.verified).toLocaleString()}</small>
            )}
            <div className="row wrap">
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy}
                onClick={() => run(submit({ action: 'verify', source, name }))}
              >
                Verify restore
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!!busy}
                onClick={() => run(submit({ action: 'restore', source, name }))}
              >
                Restore copy
              </Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
