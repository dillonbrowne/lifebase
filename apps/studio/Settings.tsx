import {
  DatePicker,
  confirmAction,
  Form,
  Input,
  Select,
  Option,
  Textarea,
  Disclosure,
  DisclosureTitle,
  Checkbox,
  FilePicker,
  TextLink,
  Button,
  IconButton,
  useCompact,
} from '../../packages/ui'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import {
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Settings2,
  Palette,
  Boxes,
  Zap,
  DatabaseBackup,
  CodeXml,
  History,
  BrainCircuit,
  ShieldCheck,
  Undo2,
  Users,
  Plug,
  HardDrive,
  Smartphone,
  ExternalLink,
  Activity as Pulse,
  CircleHelp,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Rule } from '../../packages/contracts'
import { findFeature, selectFeature } from '../../packages/contracts/features'
import { Appearance } from './Appearance'
import { moduleSchema, planModule, dependencies, recipeOf } from '@lifebase/module-sdk'
import { ModuleLibrary } from './ModuleLibrary'
import { Backups } from './Backups'
import { Rollback } from './Rollback'
import { Help, SystemHealth } from './Feedback'
import { Sync } from './Sync'
import { OfflineSettings } from './Offline'
import { shortcutRecipes } from './shortcuts'
import {
  api,
  client,
  configure,
  Glyph,
  refresh,
  run,
  show,
  sortedObjects,
  useWorkspace,
  useStatus,
  useStudio,
} from './store'
import { Filter } from './records/Filter'
import { missingRelation, newFilter } from './records/view'
import { Portability } from './Portability'
import { AIProviders } from './AIProviders'
import { Members, Connected } from './Sharing'
import { AccountSecurity } from './Accounts'
import { useCapabilities } from './Capabilities'
import { ModePreference } from './ModeSwitch'
import { GrantEditor, emptyGrant, Permissions, Workflows } from './Access'

