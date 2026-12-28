import { readFileSync } from 'node:fs'
import { parseDocument } from 'yaml'
import { z } from 'zod'
import {
  authPolicy,
  providerFields,
  providerId,
  providerPatch,
  clientSecret,
  type ProviderPatch,
  type AuthPolicy,
} from '../contracts/authentication'

const externalProvider = providerPatch.extend({ clientSecretFile: z.string().min(1).optional() })
const providers = z.record(providerId, externalProvider)
const external = authPolicy.partial().extend({
  oidc: z
    .strictObject({
      owner: z
        .strictObject({ email: z.email().toLowerCase().optional(), provider: providerId.optional() })
        .optional(),
      allowedProviders: z.array(providerId).optional(),
      providers: providers.optional(),
    })
    .optional(),
})
export const configFile = z.strictObject({ version: z.literal(1), auth: external.optional() })
type Layer<T> = { [K in keyof T]?: T[K] | undefined }
export type Studio = { policy: Layer<AuthPolicy>; providers: Record<string, ProviderPatch> }
function document(text: string) {
  if (text.length > 1024 * 1024) throw Error('Configuration too large')
  const doc = parseDocument(text, { strict: true, uniqueKeys: true })
  if (doc.errors.length || doc.warnings.length) throw Error('Invalid configuration document')
  return doc.toJS({ maxAliasCount: 0 }) as unknown
}
function list(v: string) {
  return v.startsWith('[')
    ? z.array(z.string()).parse(document(v))
    : v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
}
const booleans = z.enum(['true', 'false']).transform((x) => x === 'true')
export function loadAuthentication(
  env: NodeJS.ProcessEnv,
  read = (path: string) => readFileSync(path, 'utf8'),
) {
  const get = (k: string) => env['LIFEBASE_' + k]?.trim() || undefined
  const bool = (k: string) => (get(k) ? booleans.parse(get(k)) : undefined)
  const json = (k: string) => {
    const v = get(k)
    if (!v) return
    JSON.parse(v)
    return document(v)
  }
  const items = (k: string) => {
    const v = get(k)
    return v ? list(v) : undefined
  }
  const filePath = get('CONFIG_FILE')
  const file = filePath ? (configFile.parse(document(read(filePath))).auth ?? {}) : {}
  const named = providers.default({}).parse(json('OIDC_PROVIDERS'))
  const flat = Object.fromEntries(
    Object.entries({
      enabled: bool('OIDC_ENABLED'),
      name: get('OIDC_NAME'),
      issuer: get('OIDC_ISSUER'),
      clientId: get('OIDC_CLIENT_ID'),
      clientSecret: get('OIDC_CLIENT_SECRET') ? env['LIFEBASE_OIDC_CLIENT_SECRET'] : undefined,
      clientSecretFile: get('OIDC_CLIENT_SECRET_FILE'),
      domains: items('OIDC_DOMAINS'),
      scopes: items('OIDC_SCOPES'),
      groupsClaim: get('OIDC_GROUPS_CLAIM'),
      roleMapping: json('OIDC_ROLE_MAPPING'),
      groupMapping: json('OIDC_GROUP_MAPPING'),
    }).filter(([, v]) => v !== undefined),
  )
  // Older Compose templates always supply ENABLED=true, even without an issuer.
  if (
    Object.keys(flat).some((k) => k !== 'enabled') ||
    file.oidc?.providers?.['oidc'] ||
    named['oidc']
  ) {
    if (Object.keys(flat).some((k) => Object.hasOwn(named['oidc'] ?? {}, k)))
      throw Error('Duplicate provider field')
    named['oidc'] = externalProvider.parse({ ...named['oidc'], ...flat })
  }
  const environment = external.parse({
    registration: get('REGISTRATION'),
    passwordLogin: bool('PASSWORD_LOGIN'),
    passkeyLogin: bool('PASSKEY_LOGIN'),
    magicLink: bool('MAGIC_LINK'),
    ssoOnly: bool('SSO_ONLY'),
    oidc: {
      owner: { email: get('OIDC_OWNER_EMAIL'), provider: get('OIDC_OWNER_PROVIDER') },
      allowedProviders: items('OIDC_ALLOWED_PROVIDERS'),
      providers: named,
    },
  })
  for (const layer of [environment, file]) {
    for (const p of Object.values(layer.oidc?.providers ?? {})) {
      if (p.clientSecretFile) {
        if (p.clientSecret !== undefined) throw Error('Conflicting secret sources')
        p.clientSecret = clientSecret.parse(read(p.clientSecretFile).replace(/\r?\n$/, ''))
        delete p.clientSecretFile
      }
    }
  }
  return { environment, file, smtp: !!env['LIFEBASE_SMTP_URL'] }
}
type Layers = ReturnType<typeof loadAuthentication>
function merge<T extends object>(defaults: T, studio: Layer<T>, file: Layer<T>, environment: Layer<T>) {
  const values = { ...defaults }
  const sources: Record<string, 'environment' | 'file' | 'studio' | 'default'> = {}
  for (const [source, input] of [
    ['default', defaults],
    ['studio', studio],
    ['file', file],
    ['environment', environment],
  ] as const) {
    for (const k of Object.keys(defaults) as (keyof T & string)[]) {
      const v = input[k]
      if (v !== undefined) {
        values[k] = v
        sources[k] = source
      }
    }
  }
  return { values, sources }
}
export function resolveAuthentication(
  { environment, file, smtp }: Layers,
  studio: Studio,
  legacy: boolean,
) {
  const high = environment.oidc,
    low = file.oidc
  const ownerEmail = high?.owner?.email ?? low?.owner?.email
  const ownerProvider = high?.owner?.provider ?? low?.owner?.provider ?? 'oidc'
  const allowedProviders = high?.allowedProviders ?? low?.allowedProviders ?? null
  const defaults: AuthPolicy = {
    registration: 'invite',
    passwordLogin: legacy,
    passkeyLogin: true,
    magicLink: true,
    ssoOnly: !!ownerEmail && environment.passwordLogin === false,
  }
  const { values: policy, sources } = merge<AuthPolicy>(defaults, studio.policy, file, environment)
  const ids = new Set([
    ...Object.keys(studio.providers),
    ...Object.keys(low?.providers ?? {}),
    ...Object.keys(high?.providers ?? {}),
  ])
  const entries = [...ids]
    .sort()
    .map((id) => {
      const ui = studio.providers[id] ?? {},
        f = low?.providers?.[id],
        e = high?.providers?.[id]
      const managed = !!(f || e)
      const base: z.infer<typeof providerFields> & { clientSecret: string } = {
        name: id === 'oidc' ? 'Single sign-on' : id,
        enabled: true,
        issuer: '',
        clientId: '',
        clientSecret: '',
        domains: [],
        roleMapping: {},
        groupMapping: {},
        groupsClaim: 'groups',
        scopes: [],
      }
      const { values, sources } = merge(base, ui, f ?? {}, e ?? {})
      const { clientSecret: secret, ...fields } = values
      // An orphaned display override must not resurrect a removed managed provider.
      if (!managed && !ui.issuer) return []
      const allowed = !allowedProviders || allowedProviders.includes(id)
      if (allowed && fields.enabled) {
        providerFields.parse(fields)
        clientSecret.parse(secret)
        const boundClient =
          sources['clientSecret'] === 'studio'
            ? ui.clientId
            : sources['clientSecret'] === 'file'
              ? f?.clientId
              : undefined
        if (boundClient && boundClient !== fields.clientId)
          throw Error('Replace credentials for a different client')
      }
      if (ui.issuer && fields.issuer !== ui.issuer) throw Error('Issuer binding conflict')
      return [{ ...fields, id, allowed, managed, secret, sources }]
    })
    .flat()
  const active = entries.filter((p) => p.enabled && p.allowed)
  const { ssoOnly, registration } = policy
  return {
    policy,
    sources,
    entries,
    active,
    smtp,
    allowedProviders,
    ownerEmail,
    ownerProvider,
    ssoOnly,
    registration,
    pwd: !ssoOnly && policy.passwordLogin,
    passkeys: !ssoOnly && policy.passkeyLogin,
    magic: !ssoOnly && smtp && policy.magicLink,
  }
}
export type Authentication = ReturnType<typeof resolveAuthentication>
