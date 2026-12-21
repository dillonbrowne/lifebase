import type { SyncProtocol } from '../../packages/contracts/sync'

export const serviceNames: Record<SyncProtocol, string> = {
  caldav: 'Calendar',
  carddav: 'Contacts',
  reminders: 'Reminders',
  personal: 'Personal reminders',
  subscription: 'Subscription link',
  notes: 'Notes',
  capture: 'Notes · capture only',
}
const xml = (s: string) =>
  s
    .replace(/\p{Cc}/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
function dict(values: Record<string, string | boolean | number>) {
  return Object.entries(values)
    .map(
      ([key, value]) =>
        `<key>${key}</key>` +
        (typeof value === 'string'
          ? `<string>${xml(value)}</string>`
          : typeof value === 'number'
            ? `<integer>${value}</integer>`
            : `<${String(value)}/>`),
    )
    .join('')
}
// Explicit allowlist: profiles are portable files, not storage for secrets.
export function appleProfile(
  server: string,
  device: string,
  connections: readonly { id: string; protocol: SyncProtocol; label: string }[],
) {
  const url = new URL(server)
  if (url.protocol !== 'https:') throw Error('Set up HTTPS before downloading a profile.')
  const payloads = connections.map(({ id, protocol, label }) => {
    if (protocol === 'subscription' || protocol === 'notes' || protocol === 'capture')
      throw Error('Choose a DAV account.')
    const type = protocol === 'carddav' ? 'CardDAV' : 'CalDAV'
    const title = `${serviceNames[protocol]} · ${label}`
    return `<dict>${dict({
      PayloadType: `com.apple.${type.toLowerCase()}.account`,
      PayloadVersion: 1,
      PayloadIdentifier: `org.lifebase.sync.${id}`,
      PayloadUUID: crypto.randomUUID(),
      PayloadDisplayName: title,
      [type + 'AccountDescription']: title,
      [type + 'HostName']: url.hostname,
      [type + 'Port']: Number(url.port || 443),
      [type + 'UseSSL']: true,
      [type + 'Username']: id,
    })}</dict>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>${dict({ PayloadType: 'Configuration', PayloadVersion: 1, PayloadIdentifier: `org.lifebase.device.${device}`, PayloadUUID: crypto.randomUUID(), PayloadDisplayName: 'Lifebase · ' + url.hostname })}<key>PayloadContent</key><array>${payloads.join('')}</array></dict></plist>`
}
