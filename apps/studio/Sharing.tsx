import { useState } from 'react'
import { repeatReminder } from '../../packages/contracts/access'
import { recordAccess, narrowConsent, hasConsent } from '../../packages/contracts/consent'
import type { Policy } from '../../packages/contracts/permissions'
import { day } from '../../packages/contracts'
import { useCapabilities } from './Capabilities'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Users,
  PanelsTopLeft,
  Ellipsis,
  FolderClosed,
  Link2,
  Plus,
  Trash2,
  Copy,
  UserPlus,
  LockKeyhole,
  ChevronDown,
  Settings2,
} from 'lucide-react'
import {
  Button,
  Checkbox,
  Dialog,
  Form,
  Input,
  Textarea,
  Select,
  Option,
  Menu,
  Item,
  IconButton,
  Disclosure,
  DisclosureTitle,
  SearchPicker,
  DatePicker,
  confirmAction,
  TextLink,
} from '../../packages/ui'
import { api, client, refresh, run, go, openRecord, show, useWorkspace } from './store'
import {
  type DirectoryCommand,
  type Directory,
  type ShareCommand,
  level,
  role,
} from '../../packages/contracts/access'

export function useDirectory() {
  return useQuery({
    queryKey: ['directory'],
    queryFn: () => api.directory(),
    enabled: api.account,
    staleTime: 10000,
    refetchInterval: 10000,
  })
}
const roles = role.options.filter((x) => x !== 'owner')
const labels = ['None', 'Can view', 'Can comment', 'Can edit', 'Can manage', 'Owner']
async function sync() {
  await Promise.all([
    client.invalidateQueries({ queryKey: ['directory'] }),
    client.invalidateQueries({ queryKey: ['access'] }),
    refresh(),
  ])
}
export async function command(input: DirectoryCommand) {
  const result = await api.collaborate(input)
  if (['create', 'switch'].includes(input.action)) {
    location.assign('/')
    return
  }
  await sync()
  return result.url
}
function CopyLink({ url }: { url: string }) {
  return (
    <div className="row">
      <Input readOnly aria-label="Link" value={url} onFocus={(e) => e.target.select()} />
      <IconButton
        title="Copy link"
        onClick={() => run(navigator.clipboard.writeText(url).then(() => toast.success('Copied')))}
      >
        <Copy />
      </IconButton>
    </div>
  )
}
export function WorkspaceSwitcher({ compact = false }: { compact?: boolean }) {
  const { data } = useDirectory()
  const can = useCapabilities()
  if (!data) return null
  const name = data.workspaces.find((x) => x.id === data.tenant)?.name
  if (!can.studio && data.workspaces.length === 1)
    return compact ? null : (
      <div className="row workspaceSwitch">
        <PanelsTopLeft size={16} />
        <span className="growText">{name}</span>
      </div>
    )
  return (
    <Menu
      align="start"
      side={compact ? 'right' : 'bottom'}
      hint={compact ? `Switch workspace · ${name}` : undefined}
      trigger={
        <Button
          variant="ghost"
          className="row workspaceSwitch"
          aria-label={`Switch workspace · ${name}`}
        >
          <PanelsTopLeft />
          {!compact && (
            <>
              <span className="growText">{name}</span>
              <ChevronDown />
            </>
          )}
        </Button>
      }
    >
      {data.workspaces.map((w) => (
        <Item
          key={w.id}
          current={w.id === data.tenant}
          onClick={() => run(command({ action: 'switch', tenant: w.id }))}
        >
          {w.name} · {w.role}
        </Item>
      ))}
      {can.studio && (
        <Item onClick={() => show('settings', 'Members')}>
          <Settings2 />
          Manage workspaces
        </Item>
      )}
    </Menu>
  )
}
function NameForm({ label, submit }: { label: string; submit: (name: string) => Promise<unknown> }) {
  const [value, set] = useState('')
  return (
    <Form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        run(submit(value).then(() => set('')))
      }}
    >
      <Input
        placeholder={label}
        aria-label={label}
        value={value}
        required
        onChange={(e) => set(e.target.value)}
      />
      <Button variant="outline">
        <Plus />
        {label}
      </Button>
    </Form>
  )
}
function MemberRole({
  value,
  onChange,
}: {
  value: string
  onChange: (v: (typeof roles)[number]) => void
}) {
  const can = useCapabilities()
  return (
    <Select
      aria-label="Workspace role"
      value={value}
      onValueChange={(v) => onChange(role.exclude(['owner']).parse(v))}
    >
      {roles
        .filter((r) => can.owner || r !== 'admin')
        .map((r) => (
          <Option key={r} value={r}>
            {r}
          </Option>
        ))}
    </Select>
  )
}
function DirectoryRow({
  item,
  d,
  group = false,
}: {
  item: { id: string; name: string; users?: string[] }
  d: Directory
  group?: boolean
}) {
  const [open, set] = useState(false)
  return (
    <div className="stack">
      <div className="row">
        <strong className="growText">{item.name}</strong>
        <Button size="sm" variant="outline" onClick={() => set(!open)}>
          {group ? `Members (${item.users?.length})` : 'Access'}
        </Button>
        <IconButton
          title={'Remove ' + item.name}
          onClick={() =>
            run(
              confirmAction(
                'Remove ' + item.name + '?',
                'This removes its grants and placements. The pages remain.',
                'Remove',
              ).then((yes) => (yes ? command({ action: 'remove', id: item.id }) : undefined)),
            )
          }
        >
          <Trash2 />
        </IconButton>
      </div>
      {open &&
        (group ? (
          <div className="row wrap">
            {d.members.map((m) => (
              <label key={m.id} className="row">
                <Checkbox
                  checked={item.users?.includes(m.id) ?? false}
                  onChange={(e) =>
                    run(command({ action: 'group', id: item.id, user: m.id, add: e.target.checked }))
                  }
                />
                {m.name}
              </label>
            ))}
          </div>
        ) : (
          <AccessPanel id={item.id} d={d} space />
        ))}
    </div>
  )
}
function PersonalAccess({
  member,
  directory,
}: {
  member: Directory['members'][number]
  directory: Directory
}) {
  const [open, show] = useState(false)
  const [saving, save] = useState(false)
  const current = directory.workspaces.find((w) => w.id === directory.tenant)
  const [name, rename] = useState(current?.name === 'Personal' ? 'Household' : (current?.name ?? ''))
  if (member.personalEnabled === undefined) return null
  const enabled = !member.personalEnabled
  const self = member.id === directory.id
  const title = enabled ? 'Allow personal workspaces?' : 'Use shared workspaces only?'
  return (
    <>
      <label className="row">
        <Checkbox
          aria-label={`Personal workspace for ${member.name}`}
          checked={member.personalEnabled}
          onChange={() => show(true)}
        />
        Personal workspace
      </label>
      {open && (
        <Dialog title={title} close={() => show(false)}>
          <Form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              save(true)
              run(
                command({
                  action: 'personal',
                  user: member.id,
                  enabled,
                  ...(!enabled && self ? { sharedName: name.trim() } : {}),
                })
                  .then(() => show(false))
                  .finally(() => save(false)),
              )
            }}
          >
            <p>
              {enabled
                ? `Restore private workspaces for ${member.name}, or create an empty one if needed.`
                : `${self ? 'You' : member.name} will keep access to shared workspaces. Private workspaces and their connected apps and devices will be unavailable until you restore access. No records will be deleted.`}
            </p>
            {!enabled && self && (
              <>
                <label>
                  Shared workspace name
                  <Input value={name} onChange={(e) => rename(e.target.value)} required />
                </label>
                <small>
                  This names the original workspace for everyone. Your instance settings stay here.
                  Private pages stay private.
                </small>
              </>
            )}
            <div className="row wrap end">
              <Button type="button" variant="outline" onClick={() => show(false)}>
                Cancel
              </Button>
              <Button disabled={saving || (!enabled && self && !name.trim())}>
                {enabled ? 'Allow personal' : 'Use shared only'}
              </Button>
            </div>
          </Form>
        </Dialog>
      )}
    </>
  )
}

