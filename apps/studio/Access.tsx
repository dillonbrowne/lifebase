import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { z } from 'zod'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  Form,
  Input,
  Option,
  Select,
  Textarea,
  confirmAction,
  DatePicker,
} from '../../packages/ui'
import { PermissionMatrix, blankPolicy } from '../../packages/ui/PermissionMatrix'
import {
  action,
  policy,
  type CredentialOptions,
  type Policy,
} from '../../packages/contracts/permissions'
import { blueprint } from '../../packages/contracts/workflows'
import { api, client, run, refresh, useWorkspace } from './store'
import { useDirectory } from './Sharing'
import { useAuthentication, updateAuthentication } from './AuthenticationSettings'

export const useProfiles = () =>
  useQuery({ queryKey: ['permissions'], queryFn: () => api.permissions() })
async function reload() {
  await Promise.all(
    ['permissions', 'directory', 'agents', 'agentHistory', 'changes', 'audit'].map((key) =>
      client.invalidateQueries({ queryKey: [key] }),
    ),
  )
}
type Profiles = Awaited<ReturnType<typeof api.permissions>>['profiles']
function ProfilePicker({
  profiles,
  id,
  set,
  placeholder = 'New profile',
}: {
  profiles: Profiles
  id: string
  set: (id: string) => void
  placeholder?: string
}) {
  return (
    <Select aria-label="Permission profile" value={id} onValueChange={set}>
      <Option value="">{placeholder}</Option>
      {profiles.map((p) => (
        <Option key={p.id} value={p.id}>{`${p.name} · v${p.version}`}</Option>
      ))}
    </Select>
  )
}
type GrantProps = {
  value: CredentialOptions
  onChange: (x: CredentialOptions) => void
}
export function GrantEditor(props: GrantProps) {
  const directory = useDirectory()
  const workspace = useWorkspace()
  return <GrantChoices {...props} objects={workspace.objects} spaces={directory.data?.spaces ?? []} />
}
export function GrantChoices({
  value,
  onChange,
  scopes,
  actions,
  objects,
  spaces,
}: GrantProps &
  Pick<React.ComponentProps<typeof PermissionMatrix>, 'objects' | 'spaces'> & {
    scopes?: string[] | undefined
    actions?: readonly z.infer<typeof action>[] | undefined
  }) {
  const { data } = useProfiles()
  const current = value.policy ?? blankPolicy()
  const selected = data?.profiles.find((p) => p.id === value.profile)
  const change = (policy: Policy) =>
    onChange({
      ...value,
      policy,
      interfaces: policy.global.includes('mcp.code')
        ? [...new Set([...value.interfaces, 'code' as const])]
        : value.interfaces.filter((v) => v !== 'code'),
    })
  return (
    <div className="stack">
      {!!data?.profiles.length && (
        <ProfilePicker
          profiles={data.profiles}
          id={value.profile ?? ''}
          placeholder="Custom permissions"
          set={(profile) => {
            // For app consent a profile is only a ceiling, never a bulk grant.
            if (scopes) return onChange({ ...value, profile: profile || undefined })
            const policy = data.profiles.find((x) => x.id === profile)?.policy ?? blankPolicy()
            onChange({
              ...value,
              profile: profile || undefined,
              policy,
              interfaces: [
                ...value.interfaces.filter((x) => x !== 'code'),
                ...(policy.global.includes('mcp.code') ? ['code' as const] : []),
              ],
            })
          }}
        />
      )}
      {selected && <small>The profile is the upper limit. You can narrow it below.</small>}
      <PermissionMatrix
        objects={objects}
        spaces={spaces}
        value={current}
        onChange={change}
        scopes={scopes}
        actions={actions}
      />
      {!scopes && (
        <Disclosure>
          <DisclosureTitle>Interfaces and limits</DisclosureTitle>
          <div className="stack">
            {(['rest', 'mcp'] as const).map((k) => (
              <label className="row" key={k}>
                <Checkbox
                  checked={value.interfaces.includes(k)}
                  onChange={() =>
                    onChange({
                      ...value,
                      interfaces: value.interfaces.includes(k)
                        ? value.interfaces.filter((x) => x !== k)
                        : [...value.interfaces, k],
                    })
                  }
                />
                {k === 'rest' ? 'REST API' : 'Standard MCP'}
              </label>
            ))}
            <label>
              Requests per minute
              <Input
                type="number"
                min={1}
                max={6000}
                value={value.rate}
                onChange={(e) => onChange({ ...value, rate: Number(e.target.value) })}
              />
            </label>
            <label>
              Maximum bulk edits
              <Input
                type="number"
                min={1}
                max={100}
                value={value.bulk}
                onChange={(e) => onChange({ ...value, bulk: Number(e.target.value) })}
              />
            </label>
          </div>
        </Disclosure>
      )}
      {current.global.includes('mcp.code') && (
        <small>
          {data?.code
            ? 'Code Mode enabled for this connection.'
            : 'The server needs a configured Code Mode sandbox.'}
        </small>
      )}
    </div>
  )
}
export const emptyGrant = (oauth = false): CredentialOptions => ({
  policy: blankPolicy(),
  interfaces: oauth ? ['mcp'] : ['rest', 'mcp'],
  rate: 120,
  bulk: 50,
})
export function Permissions() {
  const { data, error } = useProfiles()
  const w = useWorkspace()
  const { data: d } = useDirectory()
  const { data: auth } = useAuthentication(!!d?.instanceOwner && d.account)
  const [providerId, selectProvider] = useState('')
  const available =
    auth?.providers.filter(
      (p) => p.allowed && !['file', 'environment'].includes(p.sources['groupMapping'] ?? ''),
    ) ?? []
  const selectedProvider = available.find((p) => p.id === providerId)
  const [id, select] = useState('')
  const [name, rename] = useState('')
  const [value, edit] = useState(blankPolicy)
  const [subject, pick] = useState('')
  const [clientID, identify] = useState('')
  const [secret, show] = useState('')
  const [tab, setTab] = useState('Profiles')
  const [json, text] = useState('')
  const selected = data?.profiles.find((p) => p.id === id)
  const history = useQuery({
    queryKey: ['versions', id, selected?.version],
    queryFn: () => api.versions(id),
    enabled: !!id,
  })
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => api.audit(), enabled: tab === 'Audit' })
  function choose(id: string) {
    const row = data?.profiles.find((x) => x.id === id)
    select(id)
    rename(row?.name ?? '')
    edit(row?.policy ?? blankPolicy())
  }
  if (!data) return <p>{error?.message ?? 'Loading permissions…'}</p>
  const picker = (
    <ProfilePicker
      profiles={data.profiles}
      id={id}
      set={choose}
      placeholder={tab === 'Profiles' ? 'New profile' : 'Choose a profile'}
    />
  )
  return (
    <div className="stack collaboration">
      <h3>Permissions</h3>
      <div className="row wrap">
        {['Profiles', 'Assignments', 'Clients', 'Inspector', 'Audit'].map((t) => (
          <Button key={t} size="sm" variant={tab === t ? 'default' : 'ghost'} onClick={() => setTab(t)}>
            {t}
          </Button>
        ))}
      </div>
      {tab === 'Profiles' && (
        <>
          <div className="row wrap">
            {picker}
            {selected && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  select('')
                  rename(name + ' copy')
                }}
              >
                Duplicate
              </Button>
            )}
          </div>
          <Input
            aria-label="Profile name"
            placeholder="Profile name"
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <PermissionMatrix objects={w.objects} spaces={d?.spaces ?? []} value={value} onChange={edit} />
          <Button
            disabled={!name.trim()}
            onClick={() =>
              run(
                api
                  .saveProfile({
                    name,
                    policy: value,
                    ...(selected ? { id, version: selected.version } : {}),
                  })
                  .then(async (saved) => {
                    await reload()
                    select(saved.id)
                    toast.success(`Saved ${name} · v${saved.version}`)
                  }),
              )
            }
          >
            Save profile
          </Button>
          {selected && (
            <Disclosure>
              <DisclosureTitle>Version history</DisclosureTitle>
              {history.data?.map((x) => (
                <div className="stack" key={x.version}>
                  <strong>
                    v{x.version} · {x.name}
                  </strong>
                  <small>{new Date(x.updated).toLocaleString()}</small>
                  <pre tabIndex={0} className="response">
                    {JSON.stringify(x.policy, null, 2)}
                  </pre>
                  <Button variant="outline" onClick={() => edit(x.policy)}>
                    Load version {x.version}
                  </Button>
                </div>
              ))}
            </Disclosure>
          )}
          <Disclosure>
            <DisclosureTitle>Import or export permissions</DisclosureTitle>
            <Textarea aria-label="Permission JSON" value={json} onChange={(e) => text(e.target.value)} />
            <div className="row">
              <Button variant="outline" onClick={() => text(JSON.stringify(value, null, 2))}>
                Export JSON
              </Button>
              <Button
                variant="outline"
                onClick={() => run(Promise.resolve().then(() => edit(policy.parse(JSON.parse(json)))))}
              >
                Load JSON
              </Button>
            </div>
          </Disclosure>
        </>
      )}
      {tab === 'Assignments' && (
        <>
          <p>
            Profiles replace default object access. Group grants combine, and explicit denials win.
            Removing the last grant leaves access closed until you restore the member’s role.
          </p>
          {data.assignments.map((a) => (
            <div key={a.target + a.subject} className="row wrap">
              <strong>
                {(a.target === 'group' ? d?.groups : d?.members)?.find((x) => x.id === a.subject)
                  ?.name ?? a.subject}
              </strong>
              <span className="grow">{data.profiles.find((x) => x.id === a.profile)?.name}</span>
              {a.expires && <small>Until {new Date(a.expires).toLocaleDateString()}</small>}
              <Button
                size="sm"
                variant="outline"
                onClick={() => run(api.assign({ ...a, profile: null }).then(reload))}
              >
                Remove
              </Button>
            </div>
          ))}
          <Form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const expires = z.string().parse(new FormData(e.currentTarget).get('expires') ?? '')
              run(
                api
                  .assign({
                    target: subject.startsWith('group:') ? 'group' : 'user',
                    subject: subject.slice(subject.indexOf(':') + 1),
                    profile: id,
                    expires: expires ? new Date(expires).toISOString() : null,
                  })
                  .then(reload),
              )
            }}
          >
            <Select aria-label="Member or group" value={subject} onValueChange={pick}>
              <Option value="">Choose member or group</Option>
              {d?.members
                .filter((m) => !['admin', 'owner'].includes(m.role))
                .map((m) => (
                  <Option key={m.id} value={'user:' + m.id}>
                    {m.name}
                  </Option>
                ))}
              {d?.groups.map((g) => (
                <Option key={g.id} value={'group:' + g.id}>
                  {'Group · ' + g.name}
                </Option>
              ))}
            </Select>
            {picker}
            <label>
              Optional expiry
              <DatePicker label="Assignment expiration" name="expires" />
            </label>
            <Button disabled={!subject || !id}>Assign profile</Button>
          </Form>
          {subject.startsWith('user:') && data.managed.includes(subject.slice(5)) && (
            <Button
              variant="outline"
              onClick={() =>
                run(
                  confirmAction(
                    'Restore default role?',
                    'Removes the direct profile. Active group profiles will still apply.',
                    'Restore',
                  ).then(async (yes) => {
                    if (yes) {
                      await api.assign({
                        target: 'user',
                        subject: subject.slice(5),
                        profile: null,
                        restoreRole: true,
                      })
                      await reload()
                    }
                  }),
                )
              }
            >
              Restore role access
            </Button>
          )}
          <Disclosure>
            <DisclosureTitle>Service account</DisclosureTitle>
            {data.services.map((s) => (
              <div className="row wrap" key={s.principal}>
                <span className="growText">
                  {d?.members.find((m) => m.id === s.principal)?.name ?? s.principal}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => run(api.serviceStatus({ ...s, suspended: !s.suspended }).then(reload))}
                >
                  {s.suspended ? 'Resume' : 'Suspend'}
                </Button>
              </div>
            ))}
            <Form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                run(
                  api
                    .service({
                      name: z.string().parse(new FormData(e.currentTarget).get('name')),
                      profile: id,
                    })
                    .then(async (r) => {
                      show(r.secret)
                      await reload()
                    }),
                )
              }}
            >
              <Input name="name" required placeholder="Integration name" />
              <Button disabled={!id}>Issue key for {selected?.name ?? 'selected profile'}</Button>
              {secret && (
                <label>
                  Copy this key now
                  <Input readOnly value={secret} />
                </label>
              )}
            </Form>
          </Disclosure>
          {d?.instanceOwner && (
            <Disclosure>
              <DisclosureTitle>OIDC groups</DisclosureTitle>
              <small>Applies at next sign-in to accounts managed by a mapped provider role.</small>
              {auth?.providers
                .flatMap((p) =>
                  Object.entries(p.groupMapping).map(([claim, team]) => ({
                    provider: p.id,
                    claim,
                    team,
                  })),
                )
                .map((m) => (
                  <div key={m.provider + m.claim} className="row wrap">
                    {m.provider} · {m.claim} → {d.groups.find((g) => g.id === m.team)?.name}
                    <Button
                      variant="outline"
                      disabled={!available.some((p) => p.id === m.provider)}
                      onClick={() => {
                        const groupMapping = {
                          ...available.find((p) => p.id === m.provider)?.groupMapping,
                        }
                        delete groupMapping[m.claim]
                        run(
                          updateAuthentication({
                            action: 'save',
                            id: m.provider,
                            revision: auth.revision,
                            values: { groupMapping },
                          }),
                        )
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              {auth && available.length > 0 && (
                <Form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const form = new FormData(e.currentTarget)
                    if (!selectedProvider) return
                    const claim = z.string().parse(form.get('claim'))
                    const team = z.string().parse(form.get('team'))
                    run(
                      updateAuthentication({
                        action: 'save',
                        id: selectedProvider.id,
                        revision: auth.revision,
                        values: { groupMapping: { ...selectedProvider.groupMapping, [claim]: team } },
                      }),
                    )
                  }}
                >
                  <Select aria-label="Provider ID" value={providerId} onValueChange={selectProvider}>
                    <Option value="">Choose a provider</Option>
                    {available.map((p) => (
                      <Option key={p.id} value={p.id}>
                        {p.name}
                      </Option>
                    ))}
                  </Select>
                  <Input name="claim" placeholder="Identity group" required />
                  <Select name="team" aria-label="Workspace group" required>
                    <Option value="">Choose a group</Option>
                    {d.groups.map((g) => (
                      <Option value={g.id} key={g.id}>
                        {g.name}
                      </Option>
                    ))}
                  </Select>
                  <Button disabled={!selectedProvider}>Map group</Button>
                </Form>
              )}
            </Disclosure>
          )}
        </>
      )}
      {tab === 'Clients' && (
        <>
          <p>Set a maximum for a client ID. Registration alone grants no access.</p>
          {data.clients.map((x) => (
            <div key={x.client} className="row wrap">
              <span className="growText">{x.client}</span>
              {x.blocked ? 'Blocked' : 'Limited'}
              <Button
                variant="outline"
                onClick={() => run(api.clientPolicy({ ...x, blocked: !x.blocked }).then(reload))}
              >
                {x.blocked ? 'Unblock' : 'Block'}
              </Button>
            </div>
          ))}
          <Input
            placeholder="OAuth client ID"
            aria-label="OAuth client ID"
            value={clientID}
            onChange={(e) => identify(e.target.value)}
          />
          {picker}
          <div className="row wrap">
            <Button
              disabled={!id || !clientID}
              onClick={() =>
                run(
                  api
                    .clientPolicy({ client: clientID, blocked: false, policy: selected?.policy ?? null })
                    .then(reload),
                )
              }
            >
              Apply profile ceiling
            </Button>
            <Button
              disabled={!clientID}
              variant="outline"
              onClick={() =>
                run(api.clientPolicy({ client: clientID, blocked: true, policy: null }).then(reload))
              }
            >
              Block client
            </Button>
          </div>
        </>
      )}
      {tab === 'Inspector' && <Inspector />}
      {tab === 'Audit' && (
        <>
          {audit.data?.map((e) => (
            <div key={e.id} className="activityLine stack">
              <strong>
                {e.operation} · {e.decision}
              </strong>
              <small>
                {new Date(e.created).toLocaleString()} · {e.actor}
                {e.credential && ` · ${e.credential}`}
              </small>
              {e.request && <small>Request {e.request}</small>}
            </div>
          ))}
        </>
      )}
    </div>
  )
}
function Inspector() {
  const w = useWorkspace()
  const { data: d } = useDirectory()
  const keys = useQuery({ queryKey: ['keys'], queryFn: () => api.keys() })
  const [kind, set] = useState(w.objects[0]?.slug ?? '')
  const [subject, pick] = useState(api.principal || 'local')
  const [operation, setOperation] = useState('records.read')
  const converting = operation === 'records.convert'
  const [report, show] = useState<Awaited<ReturnType<typeof api.inspect>>>()
  const request = useRef(0)
  function clearReport() {
    request.current++
    show(undefined)
  }
  return (
    <Form
      className="stack"
      onChange={clearReport}
      onSubmit={(e) => {
        e.preventDefault()
        clearReport()
        const current = request.current
        const form = new FormData(e.currentTarget)
        const field = z.string().parse(form.get('field') ?? ''),
          destination = z.string().parse(form.get('destination') ?? ''),
          record = z.string().parse(form.get('record') ?? ''),
          credential = z.string().parse(form.get('credential') ?? '')
        run(
          api
            .inspect({
              kind,
              subject,
              action: action.parse(operation),
              ...(destination ? { destination } : {}),
              ...(field ? { field } : {}),
              ...(record ? { record } : {}),
              ...(credential ? { credential } : {}),
            })
            .then((result) => {
              if (current === request.current) show(result)
            }),
        )
      }}
    >
      <Select aria-label="Inspect member" value={subject} onValueChange={pick}>
        {d ? (
          d.members.map((m) => (
            <Option key={m.id} value={m.id}>
              {m.name}
            </Option>
          ))
        ) : (
          <Option value="local">Workspace owner</Option>
        )}
      </Select>
      {subject === (api.principal || 'local') && (
        <Select name="credential" aria-label="Inspect credential">
          <Option value="">Member session</Option>
          {keys.data
            ?.filter((x) => x.permissions && !x.suspended)
            .map((x) => (
              <Option key={x.id} value={x.id}>
                {x.label}
              </Option>
            ))}
        </Select>
      )}
      <Select aria-label="Inspect object" value={kind} onValueChange={set}>
        {w.objects.map((x) => (
          <Option key={x.slug} value={x.slug}>
            {x.label}
          </Option>
        ))}
      </Select>
      <Select aria-label="Inspect operation" value={operation} onValueChange={setOperation}>
        {action.options.map((x) => (
          <Option key={x} value={x}>
            {x}
          </Option>
        ))}
      </Select>
      {converting && (
        <Select key={'destination:' + kind} name="destination" aria-label="Destination object" required>
          <Option value="">Choose destination object</Option>
          {w.objects
            .filter((x) => x.slug !== kind)
            .map((x) => (
              <Option key={x.slug} value={x.slug}>
                {x.label}
              </Option>
            ))}
        </Select>
      )}
      <Select key={kind} name="record" aria-label="Inspect record">
        <Option value="">Object only</Option>
        {w.records
          .filter((r) => r.kind === kind)
          .slice(0, 100)
          .map((r) => (
            <Option key={r.id} value={r.id}>
              {r.title}
            </Option>
          ))}
      </Select>
      {!converting && <Input name="field" placeholder="Optional property key" />}
      <Button>Check access</Button>
      {report && (
        <div className="stack" role="status">
          <strong>{report.allowed ? 'Allowed' : 'Denied'}</strong>
          {report.checks.map((x) => (
            <span key={x.label}>
              {x.passed ? 'Allowed' : 'Denied'} · {x.label}
            </span>
          ))}
        </div>
      )}
    </Form>
  )
}
export function Workflows() {
  const { data } = useProfiles()
  const agents = useQuery({ queryKey: ['agents'], queryFn: () => api.agents() })
  const changes = useQuery({
    queryKey: ['changes'],
    queryFn: () => api.changes(),
    enabled: !!data?.manage,
  })
  const [profile, set] = useState('')
  const [editing, editAgent] = useState('')
  const existing = agents.data?.find((a) => a.id === editing)
  const [selected, pick] = useState('')
  const history = useQuery({
    queryKey: ['agentHistory', selected],
    queryFn: () => api.agentHistory(selected),
    enabled: !!selected,
  })
  const [draft, edit] = useState('')
  return (
    <div className="stack collaboration">
      <h3>AI agents</h3>
      <p>
        Agents use the workspace chat provider. Give their profile AI ask, search and read access to the
        objects they need. Edits are proposals for review.
      </p>
      {agents.data?.map((a) => (
        <div key={a.id} className="row wrap">
          <strong>{a.name}</strong>
          <small className="grow">
            {a.schedule} · {a.model || 'Default model'}
          </small>
          <Button variant="outline" size="sm" onClick={() => pick(a.id)}>
            History
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              editAgent(a.id)
              set(a.profile)
            }}
          >
            Edit
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => run(api.saveAgent({ ...a, enabled: !a.enabled }).then(reload))}
          >
            {a.enabled ? 'Pause' : 'Enable'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              run(
                confirmAction('Delete agent?', a.name, 'Delete').then(async (yes) => {
                  if (yes) {
                    await api.deleteAgent(a.id)
                    await reload()
                  }
                }),
              )
            }
          >
            Delete
          </Button>
        </div>
      ))}
      {selected && (
        <div className="stack">
          <strong>Recent runs</strong>
          {!history.data?.length && <small>{history.error?.message ?? 'No runs yet'}</small>}
          {history.data?.map((x) => (
            <div className="stack" key={x.id}>
              <small>
                {new Date(x.created).toLocaleString()} · {x.outcome}
              </small>
              <p>
                {x.result?.text ??
                  (x.outcome === 'completed' ? 'Result unavailable under current access.' : '')}
              </p>
              {(['suggestions', 'changes', 'views', 'objects'] as const).map((section) =>
                x.result?.[section].map((item, index) => {
                  const marker = section + ':' + index
                  const done = x.applied.includes(marker)
                  return (
                    <Disclosure key={marker}>
                      <DisclosureTitle>
                        {done ? 'Applied' : 'Review'} · {section} {index + 1}
                      </DisclosureTitle>
                      <pre tabIndex={0} className="response">
                        {JSON.stringify(item, null, 2)}
                      </pre>
                      {!done && (
                        <Button
                          disabled={!agents.data?.find((a) => a.id === selected)?.enabled}
                          onClick={() =>
                            run(
                              api
                                .applyProposal(selected, { section, index, runId: x.id })
                                .then(reload)
                                .then(refresh),
                            )
                          }
                        >
                          Apply proposal
                        </Button>
                      )}
                    </Disclosure>
                  )
                }),
              )}
            </div>
          ))}
        </div>
      )}
      <Disclosure key={editing} open={!!existing}>
        <DisclosureTitle>{existing ? 'Edit agent' : 'New agent'}</DisclosureTitle>
        <Form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            run(
              api
                .saveAgent({
                  ...existing,
                  name: z.string().parse(f.get('name')),
                  profile,
                  instructions: z.string().parse(f.get('instructions')),
                  model: z.string().parse(f.get('model')),
                  schedule:
                    f.get('schedule') === 'daily'
                      ? 'daily'
                      : f.get('schedule') === 'weekly'
                        ? 'weekly'
                        : 'manual',
                })
                .then(reload)
                .then(() => {
                  if (existing) {
                    editAgent('')
                    set('')
                  }
                }),
            )
          }}
        >
          <Input name="name" required defaultValue={existing?.name} placeholder="Agent name" />
          <ProfilePicker
            profiles={data?.profiles ?? []}
            id={profile}
            set={set}
            placeholder="Choose a profile"
          />
          <Textarea
            name="instructions"
            required
            defaultValue={existing?.instructions}
            placeholder="Instructions"
          />
          <Input name="model" defaultValue={existing?.model} placeholder="Optional chat model ID" />
          <Select name="schedule" aria-label="Schedule" defaultValue={existing?.schedule ?? 'manual'}>
            <Option value="manual">On demand</Option>
            <Option value="daily">Daily</Option>
            <Option value="weekly">Weekly</Option>
          </Select>
          <Button disabled={!profile}>{existing ? 'Save agent' : 'Create agent'}</Button>
          {existing && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                editAgent('')
                set('')
              }}
            >
              Cancel
            </Button>
          )}
        </Form>
      </Disclosure>
      {data?.manage && (
        <>
          <h3>Change requests</h3>
          <Disclosure>
            <DisclosureTitle>Submit blueprint</DisclosureTitle>
            <Textarea
              value={draft}
              onChange={(e) => edit(e.target.value)}
              placeholder="Paste blueprint JSON"
            />
            <Button
              disabled={!draft}
              onClick={() =>
                run(
                  Promise.resolve()
                    .then(() => api.stage(blueprint.parse(JSON.parse(draft))))
                    .then(reload),
                )
              }
            >
              Submit for review
            </Button>
          </Disclosure>
          {changes.data?.map((x) => (
            <Disclosure key={x.id}>
              <DisclosureTitle>
                {x.blueprint.name} · {x.state}
              </DisclosureTitle>
              <div className="stack">
                <small>
                  {x.actor} · {x.blueprint.objects.length} objects · {x.blueprint.views.length} views ·{' '}
                  {x.blueprint.migrations.length} record migrations
                </small>
                {x.blueprint.objects.map((next) => {
                  const old = x.baseline[next.slug]
                  const removed =
                    old?.fields.filter((f) => !next.fields.some((n) => n.key === f.key)) ?? []
                  const added = next.fields.filter((f) => !old?.fields.some((n) => n.key === f.key))
                  const retyped = next.fields.filter((f) =>
                    old?.fields.some((n) => n.key === f.key && n.type !== f.type),
                  )
                  return (
                    <div className="stack" key={next.slug}>
                      <strong>
                        {old ? (next.enabled ? 'Update' : 'Disable') : 'Create'} {next.label}
                      </strong>
                      {!!added.length && <span>Add: {added.map((f) => f.label).join(', ')}</span>}
                      {!!removed.length && <span>Remove: {removed.map((f) => f.label).join(', ')}</span>}
                      {!!retyped.length && (
                        <span>
                          Change type: {retyped.map((f) => `${f.label} → ${f.type}`).join(', ')}
                        </span>
                      )}
                    </div>
                  )
                })}
                <strong>Before</strong>
                <pre tabIndex={0} className="response">
                  {JSON.stringify(x.baseline, null, 2)}
                </pre>
                <strong>Proposed blueprint</strong>
                <pre tabIndex={0} className="response">
                  {JSON.stringify(x.blueprint, null, 2)}
                </pre>
                {x.state === 'pending' && (
                  <div className="row">
                    <Button onClick={() => run(api.review(x.id, true).then(reload).then(refresh))}>
                      Approve
                    </Button>
                    <Button variant="outline" onClick={() => run(api.review(x.id, false).then(reload))}>
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            </Disclosure>
          ))}
        </>
      )}
    </div>
  )
}
