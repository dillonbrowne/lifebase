import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Fingerprint, ShieldCheck, KeyRound, LogOut, Check } from 'lucide-react'
import { toast } from 'sonner'
import { auth, unwrap, passwordless, generateRecoveryCodes } from '../../packages/sdk/accounts'
import {
  Form,
  Button,
  Input,
  Textarea,
  Select,
  Option,
  TextLink,
  confirmAction,
  Disclosure,
  DisclosureTitle,
} from '../../packages/ui'
import { api, run } from './store'
import { useCapabilities } from './Capabilities'
import { AccountScreen } from './AccountScreen'
import {
  useAuthentication,
  LoginPolicy,
  ProviderEditor,
  updateAuthentication,
} from './AuthenticationSettings'
import { openStudio } from './navigation'
import { ConsentChoices } from './ConsentChoices'
import { ApiError } from '../../packages/sdk'

const params = new URLSearchParams(location.search)
export const invitation = params.get('invite')
export const shared = params.get('shared')
export function SharedPage({ id }: { id?: string }) {
  const [draft, edit] = useState<{ version: number; title: string; body: string }>()
  const { data, error, refetch } = useQuery({
    queryKey: ['shared', id],
    queryFn: async () =>
      id ? api.external(id) : { ...(await api.shared(shared ?? '')), editable: false, version: 0 },
    refetchInterval: 15000,
  })
  return (
    <article className={id ? 'content page stack' : 'login stack'}>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : data ? (
        <>
          <small>
            Shared {data.kind} · {data.editable ? 'Can edit text' : 'Read only'}
          </small>
          {id && draft && data.editable ? (
            <Form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                run(
                  api.editExternal(id, draft).then(async () => {
                    edit(undefined)
                    await refetch()
                  }),
                )
              }}
            >
              <Input
                aria-label="Page title"
                required
                value={draft.title}
                onChange={(e) => edit({ ...draft, title: e.target.value })}
              />
              <Textarea
                aria-label="Markdown"
                value={draft.body}
                onChange={(e) => edit({ ...draft, body: e.target.value })}
              />
              <small>Editing Markdown replaces the rich document on the source page.</small>
              <div className="row">
                <Button>Save to source</Button>
                <Button type="button" variant="ghost" onClick={() => edit(undefined)}>
                  Cancel
                </Button>
              </div>
            </Form>
          ) : (
            <>
              <h1>{data.title}</h1>
              <p className="whitespace-pre-wrap break-words">{data.body}</p>
              {data.editable && (
                <Button
                  variant="outline"
                  onClick={() => edit({ title: data.title, body: data.body, version: data.version })}
                >
                  Edit shared text
                </Button>
              )}
            </>
          )}
        </>
      ) : (
        'Loading…'
      )}
    </article>
  )
}
function confirmation() {
  return location.pathname === '/sign-in'
    ? new URLSearchParams(location.hash.slice(1)).get('confirm')
    : null
}
type Mode =
  | 'legacy'
  | 'login'
  | 'signup'
  | 'reset'
  | 'forgot'
  | 'setup'
  | 'totp'
  | 'backup'
  | 'confirm'
  | 'recover'
  | 'email'
  | 'sent'