export function Members() {
  const { data: d, error } = useDirectory()
  const can = useCapabilities()
  const [email, set] = useState('')
  const [access, choose] = useState<(typeof roles)[number]>('editor')
  const [personal, allowPersonal] = useState(true)
  const [link, copy] = useState('')
  if (!api.account)
    return (
      <div className="stack">
        <h3>Invite collaborators</h3>
        <p>
          Create an owner account for this workspace to invite others. Your existing content stays
          private.
        </p>
        <TextLink href="/setup">Set up owner account</TextLink>
      </div>
    )
  if (!d) return <p>{error?.message ?? 'Loading workspace…'}</p>
  const duplicate = d.invites.some((i) => i.email.toLowerCase() === email.trim().toLowerCase())
  return (
    <div className="stack collaboration">
      <h3>Members</h3>
      {d.instanceOwner && (
        <small>Turn off Personal workspace for anyone who only needs shared workspaces.</small>
      )}
      {d.members.map((m) => (
        <div key={m.id} className="memberRow">
          <div className="row">
            <span className="avatar">{m.name[0]}</span>
            <div className="memberIdentity">
              <strong>{m.name}</strong>
              <br />
              <small>{m.email}</small>
            </div>
            {can.manageMember(m) ? (
              <>
                <div>
                  <MemberRole
                    value={m.role}
                    onChange={(role) => run(command({ action: 'member', user: m.id, role }))}
                  />
                </div>
                <IconButton
                  title={'Remove ' + m.name}
                  onClick={() =>
                    run(
                      confirmAction(
                        'Remove member?',
                        m.name + ' will lose access to this workspace.',
                        'Remove',
                      ).then((yes) =>
                        yes ? command({ action: 'member', user: m.id, role: null }) : undefined,
                      ),
                    )
                  }
                >
                  <Trash2 />
                </IconButton>
              </>
            ) : (
              <small>{m.role}</small>
            )}
          </div>
          <PersonalAccess member={m} directory={d} />
        </div>
      ))}
      {d.administrator && (
        <>
          {d.invitationsEnabled ? (
            <Form
              className="stack inviteForm"
              onSubmit={(e) => {
                e.preventDefault()
                run(
                  command({
                    action: 'invite',
                    email,
                    role: access,
                    sharedOnly: d.instanceOwner && !personal,
                  }).then((url) => {
                    copy(url ?? '')
                    set('')
                    allowPersonal(true)
                  }),
                )
              }}
            >
              <label>
                Invite by email
                <Input required type="email" value={email} onChange={(e) => set(e.target.value)} />
              </label>
              {d.instanceOwner && (
                <label className="row">
                  <Checkbox checked={personal} onChange={(e) => allowPersonal(e.target.checked)} />
                  Allow a personal workspace
                </label>
              )}
              {duplicate && (
                <small role="status">
                  Cancel the pending invitation below before sending a replacement.
                </small>
              )}
              {d.instanceOwner && !personal && (
                <small role="status">
                  Joining will also pause any existing personal workspaces, including their apps and
                  devices. Only you can restore access.
                </small>
              )}
              <div className="row wrap">
                <MemberRole value={access} onChange={choose} />
                <Button disabled={duplicate || (!can.owner && access === 'admin')}>
                  <UserPlus />
                  Create invitation
                </Button>
              </div>
            </Form>
          ) : (
            <small>Invitations are disabled for this installation.</small>
          )}
          {d.invitationsEnabled && link && (
            <>
              <small>Send this private link to the invited address. Valid for seven days.</small>
              <CopyLink url={link} />
            </>
          )}
          {d.invites.map((i) => (
            <div className="row" key={i.email + i.expires}>
              <small className="growText">
                {i.email} · {i.role}
                {i.sharedOnly ? ' · Shared only' : ''}
              </small>
              <Button
                variant="ghost"
                onClick={() => run(command({ action: 'cancel', email: i.email }).then(() => copy('')))}
              >
                Cancel invitation
              </Button>
            </div>
          ))}
          <h3>Groups</h3>
          {d.groups.map((item) => (
            <DirectoryRow key={item.id} item={item} d={d} group />
          ))}
          <NameForm
            label="New group"
            submit={(name) => command({ action: 'directory', kind: 'group', name })}
          />
          <h3>Spaces</h3>
          {d.spaces.map((item) => (
            <DirectoryRow key={item.id} item={item} d={d} />
          ))}
          <NameForm
            label="New space"
            submit={(name) => command({ action: 'directory', kind: 'space', name })}
          />
          <Disclosure>
            <DisclosureTitle>Access history</DisclosureTitle>
            {d.audit.map((x, i) => (
              <p key={i}>
                <small>
                  {new Date(x.created).toLocaleString()} ·{' '}
                  {d.members.find((m) => m.id === x.actor)?.name ?? 'Former member'} · {x.event}
                </small>
              </p>
            ))}
          </Disclosure>
        </>
      )}
      {d.personalEnabled !== false && (
        <Disclosure>
          <DisclosureTitle>Create a workspace</DisclosureTitle>
          <NameForm label="New workspace" submit={(name) => command({ action: 'create', name })} />
        </Disclosure>
      )}
    </div>
  )
}
function AccessReceipt({ binding, workspace }: { binding: string; workspace: Directory }) {
  const { objects } = useWorkspace()
  const { data, error, refetch } = useQuery({
    queryKey: ['connection', binding],
    queryFn: () => api.reviewApp(binding),
    retry: false,
    refetchInterval: 15000,
  })
  const [draft, set] = useState<Policy>()
  const [recordIds, choose] = useState<string[]>()
  const [editing, edit] = useState(false)
  if (!data || error) return <small>{error?.message ?? 'Checking access…'}</small>
  const policy = data.policy
  if (!policy) return <p>Reconnect to choose individual permissions.</p>
  const current = draft
    ? narrowConsent(
        draft,
        policy.objects.flatMap((r) => r.allow),
        policy.global,
        [policy],
      )
    : policy
  const label = (a: string) =>
    Object.hasOwn(recordAccess, a)
      ? recordAccess[a as keyof typeof recordAccess]
      : a.replaceAll('.', ' ')
  const activity: Record<string, string> = {
    'records.get': 'Read a record',
    'records.query': 'Listed records',
    'records.search': 'Searched records',
    'records.create': 'Created a record',
    'records.update': 'Updated a record',
    'records.archive': 'Moved a record to Trash',
    'objects.list': 'Listed collections',
    'modules.run': 'Started a module',
    mcp: 'App request',
  }
  const cancel = () => {
    edit(false)
    set(undefined)
    choose(undefined)
  }
  return (
    <div className="stack">
      {policy.objects
        .filter((r) => r.allow.length)
        .map((r) => {
          const d = objects.find((o) => o.slug === r.kind)
          const row = current.objects.find((x) => x.kind === r.kind)
          return (
            <div key={r.kind}>
              <strong>{d?.label ?? 'Unavailable collection'}</strong>
              {editing ? (
                <div className="row wrap" role="group" aria-label={d?.label ?? r.kind}>
                  {r.allow.map((a) => (
                    <label key={a} className="row">
                      <Checkbox
                        checked={!!row?.allow.includes(a)}
                        disabled={
                          ['search.read', 'records.update', 'records.archive'].includes(a) &&
                          !row?.allow.includes('records.read')
                        }
                        onChange={(e) => {
                          const allow = e.target.checked
                            ? [...(row?.allow ?? []), a]
                            : (row?.allow.filter((x) => x !== a) ?? [])
                          set({
                            ...current,
                            objects: current.objects.map((x) =>
                              x.kind === r.kind ? { ...x, allow } : x,
                            ),
                          })
                        }}
                      />
                      {label(a)}
                    </label>
                  ))}
                </div>
              ) : (
                <> · {r.allow.map(label).join(', ')}</>
              )}
              {(['readFields', 'writeFields'] as const).map(
                (k) =>
                  r[k] && (
                    <p key={k}>
                      <small>
                        {k === 'readFields' ? 'Readable' : 'Writable'} fields:{' '}
                        {r[k]
                          .map((f) => d?.fields.find((x) => x.key === f)?.label ?? f.replace('$', ''))
                          .join(', ') || 'None'}
                      </small>
                    </p>
                  ),
              )}
            </div>
          )
        })}
      {policy.global.map((a) =>
        editing ? (
          <label className="row" key={a}>
            <Checkbox
              checked={current.global.includes(a)}
              onChange={(e) =>
                set({
                  ...current,
                  global: e.target.checked
                    ? [...current.global, a]
                    : current.global.filter((x) => x !== a),
                })
              }
            />
            {label(a)}
          </label>
        ) : (
          <span key={a}>{label(a)}</span>
        ),
      )}
      <small>
        {data.limits.recordIds
          ? `Only selected records (${data.limits.recordIds.length})`
          : 'Current and future records within these limits'}
        {data.records.filter((x) => x !== 'accessible').map((x) => ` · ${x} records`)}
        {policy.spaces &&
          ` · Spaces: ${policy.spaces.map((id) => workspace.spaces.find((s) => s.id === id)?.name ?? 'Unavailable').join(', ') || 'None'}`}
        {data.limits.until && ` · Ends ${new Date(data.limits.until).toLocaleString()}`}
      </small>
      {data.limits.recordIds?.map((id) => {
        const title = data.selected?.find((r) => r.id === id)?.title ?? 'Unavailable record'
        const ids = recordIds ?? data.limits.recordIds ?? []
        return editing ? (
          <label className="row" key={id}>
            <Checkbox
              checked={ids.includes(id)}
              onChange={(e) => choose(e.target.checked ? [...ids, id] : ids.filter((x) => x !== id))}
            />
            {title}
          </label>
        ) : (
          <small key={id}>{title}</small>
        )
      })}
      {editing ? (
        <>
          <small>
            Uncheck access to remove it now. To add it back, reconnect. To stop all access, choose
            Revoke.
          </small>
          <div className="row wrap">
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
            <Button
              disabled={(!draft && !recordIds) || !hasConsent(current) || recordIds?.length === 0}
              onClick={() =>
                run(
                  command({ action: 'reduceConnection', binding, policy: current, recordIds }).then(
                    async () => {
                      cancel()
                      await refetch()
                      toast.success('Access reduced')
                    },
                  ),
                )
              }
            >
              Save reduced access
            </Button>
          </div>
        </>
      ) : (
        <Button variant="outline" onClick={() => edit(true)}>
          Reduce access
        </Button>
      )}
      <Disclosure>
        <DisclosureTitle>Recent activity</DisclosureTitle>
        {!data.activity.length && <small>No recent activity.</small>}
        {data.activity.map((a, i) => (
          <p key={i}>
            <small>
              {new Date(a.created).toLocaleString()} ·{' '}
              {activity[a.operation] ?? a.operation.replaceAll('.', ' ')} · {a.decision}
            </small>
          </p>
        ))}
      </Disclosure>
    </div>
  )
}
export function Connected() {
  const { data: d } = useDirectory()
  const [app, select] = useState<'ChatGPT' | 'Claude' | 'Other'>('ChatGPT')
  const [review, open] = useState('')
  const [reconnect, replace] = useState('')
  const checks = useQuery({
    queryKey: ['checkConnector', d?.mcp],
    enabled: false,
    queryFn: () => api.checkConnector(d?.mcp ?? ''),
  })
  if (!d) return <Members />
  const server = new URL(d.mcp)
  const local =
    server.protocol !== 'https:' ||
    /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\]$)|\.local$/.test(
      server.hostname,
    )
  return (
    <div className="stack collaboration">
      <h3 id="connect-app">{reconnect ? `Reconnect ${reconnect}` : 'Connect an app'}</h3>
      {reconnect && (
        <p>
          Start a new connection in your app. Review the workspace and permissions again before replacing
          access.
        </p>
      )}
      <div className="row wrap" role="group" aria-label="Choose an app">
        {(['ChatGPT', 'Claude', 'Other'] as const).map((name) => (
          <Button
            key={name}
            variant={app === name ? 'default' : 'outline'}
            aria-pressed={app === name}
            onClick={() => {
              select(name)
              replace('')
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      {local && app !== 'Other' && (
        <p>
          Ask your administrator for a public HTTPS address. {app} can’t connect to this local address.
        </p>
      )}
      {local && app !== 'Other' ? (
        <small>Once you have a public address, follow these steps:</small>
      ) : (
        <>
          <p>1. Copy your Lifebase address.</p>
          <CopyLink url={d.mcp} />
        </>
      )}
      <p>
        {(!local || app === 'Other') && '2. '}
        {app === 'Claude' ? (
          <>
            In Claude, go to <strong>Settings → Connectors → Add custom connector</strong>. Name it
            Lifebase, paste the address and choose Connect.
          </>
        ) : app === 'ChatGPT' ? (
          <>
            In ChatGPT on the web, open <strong>Settings → Apps</strong>. Enable Developer mode under
            Advanced settings if needed. Choose Create app, name it Lifebase, paste the address and
            select OAuth. Choose CIMD if asked.
          </>
        ) : (
          <>Add a remote MCP server in your app, paste the address and choose OAuth.</>
        )}
      </p>
      <p>
        {(!local || app === 'Other') && '3. '}Sign in to Lifebase as {d.email}. Check that the workspace
        is <strong>{d.workspaces.find((x) => x.id === d.tenant)?.name}</strong>. Choose what to share and
        select Allow access.
      </p>
      <small>
        If the option is missing, your app plan or organization may restrict custom connections. To add
        permissions, reconnect and choose again.
      </small>
      <Disclosure>
        <DisclosureTitle>Check connection setup</DisclosureTitle>
        <div className="stack">
          <small>
            {local ? 'A remote app needs a public HTTPS address.' : 'The address uses HTTPS.'} Check
            whether this browser can reach the app and sign-in instructions without signing in.
          </small>
          <Button variant="outline" disabled={checks.isFetching} onClick={() => void checks.refetch()}>
            {checks.isFetching ? 'Checking…' : 'Run checks'}
          </Button>
          {checks.data && (
            <div role="status">
              <p>
                App discovery: {checks.data.resource ? 'Passed' : 'Unavailable'} · Sign-in setup:{' '}
                {checks.data.authorization ? 'Passed' : 'Unavailable'}
              </p>
              <small>
                {checks.data.resource && checks.data.authorization
                  ? 'Your browser can read both. Your app also needs to reach this server from its own network.'
                  : 'Ask your administrator to check the server address and whether the proxy allows public access to the discovery pages.'}
              </small>
            </div>
          )}
        </div>
      </Disclosure>
      <TextLink
        href="https://www.lifebase.dev/docs/permissions/#what-am-i-sharing"
        target="_blank"
        rel="noreferrer"
      >
        What am I sharing?
      </TextLink>
      <h3>Connected apps</h3>
      {!d.connections.length && <small>No apps connected.</small>}
      {d.connections.map((x) => (
        <div key={x.binding} className="panel stack">
          <div className="row between">
            <strong>{x.name}</strong>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                run(
                  confirmAction(
                    'Disconnect ' + x.name + '?',
                    'This revokes the app’s access and refresh tokens.',
                    'Revoke',
                  ).then((ok) =>
                    ok
                      ? command({ action: 'disconnect', client: x.client, binding: x.binding })
                      : undefined,
                  ),
                )
              }
            >
              Revoke
            </Button>
          </div>
          <small>
            {x.workspace} · {x.status}
            {!x.granular &&
              ` · ${x.space ?? 'All accessible spaces'} · ${x.kinds.length ? x.kinds.join(', ') : 'All object types'}`}
            <br />
            {x.scopes.includes('offline_access') ? 'Can stay connected' : 'Temporary access'} · Connected{' '}
            {new Date(x.created).toLocaleDateString()} ·{' '}
            {x.used ? 'Last used ' + new Date(x.used).toLocaleString() : 'Not used yet'}
          </small>
          {x.tenant === d.tenant && ['Available', 'Paused'].includes(x.status) ? (
            <>
              <div className="row wrap">
                <Button
                  variant="outline"
                  aria-expanded={review === x.binding}
                  onClick={() => open(review === x.binding ? '' : x.binding)}
                >
                  Review access
                </Button>
                <Button
                  variant="outline"
                  onClick={() =>
                    run(
                      command({
                        action: 'pauseConnection',
                        binding: x.binding,
                        paused: x.status !== 'Paused',
                      }),
                    )
                  }
                >
                  {x.status === 'Paused' ? 'Resume' : 'Pause'}
                </Button>
              </div>
              {review === x.binding && <AccessReceipt workspace={d} binding={x.binding} />}
            </>
          ) : x.tenant !== d.tenant && ['Available', 'Paused'].includes(x.status) ? (
            <small>Switch to {x.workspace} to review or manage access.</small>
          ) : null}
          <Button
            variant="ghost"
            onClick={() => {
              replace(x.name)
              select(/claude/i.test(x.name) ? 'Claude' : /chatgpt/i.test(x.name) ? 'ChatGPT' : 'Other')
              document.getElementById('connect-app')?.scrollIntoView({ block: 'start' })
            }}
          >
            Reconnect
          </Button>
          <Disclosure>
            <DisclosureTitle>Connection details</DisclosureTitle>
            <small>
              {x.client}
              <br />
              {x.scopes.join(' · ')}
            </small>
          </Disclosure>
        </div>
      ))}
    </div>
  )
}
export function ShareButton({ id }: { id: string }) {
  const { data: d } = useDirectory()
  const [open, set] = useState(false)
  return (
    <>
      <IconButton title="Share and discuss" onClick={() => set(true)}>
        <Users />
      </IconButton>
      {open && (
        <Dialog guard title="Share and discuss" close={() => set(false)}>
          {d ? <AccessPanel id={id} d={d} /> : <Members />}
        </Dialog>
      )}
    </>
  )
}
function AccessPanel({ id, d, space = false }: { id: string; d: Directory; space?: boolean }) {
  const page = useWorkspace().records.find((x) => x.id === id)
  const can = useCapabilities()
  const kind = page?.kind ?? ''
  const [destination, map] = useState('')
  const { data, error } = useQuery({
    queryKey: ['access', id, kind],
    queryFn: () => api.access(id),
    refetchInterval: 15000,
  })
  const [targets, pick] = useState<string[]>([])
  const [permission, choose] = useState<(typeof level.options)[number]>('view')
  const external = targets.some((x) => x.startsWith('workspace:'))
  const mapped = external && permission === 'edit'
  const [children, include] = useState(false)
  const [until, expire] = useState('')
  const [link, copy] = useState('')
  const [comment, write] = useState('')
  const [assigned, assign] = useState('')
  const [mentions, mention] = useState<string[]>([])
  const items = [
    { id: 'everyone', title: 'Everyone in this workspace' },
    ...d.members.map((x) => ({ id: 'user:' + x.id, title: x.name })),
    ...d.groups.map((x) => ({ id: 'group:' + x.id, title: 'Group · ' + x.name })),
    ...(!space
      ? d.workspaces
          .filter((x) => x.id !== d.tenant && ['admin', 'owner'].includes(x.role))
          .map((x) => ({ id: 'workspace:' + x.id, title: 'Workspace · ' + x.name }))
      : []),
  ]
  const people = d.members.map((x) => ({ id: x.id, title: x.name }))
  const successors = d.members
    .filter((m) => m.id !== d.id && ['owner', 'admin', 'editor'].includes(m.role))
    .map((m) => ({ id: m.id, title: m.name }))
  function label(id: string) {
    return items.find((x) => x.id === id)?.title ?? 'Restricted member'
  }
  async function apply(input: ShareCommand) {
    const result = await api.share(id, input)
    if (result.url) copy(result.url)
    await sync()
  }
  const expiration = until ? new Date(until + 'T23:59:59').toISOString() : null
  if (!data || error) return <p>{error?.message ?? 'Loading access…'}</p>
  const permitted = (v: string) => !external || v === 'view' || (v === 'edit' && data.level === 5)
  const date = data.reminder ? new Date(data.reminder) : null
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <div className="stack collaboration">
      {!space && (
        <div className="row">
          <LockKeyhole />
          <strong>{labels[data.level]}</strong>
          <small>{data.paths.map((x) => label(x.via) + ' · ' + labels[x.level]).join(', ')}</small>
        </div>
      )}
      {data.level >= 4 && can.fullRead(kind) && (
        <>
          {(space || can.allow(kind, 'sharing.manage')) && (
            <>
              <SearchPicker
                label="Add people or groups"
                items={items}
                selected={targets}
                multiple
                onSelect={(x) => {
                  if (x.startsWith('workspace:') && !targets.includes(x)) choose('view')
                  pick(targets.includes(x) ? targets.filter((t) => t !== x) : [...targets, x])
                }}
                trigger={
                  <Button variant="outline">
                    <UserPlus />
                    Add people or groups
                  </Button>
                }
              />
              {!!targets.length && (
                <div className="row wrap">
                  {targets.map((x) => (
                    <Button
                      key={x}
                      size="sm"
                      variant="outline"
                      onClick={() => pick(targets.filter((y) => y !== x))}
                    >
                      {label(x)} ×
                    </Button>
                  ))}
                </div>
              )}
              <div className="row">
                <Select
                  aria-label="Permission"
                  value={permission}
                  onValueChange={(x) => choose(level.parse(x))}
                >
                  {level.options.map(
                    (v, i) =>
                      permitted(v) && (
                        <Option key={v} value={v}>
                          {labels[i + 1] ?? v}
                        </Option>
                      ),
                  )}
                </Select>
                <Button
                  disabled={!targets.length || !permitted(permission) || (mapped && !destination)}
                  onClick={() =>
                    run(
                      apply({
                        action: 'grant',
                        level: permission,
                        targets,
                        children: !d.policy && !external && children,
                        ...(mapped && page ? { mapping: { source: page.kind, destination } } : {}),
                        expires: expiration,
                      }).then(() => pick([])),
                    )
                  }
                >
                  Grant access
                </Button>
              </div>
              {mapped && (
                <label>
                  Map {page?.kind} to destination object ID
                  <Input
                    value={destination}
                    onChange={(e) => map(e.target.value)}
                    placeholder={page?.kind}
                  />
                  <small>
                    Destination editors can update the original title and Markdown. Properties and
                    permissions stay with the source.
                  </small>
                </label>
              )}
              {!d.policy && !space && !external && (
                <label className="row">
                  <Checkbox checked={children} onChange={(e) => include(e.target.checked)} />
                  Include child pages
                </label>
              )}
              <label>
                Expires (optional)
                <DatePicker label="Access expiration" value={until} onValueChange={expire} />
              </label>
              {data.grants.map((g) => (
                <div key={g.id} className="row">
                  <div className="growText">
                    {label(g.target)}
                    <br />
                    <small>
                      {labels[g.level]}
                      {g.children ? ' · Includes children' : ''}
                      {g.expires ? ' · Until ' + new Date(g.expires).toLocaleDateString() : ''}
                    </small>
                  </div>
                  <Button variant="ghost" onClick={() => run(apply({ action: 'revoke', id: g.id }))}>
                    Revoke
                  </Button>
                </div>
              ))}
            </>
          )}
          {!space && (
            <>
              {(can.allow(kind, 'records.move') || can.allow(kind, 'sharing.transfer')) && (
                <Disclosure>
                  <DisclosureTitle>
                    <FolderClosed />
                    Spaces and inheritance
                  </DisclosureTitle>
                  <div className="stack">
                    {can.allow(kind, 'records.move') && (
                      <>
                        <Select
                          aria-label="Primary space"
                          value={data.space ?? ''}
                          onValueChange={(x) =>
                            run(apply({ action: 'move', space: x || null, inherit: data.inherit }))
                          }
                        >
                          {!d.policy?.spaces && <Option value="">No primary space</Option>}
                          {d.spaces.map((s) => (
                            <Option key={s.id} value={s.id}>
                              {s.name}
                            </Option>
                          ))}
                        </Select>
                        <label className="row">
                          <Checkbox
                            checked={data.inherit}
                            onChange={(e) =>
                              run(
                                apply({ action: 'move', space: data.space, inherit: e.target.checked }),
                              )
                            }
                          />
                          Inherit parent and space access
                        </label>
                        <small>Additional placements do not grant access.</small>
                        {d.spaces
                          .filter((x) => x.id !== data.space)
                          .map((x) => (
                            <label className="row" key={x.id}>
                              <Checkbox
                                checked={d.placements.some((y) => y.space === x.id && y.record === id)}
                                onChange={(e) =>
                                  run(apply({ action: 'placement', space: x.id, add: e.target.checked }))
                                }
                              />
                              {x.name}
                            </label>
                          ))}
                      </>
                    )}
                    {can.allow(kind, 'sharing.transfer') &&
                      data.level === 5 &&
                      successors.length > 0 && (
                        <SearchPicker
                          label="Transfer ownership"
                          selected={[]}
                          items={successors}
                          onSelect={(user) =>
                            run(
                              confirmAction(
                                'Transfer ownership?',
                                'You may lose access to this page.',
                                'Transfer',
                              ).then((yes) => (yes ? apply({ action: 'transfer', user }) : undefined)),
                            )
                          }
                        />
                      )}
                  </div>
                </Disclosure>
              )}
              {can.allow(kind, 'sharing.links') && (
                <Disclosure>
                  <DisclosureTitle>
                    <Link2 />
                    Guest links
                  </DisclosureTitle>
                  <div className="stack">
                    <small>
                      Anyone with the link can read the title and page text until it expires.
                    </small>
                    <Button
                      variant="outline"
                      onClick={() =>
                        run(
                          apply({
                            action: 'link',
                            expires: expiration ?? new Date(Date.now() + 604800000).toISOString(),
                          }),
                        )
                      }
                    >
                      Create {expiration ? 'expiring' : '7-day'} link
                    </Button>
                    {link && <CopyLink url={link} />}
                    {data.links.map((l) => (
                      <div className="row between" key={l.id}>
                        Until {new Date(l.expires).toLocaleString()}
                        <Button
                          variant="ghost"
                          onClick={() => run(apply({ action: 'unlink', id: l.id }).then(() => copy('')))}
                        >
                          Revoke
                        </Button>
                      </div>
                    ))}
                  </div>
                </Disclosure>
              )}
              <CopyLink url={location.origin + '/#/page/' + id} />
            </>
          )}
        </>
      )}
      {!space && (
        <>
          <h3>Personal reminder</h3>
          <div className="row wrap">
            <DatePicker
              label="Remind me"
              time
              value={date ? `${day(date)}T${date.toTimeString().slice(0, 5)}` : ''}
              onValueChange={(date) =>
                run(
                  apply({
                    action: 'remind',
                    at: date ? new Date(date).toISOString() : null,
                    zone,
                    ...(data.repeat ? { repeat: data.repeat } : {}),
                  }),
                )
              }
            />
            {date && (
              <Select
                aria-label="Repeat reminder"
                value={data.repeat ?? 'Once'}
                onValueChange={(v) =>
                  run(
                    apply({
                      action: 'remind',
                      at: date.toISOString(),
                      zone,
                      ...(v === 'Once' ? {} : { repeat: repeatReminder.parse(v) }),
                    }),
                  )
                }
              >
                {['Once', ...repeatReminder.options].map((v) => (
                  <Option key={v}>{v}</Option>
                ))}
              </Select>
            )}
          </div>
          <h3>Discussion</h3>
          {data.comments.map((c) => (
            <div key={c.id}>
              <strong>{label('user:' + c.author)}</strong>{' '}
              <small>
                {new Date(c.created).toLocaleString()}
                {c.assigned ? ' · Assigned to ' + label('user:' + c.assigned) : ''}
              </small>
              <p>{c.body}</p>
            </div>
          ))}
          {data.level >= 2 && can.allow(kind, 'comments.create') && (
            <Form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                run(
                  apply({ action: 'comment', body: comment, mentions, assigned: assigned || null }).then(
                    () => {
                      write('')
                      mention([])
                      assign('')
                    },
                  ),
                )
              }}
            >
              <Textarea
                placeholder="Add a comment…"
                aria-label="Comment"
                value={comment}
                required
                onChange={(e) => write(e.target.value)}
              />
              <div className="row">
                <SearchPicker
                  label="Mention"
                  items={people}
                  selected={mentions}
                  multiple
                  onSelect={(id) =>
                    mention(mentions.includes(id) ? mentions.filter((x) => x !== id) : [...mentions, id])
                  }
                />
                <SearchPicker
                  label="Assign"
                  clearLabel="Assign"
                  items={people}
                  selected={[assigned]}
                  onSelect={assign}
                />
                <Button>Post</Button>
              </div>
              {mentions.length > 0 && (
                <small>{mentions.map((x) => '@' + label('user:' + x)).join(', ')}</small>
              )}
            </Form>
          )}
        </>
      )}
    </div>
  )
}
export function CollectionRequests() {
  const { data } = useDirectory()
  const can = useCapabilities()
  const { objects } = useWorkspace()
  if (!data?.requests.length) return null
  const choices = objects.filter((d) => d.enabled).map((d) => ({ id: d.slug, title: d.label }))
  return (
    <section className="panel stack">
      <h2>Collection requests</h2>
      {data.requests.map((r) => {
        const found = choices.find((d) => d.id === r.collection)
        return (
          <div className="stack" key={r.id}>
            <p>
              {data.members.find((m) => m.id === r.author)?.name ?? 'Member'} · {r.description}
            </p>
            {r.collection ? (
              <div className="row wrap">
                {found ? (
                  <Button variant="outline" onClick={() => go('object/' + found.id)}>
                    {found.title} is available
                  </Button>
                ) : (
                  <small>Ask your administrator about access.</small>
                )}
                <Button
                  variant="ghost"
                  onClick={() => run(command({ action: 'acknowledge', id: r.id }))}
                >
                  Dismiss
                </Button>
              </div>
            ) : can.studio && data.administrator ? (
              <div className="row wrap">
                <Button variant="outline" onClick={() => show('schema')}>
                  Create collection
                </Button>
                <Button variant="outline" onClick={() => show('settings', 'Modules')}>
                  Browse modules
                </Button>
                <SearchPicker
                  label="Notify with collection"
                  items={choices}
                  selected={[]}
                  onSelect={(collection) => run(command({ action: 'fulfill', id: r.id, collection }))}
                />
              </div>
            ) : (
              <small>
                {data.administrator ? 'Open Studio mode to review.' : 'Waiting for an administrator'}
              </small>
            )}
          </div>
        )
      })}
    </section>
  )
}
export function Notifications() {
  const { data } = useDirectory()
  const w = useWorkspace()
  if (!data) return null
  return (
    <div className="stack">
      <CollectionRequests />
      {data.notices.map((n) => (
        <div className="row wrap" key={n.id}>
          <Button
            variant="outline"
            onClick={() => {
              run(command({ action: 'seen', id: n.id }))
              openRecord(n.record)
            }}
          >
            {n.message}
            {` · ${w.records.find((r) => r.id === n.record)?.title ?? 'Page'}`}
            {!n.seen && ' · New'}
          </Button>
          {n.message === 'Reminder' && !n.seen && (
            <>
              <Button
                variant="outline"
                onClick={() =>
                  run(api.share(n.record, { action: 'snooze', notice: n.id, minutes: 60 }).then(sync))
                }
              >
                Snooze 1 hour
              </Button>
              <Button variant="ghost" onClick={() => run(command({ action: 'seen', id: n.id }))}>
                Dismiss
              </Button>
            </>
          )}
        </div>
      ))}
      {data.external.map((x) => (
        <Button variant="outline" key={x.id} onClick={() => go('external/' + x.id)}>
          <Ellipsis />
          {x.title} · {x.source}
        </Button>
      ))}
    </div>
  )
}
