import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Smartphone } from 'lucide-react'
import {
  Button,
  Checkbox,
  Form,
  Input,
  Option,
  Select,
  TextLink,
  confirmAction,
} from '../../packages/ui'
import type { SyncProtocol } from '../../packages/contracts/sync'
import { api, run, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'

export function Sync() {
  const can = useCapabilities()
  const catalog = useWorkspace().objects.filter(
    (d) =>
      d.enabled &&
      can.global('records.export') &&
      can.fullRead(d.slug) &&
      can.allow(d.slug, 'records.read') &&
      can.allow(d.slug, 'schema.read') &&
      ((d.module?.id === 'calendar' && d.module.source === 'meetings') ||
        (d.module?.id === 'contacts' && d.module.source === 'people' && can.download(d.slug))),
  )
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
  const options = catalog.flatMap((d) => {
    const protocols: SyncProtocol[] =
      d.module?.id === 'calendar'
        ? can.subscribe(d.slug)
          ? ['caldav', 'subscription']
          : ['caldav']
        : ['carddav']
    return protocols.map((protocol) => ({ protocol, d, value: d.slug + ':' + protocol }))
  })
  const current = options.find((x) => x.value === selected) ?? options[0]
  const sharing = current?.protocol === 'subscription'
  const editable = current && !sharing && can.deviceWrite(current.d.slug)
  async function issue() {
    if (!current) return
    wait(true)
    try {
      reveal(
        await api.issueConnection({
          protocol: current.protocol,
          kind: current.d.slug,
          label,
          write: !!editable && write,
          ...(expires ? { expires: new Date(expires).toISOString() } : {}),
        }),
      )
      setLabel('')
      await refetch()
    } finally {
      wait(false)
    }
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
      <h3>Calendars & contacts</h3>
      <p>
        Use a different app password for each device, or subscribe to a read-only calendar on iPhone.
      </p>
      {issued ? (
        <div className="panel stack" role="status">
          <strong>{issued.label}</strong>
          <small>Save these details now. They’re shown only once.</small>
          <label>
            {issued.password ? 'Server' : 'Subscription URL'}
            <Input readOnly value={issued.url} onFocus={(e) => e.target.select()} />
          </label>
          {issued.password ? (
            <>
              <label>
                Username
                <Input readOnly value={issued.id} onFocus={(e) => e.target.select()} />
              </label>
              <label>
                App password
                <Input readOnly value={issued.password} onFocus={(e) => e.target.select()} />
              </label>
              <small>
                On iPhone, open Settings → Apps →{' '}
                {issued.protocol === 'caldav' ? 'Calendar' : 'Contacts'} → Accounts → Add Account →
                Other. Choose {issued.protocol === 'caldav' ? 'CalDAV' : 'CardDAV'} and enter these
                details.
              </small>
            </>
          ) : (
            <TextLink href={issued.url.replace(/^https?:/, 'webcal:')}>Subscribe in Calendar</TextLink>
          )}
          <Button onClick={() => reveal(undefined)}>Done</Button>
        </div>
      ) : current ? (
        <Form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            run(issue())
          }}
        >
          <label>
            Connection
            <Select
              aria-label="Connection"
              value={current.value}
              onValueChange={(v) => {
                choose(v)
                edit(false)
              }}
            >
              {options.map(({ protocol, d, value }) => (
                <Option
                  key={value}
                  value={value}
                >{`${d.label} · ${protocol === 'subscription' ? 'Subscription link' : protocol === 'caldav' ? 'CalDAV' : 'CardDAV'}`}</Option>
              ))}
            </Select>
          </label>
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
              Anyone with the URL can see titles, times and locations for non-private events you manage.
              Notes and attendee details are omitted.
            </small>
          ) : (
            editable && (
              <label className="row">
                <Checkbox checked={write} onChange={(e) => edit(e.target.checked)} />
                Allow edits from this device
              </label>
            )
          )}
          <Button disabled={busy}>
            <Smartphone />
            {sharing ? 'Create subscription link' : 'Create app password'}
          </Button>
        </Form>
      ) : (
        <small>
          Device sync needs Calendar or Contacts, full property access and export permission. Contacts
          also require file access.
        </small>
      )}
      {error && <p role="alert">{error.message}</p>}
      {data?.map((x) => (
        <div key={x.id} className="row wrap fieldCard">
          <div className="grow min-w-0 break-words">
            <strong>{x.label}</strong>
            <small className="block">
              {x.protocol} · {x.write ? 'Read & write' : 'Read only'} ·{' '}
              {x.used ? 'Used ' + new Date(x.used).toLocaleDateString() : 'Unused'}
            </small>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              run(
                confirmAction(
                  'Revoke ' + x.label + '?',
                  'This connection will stop working immediately.',
                  'Revoke',
                ).then(async (ok) => {
                  if (ok) {
                    await api.revokeConnection(x.id)
                    if (issued?.id === x.id) reveal(undefined)
                    await refetch()
                  }
                }),
              )
            }
          >
            Revoke
          </Button>
        </div>
      ))}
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