function General() {
  const w = useWorkspace()
  const [prefs, set] = useState(w.prefs)
  return (
    <Form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        run(
          api
            .configure({ prefs })
            .then(refresh)
            .then(() => {
              toast.success('Preferences saved')
            }),
        )
      }}
    >
      <ModePreference />
      <h3>Personal preferences</h3>
      <label>
        Name
        <Input value={prefs.name} onChange={(e) => set({ ...prefs, name: e.target.value })} />
      </label>
      <Disclosure>
        <DisclosureTitle>Keyboard shortcuts (⌘ or Ctrl + key)</DisclosureTitle>
        {(['search', 'capture', 'sidebar'] as const).map((key) => (
          <label key={key} className="row my-2">
            <span className="grow capitalize">{key}</span>
            <Input
              style={{ width: 60 }}
              maxLength={1}
              required
              onFocus={(e) => e.target.select()}
              value={prefs.shortcuts[key]}
              onChange={(e) =>
                set({ ...prefs, shortcuts: { ...prefs.shortcuts, [key]: e.target.value.toLowerCase() } })
              }
            />
          </label>
        ))}
      </Disclosure>
      <Button>Save preferences</Button>
    </Form>
  )
}
function Intelligence() {
  const status = useStatus()
  const w = useWorkspace()
  const [instructions, set] = useState(w.prefs.instructions)
  return (
    <div className="stack aiPanel">
      <AIProviders />
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run(
            api
              .configure({ prefs: { ...w.prefs, instructions } })
              .then(refresh)
              .then(() => toast.success('Instructions saved')),
          )
        }}
      >
        <label>
          AI instructions
          <Textarea
            rows={4}
            value={instructions}
            placeholder="How should the assistant respond?"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <div className="row wrap">
          <div className="grow">
            <h3>Search index</h3>
            <small>
              {status
                ? `${status.embeddingName} · ${status.pending ? `${status.pending} pending` : 'Ready'}${status.failed ? ` · ${status.failed} retrying` : ''}`
                : 'Checking indexing status…'}
            </small>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              run(
                confirmAction(
                  'Rebuild search index?',
                  'This reprocesses every page using your configured embedding provider.',
                  'Rebuild',
                ).then(async (yes) => {
                  if (yes) {
                    await api.reindex()
                    await client.invalidateQueries({ queryKey: ['status'] })
                    toast.success('Reindexing queued')
                  }
                }),
              )
            }
          >
            Rebuild index
          </Button>
        </div>
        <Button>Save instructions</Button>
      </Form>
    </div>
  )
}
function Security() {
  const status = useStatus()
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api.sessions() })
  return (
    <div className="stack">
      <h3>Active sessions</h3>
      {status && !status.protected && (
        <p>Local development mode. This workspace accepts owner requests on loopback.</p>
      )}
      {sessions.data?.map((s) => (
        <div key={s.id} className="row">
          <small className="growText" title={s.agent}>
            {s.current ? 'This browser' : s.agent} · expires {new Date(s.expires).toLocaleDateString()}
          </small>
          {!s.current && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => run(api.revokeSession(s.id).then(() => sessions.refetch()))}
            >
              Sign out
            </Button>
          )}
        </div>
      ))}
      {status?.protected && (
        <Button
          type="button"
          variant="outline"
          onClick={() => run(api.logout().then(() => location.reload()))}
        >
          Sign out
        </Button>
      )}
    </div>
  )
}
function Modules() {
  const can = useCapabilities()
  const w = useWorkspace(),
    objects = sortedObjects(w)
  async function install(data: unknown) {
    await api.install(moduleSchema.parse(data))
    await refresh()
    toast.success('Module installed')
  }
  async function preview(text: string) {
    const manifest = moduleSchema.parse(JSON.parse(text))
    const planned = planModule(manifest, objects)
    const combined = [...planned, ...objects.filter((o) => !planned.some((x) => x.slug === o.slug))]
    const summary = planned.map((d) => {
      const issue = dependencies(d, combined)
      if (issue) throw Error(issue)
      const before = objects.find((o) => o.slug === d.slug)
      const added = d.fields.filter((p) => !before?.fields.some((f) => f.key === p.key))
      return `${d.label}: ${before ? 'update' : 'create'}, ${added.length} new properties, ${recipeOf(d).features.length} features`
    })
    if (
      await confirmAction(
        `Install ${manifest.name} ${manifest.version}?`,
        summary.join('\n'),
        'Install module',
      )
    )
      await install(manifest)
  }
  function move(i: number, by: number) {
    const order = objects.map((x) => x.slug)
    const [slug] = order.splice(i, 1)
    if (slug) order.splice(i + by, 0, slug)
    configure(w, { prefs: { ...w.prefs, order } })
  }
  return (
    <div className="stack">
      {can.modules && <ModuleLibrary install={install} />}
      <h3>Workspace objects</h3>
      {objects.map((d, i) => (
        <div className="row moduleRow" key={d.slug}>
          <Glyph def={d} />
          <strong className="grow" title={d.label}>
            {d.label}
          </strong>
          <IconButton
            title="Move up"
            disabled={!i || !can.global('navigation.manage')}
            onClick={() => move(i, -1)}
          >
            <ArrowUp />
          </IconButton>
          <IconButton
            title="Move down"
            disabled={i === objects.length - 1 || !can.global('navigation.manage')}
            onClick={() => move(i, 1)}
          >
            <ArrowDown />
          </IconButton>
          <IconButton
            disabled={!can.design(d.slug)}
            title="Customize"
            onClick={() => show('schema', d.slug)}
          >
            <Settings2 />
          </IconButton>
          <label className="row">
            <Checkbox
              aria-label={`Show ${d.label}`}
              checked={d.enabled}
              disabled={!can.admin}
              onChange={() => run(api.define({ ...d, enabled: !d.enabled }).then(refresh))}
            />
            Show
          </label>
        </div>
      ))}
      {can.design('') && (
        <Button onClick={() => show('schema')}>
          <Plus />
          Custom object
        </Button>
      )}
      {can.modules && (
        <label>
          Install a JSON module
          <FilePicker
            accept=".json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) run(f.text().then(preview))
            }}
          />
        </label>
      )}
    </div>
  )
}
function Rules() {
  const w = useWorkspace()
  const can = useCapabilities()
  const profiles = useQuery({ queryKey: ['permissions'], queryFn: () => api.permissions() })
  const [rule, set] = useState<Rule>({
    id: crypto.randomUUID(),
    label: '',
    kind: selectFeature(w.objects, 'capture')?.slug ?? w.objects[0]?.slug ?? '',
    event: 'created',
    filter: null,
    action: 'tag',
    field: '',
    value: '',
    enabled: true,
  })
  const d = w.objects.find((x) => x.slug === rule.kind)
  const incomplete = !!(d && rule.filter && missingRelation(d, rule.filter))
  return (
    <Form
      className="stack automationForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (incomplete) return
        run(
          api
            .saveRule(rule)
            .then(refresh)
            .then(() => set({ ...rule, id: crypto.randomUUID(), label: '', value: '' })),
        )
      }}
    >
      {w.rules.map((r) => (
        <div className="row" key={r.id}>
          <div className="ruleSummary">
            <strong>{r.label}</strong>
            <small>
              {r.kind} · {r.event} → {r.action}
            </small>
          </div>
          <Checkbox
            aria-label={`Enabled: ${r.label}`}
            checked={r.enabled}
            onChange={() => run(api.saveRule({ ...r, enabled: !r.enabled }).then(refresh))}
          />
          <IconButton
            title={`Delete automation: ${r.label}`}
            onClick={() => run(api.deleteRule(r.id).then(refresh))}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <h3>New automation</h3>
      {can.admin ? (
        <>
          <label>
            Permission limit
            <Select
              aria-label="Automation permission limit"
              value={rule.profile ?? ''}
              onValueChange={(profile) => set({ ...rule, profile: profile || undefined })}
            >
              <Option value="">Triggering account only</Option>
              {profiles.data?.profiles.map((p) => (
                <Option key={p.id} value={p.id}>
                  {p.name}
                </Option>
              ))}
            </Select>
          </label>
          <small>
            A profile can further restrict which records a rule can read and which properties it can
            change.
          </small>
        </>
      ) : (
        <small>
          These rules run only on your own edits, within your current access and the permissions you had
          when you created the rule.
        </small>
      )}
      <Input
        required
        placeholder="Rule name"
        value={rule.label}
        onChange={(e) => set({ ...rule, label: e.target.value })}
      />
      <div className="row ruleFields">
        When
        <Select
          aria-label="Object type"
          value={rule.kind}
          onValueChange={(choice) => set({ ...rule, kind: choice, filter: null, field: '' })}
        >
          {w.objects
            .filter((x) => can.allow(x.slug, 'records.read'))
            .map((x) => (
              <Option key={x.slug} value={x.slug}>
                {x.label}
              </Option>
            ))}
        </Select>
        <Select
          aria-label="Trigger"
          value={rule.event}
          onValueChange={(choice) => set({ ...rule, event: choice as Rule['event'] })}
        >
          <Option value="created">are created</Option>
          <Option value="updated">are updated</Option>
          {can.admin && <Option value="daily">check daily</Option>}
        </Select>
      </div>
      <label className="row">
        <Checkbox
          checked={!!rule.filter}
          onChange={(e) =>
            set({
              ...rule,
              filter: e.target.checked ? newFilter() : null,
            })
          }
        />
        Only if
      </label>
      {d && rule.filter && <Filter d={d} f={rule.filter} set={(filter) => set({ ...rule, filter })} />}
      {incomplete && <small role="status">Choose a linked record before creating the automation.</small>}
      <div className="row ruleFields">
        <Select
          aria-label="Action"
          value={rule.action}
          onValueChange={(choice) =>
            set({
              ...rule,
              action: choice as Rule['action'],
              destination: choice === 'task' ? selectFeature(w.objects, 'completion')?.slug : undefined,
            })
          }
        >
          <Option value="tag">Add tag</Option>
          <Option value="task">Create related task</Option>
          <Option value="set">Set property</Option>
        </Select>
        {rule.action === 'task' && (
          <Select
            aria-label="Task destination"
            value={rule.destination ?? ''}
            required
            onValueChange={(destination) => set({ ...rule, destination })}
          >
            <Option value="">Choose task destination</Option>
            {w.objects
              .filter((o) => o.enabled && findFeature(o, 'completion') && can.createKind(o.slug))
              .map((o) => (
                <Option key={o.slug} value={o.slug}>
                  {o.label}
                </Option>
              ))}
          </Select>
        )}
        {rule.action === 'set' && (
          <Select
            aria-label="Property"
            required
            value={rule.field}
            onValueChange={(choice) => set({ ...rule, field: choice })}
          >
            <Option value="">Property</Option>
            {d?.fields
              .filter((f) => !['relation', 'multi-select', 'formula', 'rollup'].includes(f.type))
              .map((f) => (
                <Option key={f.key} value={f.key}>
                  {f.label}
                </Option>
              ))}
          </Select>
        )}
      </div>
      <Input
        required
        placeholder="Value (use {{title}} for the record name)"
        value={rule.value}
        onChange={(e) => set({ ...rule, value: e.target.value })}
      />
      <Button disabled={incomplete}>
        <Plus />
        Create automation
      </Button>
    </Form>
  )
}
function Access() {
  const recipes = shortcutRecipes(useWorkspace().objects)
  const [shortcut, pick] = useState('')
  const recipe = recipes.find((x) => x.label === shortcut) ?? recipes[0]
  const [grant, change] = useState(emptyGrant())
  const [editing, edit] = useState('')
  const [token, set] = useState('')
  const { data } = useQuery({
    queryKey: ['keys'],
    queryFn: () => api.keys(),
  })
  const reload = () => client.invalidateQueries({ queryKey: ['keys'] })
  return (
    <div className="stack">
      <h3>Developer access</h3>
      {recipe && !editing && (
        <Disclosure>
          <DisclosureTitle>Apple Shortcuts & Siri</DisclosureTitle>
          <div className="stack">
            <Select aria-label="Shortcut" value={recipe.label} onValueChange={pick}>
              {recipes.map((x) => (
                <Option key={x.label}>{x.label}</Option>
              ))}
            </Select>
            <p>
              {recipe.instructions} Add Get Contents of URL, choose POST and set Authorization to Bearer
              followed by a space and your separate API key.
            </p>
            <Input
              aria-label="Shortcut URL"
              readOnly
              value={`${location.origin}/api/v1/${recipe.path}`}
            />
            <Textarea
              aria-label="Request fields"
              readOnly
              rows={7}
              value={JSON.stringify(recipe.payload, null, 2)}
            />
            <small>
              Replace example values with Shortcut variables. Use JSON except for files. Name the
              shortcut to run it with Siri.
            </small>
            <Button
              variant="outline"
              onClick={() => {
                change(recipe.grant)
                set('')
                toast.success('Review the REST permissions below and name your new key.')
              }}
            >
              Use these permissions
            </Button>
          </div>
        </Disclosure>
      )}
      <div className="row wrap">
        <Button asChild variant="outline">
          <TextLink href="/api/docs" target="_blank" rel="noreferrer">
            Interactive API reference <ExternalLink />
          </TextLink>
        </Button>
        <Button asChild variant="outline">
          <TextLink href="/api/v1/openapi.json" target="_blank" rel="noreferrer">
            OpenAPI <ExternalLink />
          </TextLink>
        </Button>
      </div>
      <label>
        MCP endpoint
        <Input readOnly value={location.origin + '/api/v1/mcp'} />
      </label>
      {data?.map((x) => (
        <div key={x.hash} className="row wrap">
          <strong className="grow">{x.label}</strong>
          {x.scope}
          {x.used && <small>Last used {new Date(x.used).toLocaleDateString()}</small>}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              edit(x.id)
              change(x.permissions ?? emptyGrant())
            }}
          >
            Permissions
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => run(api.editKey(x.id, { suspended: !x.suspended }).then(reload))}
          >
            {x.suspended ? 'Resume' : 'Suspend'}
          </Button>
          {x.expires && <small>Expires {new Date(x.expires).toLocaleDateString()}</small>}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              run(
                confirmAction(
                  'Rotate key?',
                  `Clients using ${x.label} will need the new key.`,
                  'Rotate',
                ).then(async (yes) => {
                  if (yes) {
                    set((await api.rotateKey(x.hash)).secret)
                    await reload()
                  }
                }),
              )
            }
          >
            Rotate
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              run(
                confirmAction('Revoke API key?', x.label, 'Revoke').then(async (yes) => {
                  if (yes) {
                    await api.revokeKey(x.hash)
                    set('')
                    await reload()
                  }
                }),
              )
            }
          >
            Revoke
          </Button>
        </div>
      ))}
      <h3>{editing ? 'Edit access · ' + data?.find((x) => x.id === editing)?.label : 'New API key'}</h3>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (editing) {
            run(
              confirmAction(
                'Replace key permissions?',
                'Existing clients will use the new access immediately.',
                'Apply access',
              ).then(async (yes) => {
                if (yes) {
                  await api.editKey(editing, { permissions: grant })
                  edit('')
                  change(emptyGrant())
                  await reload()
                }
              }),
            )
            return
          }
          const form = new FormData(e.currentTarget)
          const expires = z.string().parse(form.get('expires') ?? '')
          run(
            api
              .createKey({
                label: z.string().parse(form.get('label')),
                scope: 'custom',
                permissions: grant,
                ...(expires ? { expires: new Date(expires + 'T00:00:00').toISOString() } : {}),
              })
              .then((r) => {
                set(r.secret)
                return reload()
              }),
          )
        }}
      >
        {!editing && (
          <div className="row wrap">
            <Input required name="label" placeholder="Key name" />
            <label>
              Expiration (optional)
              <DatePicker name="expires" label="Expiration" />
            </label>
          </div>
        )}
        <GrantEditor value={grant} onChange={change} />
        <div className="row">
          <Button disabled={!grant.interfaces.length}>
            {editing ? 'Apply access' : 'Create API key'}
          </Button>
          {editing && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                edit('')
                change(emptyGrant())
              }}
            >
              Cancel
            </Button>
          )}
        </div>
      </Form>
      {token && (
        <label>
          Copy this bearer token now. It is only shown once.
          <Input readOnly onFocus={(e) => e.target.select()} value={token} />
        </label>
      )}
    </div>
  )
}
function Activity() {
  const { data, error } = useQuery({
    queryKey: ['activity'],
    queryFn: () => api.history(),
    gcTime: 0,
    refetchInterval: 10000,
  })
  return (
    <div className="stack">
      <h3>Recent activity</h3>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        'Loading activity…'
      ) : !data.length ? (
        'No revisions yet.'
      ) : (
        data.map((r) => (
          <div className="stack activityLine" key={r.seq}>
            <strong>{r.snapshot.title}</strong>
            <small>
              {r.event} · {r.actor} · {new Date(r.snapshot.updated).toLocaleString()}
            </small>
          </div>
        ))
      )}
    </div>
  )
}
function Files() {
  const { data, error } = useQuery({
    queryKey: ['files'],
    queryFn: () => api.files(),
    gcTime: 0,
    refetchInterval: 10000,
  })
  return (
    <div className="stack">
      <h3>Attachments</h3>
      {error ? (
        <p role="alert">{error.message}</p>
      ) : !data ? (
        'Loading files…'
      ) : !data.length ? (
        'No attachments yet.'
      ) : (
        data.map((f) => (
          <div className="row" key={f.id}>
            <TextLink className="growText" href={'/api/v1/files/' + f.id} download={f.name}>
              {f.name}
            </TextLink>
            <small>{f.mime || 'File'}</small>
          </div>
        ))
      )}
    </div>
  )
}
const tabs = {
  General: [Settings2, General],
  Appearance: [Palette, Appearance],
  Members: [Users, Members],
  Permissions: [ShieldCheck, Permissions],
  'Agents & review': [Zap, Workflows],
  Rollback: [Undo2, Rollback],
  'Connected apps': [Plug, Connected],
  'Device sync': [Smartphone, Sync],
  Offline: [HardDrive, OfflineSettings],
  Modules: [Boxes, Modules],
  Automations: [Zap, Rules],
  'AI & search': [BrainCircuit, Intelligence],
  Attachments: [HardDrive, Files],
  'Import & export': [DatabaseBackup, Portability],
  Backups: [DatabaseBackup, Backups],
  'System health': [Pulse, SystemHealth],
  'Help & feedback': [CircleHelp, Help],
  API: [CodeXml, Access],
  Security: [ShieldCheck, () => (api.account ? <AccountSecurity /> : <Security />)],
  Activity: [History, Activity],
} as const
export default function Settings() {
  const arg = useStudio((s) => s.arg)
  const can = useCapabilities()
  const available = (key: keyof typeof tabs) => {
    if (!can.studio)
      return [
        'General',
        'Appearance',
        'Connected apps',
        'Device sync',
        'Offline',
        'Security',
        'Help & feedback',
      ].includes(key)
    return key === 'Backups' || key === 'System health'
      ? can.instanceOwner
      : key === 'Activity'
        ? can.any('records.history.read')
        : key === 'Attachments'
          ? can.any('files.read')
          : key === 'Automations'
            ? can.automations
            : key === 'Modules'
              ? can.admin || can.global('navigation.manage') || can.design('')
              : key === 'Import & export'
                ? can.global('records.export')
                : can.admin ||
                  ![
                    'Permissions',
                    'Agents & review',
                    'Rollback',
                    'Modules',
                    'Automations',
                    'AI & search',
                    'Import & export',
                  ].includes(key)
  }
  const [selected, set] = useState<keyof typeof tabs>(
    arg === 'Members' ||
      arg === 'Help & feedback' ||
      arg === 'System health' ||
      arg === 'Device sync' ||
      arg === 'Connected apps'
      ? arg
      : 'General',
  )
  const tab = available(selected) ? selected : 'General'
  const Panel = tabs[tab][1]
  const compact = useCompact()
  // Phones show the list of sections, then one section at a time.
  const [listing, list] = useState(!arg)
  const workspace = useRef<HTMLDivElement>(null)
  function open(key: keyof typeof tabs) {
    set(key)
    list(false)
    if (compact)
      requestAnimationFrame(() => {
        workspace.current?.closest('.modal')?.scrollTo(0, 0)
        workspace.current?.querySelector<HTMLButtonElement>('.allSettings')?.focus()
      })
  }
  function back() {
    list(true)
    requestAnimationFrame(() =>
      workspace.current?.querySelector<HTMLButtonElement>('nav [aria-current]')?.focus(),
    )
  }
  return (
    <div className="settingsWorkspace" ref={workspace} data-listing={listing}>
      <nav aria-label="Settings sections">
        {(Object.keys(tabs) as Array<keyof typeof tabs>).map((key) => {
          if (!available(key)) return null
          const Icon = tabs[key][0]
          return (
            <Button
              variant="ghost"
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => open(key)}
            >
              <Icon size={16} />
              {key}
              {compact && <ChevronRight className="ml-auto" size={16} />}
            </Button>
          )
        })}
      </nav>
      <section aria-label={tab} tabIndex={0} key={tab}>
        {compact && (
          <Button variant="ghost" className="allSettings" onClick={back}>
            <ChevronLeft />
            All settings
          </Button>
        )}
        {tab === 'Security' && (
          <Button variant="outline" onClick={() => open('Device sync')}>
            <Smartphone />
            App passwords
          </Button>
        )}
        <Panel />
      </section>
    </div>
  )
}