export function SignIn() {
  const options = useQuery({ queryKey: ['login'], queryFn: () => api.loginOptions() })
  const [screen, select] = useState<Mode>()
  const [usePassword, revealPassword] = useState(false)
  const [mailToken, setToken] = useState(confirmation)
  useEffect(() => {
    function receive() {
      const token = confirmation()
      if (token) {
        history.replaceState(null, '', location.pathname + location.search)
        setToken(token)
        select('confirm')
      }
    }
    receive()
    window.addEventListener('hashchange', receive)
    return () => window.removeEventListener('hashchange', receive)
  }, [])
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [bootstrap, setBootstrap] = useState('')
  const [code, setCode] = useState('')
  const data = options.data
  const mode =
    screen ??
    (mailToken
      ? 'confirm'
      : location.pathname === '/reset-password' && data?.recovery
        ? 'reset'
        : location.pathname === '/setup' && data?.setup && (data.password || data.passkeys || data.magic)
          ? 'setup'
          : data?.setup &&
              !data.legacy &&
              !data.providers.length &&
              (data.passkeys || data.magic) &&
              !invitation
            ? 'setup'
            : invitation &&
                data &&
                (data.password || data.passkeys || data.magic) &&
                data.registration !== 'disabled'
              ? 'signup'
              : data?.legacy && location.pathname !== '/sign-in'
                ? 'legacy'
                : 'login')
  function go(next: Mode) {
    select(next)
    fail('')
    setPassword('')
    setCode('')
  }
  const title = {
    email: 'Email me a sign-in link',
    sent: 'Check your email',
    confirm: 'Confirm sign-in',
    recover: 'Use an account recovery code',
    legacy: 'Sign in',
    login: 'Sign in',
    signup: 'Create account',
    setup: 'Set up owner account',
    forgot: 'Send reset link',
    reset: 'Reset password',
    totp: 'Verify code',
    backup: 'Use recovery code',
  }[mode]
  function done(result?: unknown) {
    // Use the provider's verified continuation for every login method.
    if (
      params.has('sig') &&
      result &&
      typeof result === 'object' &&
      'url' in result &&
      typeof result.url === 'string'
    ) {
      location.assign(result.url)
      return
    }
    if (invitation) location.assign('/?invite=' + encodeURIComponent(invitation))
    else openStudio()
  }
  const registering = mode === 'setup' || mode === 'signup'
  const showPassword =
    mode !== 'login' || usePassword || !(data?.passkeys || data?.magic || data?.providers.length)
  const enrollKey = registering && (mode === 'setup' || !!invitation) && data?.passkeys
  const enrollMail = registering && (mode === 'setup' || !!invitation) && data?.magic
  async function submit(method?: string) {
    wait(true)
    fail('')
    try {
      if (mode === 'confirm' && mailToken)
        return done(await passwordless({ action: 'confirm', token: mailToken }))
      else if (mode === 'recover') return done(await passwordless({ action: 'recover', code }))
      else if (mode === 'email' || method === 'email') {
        await passwordless({
          action: 'email',
          email,
          ...(invitation ? { invite: invitation } : {}),
          ...(mode === 'setup' ? { owner: { name, bootstrap } } : {}),
        })
        go('sent')
        return
      } else if (method === 'enroll') {
        const enrollment = await passwordless({
          action: 'enroll',
          name,
          email,
          bootstrap,
          ...(invitation ? { invite: invitation } : {}),
        })
        if (!('ticket' in enrollment) || !enrollment.ticket) throw Error('Could not start registration')
        await unwrap(auth.passkey.addPasskey({ context: enrollment.ticket, createSession: true }))
      } else if (mode === 'legacy') await api.login(password)
      else if (mode === 'forgot') {
        await unwrap(
          auth.requestPasswordReset({ email, redirectTo: location.origin + '/reset-password' }),
        )
        toast.success('Check your email for a reset link.')
        go('login')
        return
      } else if (mode === 'reset') {
        await unwrap(auth.resetPassword({ token: params.get('token') ?? '', newPassword: password }))
        location.assign('/sign-in')
        return
      } else if (mode === 'signup')
        await unwrap(
          auth.signUp.email({
            name,
            email,
            password,
            fetchOptions: { headers: { 'X-Invitation': invitation ?? '' } },
          }),
        )
      else if (mode === 'totp') return done(await unwrap(auth.twoFactor.verifyTotp({ code })))
      else if (mode === 'backup') return done(await unwrap(auth.twoFactor.verifyBackupCode({ code })))
      else {
        if (mode === 'setup') await api.setup({ email, name, bootstrap, password })
        const user = await unwrap(auth.signIn.email({ email, password }))
        if ('twoFactorRedirect' in user && user.twoFactorRedirect) {
          go('totp')
          return
        }
        return done(user)
      }
      done()
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      wait(false)
    }
  }
  return (
    <AccountScreen
      title={mode === 'legacy' ? 'Welcome back' : title}
      onSubmit={(e) => {
        e.preventDefault()
        const button = (e.nativeEvent as SubmitEvent).submitter
        void submit(button?.getAttribute('value') ?? '')
      }}
    >
      {!data ? (
        <p>{options.error?.message ?? 'Loading login methods…'}</p>
      ) : (
        <>
          {mode === 'setup' && (
            <p>
              Make this account the owner of the existing workspace. Your pages and files stay in place.
            </p>
          )}
          {mode === 'login' && data.passkeys && (
            <Button type="button" onClick={() => run(unwrap(auth.signIn.passkey()).then(done))}>
              <Fingerprint />
              Sign in with a passkey
            </Button>
          )}
          {mode === 'login' && data.magic && (
            <Button variant="outline" type="button" onClick={() => go('email')}>
              Sign in by email
            </Button>
          )}
          {mode === 'login' &&
            data.providers.map((p) => (
              <Button
                key={p.id}
                variant="outline"
                type="button"
                onClick={() =>
                  run(
                    unwrap(
                      auth.signIn.social({
                        provider: p.id,
                        callbackURL: invitation ? location.href : '/',
                      }),
                    ),
                  )
                }
              >
                <ShieldCheck />
                Continue with {p.name}
              </Button>
            ))}
          {mode === 'sent' ? (
            <p>If this address is eligible, a link will arrive shortly. It expires in ten minutes.</p>
          ) : mode === 'confirm' ? (
            <p>Continue to Lifebase in this browser. This link works once.</p>
          ) : mode === 'totp' || mode === 'backup' || mode === 'recover' ? (
            <>
              <label>
                {mode === 'totp' ? 'Authenticator code' : 'Recovery code'}
                <Input
                  required
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              {mode !== 'recover' && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => go(mode === 'totp' ? 'backup' : 'totp')}
                >
                  {mode === 'totp' ? 'Use recovery code' : 'Use authenticator'}
                </Button>
              )}
            </>
          ) : (
            <>
              {(mode === 'setup' || mode === 'signup') && (
                <label>
                  Full name
                  <Input
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              {mode === 'setup' && data.bootstrap && (
                <label>
                  Owner setup code
                  <Input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={bootstrap}
                    onChange={(e) => setBootstrap(e.target.value)}
                  />
                </label>
              )}
              {mode === 'login' && data.password && !showPassword && (
                <Button variant="ghost" type="button" onClick={() => revealPassword(true)}>
                  Use a password
                </Button>
              )}
              {showPassword &&
                !['reset', 'legacy'].includes(mode) &&
                (data.password || mode !== 'login') && (
                  <label>
                    Email
                    <Input
                      required
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                )}
              {enrollKey && (
                <Button value="enroll" disabled={busy}>
                  <Fingerprint />
                  Create a passkey
                </Button>
              )}
              {enrollMail && (
                <Button value="email" variant="outline" disabled={busy}>
                  Email me a sign-in link
                </Button>
              )}
              {showPassword &&
                mode !== 'forgot' &&
                mode !== 'email' &&
                (data.password || mode === 'legacy') && (
                  <label>
                    {mode === 'legacy'
                      ? 'Workspace password'
                      : mode === 'login'
                        ? 'Password'
                        : 'Password · 12 characters minimum'}
                    <Input
                      required={!enrollKey && !enrollMail}
                      type="password"
                      autoComplete={
                        ['legacy', 'login'].includes(mode) ? 'current-password' : 'new-password'
                      }
                      minLength={['legacy', 'login'].includes(mode) ? 1 : 12}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                )}
            </>
          )}
          {error && (
            <p role="alert" className="formError">
              {error}
            </p>
          )}
          {showPassword && mode !== 'sent' && ((!registering && mode !== 'login') || data.password) && (
            <Button
              variant={mode === 'login' && data.passkeys ? 'outline' : 'default'}
              disabled={busy || (registering && password.length < 12)}
            >
              {busy ? 'Please wait…' : title}
            </Button>
          )}
          {mode === 'login' && (
            <>
              {data.passkeys && (
                <Button variant="ghost" type="button" onClick={() => go('recover')}>
                  Use an account recovery code
                </Button>
              )}
              {data.recovery && showPassword && (
                <Button type="button" variant="ghost" onClick={() => go('forgot')}>
                  Forgot password?
                </Button>
              )}
              {data.password &&
                (data.registration === 'open' || (invitation && data.registration === 'invite')) && (
                  <Button variant="ghost" type="button" onClick={() => go('signup')}>
                    Create account
                  </Button>
                )}
            </>
          )}
          {mode !== 'login' && (
            <Button type="button" variant="ghost" onClick={() => go('login')}>
              Sign in with an account
            </Button>
          )}
          {data.setup &&
            (data.password || data.passkeys || data.magic) &&
            mode !== 'setup' &&
            !invitation && (
              <Button variant="ghost" type="button" onClick={() => go('setup')}>
                Set up owner account
              </Button>
            )}
        </>
      )}
    </AccountScreen>
  )
}

