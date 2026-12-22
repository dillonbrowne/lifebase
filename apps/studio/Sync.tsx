import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Smartphone } from 'lucide-react'
import {
  Button,
  Disclosure,
  DisclosureTitle,
  Checkbox,
  Form,
  Input,
  Option,
  Select,
  TextLink,
  confirmAction,
} from '../../packages/ui'
import {
  isMail,
  exchangeAddress,
  suggestedTasks,
  type SyncProtocol,
  type TaskFields,
} from '../../packages/contracts/sync'
import { hierarchyEnabled, type Definition } from '../../packages/contracts'
import { appleProfile, serviceNames } from './device-profile'
import { ExchangeSetup, serviceLabel } from './Exchange'
import { MappingSetup } from './Mappings'
import { api, run, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'
import { toast } from 'sonner'
import { z } from 'zod'

function PushPreferences({ publicKey }: { publicKey: string }) {
  const [native, toggle] = useState(false)
  if (!('serviceWorker' in navigator) || !('PushManager' in window))
    return <p>Install Lifebase on your Home Screen to enable notifications.</p>
  async function update(enable: boolean) {
    const permission = enable ? await Notification.requestPermission() : 'granted'
    if (permission !== 'granted') throw Error('Allow notifications in your browser settings first.')
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) throw Error('Install the production app before enabling notifications.')
    const manager = registration.pushManager
    const prior = await manager.getSubscription()
    if (enable) {
      const sub =
        prior ?? (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }))
      await api.pushPreferences({
        action: 'subscribe',
        endpoint: sub.endpoint,
        keys: z.object({ auth: z.string(), p256dh: z.string() }).parse(sub.toJSON().keys),
        includeNative: native,
      })
    } else if (prior) {
      await api.pushPreferences({ action: 'unsubscribe', endpoint: prior.endpoint })
      await prior.unsubscribe()
    }
    toast.success(enable ? 'Reminder notifications enabled' : 'Reminder notifications disabled')
  }
  return (
    <Disclosure>
      <DisclosureTitle>Reminder notifications</DisclosureTitle>
      <div className="stack">
        <label className="row">
          <Checkbox checked={native} onChange={(e) => toggle(e.target.checked)} />
          Also notify me about reminders synced to Apple
        </label>
        <div className="row wrap">
          <Button onClick={() => run(update(true))}>Enable on this browser</Button>
          <Button variant="outline" onClick={() => run(update(false))}>
            Turn off
          </Button>
        </div>
      </div>
    </Disclosure>
  )
}

