import { createRemoteJWKSet, errors, jwtVerify } from 'jose'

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
class KeysUnavailable extends Error {}
/** Checks the token Cloudflare Access adds to each request it lets through. */
export function accessVerifier({ issuer, audience }: { issuer: string; audience: string[] }) {
  const keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { cacheMaxAge: 3600000 })
  const find = (...args: Parameters<typeof keys>) =>
    keys(...args).catch((err: unknown) => {
      // A key Cloudflare does not list is a refusal. Failing to read the list is temporary.
      throw err instanceof errors.JWKSNoMatchingKey || err instanceof errors.JWKSMultipleMatchingKeys
        ? err
        : new KeysUnavailable()
    })
  return async (token?: string): Promise<'valid' | 'denied' | 'unavailable'> => {
    if (!token) return 'denied'
    try {
      await jwtVerify(token, find, {
        issuer,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp'],
        clockTolerance: 30,
      })
      return 'valid'
    } catch (err) {
      return err instanceof KeysUnavailable ? 'unavailable' : 'denied'
    }
  }
}
/**
 * Cloudflare Access signs in an address its identity provider confirmed, but leaves
 * email_verified out. Every other provider has to include the claim.
 */
export function trustedEmail(issuer: string, profile: Record<string, unknown>) {
  if (profile['email_verified'] === true) return true
  if (profile['email_verified'] !== undefined || !URL.canParse(issuer)) return false
  const url = new URL(issuer)
  return (
    (url.protocol === 'https:'
      ? url.hostname.endsWith('.cloudflareaccess.com')
      : url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) &&
    /^\/cdn-cgi\/access\/sso\/oidc\/[^/]+\/?$/.test(url.pathname)
  )
}
