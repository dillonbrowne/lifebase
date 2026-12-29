import { useState } from 'react'
import type { Directory } from '../../packages/contracts/access'
import type { Action, CredentialOptions, Policy } from '../../packages/contracts/permissions'
import {
  hasConsent,
  narrowConsent,
  recordAccess,
  recordActions,
  scopeActions,
  scopeGlobals,
  selectTypes,
} from '../../packages/contracts/consent'
import { Button, Checkbox, Disclosure, DisclosureTitle, Input, TextLink } from '../../packages/ui'
import { emptyGrant, GrantEditor, useProfiles } from './Access'
import { api, run, useWorkspace } from './store'

const list = new Intl.ListFormat('en')
const names = (items: string[]) =>
  items.length > 3 ? `${items.length} record types` : list.format(items)

export function ConsentChoices({
  request,
  directory,
  query,
}: {
  request: Awaited<ReturnType<typeof api.consent>>
  directory: Directory
  query: string
}) {
  const { objects } = useWorkspace()
  const { data } = useProfiles()
  const [grant, change] = useState(() => emptyGrant(true))
  const [specific, choose] = useState(false)
  const [filter, search] = useState('')
  const [review, showSelected] = useState(false)
  const [renew, stay] = useState(false)
  const [pending, submit] = useState(false)
  const [enabled, enable] = useState<Action[]>(['records.read'])
  const { scopes, ceiling } = request
  const profile = data?.profiles.find((p) => p.id === grant.profile)
  const ceilings = [ceiling, directory.policy, profile?.policy].filter((p): p is Policy => !!p)
  const visible = objects.filter((d) => d.enabled)
  const possible = scopeActions(scopes).filter(
    (a) => !ceiling || ceiling.objects.some((row) => row.allow.includes(a)),
  )
  const basic = recordActions.filter((a) => possible.includes(a))
  const extra = possible.filter((a) => !Object.hasOwn(recordAccess, a))
  const globals = scopeGlobals(scopes).filter((a) => !ceiling || ceiling.global.includes(a))
  const actions = [...basic.filter((a) => enabled.includes(a)), ...extra]
  const limit = (value: Policy, allowed: Action[] = actions) =>
    narrowConsent(value, allowed, globals, ceilings)
  const policy = limit(
    grant.policy ?? { objects: [], records: 'accessible', global: [], deny: [], future: [] },
  )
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
    policy.objects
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
  const valid = hasConsent(policy) && (!grant.profile || !!profile)
  const restrictions = [
    profile?.name,
    policy.spaces &&
      `${policy.spaces.length} selected ${policy.spaces.length === 1 ? 'space' : 'spaces'}`,
    ...new Set(
      [policy, ...ceilings].flatMap((p) => (p.records === 'accessible' ? [] : [`${p.records} records`])),
    ),
    policy.objects.some((r) => r.allow.length && (r.readFields || r.writeFields)) && 'limited fields',
  ].filter(Boolean)
  function respond(accept: boolean) {
    const approved = scopes.filter((scope) => {
      if (scope === 'offline_access') return renew
      if (scopeGlobals([scope]).some((a) => policy.global.includes(a))) return true
      const allowed = scopeActions(scope === 'records:read' ? [scope] : [scope, 'records:read'])
      return policy.objects.some((row) =>
        row.allow.some((a) => allowed.includes(a) && (scope === 'records:read' || a !== 'records.read')),
      )
    })
    const permissions: CredentialOptions = {
      ...grant,
      policy: { ...policy, objects: policy.objects.filter((r) => r.allow.length) },
      interfaces: policy.global.includes('mcp.code') ? ['mcp', 'code'] : ['mcp'],
    }
    submit(true)
    run(
      api
        .approve({
          accept,
          scope: (accept ? approved : scopes).join(' '),
          oauth_query: query,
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
        {request.name && ` (${host})`} wants access to{' '}
        <strong>{directory.workspaces.find((w) => w.id === directory.tenant)?.name}</strong> as{' '}
        {directory.email}.
      </p>
      <h2>{readOnly ? 'What can this app read?' : 'What can this app do?'}</h2>
      {readOnly ? (
        <p>It can read records you share. It can’t search, change or delete them.</p>
      ) : (
        <div className="row wrap consentActions">
          {basic.map((a) => (
            <label className="row" key={a}>
              <Checkbox
                checked={enabled.includes(a)}
                disabled={
                  !enabled.includes('records.read') && !['records.read', 'records.create'].includes(a)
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
              <div className="row wrap">
                {!review && (
                  <Button variant="ghost" onClick={() => update(all)}>
                    Select all
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => {
                    update(selectTypes(policy, selected, basic, false))
                    showSelected(false)
                  }}
                >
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
        <GrantEditor value={{ ...grant, policy }} onChange={change} scopes={scopes} actions={actions} />
      </Disclosure>
      <TextLink
        href="https://www.lifebase.dev/docs/permissions/#what-am-i-sharing"
        target="_blank"
        rel="noreferrer"
      >
        What am I sharing?
      </TextLink>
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
    </>
  )
}
