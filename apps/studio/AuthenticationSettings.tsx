import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  authPolicy,
  providerPatch,
  type AuthChange,
  type AuthPolicy,
  type AuthSettings,
  type ProviderInfo,
  type ProviderPatch,
} from '../../packages/contracts/authentication'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  Form,
  Input,
  Option,
  Select,
  confirmAction,
} from '../../packages/ui'
import { api, client, run } from './store'

const managed = (source: string | undefined) => source === 'file' || source === 'environment'
function Source({ source }: { source: string | undefined }) {
  return (
    <small>
      {source === 'environment'
        ? 'Managed by environment'
        : source === 'file'
          ? 'Managed by configuration file'
          : source === 'studio'
            ? 'Saved in Studio'
            : 'Default'}
    </small>
  )
}
export function useAuthentication(enabled = true) {
  return useQuery({
    queryKey: ['authentication', api.namespace],
    queryFn: () => api.authentication(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
export async function updateAuthentication(change: AuthChange) {
  const result = await api.changeAuthentication(change)
  client.setQueryData(['authentication', api.namespace], result)
  if (change.action === 'test') {
    toast.success('Issuer discovery verified. Test sign-in separately.')
    return
  }
  await Promise.all(
    ['login', 'permissions', 'directory'].map((key) => client.invalidateQueries({ queryKey: [key] })),
  )
  toast.success('Sign-in settings saved')
}
const methods = [
  ['ssoOnly', 'Require single sign-on'],
  ['passkeyLogin', 'Passkeys'],
  ['magicLink', 'Email links'],
  ['passwordLogin', 'Password sign-in'],
] as const
export function LoginPolicy({ settings: s }: { settings: AuthSettings }) {
  const [values, set] = useState<Partial<AuthPolicy>>({})
  const only = values.ssoOnly ?? s.policy.ssoOnly
  return (
    <Disclosure>
      <DisclosureTitle>Sign-in methods</DisclosureTitle>
      <div className="stack collaboration">
        {methods.map(([k, label]) => {
          const excluded = only && k !== 'ssoOnly'
          return (
            <div key={k} className="row between wrap">
              <label>
                <Checkbox
                  checked={!excluded && (values[k] ?? s.policy[k])}
                  disabled={excluded || managed(s.sources[k])}
                  onChange={(e) => set({ ...values, [k]: e.target.checked })}
                />{' '}
                {label}
              </label>
              {excluded ? <small>Unavailable in SSO-only mode</small> : <Source source={s.sources[k]} />}
            </div>
          )
        })}
        {!s.smtp && <small>Email sign-in requires SMTP.</small>}
        <div className="row between wrap">
          Registration <Source source={s.sources['registration']} />
        </div>
        <Select
          aria-label="Registration"
          disabled={managed(s.sources['registration'])}
          value={values.registration ?? s.policy.registration}
          onValueChange={(v) => set({ ...values, registration: authPolicy.shape.registration.parse(v) })}
        >
          <Option value="invite">Invitation only</Option>
          <Option value="disabled">Disabled</Option>
          <Option value="open">Open</Option>
        </Select>
        <small>
          Link your owner account and test it in another browser before requiring single sign-on.
        </small>
        <Button
          disabled={!Object.keys(values).length}
          onClick={() => run(updateAuthentication({ action: 'policy', revision: s.revision, values }))}
        >
          Save sign-in methods
        </Button>
      </div>
    </Disclosure>
  )
}
const fields = [
  ['name', 'Display name'],
  ['issuer', 'Issuer URL'],
  ['clientId', 'Client ID'],
  ['clientSecret', 'Client secret'],
  ['domains', 'Allowed email domains'],
  ['groupsClaim', 'Groups claim'],
  ['scopes', 'Additional scopes'],
] as const
const split = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
export function ProviderEditor({ provider: p, revision }: { provider: ProviderInfo; revision: string }) {
  const [changes, set] = useState<ProviderPatch>({})
  const [roles, edit] = useState(Object.entries(p.roleMapping))
  const locked = (k: keyof ProviderPatch) =>
    !p.allowed ||
    managed(p.sources[k]) ||
    (k === 'issuer' && !!p.issuer) ||
    (k === 'clientId' && managed(p.sources['clientSecret']))
  const callback = `${location.origin}/api/auth/callback/${p.id}`
  async function save() {
    const values = { ...changes }
    if (!locked('roleMapping')) {
      const pairs = roles.map(([group, role]) => [group.trim(), role] as const)
      if (pairs.some(([g]) => !g) || new Set(pairs.map(([g]) => g)).size !== pairs.length)
        throw Error('Enter a unique group for each role mapping.')
      if (JSON.stringify(pairs) !== JSON.stringify(Object.entries(p.roleMapping)))
        values.roleMapping = Object.fromEntries(pairs)
    }
    if (!values.clientSecret) delete values.clientSecret
    await updateAuthentication({
      action: 'save',
      revision,
      id: p.id,
      values: providerPatch.parse(values),
    })
  }
  return (
    <Disclosure>
      <DisclosureTitle>
        {p.name} · {p.allowed && p.enabled ? 'Enabled' : 'Disabled'}
        {p.managed ? ' · Managed' : ''}
      </DisclosureTitle>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run(save())
        }}
      >
        <small>Permanent provider ID: {p.id}</small>
        {!p.allowed && <p>Excluded by the deployment’s provider list.</p>}
        <div className="row between wrap">
          <label>
            <Checkbox
              disabled={locked('enabled')}
              checked={changes.enabled ?? p.enabled}
              onChange={(e) => set({ ...changes, enabled: e.target.checked })}
            />{' '}
            Enabled
          </label>
          <Source source={p.sources['enabled']} />
        </div>
        {fields.map(([k, label]) => {
          const secret = k === 'clientSecret'
          const value = secret ? '' : p[k]
          return (
            <div key={k}>
              <div className="row between wrap">
                {label}
                <Source source={p.sources[k]} />
              </div>
              <Input
                aria-label={`${p.name}: ${label}`}
                type={secret ? 'password' : 'text'}
                autoComplete={secret ? 'new-password' : 'off'}
                defaultValue={Array.isArray(value) ? value.join(', ') : value}
                disabled={locked(k)}
                placeholder={
                  secret
                    ? p.configured
                      ? 'Configured'
                      : 'Not configured'
                    : k === 'domains'
                      ? 'example.org, example.net'
                      : ''
                }
                onChange={(e) =>
                  set({
                    ...changes,
                    [k]: k === 'domains' || k === 'scopes' ? split(e.target.value) : e.target.value,
                  })
                }
              />
              {k === 'issuer' && <small>Use another provider ID to change the issuer.</small>}
              {k === 'clientId' && managed(p.sources['clientSecret']) && (
                <small>Change the client ID with its managed secret.</small>
              )}
              {secret && p.configured && !locked(k) && (
                <small>Leave blank to retain the current secret.</small>
              )}
            </div>
          )
        })}
        <small>Callback URL: {callback}</small>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            run(
              navigator.clipboard.writeText(callback).then(() => {
                toast.success('Callback URL copied')
              }),
            )
          }
        >
          Copy callback URL
        </Button>
        <div className="row between wrap">
          Workspace roles <Source source={p.sources['roleMapping']} />
        </div>
        {roles.map(([group, role], i) => (
          <div key={i} className="row wrap">
            <Input
              aria-label={`Identity group ${i + 1}`}
              value={group}
              disabled={locked('roleMapping')}
              onChange={(e) => edit(roles.with(i, [e.target.value, role]))}
            />
            <Select
              aria-label={`Workspace role ${i + 1}`}
              value={role}
              disabled={locked('roleMapping')}
              onValueChange={(v) =>
                edit(roles.with(i, [group, providerPatch.shape.roleMapping.unwrap().valueType.parse(v)]))
              }
            >
              {['admin', 'editor', 'viewer', 'guest'].map((r) => (
                <Option key={r} value={r}>
                  {r}
                </Option>
              ))}
            </Select>
            <Button
              type="button"
              variant="ghost"
              disabled={locked('roleMapping')}
              onClick={() => edit(roles.filter((_, n) => n !== i))}
            >
              Remove mapping
            </Button>
          </div>
        ))}
        {!locked('roleMapping') && (
          <Button type="button" variant="outline" onClick={() => edit([...roles, ['', 'viewer']])}>
            Add role mapping
          </Button>
        )}
        <div className="row between wrap">
          Workspace groups <Source source={p.sources['groupMapping']} />
        </div>
        <small>
          Review group assignments in Permissions → OIDC groups. Changes to mappings require affected
          members to sign in again.
        </small>
        <div className="row wrap">
          <Button disabled={!p.allowed}>Save changes</Button>
          <Button
            type="button"
            variant="outline"
            disabled={!p.allowed || !p.issuer}
            onClick={() => run(updateAuthentication({ action: 'test', revision, id: p.id }))}
          >
            Test discovery
          </Button>
          {!p.managed && p.allowed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                run(
                  confirmAction(
                    `Remove ${p.name}?`,
                    'This permanently removes mapped memberships, their workspace keys and application grants.',
                    'Remove',
                  ).then((yes) =>
                    yes ? updateAuthentication({ action: 'remove', revision, id: p.id }) : undefined,
                  ),
                )
              }
            >
              Remove provider
            </Button>
          )}
        </div>
      </Form>
    </Disclosure>
  )
}