export function WorkspaceUnavailable() {
  return (
    <AccountScreen title="No workspace available">
      <p>Ask the owner for a new invitation or sign in with another account.</p>
      <Button onClick={() => location.assign('/')}>Try again</Button>
      <Button
        variant="outline"
        onClick={() => run(unwrap(auth.signOut()).then(() => location.assign('/')))}
      >
        Sign out
      </Button>
    </AccountScreen>
  )
}

export function Join() {
  const session = useQuery({ queryKey: ['invitation-session'], queryFn: () => auth.getSession() })
  const preview = useQuery({
    queryKey: ['invitation', session.data?.data?.user.id],
    queryFn: () => api.invitation(invitation ?? ''),
    enabled: !!session.data?.data,
    retry: false,
  })
  const info = preview.data
  if (session.isPending) return <AccountScreen>Checking invitation…</AccountScreen>
  if (!session.data?.data) return <SignIn />
  return (
    <AccountScreen title={info ? `Join ${info.workspace}` : 'Workspace invitation'}>
      <p>Signed in as {session.data.data.user.email}</p>
      {info ? (
        <>
          <p>
            {info.inviter} invited you as {info.role === 'editor' || info.role === 'admin' ? 'an' : 'a'}{' '}
            {info.role}.{' '}
            {info.role === 'editor'
              ? 'You can create pages and edit pages shared with edit access.'
              : 'Page sharing controls what you can see.'}
          </p>
          {info.sharedOnly && (
            <p>
              <strong>Shared workspaces only.</strong> Joining makes private workspaces, their apps and
              devices unavailable until the installation owner restores access. Your data stays in place.
            </p>
          )}
          <Button
            onClick={() => run(api.joinWorkspace(invitation ?? '').then(() => location.assign('/')))}
          >
            Join workspace
          </Button>
        </>
      ) : (
        <p role="status">{preview.error?.message ?? 'Checking invitation…'}</p>
      )}
      <Button
        variant="outline"
        onClick={() => run(unwrap(auth.signOut()).then(() => location.reload()))}
      >
        Use another account
      </Button>
      <TextLink href="/">Cancel</TextLink>
    </AccountScreen>
  )
}
export function Consent() {
  const query = location.search.slice(1)
  const { data, error } = useQuery({ queryKey: ['consent', query], queryFn: () => api.consent(query) })
  if (error instanceof ApiError && error.status === 401) return <SignIn />
  return (
    <main className="login stack consentPanel">
      <h1>Connect to Lifebase</h1>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : data ? (
        <ConsentChoices request={data} query={query} />
      ) : (
        'Verifying application…'
      )}
    </main>
  )
}

