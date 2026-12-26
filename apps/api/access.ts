import type { MiddlewareHandler } from 'hono'
import { accessVerifier, type AccessSettings } from '../../packages/cloudflare-access'
import { Problem } from '../../packages/core/service'
import { log } from '../../packages/observability'

/** Reachable without signing in. An Authorization header is not checked on these. */
export const signedOut = [
  '/api/login',
  '/api/v1/account/options',
  '/api/v1/account/setup',
  '/api/v1/shared',
]
const open = new Set([
  '/health',
  '/ready',
  '/api/v1/mcp',
  '/.well-known/oauth-protected-resource/api/v1/mcp',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-authorization-server/api/auth',
  '/.well-known/openid-configuration/api/auth',
  '/.well-known/caldav',
  '/.well-known/carddav',
  '/api/auth/oauth2/token',
  '/api/auth/oauth2/register',
  '/api/auth/oauth2/revoke',
])
/**
 * Apps, scripts and phones cannot open a login page. These requests are checked
 * by their own token, key or password instead, never by a browser session.
 */
export function carriesOwnCredential(path: string, authorization?: string) {
  return (
    open.has(path) ||
    path.startsWith('/dav/') ||
    /^\/calendar\/[^/]+$/.test(path) ||
    /^\/(?:microsoft-server-activesync|autodiscover\/autodiscover\.xml)$/i.test(path) ||
    (!!authorization && path.startsWith('/api/v1/') && !signedOut.includes(path))
  )
}
/** Requires a Cloudflare Access login for everything a person opens in a browser. */
export function requireAccess(
  settings: AccessSettings,
): MiddlewareHandler<{ Variables: { requestId: string } }> {
  const verify = accessVerifier(settings)
  return async (c, next) => {
    if (carriesOwnCredential(c.req.path, c.req.header('Authorization'))) {
      // A browser session has to come through Access, so it does not count here.
      c.req.raw.headers.delete('cookie')
      return next()
    }
    const result = await verify(c.req.header('Cf-Access-Jwt-Assertion'))
    if (result === 'valid') return next()
    c.header('Cache-Control', 'no-store')
    if (result === 'denied') {
      log('info', 'access.denied', { request_id: c.var.requestId })
      throw new Problem('Open Lifebase through its Cloudflare Access address.', 403)
    }
    log('warn', 'access.keys_unavailable', { request_id: c.var.requestId })
    throw new Problem('Cloudflare Access could not be checked. Try again in a moment.', 503)
  }
}
