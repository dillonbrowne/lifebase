import { z } from 'zod'
import { key, name } from './index'

export const providerId = key.refine((id) => id !== 'credential', 'Reserved provider ID')
export const authPolicy = z.strictObject({
  passwordLogin: z.boolean(),
  passkeyLogin: z.boolean(),
  magicLink: z.boolean(),
  ssoOnly: z.boolean(),
  registration: z.enum(['invite', 'disabled', 'open']),
})
const claim = name.refine((v) => !['__proto__', 'constructor', 'prototype'].includes(v))
export const providerFields = z.strictObject({
  enabled: z.boolean(),
  name,
  issuer: z.url().refine((value) => {
    const u = URL.parse(value)
    if (!u) return false
    return (
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      (u.protocol === 'https:' ||
        (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)))
    )
  }, 'Use an HTTPS issuer without credentials, query or fragment'),
  clientId: name,
  domains: z.array(z.string().trim().toLowerCase().pipe(z.hostname())),
  roleMapping: z.record(claim, z.enum(['admin', 'editor', 'viewer', 'guest'])),
  groupMapping: z.record(claim, z.uuid()),
  groupsClaim: claim,
  scopes: z.array(z.string().regex(/^[\x21\x23-\x5b\x5d-\x7e]+$/)),
})
export const clientSecret = z
  .string()
  .min(1)
  .max(4096)
  .refine((v) => !!v.trim())
export const providerPatch = providerFields.partial().extend({ clientSecret: clientSecret.optional() })
const source = z.enum(['environment', 'file', 'studio', 'default'])
export const providerInfo = providerFields.extend({
  issuer: z.string(),
  clientId: z.string(),
  id: providerId,
  configured: z.boolean(),
  allowed: z.boolean(),
  sources: z.record(z.string(), source),
  managed: z.boolean(),
})
export const authSettings = z.strictObject({
  revision: z.uuid(),
  policy: authPolicy,
  sources: z.record(z.string(), source),
  smtp: z.boolean(),
  providers: z.array(providerInfo),
  allowedProviders: z.array(providerId).nullable(),
})
const change = z.strictObject({ revision: z.uuid() })
export const authChange = z.discriminatedUnion('action', [
  change.extend({ action: z.literal('policy'), values: authPolicy.partial() }),
  change.extend({ action: z.literal('save'), id: providerId, values: providerPatch }),
  change.extend({ action: z.literal('remove'), id: providerId }),
  change.extend({ action: z.literal('test'), id: providerId }),
])
export type AuthSettings = z.infer<typeof authSettings>
export type ProviderInfo = z.infer<typeof providerInfo>
export type AuthChange = z.infer<typeof authChange>
export type ProviderPatch = z.infer<typeof providerPatch>
export type AuthPolicy = z.infer<typeof authPolicy>
