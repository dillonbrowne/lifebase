import assert from 'node:assert/strict'
import { seconds, signer } from './identity-provider.ts'

// Fixture only at the network boundary. Better Auth still verifies the
// document's identity, redirect URIs and metadata, and persists the client.
export const clientID = 'https://desktop.example.com/lifebase-client.json'
// Match the ChatGPT web client's published CIMD shape, using a fixture host
// and an ephemeral signing key. No registration or live network is involved.
export const connector = {
  client_id: 'https://connector.example.com/oauth/client.json',
  client_name: 'Connector test',
  redirect_uris: ['https://connector.example.com/connector_platform_oauth_redirect'],
  token_endpoint_auth_method: 'private_key_jwt',
  token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
  token_endpoint_auth_signing_alg: 'RS256',
  jwks_uri: 'https://connector.example.com/oauth/jwks.json',
  grant_types: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:jwt-bearer'],
  response_types: ['code'],
}
const keys = await signer()
export async function signedClient(audience) {
  return {
    client_id: connector.client_id,
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: await keys.sign({
      iss: connector.client_id,
      sub: connector.client_id,
      aud: audience,
      jti: crypto.randomUUID(),
      exp: seconds() + 60,
    }),
  }
}
export async function fetchClientMetadataResource(url) {
  if (String(url) === connector.client_id) return Response.json(connector)
  if (String(url) === connector.jwks_uri) return Response.json({ keys: [keys.jwk] })
  assert.equal(String(url), clientID)
  return Response.json(
    {
      client_id: clientID,
      client_name: 'Metadata desktop',
      redirect_uris: ['http://127.0.0.1:35100/callback'],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: 'records:read search:read offline_access',
    },
    { headers: { 'cache-control': 'max-age=120' } },
  )
}