export function AccountSecurity() {
  const can = useCapabilities()
  const me = useQuery({ queryKey: ['me'], queryFn: () => unwrap(auth.getSession()) })
  const sessions = useQuery({ queryKey: ['devices'], queryFn: () => unwrap(auth.listSessions()) })
  const keys = useQuery({
    queryKey: ['passkeys'],
    queryFn: () => unwrap(auth.passkey.listUserPasskeys()),
  })
  const providers = useQuery({ queryKey: ['login'], queryFn: () => api.loginOptions() })
  const accounts = useQuery({
    queryKey: ['linked-accounts'],
    queryFn: () => unwrap(auth.listAccounts()),
  })
  const linked = (id: string) => accounts.data?.some((a) => a.providerId === id)
  const [password, set] = useState('')
  const [code, enter] = useState('')
  const [qr, show] = useState('')
  const [backup, keep] = useState<string[]>([])
  const [codes, saveCodes] = useState<string[]>([])
  const active = me.data?.user.twoFactorEnabled
  async function toggle() {
    if (active) await unwrap(auth.twoFactor.disable({ password }))
    else if (!qr) {
      const result = await unwrap(auth.twoFactor.enable({ password }))
      if (result.method !== 'totp') throw Error('Authenticator unavailable')
      show(await (await import('qrcode')).toDataURL(result.totpURI))
      keep(result.backupCodes)
      return
    } else await unwrap(auth.twoFactor.verifyTotp({ code }))
    set('')
    enter('')
    show('')
    await me.refetch()
  }
  return (
    <div className="stack">
      <h3>{me.data?.user.email}</h3>
      <div className="row wrap">
        <Button
          variant="outline"
          onClick={() => run(unwrap(auth.signOut()).then(() => location.assign('/')))}
        >
          <LogOut />
          Sign out
        </Button>
        {accounts.data &&
          providers.data?.providers.map((p) =>
            linked(p.id) ? (
              <small key={p.id}>{p.name} linked</small>
            ) : (
              <Button
                key={p.id}
                variant="outline"
                onClick={() =>
                  run(unwrap(auth.linkSocial({ provider: p.id, callbackURL: location.origin })))
                }
              >
                Link {p.name}
              </Button>
            ),
          )}
      </div>
      {can.studio && can.instanceOwner && <IdentityProviders />}
      {providers.data?.passkeys && (
        <>
          <h3>Passkeys</h3>
          {keys.data?.map((k) => (
            <div key={k.id} className="row between">
              {k.name || 'Passkey'}
              <Button
                variant="ghost"
                onClick={() =>
                  run(unwrap(auth.passkey.deletePasskey({ id: k.id })).then(() => keys.refetch()))
                }
              >
                Remove
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            onClick={() =>
              run(unwrap(auth.passkey.addPasskey({ name: 'Lifebase' })).then(() => keys.refetch()))
            }
          >
            <KeyRound />
            Add passkey
          </Button>
          {!active && !!keys.data?.length && (
            <>
              <h3>Account recovery</h3>
              {codes.length ? (
                <>
                  <p>
                    Save these codes offline. Each works once for up to two years. Using a code signs out
                    your other sessions.
                  </p>
                  <pre className="overflow-auto">{codes.join('\n')}</pre>
                  <Button variant="outline" onClick={() => saveCodes([])}>
                    I saved the codes
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline"
                  onClick={() =>
                    run(
                      confirmAction(
                        'Generate recovery codes?',
                        'This replaces any previous account recovery codes.',
                        'Generate',
                      ).then(async (yes) => {
                        if (yes) saveCodes(await generateRecoveryCodes())
                      }),
                    )
                  }
                >
                  Generate recovery codes
                </Button>
              )}
            </>
          )}
        </>
      )}
      {providers.data?.password && linked('credential') && (
        <>
          <h3>Two-factor authentication</h3>
          {backup.length > 0 && (
            <>
              <p>Save these one-time recovery codes securely.</p>
              <pre>{backup.join('\n')}</pre>
              <Button variant="outline" onClick={() => keep([])}>
                <Check />I saved the codes
              </Button>
            </>
          )}
          <Form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              run(toggle())
            }}
          >
            {qr ? (
              <>
                <img src={qr} alt="Scan with your authenticator" />
                <label>
                  Authenticator code
                  <Input value={code} required onChange={(e) => enter(e.target.value)} />
                </label>
              </>
            ) : (
              <label>
                Confirm password
                <Input
                  type="password"
                  required
                  value={password}
                  autoComplete="current-password"
                  onChange={(e) => set(e.target.value)}
                />
              </label>
            )}
            <Button variant="outline">
              {active ? 'Disable authenticator' : qr ? 'Verify code' : 'Set up authenticator'}
            </Button>
          </Form>
        </>
      )}
      <h3>Active sessions</h3>
      {sessions.data?.map((s) => (
        <div className="row" key={s.id}>
          <small className="growText">
            {me.data?.session.id === s.id ? 'This browser' : s.userAgent} ·{' '}
            {new Date(s.expiresAt).toLocaleDateString()}
          </small>
          {s.id !== me.data?.session.id && (
            <Button
              variant="ghost"
              onClick={() =>
                run(
                  confirmAction(
                    'Sign out this device?',
                    'It will need to sign in again.',
                    'Sign out',
                  ).then(async (ok) => {
                    if (ok) {
                      await unwrap(auth.revokeSession({ token: s.token }))
                      await sessions.refetch()
                    }
                  }),
                )
              }
            >
              Sign out
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
const presets: Record<string, { issuer: string; help?: string }> = {
  Authentik: { issuer: 'https://auth.example.com/application/o/lifebase/' },
  Keycloak: { issuer: 'https://auth.example.com/realms/main' },
  Authelia: { issuer: 'https://auth.example.com' },
  'Pocket ID': {
    issuer: 'https://id.example.com',
    help: 'In Pocket ID, create an OIDC client for Lifebase. Add the callback URL below, copy the client ID and secret, and enter your Pocket ID base URL as the issuer. Assign the groups that should have access to this client.',
  },
  Zitadel: { issuer: 'https://example.zitadel.cloud' },
  'Microsoft Entra': { issuer: 'https://login.microsoftonline.com/TENANT-ID/v2.0' },
  Google: { issuer: 'https://accounts.google.com' },
  'Cloudflare Access': {
    issuer: 'https://TEAM.cloudflareaccess.com/cdn-cgi/access/sso/oidc/CLIENT-ID',
    help: 'In Cloudflare, create a SaaS application that uses OIDC. Turn on PKCE and add the callback URL below. Then copy the issuer, client ID and secret here.',
  },
  Custom: { issuer: '' },
}
function IdentityProviders() {
  const { data: settings, error } = useAuthentication()
  const [preset, select] = useState('Custom')
  const [id, key] = useState('')
  const [issuer, set] = useState('')
  async function save(data: FormData) {
    const field = (k: string) => {
      const value = data.get(k)
      return typeof value === 'string' ? value.trim() : ''
    }
    const mapping: Record<string, 'admin' | 'viewer' | 'guest' | 'editor'> = {}
    for (const role of ['guest', 'viewer', 'editor', 'admin'] as const) {
      const group = field(role)
      if (group) mapping[group] = role
    }
    if (!settings) return
    if (settings.providers.some((p) => p.id === id))
      throw Error('Open the existing provider to edit it.')
    await updateAuthentication({
      action: 'save',
      id,
      revision: settings.revision,
      values: {
        issuer,
        name: field('name'),
        clientId: field('client'),
        clientSecret: field('secret'),
        domains: field('domains')
          .toLowerCase()
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        roleMapping: mapping,
      },
    })
    key('')
    set('')
    select('Custom')
  }
  if (!settings) return <small>{error?.message ?? 'Loading sign-in settings…'}</small>
  return (
    <>
      <LoginPolicy key={settings.revision} settings={settings} />
      <Disclosure>
        <DisclosureTitle>Single sign-on · OpenID Connect</DisclosureTitle>
        <div className="stack collaboration">
          {settings.providers.map((p) => (
            <ProviderEditor key={settings.revision + p.id} provider={p} revision={settings.revision} />
          ))}
          {settings.allowedProviders && (
            <small>Allowed provider IDs: {settings.allowedProviders.join(', ') || 'None'}</small>
          )}
          {(!settings.allowedProviders ||
            settings.allowedProviders.some((id) => !settings.providers.some((p) => p.id === id))) && (
            <Form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                const form = e.currentTarget
                run(save(new FormData(form)).then(() => form.reset()))
              }}
            >
              <Select
                aria-label="Provider preset"
                value={preset}
                onValueChange={(name) => {
                  select(name)
                  set(presets[name]?.issuer ?? '')
                  key(name === 'Custom' ? '' : name.toLowerCase().replaceAll(' ', '_'))
                }}
              >
                {Object.keys(presets).map((name) => (
                  <Option key={name} value={name}>
                    {name}
                  </Option>
                ))}
              </Select>
              {presets[preset]?.help && <p>{presets[preset].help}</p>}
              <label>
                Display name
                <Input
                  key={preset}
                  required
                  name="name"
                  defaultValue={preset === 'Custom' ? '' : preset}
                />
              </label>
              <label>
                Provider ID
                <Input required value={id} onChange={(e) => key(e.target.value)} placeholder="company" />
              </label>
              <small>
                Callback URL: {location.origin}/api/auth/callback/{id || 'company'}
              </small>
              <label>
                Issuer URL
                <Input value={issuer} onChange={(e) => set(e.target.value)} required type="url" />
              </label>
              <label>
                Client ID
                <Input required name="client" />
              </label>
              <label>
                Client secret
                <Input required autoComplete="new-password" type="password" name="secret" />
              </label>
              <label>
                Allowed email domains
                <Input name="domains" placeholder="example.org, example.net" />
              </label>
              <Disclosure>
                <DisclosureTitle>Map identity groups to workspace roles</DisclosureTitle>
                <p>
                  Members of a mapped group can join this workspace at sign-in. The highest matching role
                  applies.
                </p>
                {['admin', 'editor', 'viewer', 'guest'].map((r) => (
                  <label key={r}>
                    Group for {r}
                    <Input name={r} />
                  </label>
                ))}
              </Disclosure>
              <Button>Save provider</Button>
            </Form>
          )}
        </div>
      </Disclosure>
    </>
  )
}
