import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

/** A server on a free local port. */
export async function listen(handler: RequestListener) {
  const server = createServer(handler).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    close() {
      server.closeAllConnections()
      server.close()
    },
  }
}
export const seconds = () => Math.floor(Date.now() / 1000)
/** Signs tokens that last five minutes unless their claims say otherwise. */
export async function signer(kid = 'fixture') {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  return {
    jwk: { ...(await exportJWK(publicKey)), kid, alg: 'RS256', use: 'sig' },
    sign: (claims: Record<string, unknown>) =>
      new SignJWT({ iat: seconds(), exp: seconds() + 300, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid })
        .sign(privateKey),
  }
}
type Reply = { json: (data: unknown) => void; go: (location: string | URL) => void }
/**
 * An OpenID Connect provider that approves every sign-in. It issues a code only once and
 * checks PKCE. `handle` adds other pages to the same server and returns true if it replied.
 */
export async function identityProvider({
  client,
  path = '',
  claims,
  handle,
}: {
  client: string
  path?: string
  claims: () => Record<string, unknown>
  handle?: (url: URL, reply: Reply) => boolean
}) {
  const keys = await signer()
  const grants = new Map<string, URLSearchParams>()
  const server = await listen(async (req, res) => {
    const url = new URL(req.url ?? '/', server.origin)
    const json = (data: unknown) =>
      res.setHeader('Content-Type', 'application/json').end(JSON.stringify(data))
    const go = (location: string | URL) => res.writeHead(302, { location: String(location) }).end()
    if (handle?.(url, { json, go })) return
    if (url.pathname === path + '/.well-known/openid-configuration')
      return json({
        issuer,
        authorization_endpoint: issuer + '/authorize',
        token_endpoint: issuer + '/token',
        jwks_uri: issuer + '/keys',
        id_token_signing_alg_values_supported: ['RS256'],
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
      })
    if (url.pathname === path + '/keys') return json({ keys: [keys.jwk] })
    if (url.pathname === path + '/authorize') {
      const code = crypto.randomUUID()
      grants.set(code, url.searchParams)
      const back = new URL(url.searchParams.get('redirect_uri') ?? '')
      back.searchParams.set('state', url.searchParams.get('state') ?? '')
      back.searchParams.set('code', code)
      return go(back)
    }
    if (url.pathname === path + '/token') {
      const data = new URLSearchParams(await new Response(req as unknown as BodyInit).text())
      const code = data.get('code') ?? ''
      const grant = grants.get(code)
      grants.delete(code)
      const challenge = createHash('sha256')
        .update(data.get('code_verifier') ?? '')
        .digest('base64url')
      if (grant?.get('code_challenge_method') !== 'S256' || grant.get('code_challenge') !== challenge)
        return res.writeHead(400).end()
      const nonce = grant.get('nonce')
      const id_token = await keys.sign({
        iss: issuer,
        aud: client,
        ...claims(),
        ...(nonce ? { nonce } : {}),
      })
      return json({ access_token: 'fixture', token_type: 'Bearer', expires_in: 300, id_token })
    }
    return res.writeHead(404).end()
  })
  const issuer = server.origin + path
  return { ...server, ...keys, issuer }
}
