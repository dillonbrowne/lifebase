import { getConnInfo } from '@hono/node-server/conninfo'
import { getIP } from 'better-auth/api'
import type { Context } from 'hono'

const header = 'x-lifebase-client-ip'
/** Better Auth reads the address this server worked out, never one a visitor chose. */
export const ipAddress = {
  ipAddressHeaders: [header],
  trustedProxies: (process.env['LIFEBASE_TRUSTED_PROXIES'] ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean),
}
/** Who sent this request, for sign-in limits. Call it before Better Auth handles the request. */
export function clientAddress(c: Context) {
  // Only trust a forwarded chain when the socket peer is a configured proxy.
  const peer = c.env ? getConnInfo(c).remote.address : undefined
  const chain = ipAddress.trustedProxies.length ? c.req.header('x-forwarded-for') : undefined
  const { headers } = c.req.raw
  headers.delete(header)
  if (!peer) return 'local'
  headers.set(header, chain ? `${chain}, ${peer}` : peer)
  return getIP(headers, { advanced: { ipAddress } }) ?? peer
}
