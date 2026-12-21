import { getConnInfo } from '@hono/node-server/conninfo'
import { bodyLimit } from 'hono/body-limit'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { z } from 'zod'
import { Problem } from '../../packages/core/service'
import {
  child,
  decode,
  encode,
  field,
  InvalidMessage,
  node as n,
  tag as t,
} from '../../packages/core/exchange/wbxml'
import { synchronize } from '../../packages/core/exchange/sync'
import { app } from './http'
import { origin } from './identity'
import { basic, connected, exchangeCollections, loginThrottle } from './sync'

const endpoint = '/Microsoft-Server-ActiveSync'
const throttle = loginThrottle('exchange')
const commands = {
  Sync: t.Sync,
  FolderSync: t.FolderSync,
  GetItemEstimate: t.GetItemEstimate,
  Settings: t.Settings,
  Provision: t.Provision,
}
const compactCommands = new Map([
  [0, 'Sync'],
  [14, 'GetItemEstimate'],
  [9, 'FolderSync'],
  [20, 'Provision'],
  [17, 'Settings'],
])
function parameters(url: URL) {
  const command = url.searchParams.get('Cmd')
  if (command) return { command, client: url.searchParams.get('DeviceId') ?? '' }
  // MS-ASHTTP compact query: version, command, locale, device ID length and bytes.
  const bytes = Buffer.from(decodeURIComponent(url.search.slice(1)), 'base64')
  const size = bytes[4] ?? 0
  if (![140, 141].includes(bytes[0] ?? 0) || !size || size > 16 || bytes.length < 7 + size)
    throw new InvalidMessage()
  return {
    command: compactCommands.get(bytes[1] ?? -1) ?? '',
    client: bytes.subarray(5, 5 + size).toString('hex'),
  }
}
function discover(text: string, user: string) {
  if (text.length > 16384 || /<!/i.test(text) || XMLValidator.validate(text) !== true)
    throw new InvalidMessage()
  const data: unknown = new XMLParser({
    removeNSPrefix: true,
    processEntities: false,
    parseTagValue: false,
  }).parse(text)
  const parsed = z
    .object({ Autodiscover: z.object({ Request: z.object({ EMailAddress: z.literal(user) }) }) })
    .safeParse(data)
  if (!parsed.success) throw new InvalidMessage()
  return `<?xml version="1.0" encoding="utf-8"?><Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/responseschema/2006"><Response xmlns="http://schemas.microsoft.com/exchange/autodiscover/mobilesync/responseschema/2006"><Culture>en:us</Culture><User><DisplayName>Lifebase</DisplayName><EMailAddress>${user}</EMailAddress></User><Action><Settings><Server><Type>MobileSync</Type><Url>${origin + endpoint}</Url><Name>${origin + endpoint}</Name></Server></Settings></Action></Response></Autodiscover>`
}
for (const path of [
  endpoint,
  endpoint.toLowerCase(),
  '/autodiscover/autodiscover.xml',
  '/Autodiscover/Autodiscover.xml',
  '/Autodiscover/autodiscover.xml',
  '/autodiscover/Autodiscover.xml',
]) {
  const discovery = path.toLowerCase().includes('autodiscover')
  app.use(path, bodyLimit({ maxSize: discovery ? 16384 : 4_194_304 }))
  app.all(path, async (c) => {
    c.header('Cache-Control', 'private, no-store')
    c.header('Allow', 'OPTIONS, POST')
    if (discovery) c.header('X-Lifebase-Discovery', 'MobileSync')
    if (!discovery) {
      c.header('MS-ASProtocolVersions', '14.0,14.1')
      c.header('MS-ASProtocolCommands', Object.keys(commands).join(','))
      c.header('MS-Server-ActiveSync', '14.3')
    }
    if (c.req.header('origin') && c.req.header('origin') !== origin) return c.body(null, 403)
    const options = c.req.method === 'OPTIONS'
    if (options && !c.req.header('authorization')) return c.body(null, 200)
    if (!options && c.req.method !== 'POST') return c.body(null, 405)
    const peer = c.env ? (getConnInfo(c).remote.address ?? 'local') : 'local'
    if (await throttle.blocked(peer)) return c.body(null, 429, { 'Retry-After': '60' })
    try {
      const { user, token } = basic(c.req.header('authorization'))
      const { command, client } =
        options || discovery
          ? { command: options ? 'OPTIONS' : 'Autodiscover', client: '' }
          : parameters(new URL(c.req.url))
      const bytes = new Uint8Array(await c.req.arrayBuffer())
      return await connected(
        token,
        user,
        command,
        async (_, connection) => {
          if (options) return c.body(null, 200)
          if (discovery)
            return c.body(discover(new TextDecoder().decode(bytes), user), 200, {
              'Content-Type': 'text/xml; charset=utf-8',
            })
          if (!/^[a-z0-9]{1,32}$/i.test(client) || !Object.hasOwn(commands, command))
            throw new InvalidMessage()
          const root = decode(bytes)
          if (root.id !== commands[command as keyof typeof commands]) throw new InvalidMessage()
          const folders = (await exchangeCollections(connection.services ?? [])).map((x) => ({
            ...x,
            write: x.write && connection.write,
          }))
          const info = n(t.DeviceInformation, [n(t.SettingsStatus, 1)])
          const reply =
            root.id === t.Provision
              ? n(t.Provision, [
                  n(t.PolicyStatus, 1),
                  ...(child(root, t.DeviceInformation) ? [info] : []),
                  n(t.Policies, [
                    n(t.Policy, [
                      n(
                        t.PolicyType,
                        field(child(child(root, t.Policies) ?? root, t.Policy) ?? root, t.PolicyType) ??
                          'MS-EAS-Provisioning-WBXML',
                      ),
                      n(t.PolicyStatus, 2),
                    ]),
                  ]),
                ])
              : root.id === t.Settings
                ? n(t.Settings, [
                    n(t.SettingsStatus, 1),
                    ...(child(root, t.DeviceInformation) ? [info] : []),
                  ])
                : await synchronize(connection.id, client, folders, root)
          return c.body(new Uint8Array(encode(reply)), 200, {
            'Content-Type': 'application/vnd.ms-sync.wbxml',
          })
        },
        'exchange',
      )
    } catch (error) {
      if (error instanceof Problem && error.status === 401) {
        if (c.req.header('authorization')) await throttle.reject(peer)
        return c.body(null, 401, { 'WWW-Authenticate': 'Basic realm="Lifebase", charset="UTF-8"' })
      }
      if (error instanceof InvalidMessage || error instanceof URIError) return c.body(null, 400)
      throw error
    }
  })
}
