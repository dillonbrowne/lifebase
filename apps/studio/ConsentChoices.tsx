import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Action, CredentialOptions, Policy } from '../../packages/contracts/permissions'
import {
  hasConsent,
  individualPolicy,
  consentActions,
  individualActions,
  narrowConsent,
  recordAccess,
  recordActions,
  scopeActions,
  scopeGlobals,
  selectTypes,
} from '../../packages/contracts/consent'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  Input,
  TextLink,
  DatePicker,
} from '../../packages/ui'
import { emptyGrant, GrantChoices, useProfiles } from './Access'
import { api, run, client } from './store'
import { toast } from 'sonner'

const list = new Intl.ListFormat('en')
const names = (items: string[]) =>
  items.length > 3 ? `${items.length} record types` : list.format(items)

export function ConsentChoices({
  request,
  query,
}: {
  request: Awaited<ReturnType<typeof api.consent>>
  query: string
}) {
  const { objects } = request
  const [ids, pick] = useState<string[]>()
  const [end, expire] = useState('')
  const [opened] = useState(Date.now)
  const [preview, showPreview] = useState(false)
  const [term, find] = useState('')
  const [offset, page] = useState(0)
  const [label, rename] = useState('')
  const { data } = useProfiles()
  const [grant, change] = useState(() => emptyGrant(true))
  const [specific, choose] = useState(false)
  const [filter, search] = useState('')
  const [review, showSelected] = useState(false)
  const [renew, stay] = useState(false)
  const [pending, submit] = useState(false)
  const [enabled, enable] = useState<Action[]>(['records.read'])
  function reset() {
    change(emptyGrant(true))
    enable(['records.read'])
    pick(undefined)
    stay(false)
    expire('')
    showPreview(false)
    find('')
    page(0)
    rename('')
    search('')
    showSelected(false)
  }
  const { scopes, ceiling } = request
  const profile = data?.profiles.find((p) => p.id === grant.profile)
  const ceilings = [ceiling, profile?.policy].filter((p): p is Policy => !!p)
  const visible = objects.filter((d) => d.enabled)
  const globals = scopeGlobals(scopes).filter((a) =>
    ceilings.every((p) => p.global.includes(a) && !p.deny.includes(a)),
  )
  const possible = consentActions(
    scopeActions(scopes),
    globals.includes('mcp.code') && !!grant.policy?.global.includes('mcp.code'),
  ).filter((a) => !ceiling || ceiling.objects.some((row) => row.allow.includes(a)))
  const basic = recordActions.filter((a) => possible.includes(a))
  const extra = possible.filter((a) => !Object.hasOwn(recordAccess, a))
  const actions = [...basic.filter((a) => enabled.includes(a)), ...extra]
  const limit = (value: Policy, allowed: Action[] = actions) =>
    narrowConsent(value, allowed, globals, ceilings)
  const base = limit(
    grant.policy ?? { objects: [], records: 'accessible', global: [], deny: [], future: [] },
  )
  const policy = ids ? individualPolicy(base) : base
  const readable = policy.objects.some((r) => r.allow.includes('records.read'))
  const records = useQuery({
    queryKey: ['preview', query, policy, grant.profile, term, offset],
    enabled: preview && readable,
    queryFn: () =>
      api.previewConsent({ query, permissions: { ...grant, policy }, filter: term, offset }),
  })
  const chosen = useQuery({
    queryKey: ['selection', query, policy, grant.profile, ids],
    enabled: !!ids?.length && readable,
    queryFn: () =>
      api.previewConsent({
        query,
        permissions: { ...grant, policy },
        filter: '',
        offset: 0,
        selected: ids,
      }),
  })
  const eligibleIds = chosen.data?.items.map((r) => r.id) ?? []
  const unavailable = !!ids?.length && eligibleIds.length !== ids.length
  // A selected page can later be converted to another collection. Only grant
  // actions on the collections represented in the reviewed selection.
  const approvedRows = policy.objects.filter(
    (row) => row.allow.length && (!ids || chosen.data?.items.some((r) => r.kind === row.kind)),
  )
  function selection(action: 'saveSelection' | 'forgetSelection', name: string) {
    run(
      api
        .collaborate(action === 'saveSelection' ? { action, name, ids: ids ?? [] } : { action, name })
        .then(async () => {
          await client.invalidateQueries({ queryKey: ['consent', query] })
          rename('')
          toast.success(action === 'saveSelection' ? 'Selection saved' : 'Selection removed')
        }),
    )
  }
  const selected = policy.objects
    .filter((r) => r.allow.some((a) => basic.some((b) => b === a)))
    .map((r) => r.kind)
  const picked = basic.filter((a) => enabled.includes(a))
  const all = limit(
    selectTypes(
      policy,
      visible.map((d) => d.slug),
      picked,
      true,
    ),
  )
  const eligible = visible.filter((d) =>
    all.objects.some((r) => r.kind === d.slug && r.allow.some((a) => picked.some((b) => a === b))),
  )
  const full = !!eligible.length && selected.length === eligible.length
  const matches = eligible.filter((d) =>
    review ? selected.includes(d.slug) : d.label.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const update = (value: Policy) => change({ ...grant, policy: limit(value) })
  const toggle = (action: Action, checked: boolean) => {
    const next = checked
      ? [...enabled, action]
      : enabled.filter(
          (a) =>
            a !== action &&
            !(
              action === 'records.read' &&
              ['search.read', 'records.update', 'records.archive'].includes(a)
            ),
        )
    enable(next)
    change({
      ...grant,
      policy: limit(selectTypes(policy, selected, [action], checked), [...next, ...extra]),
    })
  }
  const kinds = (action: Action) =>
    approvedRows
      .filter((r) => r.allow.includes(action))
      .map((r) => visible.find((d) => d.slug === r.kind)?.label ?? r.kind)
  const summary = basic.flatMap((a) => {
    const types = kinds(a)
    if (types.length && a === 'records.archive') return [`move ${names(types)} to Trash`]
    return types.length ? [`${recordAccess[a].toLowerCase()} ${names(types)}`] : []
  })
  for (const a of extra) {
    const types = kinds(a)
    if (types.length) summary.push(`${a.replaceAll('.', ' ')} for ${names(types)}`)
  }
  if (policy.global.includes('mcp.code')) summary.push('run Code Mode')
  if (policy.global.includes('schema.objects.create')) summary.push('create record types')
  if (renew) summary.push('stay connected')
  const until = end ? new Date(end + 'T23:59:59').toISOString() : undefined
  const valid =
    hasConsent({ ...policy, objects: approvedRows }) &&
    (!grant.profile || !!profile) &&
    (!ids || (!!ids.length && !unavailable && !chosen.error)) &&
    (!until || Date.parse(until) > opened)
  const restrictions = [
    ids && `only ${ids.length} selected ${ids.length === 1 ? 'record' : 'records'}`,
    end && `ends ${end}`,
    profile?.name,
    policy.spaces &&
      `${policy.spaces.length} selected ${policy.spaces.length === 1 ? 'space' : 'spaces'}`,
    ...new Set(
      [policy, ...ceilings].flatMap((p) => (p.records === 'accessible' ? [] : [`${p.records} records`])),
    ),
    approvedRows.some((r) => r.readFields || r.writeFields) && 'limited fields',
  ].filter(Boolean)
  function respond(accept: boolean) {
    const approved = scopes.filter((scope) => {
      if (scope === 'offline_access') return renew
      if (scopeGlobals([scope]).some((a) => policy.global.includes(a))) return true
      const allowed = scopeActions(scope === 'records:read' ? [scope] : [scope, 'records:read'])
      return approvedRows.some((row) =>
        row.allow.some((a) => allowed.includes(a) && (scope === 'records:read' || a !== 'records.read')),
      )
    })
    const permissions: CredentialOptions = {
      ...grant,
      policy: { ...policy, objects: approvedRows },
      interfaces: policy.global.includes('mcp.code') ? ['mcp', 'code'] : ['mcp'],
    }
    submit(true)
    run(
      api
        .approve({
          accept,
          scope: (accept ? approved : scopes).join(' '),
          oauth_query: query,
          ...(accept ? { limits: { recordIds: ids, until } } : {}),
          ...(accept ? { permissions } : {}),
        })
        .then((url) => location.assign(url))
        .finally(() => submit(false)),
    )
  }
  const host = new URL(request.redirect).host
  const readOnly = basic.length === 1 && basic[0] === 'records.read' && !extra.length && !globals.length
  return (
    <>
      <p>
        <strong>{request.name || host}</strong>
        {request.name && ` (${host})`} wants access to <strong>{request.workspace}</strong> as{' '}
        {request.email}.
      </p>
      {request.replacing && (
        <p>
          Allowing access replaces this app’s existing connection to <strong>{request.replacing}</strong>
          . Deny to keep that connection.
        </p>
      )}
      <h2>{readOnly ? 'What can this app read?' : 'What can this app do?'}</h2>
      {readOnly ? (
        <p>
          It can list and filter records you share. It can’t run full-text searches, change or delete
          them.
        </p>
      ) : (
        <div className="row wrap consentActions">
          {basic.map((a) => (
            <label className="row" key={a}>
              <Checkbox
                checked={enabled.includes(a)}
                disabled={
                  (!!ids && a === 'records.create') ||
                  (!enabled.includes('records.read') && !['records.read', 'records.create'].includes(a))
                }
                onChange={(e) => toggle(a, e.target.checked)}
              />
              {recordAccess[a]}
            </label>
          ))}
        </div>
      )}
      {!!basic.length && (
        <>
          <div className="row wrap consentOptions">
            <Button
              variant="outline"
              disabled={!eligible.length}
              aria-pressed={full && !specific}
              onClick={() => {
                update(all)
                choose(false)
              }}
            >
              All current record types ({eligible.length})
            </Button>
            <Button variant="outline" aria-pressed={specific} onClick={() => choose(true)}>
              Choose specific types
            </Button>
          </div>
          {!specific && (
            <small>
              {eligible.length
                ? `Includes ${list.format(eligible.slice(0, 3).map((d) => d.label))}. Future types aren’t included.`
                : 'Choose an available action to see record types.'}
            </small>
          )}
          {specific && (
            <>
              {!review && (
                <Input
                  aria-label="Find record types"
                  placeholder="Find record types"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
              )}
              <div className="row wrap consentTools">
                {!review && (
                  <Button
                    variant="ghost"
                    disabled={!matches.length}
                    onClick={() =>
                      update(
                        selectTypes(
                          policy,
                          matches.filter((d) => !selected.includes(d.slug)).map((d) => d.slug),
                          picked,
                          true,
                        ),
                      )
                    }
                  >
                    {filter.trim()
                      ? `Select ${matches.length} matching ${matches.length === 1 ? 'collection' : 'collections'}`
                      : 'Select all'}
                  </Button>
                )}
                <Button variant="ghost" onClick={reset}>
                  Clear all
                </Button>
                <Button
                  variant="ghost"
                  disabled={!selected.length && !review}
                  onClick={() => showSelected(!review)}
                >
                  {review ? 'Show all types' : 'Show selected'}
                </Button>
                <small role="status">
                  {selected.length} of {eligible.length} selected
                </small>
              </div>
              {matches.length ? (
                <div className="consentTypes">
                  {matches.map((d) => (
                    <label key={d.slug} className="row">
                      <Checkbox
                        checked={selected.includes(d.slug)}
                        onChange={(e) => update(selectTypes(policy, [d.slug], picked, e.target.checked))}
                      />
                      {d.label}
                    </label>
                  ))}
                </div>
              ) : (
                <small role="status">
                  {review
                    ? 'No record types selected.'
                    : 'No matching record types. Try another search.'}
                </small>
              )}
            </>
          )}
        </>
      )}
      {(readable || ids) && (
        <div className="stack">
          <small>
            {ids
              ? 'Only selected records are included. Creating records and managing collections are off.'
              : 'Includes current and future records you can access within these limits.'}
          </small>
          <Button variant="outline" aria-expanded={preview} onClick={() => showPreview(!preview)}>
            {preview ? 'Close preview' : 'Preview or choose records'}
          </Button>
          {preview && (
            <>
              <label className="row">
                <Checkbox
                  checked={!!ids}
                  onChange={(e) => {
                    if (e.target.checked) {
                      enable(enabled.filter((a) => individualActions.some((b) => a === b)))
                      change({ ...grant, policy: individualPolicy(policy) })
                      pick([])
                    } else pick(undefined)
                  }}
                />
                Only selected records
              </label>
              {ids &&
                request.selections.map((s) => (
                  <div key={s.name} className="row wrap">
                    <Button variant="outline" onClick={() => pick(s.ids)}>
                      Use {s.name} ({s.ids.length})
                    </Button>
                    <Button variant="ghost" onClick={() => selection('forgetSelection', s.name)}>
                      Forget {s.name}
                    </Button>
                  </div>
                ))}
              <Input
                aria-label="Find records"
                placeholder="Find records by title"
                value={term}
                maxLength={120}
                onChange={(e) => {
                  find(e.target.value)
                  page(0)
                }}
              />
              <div className="consentTypes">
                {records.data?.items.map((r) => (
                  <label className="row" key={r.id}>
                    {ids && (
                      <Checkbox
                        checked={ids.includes(r.id)}
                        disabled={!ids.includes(r.id) && ids.length >= 200}
                        onChange={(e) =>
                          pick(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))
                        }
                      />
                    )}
                    {r.title} · {objects.find((d) => d.slug === r.kind)?.label}
                  </label>
                ))}
                {!records.data?.items.length && (
                  <small>
                    {records.error?.message ??
                      (records.isFetching ? 'Loading…' : 'No matching records.')}
                  </small>
                )}
              </div>
              <div className="row wrap">
                {offset > 0 && (
                  <Button variant="ghost" onClick={() => page(offset - 50)}>
                    Previous
                  </Button>
                )}
                {records.data?.more && (
                  <Button variant="ghost" onClick={() => page(offset + 50)}>
                    Next
                  </Button>
                )}
                {ids && (
                  <Button variant="ghost" disabled={!ids.length} onClick={() => pick([])}>
                    Clear selected records
                  </Button>
                )}
              </div>
              {!!ids?.length && (
                <div className="row wrap">
                  <Input
                    aria-label="Selection name"
                    placeholder="Name this selection"
                    maxLength={100}
                    value={label}
                    onChange={(e) => rename(e.target.value)}
                  />
                  <Button
                    variant="outline"
                    disabled={!label.trim() || unavailable}
                    onClick={() => selection('saveSelection', label.trim())}
                  >
                    Save selection
                  </Button>
                </div>
              )}
            </>
          )}
          {!!ids?.length && (
            <Disclosure>
              <DisclosureTitle>Review selected records ({ids.length})</DisclosureTitle>
              {chosen.data?.items.map((r) => (
                <label key={r.id} className="row">
                  <Checkbox checked onChange={() => pick(ids.filter((id) => id !== r.id))} />
                  {r.title}
                </label>
              ))}
            </Disclosure>
          )}
          {chosen.error && <small role="alert">{chosen.error.message}</small>}
          {unavailable && !chosen.isFetching && !chosen.error && (
            <div role="alert">
              Some records aren’t available under these permissions.{' '}
              <Button variant="outline" onClick={() => pick(eligibleIds)}>
                Remove unavailable records
              </Button>
            </div>
          )}
        </div>
      )}
      {scopes.includes('offline_access') && (
        <div>
          <label className="row">
            <Checkbox checked={renew} onChange={(e) => stay(e.target.checked)} />
            Stay connected
          </label>
          <small>Let this app renew access without another sign-in. It gets no extra permissions.</small>
        </div>
      )}
      <Disclosure>
        <DisclosureTitle>Advanced</DisclosureTitle>
        <small>Client ID: {request.client}</small>
        {scopes.includes('views:write') && (
          <p>
            Saved views require Code Mode.{' '}
            {globals.includes('mcp.code') && !ids
              ? 'Enable MCP Code Mode in workspace actions to choose view permissions.'
              : 'Code Mode isn’t available for this selection.'}
          </p>
        )}
        {!specific && (
          <Button variant="ghost" onClick={reset}>
            Clear all
          </Button>
        )}
        <label>
          End access after (optional)
          <DatePicker label="End access after" value={end} onValueChange={expire} />
        </label>
        {until && Date.parse(until) <= opened && <p role="alert">Choose today or a later date.</p>}
        <GrantChoices
          objects={objects}
          spaces={request.spaces}
          value={{ ...grant, policy }}
          onChange={change}
          scopes={scopes.filter((s) => scopeGlobals([s]).every((a) => !ids && globals.includes(a)))}
          actions={ids ? actions.filter((a) => individualActions.some((b) => a === b)) : actions}
        />
      </Disclosure>
      <TextLink
        href="https://www.lifebase.dev/docs/permissions/#what-am-i-sharing"
        target="_blank"
        rel="noreferrer"
      >
        What am I sharing?
      </TextLink>
      <div className="stack consentFooter">
        <div className="consentSummary" aria-live="polite">
          {valid
            ? `This app can ${list.format(summary)}.`
            : 'Choose what to share before allowing access.'}
          {!!restrictions.length && <p>Limits: {restrictions.join(' · ')}.</p>}
        </div>
        <div className="row end wrap">
          <Button variant="outline" disabled={pending} onClick={() => respond(false)}>
            Deny
          </Button>
          <Button disabled={!valid || pending} onClick={() => respond(true)}>
            Allow access
          </Button>
        </div>
      </div>
    </>
  )
}
