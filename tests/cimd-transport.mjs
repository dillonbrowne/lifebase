import assert from 'node:assert/strict'

// Fixture only at the network boundary. Better Auth still verifies the
// document's identity, redirect URIs and metadata, and persists the client.
export const clientID = 'https://desktop.example.com/lifebase-client.json'
export async function fetchClientMetadataResource(url) {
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
