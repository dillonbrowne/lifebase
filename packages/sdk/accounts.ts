import { createAuthClient } from 'better-auth/client'
import { twoFactorClient } from 'better-auth/client/plugins'
import { oauthProviderClient } from '@better-auth/oauth-provider/client'
import { passkeyClient } from '@better-auth/passkey/client'
import { passwordlessRequest, passwordlessResponse, recoveryCodes } from '../contracts/passwordless'
import { send } from './index'
import type { z } from 'zod'

export const auth = createAuthClient({
  fetchOptions: { customFetchImpl: send },
  plugins: [twoFactorClient(), passkeyClient(), oauthProviderClient()],
})
export async function passwordless(input: z.input<typeof passwordlessRequest>) {
  const result = await unwrap(
    auth.$fetch('/lifebase/passwordless', { method: 'POST', body: passwordlessRequest.parse(input) }),
  )
  return passwordlessResponse.parse(result)
}
export async function generateRecoveryCodes() {
  const result = await unwrap(auth.$fetch('/lifebase/recovery-codes', { method: 'POST', body: {} }))
  return recoveryCodes.parse(result).codes
}
export async function unwrap<T>(
  call: Promise<{ data: T | null; error: { message?: string | undefined } | null }>,
) {
  const { data, error } = await call
  if (error || !data) throw Error(error?.message || 'Account request failed')
  return data
}
