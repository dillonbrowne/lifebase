import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Disclosure, DisclosureTitle, Form, Input, Option, Select } from '../../packages/ui'
import type { Definition } from '../../packages/contracts'
import { exchangeKind, type ExchangeService } from '../../packages/contracts/sync'
import { useCapabilities } from './Capabilities'
import { api, run } from './store'
import { MappingSetup } from './Mappings'

export const serviceLabel = (name: ExchangeService['service']) => (name === 'Tasks' ? 'Reminders' : name)
export function ExchangeSetup({
  objects,
  server,
  busy,
  issue,
  notes,
  connections,
}: {
  objects: Definition[]
  server: string
  busy: boolean
  issue: (input: Parameters<typeof api.issueConnection>[0]) => Promise<void>
  notes: boolean
  connections: Awaited<ReturnType<typeof api.connections>>
}) {
  const can = useCapabilities()
  const [access, choose] = useState<Record<string, string>>({})
  const [label, rename] = useState('')
  const [expires, expire] = useState('')
  const [setup, setSetup] = useState('quick')
  const check = useQuery({
    queryKey: ['exchange-check', server],
    queryFn: () => api.checkExchange(server),
    enabled: false,
    retry: false,
  })
  const choices = objects.flatMap((d) => {
    const service = exchangeKind(d)
    if (!service) return []
    const edit = can.deviceWrite(d.slug) && can.createKind(d.slug)
    const trash = edit && can.allow(d.slug, 'records.archive')
    return [{ d, service, edit, trash }]
  })
  const services = choices.flatMap(({ d, service, edit, trash }): ExchangeService[] => {
    const level = access[d.slug]
    if (!level || level === 'off') return []
    return [
      { kind: d.slug, service, write: edit && level !== 'read', trash: trash && level === 'trash' },
    ]
  })
  return (
    <>
      <label>
        Setup
        <Select aria-label="Setup" value={setup} onValueChange={setSetup}>
          <Option value="quick">Quick setup</Option>
          <Option value="custom">Custom setup · Preview</Option>
        </Select>
      </label>
      {setup === 'custom' ? (
        <MappingSetup
          objects={objects}
          notes={notes}
          busy={busy}
          issue={issue}
          connections={connections}
        />
      ) : (
        <Form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const first = services[0]
            if (first && !busy)
              run(
                issue({
                  protocol: 'exchange',
                  kind: first.kind,
                  services,
                  label,
                  ...(expires ? { expires: new Date(expires).toISOString() } : {}),
                }),
              )
          }}
        >
          <small>
            Choose what to sync under one Exchange account. Each service has its own access level. Mail
            stays off.
          </small>
          {choices.map(({ d, service, edit, trash }) => (
            <label key={d.slug} className="exchangeGrant">
              <span>
                {serviceLabel(service)}
                <small>{d.label}</small>
              </span>
              <Select
                aria-label={`${serviceLabel(service)} access`}
                value={access[d.slug] ?? 'off'}
                onValueChange={(v) => choose({ ...access, [d.slug]: v })}
              >
                <Option value="off">Off</Option>
                <Option value="read">Read only</Option>
                {edit && <Option value="edit">Read &amp; edit</Option>}
                {trash && <Option value="trash">Edit &amp; move to trash</Option>}
              </Select>
            </label>
          ))}
          {!choices.some((x) => x.service === 'Calendar') && (
            <small>Enable the Calendar module with full read and export access to sync events.</small>
          )}
          {!choices.some((x) => x.service === 'Contacts') && (
            <small>Enable the Contacts module with full read and export access to sync people.</small>
          )}
          <label>
            Device name
            <Input
              required
              maxLength={300}
              placeholder="My iPhone"
              value={label}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <label>
            Expires (optional)
            <Input type="datetime-local" value={expires} onChange={(e) => expire(e.target.value)} />
          </label>
          <Disclosure>
            <DisclosureTitle>Check server setup</DisclosureTitle>
            <div className="stack">
              <small>
                Point DNS for {new URL(server).hostname} at Lifebase and use a trusted HTTPS certificate
                on port 443. This checks reachability from this browser.
              </small>
              <Button
                type="button"
                variant="outline"
                disabled={check.isFetching}
                onClick={() => void check.refetch()}
              >
                {check.isFetching ? 'Checking…' : 'Run connection check'}
              </Button>
              {check.data && (
                <small role="status">
                  HTTPS: {check.data.https ? 'configured' : 'required'} · Host reachable:{' '}
                  {check.data.sync || check.data.discovery ? 'yes' : 'check DNS, TLS and proxy'} ·
                  Autodiscover: {check.data.discovery ? 'ready' : 'unavailable'} · ActiveSync:{' '}
                  {check.data.sync ? 'ready' : 'unavailable'}
                </small>
              )}
            </div>
          </Disclosure>
          <small>
            Syncs text notes, basic contacts, tasks and single events. Use separate DAV passwords for
            recurring events and contact photos.
          </small>
          <Button disabled={busy || !services.length || !label.trim()}>Create iPhone account</Button>
        </Form>
      )}
    </>
  )
}
