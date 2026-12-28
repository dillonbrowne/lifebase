import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  configFile,
  loadAuthentication,
  resolveAuthentication,
  type Studio,
} from '../packages/configuration/authentication'

const work = {
  issuer: 'https://id.example.org/',
  clientId: 'client',
  clientSecret: 'retained',
  name: 'Personal',
  roleMapping: { admins: 'admin' as const },
}
const saved: Studio = { policy: { passwordLogin: true }, providers: { work } }
const empty: Studio = { policy: {}, providers: {} }
const resolve = (
  env: NodeJS.ProcessEnv,
  io = (path: string) => readFileSync(path, 'utf8'),
  studio = saved,
  legacy = false,
) => resolveAuthentication(loadAuthentication(env, io), studio, legacy)

describe('Declarative authentication', () => {
  it('resolves per field and restores the underlying account without copying a secret', () => {
    const mount = (file: string) =>
      file === 'config'
        ? `version: 1
auth:
  passwordLogin: true
  oidc:
    providers:
      work:
        name: Managed
        domains: [EXAMPLE.org]
        roleMapping: {writers: editor}`
        : 'rotated\r\n'
    const file = { LIFEBASE_CONFIG_FILE: 'config' }
    const overridden = resolve(
      {
        ...file,
        LIFEBASE_PASSWORD_LOGIN: 'false',
        LIFEBASE_OIDC_PROVIDERS: JSON.stringify({
          work: { clientSecretFile: 'secret', roleMapping: {}, domains: [] },
        }),
      },
      mount,
    )
    expect(overridden.pwd).toBe(false)
    expect(overridden.active[0]).toMatchObject({
      secret: 'rotated',
      domains: [],
      roleMapping: {},
      name: 'Managed',
      sources: { name: 'file', clientId: 'studio', clientSecret: 'environment', groupsClaim: 'default' },
    })
    expect(overridden.active[0]?.roleMapping).toEqual({})
    expect(resolve(file, mount).active[0]).toMatchObject({
      domains: ['example.org'],
      roleMapping: { writers: 'editor' },
      secret: 'retained',
    })
    expect(resolve({}).active[0]).toMatchObject({
      name: 'Personal',
      roleMapping: { admins: 'admin' },
      secret: 'retained',
    })
  })
  it('combines legacy and named providers, allows explicit exclusions and handles blank placeholders', () => {
    const env = {
      LIFEBASE_OIDC_ISSUER: work.issuer,
      LIFEBASE_OIDC_CLIENT_ID: 'id',
      LIFEBASE_OIDC_CLIENT_SECRET: 'value',
      LIFEBASE_OIDC_OWNER_EMAIL: 'owner@example.org',
      LIFEBASE_PASSWORD_LOGIN: 'false',
      LIFEBASE_SSO_ONLY: '',
      LIFEBASE_OIDC_ROLE_MAPPING: '{"writers":"editor"}',
    }
    expect(resolve(env).active.map((p) => p.id)).toEqual(['oidc', 'work'])
    expect(resolve(env).ssoOnly).toBe(true)
    expect(resolve({ ...env, LIFEBASE_SSO_ONLY: 'false' }).passkeys).toBe(true)
    expect(resolve({ ...env, LIFEBASE_OIDC_ALLOWED_PROVIDERS: 'work' }).active.map((p) => p.id)).toEqual(
      ['work'],
    )
    expect(resolve({ ...env, LIFEBASE_OIDC_ENABLED: 'false' }).entries[0]?.enabled).toBe(false)
  })
  it('keeps passwords available for upgrades, uses passkeys on fresh databases', () => {
    const env = { LIFEBASE_PASSWORD_LOGIN: '', LIFEBASE_OIDC_ENABLED: 'true' }
    expect(resolve(env, undefined, empty, true).pwd).toBe(true)
    expect(resolve(env, undefined, empty)).toMatchObject({ pwd: false, passkeys: true, active: [] })
    expect(
      resolve(
        { ...env, LIFEBASE_SSO_ONLY: 'true', LIFEBASE_SMTP_URL: 'smtp://local' },
        undefined,
        empty,
        true,
      ),
    ).toMatchObject({ pwd: false, passkeys: false, magic: false })
  })
  it('validates the shipped example with mounted secret references', () => {
    expect(JSON.parse(readFileSync('deploy/config.schema.json', 'utf8'))).toEqual(
      z.toJSONSchema(configFile, { io: 'input' }),
    )
    const result = resolve(
      { LIFEBASE_CONFIG_FILE: 'example' },
      (path) => (path === 'example' ? readFileSync('deploy/config.example.yaml', 'utf8') : 'temporary'),
      empty,
    )
    expect(result.active.map((p) => p.id)).toEqual(['authentik', 'pocketid'])
  })
  it('does not reuse credentials across clients when overriding a file', () => {
    const env = {
      LIFEBASE_CONFIG_FILE: 'config',
      LIFEBASE_OIDC_PROVIDERS: '{"work":{"clientId":"different"}}',
    }
    const read = () => JSON.stringify({ version: 1, auth: { oidc: { providers: { work } } } })
    expect(() => resolve(env, read, empty)).toThrow()
    expect(
      resolve(
        { ...env, LIFEBASE_OIDC_PROVIDERS: '{"work":{"clientId":"different","clientSecret":"new"}}' },
        read,
        empty,
      ).active[0]?.secret,
    ).toBe('new')
  })
  it.each([
    { LIFEBASE_PASSWORD_LOGIN: 'sometimes' },
    { LIFEBASE_OIDC_PROVIDERS: '[' },
    { LIFEBASE_OIDC_PROVIDERS: 'null' },
    { LIFEBASE_OIDC_PROVIDERS: '{"credential":{"enabled":false}}' },
    { LIFEBASE_OIDC_PROVIDERS: '{"work":{"clientId":"other"}}' },
    { LIFEBASE_OIDC_PROVIDERS: '{"work":{"issuer":"https://another.example.org/"}}' },
    { LIFEBASE_OIDC_PROVIDERS: '{"work":{"roleMapping":{"root":"owner"}}}' },
    { LIFEBASE_OIDC_PROVIDERS: '{"work":{"issuer":"http://example.org/"}}' },
    { LIFEBASE_OIDC_PROVIDERS: '{"work":{"enabled":false,"enabled":true}}' },
    { LIFEBASE_OIDC_ISSUER: 'https://example.org/' },
    {
      LIFEBASE_OIDC_ISSUER: work.issuer,
      LIFEBASE_OIDC_CLIENT_SECRET_FILE: 'secret',
      LIFEBASE_OIDC_CLIENT_SECRET: 'also',
    },
    { LIFEBASE_OIDC_PROVIDERS: '{"work":{"clientSecretFile":"secret"}}' },
    { LIFEBASE_OIDC_NAME: 'X', LIFEBASE_OIDC_PROVIDERS: '{"oidc":{"name":"Y"}}' },
    { LIFEBASE_CONFIG_FILE: '/missing/auth/config.yaml' },
  ])('rejects conflicting, malformed or incomplete inputs %#', (env) => {
    expect(() =>
      resolve(env, () => {
        throw Error('Missing file')
      }),
    ).toThrow()
  })
  it.each([
    'version: 2',
    'version: 1\nauth: {ssoOny: true}',
    'version: 1\nversion: 1',
    'version: 1\nauth: {passkeyLogin: "false"}',
  ])('rejects invalid documents %#', (text) => {
    expect(() => resolve({ LIFEBASE_CONFIG_FILE: 'invalid' }, () => text)).toThrow()
  })
})
