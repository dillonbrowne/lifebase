import { createRemoteJWKSet, errors, jwtVerify } from 'jose'

/** Everything specific to Cloudflare Access. It knows nothing about Lifebase's own routes. */
export type AccessSettings = { issuer: string; audience: string[] }

/** Only Cloudflare can publish under this domain. Loopback stands in for it in tests. */
const isTeam = ({ protocol, hostname }: URL) =>
  protocol === 'https:'
    ? hostname.endsWith('.cloudflareaccess.com')
    : protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname)

/** Both settings are needed, so a typo cannot leave the server open. */
export function accessSettings(env: NodeJS.ProcessEnv): AccessSettings | undefined {
  const team = env['LIFEBASE_CLOUDFLARE_ACCESS_TEAM']?.trim()
  const audience = (env['LIFEBASE_CLOUDFLARE_ACCESS_AUD'] ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean)
  if (!team && !audience.length) return
  if (!team || !audience.length)
    throw Error('Set both LIFEBASE_CLOUDFLARE_ACCESS_TEAM and LIFEBASE_CLOUDFLARE_ACCESS_AUD')
  if (!env['LIFEBASE_URL'] && !env['LIFEBASE_ORIGIN'])
    throw Error('Set LIFEBASE_URL to the address protected by Cloudflare Access')
  const domain = team.includes('.') ? team : team + '.cloudflareaccess.com'
  const url = new URL(/^https?:/.test(team) ? team : 'https://' + domain)
  if (!isTeam(url) || url.href !== url.origin + '/')
    throw Error('LIFEBASE_CLOUDFLARE_ACCESS_TEAM must be a Cloudflare Access team name')
  return { issuer: url.origin, audience }
}

class KeysUnavailable extends Error {}
/** Checks the token Cloudflare Access adds to each request it lets through. */
export function accessVerifier({ issuer, audience }: AccessSettings) {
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
 * Cloudflare Access signs in an address its identity provider confirmed, but can leave
 * email_verified out. Every other provider has to include the claim.
 */
export function trustedEmail(issuer: string, profile: Record<string, unknown>) {
  if (profile['email_verified'] === true) return true
  if (profile['email_verified'] !== undefined || !URL.canParse(issuer)) return false
  const url = new URL(issuer)
  return isTeam(url) && /^\/cdn-cgi\/access\/sso\/oidc\/[^/]+\/?$/.test(url.pathname)
}