type Command = Parameters<typeof api.manageSync>[0]
type Connection = Awaited<ReturnType<typeof api.connections>>[number]
function mappingOptions(d: Definition) {
  return d.fields.filter(
    (f) => f.type === 'checkbox' || (['status', 'select'].includes(f.type) && f.options.length > 1),
  )
}
function TaskMapping({
  d,
  value,
  onChange,
}: {
  d: Definition
  value: TaskFields
  onChange: (m: TaskFields) => void
}) {
  const statuses = mappingOptions(d)
  const status = statuses.find((x) => x.key === value.status)
  const choose = (key: 'open' | 'done', title: string) => (
    <label>
      {title}
      <Select
        aria-label={title}
        value={value[key]}
        onValueChange={(v) => onChange({ ...value, [key]: v })}
      >
        {status?.options.map((s) => (
          <Option key={s}>{s}</Option>
        ))}
      </Select>
    </label>
  )
  return (
    <Disclosure>
      <DisclosureTitle>Map task fields</DisclosureTitle>
      <div className="stack">
        <label>
          Completion field
          <Select
            aria-label="Completion field"
            value={value.status}
            onValueChange={(key) => {
              const options = statuses.find((s) => s.key === key)?.options ?? []
              onChange({
                ...value,
                status: key,
                open: options[0] ?? 'To do',
                done: options.at(-1) ?? 'Done',
                repeat: undefined,
              })
            }}
          >
            {statuses.map((x) => (
              <Option key={x.key} value={x.key}>
                {x.label}
              </Option>
            ))}
          </Select>
        </label>
        {status?.type !== 'checkbox' && (
          <>
            {choose('open', 'Open status')}
            {choose('done', 'Completed status')}
          </>
        )}
        {(
          [
            ['due', 'date', 'Due date'],
            ['time', 'time', 'Due time'],
            ['zone', 'timezone', 'Time zone'],
            ['priority', 'select', 'Priority'],
          ] as const
        ).map(([key, type, title]) => (
          <label key={key}>
            {title}
            <Select
              aria-label={title}
              value={value[key] ?? ''}
              onValueChange={(v) =>
                onChange({
                  ...value,
                  [key]: v || undefined,
                  ...(key === 'due' && v !== 'due' ? { repeat: undefined } : {}),
                  ...(key === 'due' && !v ? { time: undefined, zone: undefined } : {}),
                  ...(key === 'time' && !v ? { zone: undefined } : {}),
                })
              }
            >
              <Option value="">Unmapped</Option>
              {d.fields
                .filter(
                  (f) =>
                    f.type === type &&
                    (key !== 'priority' ||
                      ['High', 'Medium', 'Low'].every((s) => f.options.includes(s))),
                )
                .map((f) => (
                  <Option key={f.key} value={f.key}>
                    {f.label}
                  </Option>
                ))}
            </Select>
          </label>
        ))}
      </div>
    </Disclosure>
  )
}
function profile(server: string, device: string, rows: Connection[]) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([appleProfile(server, device, rows)], {
      type: 'application/x-apple-aspen-config',
    }),
  )
  a.download = 'Lifebase.mobileconfig'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export function Sync() {
  const can = useCapabilities()
  const objects = useWorkspace().objects.filter(
    (d) =>
      d.enabled &&
      can.global('records.export') &&
      can.fullRead(d.slug) &&
      can.allow(d.slug, 'records.read') &&
      can.allow(d.slug, 'schema.read'),
  )
  const catalog = objects.filter(
    (d) =>
      (d.module?.id === 'calendar' && d.module.source === 'meetings') ||
      (d.module?.id === 'contacts' && d.module.source === 'people' && can.download(d.slug)),
  )
  const groups = useQuery({ queryKey: ['devices', api.namespace], queryFn: () => api.devices() })
  const server = groups.data?.server ?? location.origin
  const [device, setDevice] = useState('')
  const [folder, setFolder] = useState('')
  const [trash, setTrash] = useState(false)
  const [mapping, map] = useState<TaskFields>()
  const [service, setService] = useState('dav')
  const { data, error, refetch } = useQuery({
    queryKey: ['sync', api.namespace],
    queryFn: () => api.connections(),
  })
  const [selected, choose] = useState('')
  const [write, edit] = useState(false)
  const [expires, expire] = useState('')
  const [label, setLabel] = useState('')
  const [issued, reveal] = useState<Awaited<ReturnType<typeof api.issueConnection>>>()
  const [busy, wait] = useState(false)
  const [qr, setQr] = useState('')
  const [pairing, setPairing] = useState(() => sessionStorage.getItem('devicePair'))
  function clearPairing() {
    sessionStorage.removeItem('devicePair')
    setPairing(null)
  }
  const options =
    service === 'dav'
      ? catalog.flatMap((d) => {
          const protocols: SyncProtocol[] =
            d.module?.id === 'calendar'
              ? can.subscribe(d.slug)
                ? ['caldav', 'subscription']
                : ['caldav']
              : ['carddav']
          return protocols.map((protocol) => ({ protocol, d, value: d.slug + ':' + protocol }))
        })
      : objects.flatMap((d) => {
          const protocol: SyncProtocol =
            service === 'personal'
              ? 'personal'
              : service === 'notes' || service === 'capture'
                ? service
                : 'reminders'
          if (
            isMail(protocol) &&
            (catalog.includes(d) ||
              d.module?.id === 'finance' ||
              (protocol === 'capture' && !can.deviceWrite(d.slug)))
          )
            return []
          if (
            protocol === 'reminders' &&
            (catalog.includes(d) || d.module?.id === 'finance' || !mappingOptions(d).length)
          )
            return []
          return [{ d, protocol, value: d.slug + ':' + protocol }]
        })
  const current = options.find((x) => x.value === selected) ?? options[0]
  const task = current?.protocol === 'reminders'
  const personal = current?.protocol === 'personal'
  const mail = current && isMail(current.protocol)
  const capture = current?.protocol === 'capture'
  const status = current && mappingOptions(current.d)[0]
  const fields =
    task && current && status
      ? (mapping ??
        suggestedTasks(current.d) ?? {
          status: status.key,
          open: status.options[0] ?? 'To do',
          done: status.options.at(-1) ?? 'Done',
        })
      : undefined
  function reset() {
    choose('')
    edit(false)
    setFolder('')
    map(undefined)
    setTrash(false)
  }
  async function refresh() {
    await Promise.all([refetch(), groups.refetch()])
  }
  async function change(command: Command, title?: string) {
    if (
      title &&
      !(await confirmAction(title, 'This takes effect immediately.', title.split(' ')[0] ?? 'Confirm'))
    )
      return
    wait(true)
    try {
      const result = await api.manageSync(command)
      if (command.action === 'redeem') clearPairing()
      setQr(
        result.pairing
          ? await (await import('qrcode')).toDataURL(`${location.origin}/#/pair/${result.pairing}`)
          : '',
      )
      if (!result.pairing) reveal(result.issued)
      await refresh()
    } finally {
      wait(false)
    }
  }
  function connections(rows: Connection[]) {
    return rows.map((x) => (
      <div key={x.id} className="stack fieldCard">
        <strong>
          {serviceNames[x.protocol]} · {x.label}
        </strong>
        <small>
          {x.mappings
            ?.map((m) => `${m.name} · ${serviceLabel(m.service)}${m.paused ? ' (paused)' : ''}`)
            .join(', ') ??
            x.services
              ?.map(
                (grant) =>
                  `${serviceLabel(grant.service)} (${!x.write || !grant.write ? 'read only' : grant.trash ? 'edit & trash' : 'edit'})`,
              )
              .join(', ') ??
            x.kind}
          {x.folder ? ' / ' + x.folder : ''} ·{' '}
          {x.suspended
            ? 'Suspended'
            : x.protocol === 'capture'
              ? x.write
                ? 'Capture only'
                : 'Capture disabled'
              : x.write
                ? 'Read & write'
                : 'Read only'}{' '}
          ·{' '}
          {x.lastSuccess
            ? 'Last success ' + new Date(x.lastSuccess).toLocaleString()
            : 'No successful sync yet'}
        </small>
        {x.protocol === 'exchange' && (
          <Disclosure>
            <DisclosureTitle>Manage collections</DisclosureTitle>
            <MappingSetup
              key={x.revision}
              existing={x}
              objects={objects}
              busy={busy}
              issue={issue}
              notes={!!groups.data?.notes}
              connections={data ?? []}
              save={change}
            />
          </Disclosure>
        )}
        {x.expires && (
          <small>
            {Date.parse(x.expires) <= Date.now() ? 'Expired' : 'Expires'}{' '}
            {new Date(x.expires).toLocaleString()}
          </small>
        )}
        {x.failure && (
          <small>
            Last request failed ({x.failure}). Check access, then refresh the list on your device.
          </small>
        )}
        <div className="row wrap">
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => run(change({ action: 'pause', id: x.id, suspended: !x.suspended }))}
          >
            {x.suspended ? 'Resume' : 'Pause'}
          </Button>
          <Button
            disabled={busy}
            variant="outline"
            onClick={() => run(change({ action: 'rotate', id: x.id }, 'Rotate credential?'))}
          >
            Rotate
          </Button>
          {x.write && x.protocol !== 'capture' && (
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => run(change({ action: 'readOnly', id: x.id }, 'Remove write access?'))}
            >
              Make read only
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() =>
              run(
                confirmAction(
                  `Revoke ${x.label}?`,
                  'This connection will stop working immediately.',
                  'Revoke',
                ).then(async (ok) => {
                  if (ok) {
                    await api.revokeConnection(x.id)
                    reveal(undefined)
                    await refresh()
                  }
                }),
              )
            }
          >
            Revoke
          </Button>
        </div>
      </div>
    ))
  }
  const sharing = current?.protocol === 'subscription'
  const editable = current && !sharing && can.deviceWrite(current.d.slug)
  async function issue(input: Parameters<typeof api.issueConnection>[0]) {
    wait(true)
    try {
      reveal(await api.issueConnection(input))
      setLabel('')
      await refresh()
    } finally {
      wait(false)
    }
  }
  async function standalone() {
    if (!current) return
    await issue({
      protocol: current.protocol,
      kind: current.d.slug,
      label,
      ...(device && !sharing ? { device } : {}),
      ...(fields ? { mapping: fields } : {}),
      ...(folder && (task || personal || mail) ? { folder } : {}),
      trash,
      write: !!editable && (write || capture),
      ...(expires ? { expires: new Date(expires).toISOString() } : {}),
    })
  }
  async function download(kind: string) {
    const { format, text } = await api.exportCollection(kind)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([text], { type: format === 'vcf' ? 'text/vcard' : 'text/calendar' }),
    )
    a.download = kind + '.' + format
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  return (
    <div className="stack">
      <h3>App passwords</h3>
      <p>Use one iPhone account or create a separate app password for each service.</p>
      {pairing ? (
        <div className="panel stack">
          <strong>Pair with this workspace?</strong>
          <small>
            Continuing will replace the app password for this connection. Sign in to the same workspace
            first.
          </small>
          <Button disabled={busy} onClick={() => run(change({ action: 'redeem', code: pairing }))}>
            Finish pairing
          </Button>
          <Button variant="ghost" onClick={clearPairing}>
            Cancel
          </Button>
        </div>
      ) : issued ? (
        <div className="panel stack" role="status">
          <strong>{issued.label}</strong>
          <small>Save these details now. They’re shown only once.</small>
          <label>
            {issued.password ? 'Server' : 'Subscription URL'}
            <Input
              readOnly
              value={issued.protocol === 'exchange' ? new URL(issued.url).hostname : issued.url}
              onFocus={(e) => e.target.select()}
            />
          </label>
          {issued.password ? (
            <>
              <label>
                {issued.protocol === 'exchange' ? 'Email and username' : 'Username'}
                <Input
                  readOnly
                  value={
                    issued.protocol === 'exchange' ? exchangeAddress(issued.id, issued.url) : issued.id
                  }
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <label>
                App password
                <Input readOnly value={issued.password} onFocus={(e) => e.target.select()} />
              </label>
              {issued.protocol === 'exchange' ? (
                <>
                  <small>
                    On iPhone, open Settings → Apps → Mail → Mail Accounts → Add Account → Microsoft
                    Exchange. Enter the email above to discover Lifebase. For manual setup use the same
                    username, leave Domain blank and enable SSL.
                  </small>
                  <small>
                    Turn on{' '}
                    {[
                      ...new Set(
                        (issued.mappings?.filter((m) => !m.paused) ?? issued.services ?? []).map((s) =>
                          serviceLabel(s.service),
                        ),
                      ),
                    ].join(', ')}
                    . Leave Mail off.
                  </small>
                  {server.startsWith('https:') && !new URL(server).port && (
                    <Button variant="outline" onClick={() => profile(server, issued.id, [issued])}>
                      Download password-free Apple profile
                    </Button>
                  )}
                </>
              ) : isMail(issued.protocol) ? (
                <small>
                  Use the incoming IMAP host and port above with SSL. Enable Notes only. Lifebase does
                  not send mail.
                </small>
              ) : (
                <small>
                  On iPhone, open Settings → Apps →{' '}
                  {issued.protocol === 'carddav'
                    ? 'Contacts'
                    : issued.protocol === 'caldav'
                      ? 'Calendar'
                      : 'Reminders'}{' '}
                  → Accounts → Add Account → Other. Choose{' '}
                  {issued.protocol === 'carddav' ? 'CardDAV' : 'CalDAV'} and enter these details.
                </small>
              )}
              {!isMail(issued.protocol) && !issued.url.startsWith('https:') && (
                <small>Use a trusted HTTPS server reachable from your phone before connecting.</small>
              )}
              <Button
                variant="outline"
                onClick={() => run(navigator.clipboard.writeText(issued.password ?? ''))}
              >
                Copy app password
              </Button>
              {location.protocol === 'https:' &&
                server === location.origin &&
                (qr ? (
                  <>
                    <img width="210" alt="Single-use device pairing code" src={qr} />
                    <small>
                      Scan within two minutes and sign in to this workspace. Pairing replaces the
                      password above.
                    </small>
                  </>
                ) : (
                  <Button
                    disabled={busy}
                    variant="outline"
                    onClick={() => run(change({ action: 'pair', id: issued.id }))}
                  >
                    Pair with QR code
                  </Button>
                ))}
            </>
          ) : (
            <TextLink href={issued.url.replace(/^https?:/, 'webcal:')}>Subscribe in Calendar</TextLink>
          )}
          <Button
            onClick={() => {
              setQr('')
              reveal(undefined)
            }}
          >
            Done
          </Button>
        </div>
      ) : groups.data?.enabled === false ? (
        <p>Device sync is disabled for this workspace.</p>
      ) : (
        <>
          <label>
            Service
            <Select
              aria-label="Service"
              value={service}
              onValueChange={(v) => {
                reset()
                setService(v)
              }}
            >
              <Option value="exchange">One iPhone account · Exchange</Option>
              <Option value="dav">Calendars & contacts</Option>
              <Option value="reminders">Reminders · Tasks</Option>
              <Option value="personal">Personal record reminders</Option>
              {groups.data?.notes && <Option value="notes">Notes · IMAP preview</Option>}
              {groups.data?.notes && <Option value="capture">Notes · capture only</Option>}
            </Select>
          </label>
          {service === 'exchange' ? (
            <ExchangeSetup
              server={server}
              objects={objects}
              busy={busy}
              issue={issue}
              notes={!!groups.data?.notes}
              connections={data ?? []}
            />
          ) : current ? (
            <Form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                run(standalone())
              }}
            >
              <label>
                Connection
                <Select
                  aria-label="Connection"
                  value={current.value}
                  onValueChange={(v) => {
                    reset()
                    choose(v)
                  }}
                >
                  {options.map(({ protocol, d, value }) => (
                    <Option
                      key={value}
                      value={value}
                    >{`${d.label} · ${protocol === 'carddav' ? 'CardDAV' : protocol === 'caldav' ? 'CalDAV' : serviceNames[protocol]}`}</Option>
                  ))}
                </Select>
              </label>
              {!sharing && (
                <label>
                  Device
                  <Select aria-label="Device" value={device} onValueChange={setDevice}>
                    <Option value="">New device</Option>
                    {groups.data?.devices
                      .filter((x) => !x.suspended)
                      .map((x) => (
                        <Option key={x.id} value={x.id}>
                          {x.label}
                        </Option>
                      ))}
                  </Select>
                </label>
              )}
              {fields && <TaskMapping d={current.d} value={fields} onChange={map} />}
              {personal && (
                <small>
                  Only your reminders on these records are shared. Completing or removing one dismisses
                  the reminder, leaving the record intact.
                </small>
              )}
              {mail && (
                <small>
                  {capture
                    ? 'Only new notes are accepted. Existing records stay hidden.'
                    : 'Plain text sync. Rich documents are read only. Attachments are not supported.'}
                </small>
              )}
              {(task || personal || mail) && hierarchyEnabled(current.d) && (
                <label>
                  Only this folder (optional)
                  <Input
                    placeholder="All folders"
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                  />
                </label>
              )}
              <label>
                Label
                <Input
                  required
                  maxLength={300}
                  placeholder={sharing ? 'Family' : 'My phone'}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </label>
              <label>
                Expires (optional)
                <Input type="datetime-local" value={expires} onChange={(e) => expire(e.target.value)} />
              </label>
              {sharing ? (
                <small>
                  Anyone with the URL can see titles, times and locations for non-private events you
                  manage. Notes and attendee details are omitted.
                </small>
              ) : (
                editable &&
                !capture && (
                  <label className="row">
                    <Checkbox checked={write} onChange={(e) => edit(e.target.checked)} />
                    Allow edits from this device
                  </label>
                )
              )}
              {editable && write && !personal && can.allow(current.d.slug, 'records.archive') && (
                <label className="row">
                  <Checkbox checked={trash} onChange={(e) => setTrash(e.target.checked)} />
                  Allow moving records to trash
                </label>
              )}
              <Button disabled={busy}>
                <Smartphone />
                {sharing ? 'Create subscription link' : 'Create app password'}
              </Button>
            </Form>
          ) : (
            <small>
              No compatible collections. Check your modules, full property access and export permission.
            </small>
          )}
        </>
      )}
      {error && <p role="alert">{error.message}</p>}
      {groups.error && <p role="alert">{groups.error.message}</p>}
      {groups.data?.pushKey && <PushPreferences publicKey={groups.data.pushKey} />}
      {!!groups.data?.devices.length && <h3>Connected devices</h3>}
      {groups.data?.devices.map(({ id, label, suspended }) => {
        const rows = data?.filter((x) => x.device === id) ?? []
        const active = rows.filter(
          (x) =>
            !isMail(x.protocol) && !x.suspended && (!x.expires || Date.parse(x.expires) > Date.now()),
        )
        return (
          <Disclosure className="panel" key={id}>
            <DisclosureTitle>
              {label} · {suspended ? 'Suspended' : `${rows.length} connections`}
            </DisclosureTitle>
            <div className="stack">
              <Form
                className="row wrap"
                onSubmit={(e) => {
                  e.preventDefault()
                  const nextLabel = new FormData(e.currentTarget).get('label')
                  if (typeof nextLabel !== 'string') return
                  run(
                    change({
                      action: 'rename',
                      id,
                      label: nextLabel,
                    }),
                  )
                }}
              >
                <Input
                  name="label"
                  aria-label="Device name"
                  required
                  defaultValue={label}
                  maxLength={300}
                />
                <Button variant="outline">Rename</Button>
              </Form>
              {connections(rows)}
              <div className="row wrap">
                {server.startsWith('https:') &&
                  !!active.length &&
                  !suspended &&
                  !(new URL(server).port && active.some((x) => x.protocol === 'exchange')) && (
                    <Button variant="outline" onClick={() => profile(server, id, active)}>
                      Apple profile without passwords
                    </Button>
                  )}
                <Button
                  variant="outline"
                  onClick={() => run(change({ action: 'pauseDevice', id, suspended: !suspended }))}
                >
                  {suspended ? 'Resume device' : 'Suspend device'}
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    run(
                      change(
                        { action: 'revokeDevice', id },
                        'Revoke this device and all its connections?',
                      ),
                    )
                  }
                >
                  Revoke device
                </Button>
              </div>
            </div>
          </Disclosure>
        )
      })}
      {connections(data?.filter((x) => !x.device) ?? [])}
      {can.admin && groups.data && (
        <Disclosure>
          <DisclosureTitle>Workspace sync policy</DisclosureTitle>
          <Button
            variant="outline"
            onClick={() =>
              run(
                change(
                  { action: 'policy', enabled: !groups.data?.enabled },
                  groups.data?.enabled
                    ? 'Disable all workspace connections?'
                    : 'Enable workspace connections?',
                ),
              )
            }
          >
            {groups.data.enabled ? 'Disable device sync' : 'Enable device sync'}
          </Button>
        </Disclosure>
      )}
      {!!catalog.length && (
        <>
          <h3>Export</h3>
          <div className="row wrap">
            {catalog.map((d) => (
              <Button variant="outline" key={d.slug} onClick={() => run(download(d.slug))}>
                <Download />
                {d.label} (.{d.module?.id === 'calendar' ? 'ics' : 'vcf'})
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
