import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button, Checkbox, Disclosure, DisclosureTitle, Option, Select } from './index'
import type { Definition } from '../contracts'
import {
  action,
  baseFields,
  policy,
  presets,
  workspaceAction,
  type Action,
  type ObjectRule,
  type Policy,
} from '../contracts/permissions'

const tabs = {
  Data: ['records.read', 'records.create', 'records.update', 'records.archive'],
  Structure: ['schema.read', 'schema.fields.create', 'schema.fields.update', 'schema.fields.delete'],
  Views: ['views.read', 'views.create', 'views.update', 'views.delete'],
} satisfies Record<string, Action[]>
const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((v) => v !== item) : [...list, item]
const labels: Record<string, string> = {
  'ai.ask': 'Ask AI',
  'mcp.code': 'MCP Code Mode',
  'schema.objects.create': 'Create object types',
  'dashboards.manage': 'Customize home',
  'navigation.manage': 'Arrange navigation',
  'records.export': 'Export records',
  'modules.install': 'Install modules',
  'automations.manage': 'Manage automations',
}
const label = (key: string) =>
  labels[key] ??
  key
    .replace(/^\$/, '')
    .replaceAll('.', ' ')
    .replace(/^./, (s) => s.toUpperCase())
export const blankPolicy = () => policy.parse({ objects: [] })
export function AccessSummary({ value }: { value: Policy }) {
  const count = (a: Action) =>
    value.objects.filter((x) => x.allow.includes(a) && !x.deny.includes(a)).length
  const structure = value.objects.filter((x) =>
    x.allow.some((a) => a.startsWith('schema.') && a !== 'schema.read' && !x.deny.includes(a)),
  ).length
  return (
    <small role="status" className="accessSummary">
      Read {count('records.read')} · Create {count('records.create')} · Edit {count('records.update')} ·
      Change structure {structure} ·{' '}
      {value.spaces ? `${value.spaces.length} spaces` : 'All accessible spaces'}
    </small>
  )
}
type Props = {
  value: Policy
  onChange: (v: Policy) => void
  objects: Definition[]
  spaces: { id: string; name: string }[]
  scopes?: string[] | undefined
}
export function PermissionMatrix({ value, onChange, objects, spaces, scopes }: Props) {
  const [tab, select] = useState<keyof typeof tabs>('Data')
  const [open, expand] = useState('')
  const columns: Action[] = tabs[tab]
  const available = (a: Action) => {
    if (!scopes) return true
    if (a.startsWith('schema.'))
      return (
        scopes.includes(a === 'schema.read' ? 'objects:read' : 'objects:write') ||
        scopes.includes(a === 'schema.read' ? 'schema:read' : 'schema:write')
      )
    if (a.startsWith('views.')) return scopes.includes('views:write')
    if (a === 'search.read') return scopes.includes('search:read')
    if (a === 'records.read') return scopes.includes('records:read')
    if (a === 'records.create' || a === 'records.update')
      return scopes.includes('records:write') || scopes.includes(a.replace('.', ':'))
    return (
      a === 'records.archive' &&
      (scopes.includes('records:delete') || scopes.includes('records:archive'))
    )
  }
  const patch = (row: ObjectRule) =>
    onChange({ ...value, objects: [...value.objects.filter((x) => x.kind !== row.kind), row] })
  return (
    <div className="permissionMatrix stack">
      <div className="row wrap">
        {(Object.keys(tabs) as Array<keyof typeof tabs>).map((t) => (
          <Button
            key={t}
            type="button"
            size="sm"
            variant={t === tab ? 'default' : 'ghost'}
            aria-pressed={tab === t}
            onClick={() => select(t)}
          >
            {t}
          </Button>
        ))}
        <div className="grow" />
        <Select
          aria-label="Apply preset to all listed objects"
          value=""
          onValueChange={(name) =>
            onChange({
              ...value,
              objects: objects.map((d) => ({
                kind: d.slug,
                allow: [...(presets[name] ?? [])].filter(available),
                deny: [],
              })),
            })
          }
        >
          <Option value="">Set all objects…</Option>
          <Option value="none">Clear selection</Option>
          {Object.keys(presets).map((name) => (
            <Option key={name} value={name}>
              {name}
            </Option>
          ))}
        </Select>
      </div>
      <div className="permissionRows">
        <div className="permissionLine permissionHeading">
          <span>Object</span>
          {columns.map((a) => (
            <span key={a}>{label(a.split('.').at(-1) ?? a).replace('Update', 'Edit')}</span>
          ))}
        </div>
        {objects.map((d) => {
          const row =
            value.objects.find((x) => x.kind === d.slug) ??
            ({ kind: d.slug, allow: [], deny: [] } as ObjectRule)
          const fields = [...baseFields, ...d.fields.map((f) => f.key)]
          const cell = (a: Action) => (
            <Checkbox
              aria-label={`${d.label}: ${label(a)}`}
              checked={row.allow.includes(a)}
              disabled={!available(a) || row.deny.includes(a)}
              onChange={() => patch({ ...row, allow: toggle(row.allow, a) })}
            />
          )
          return (
            <div className="permissionObject" key={d.slug}>
              <div className="permissionLine">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={open === d.slug}
                  onClick={() => expand(open === d.slug ? '' : d.slug)}
                >
                  {open === d.slug ? <ChevronDown /> : <ChevronRight />}
                  <span className="truncate">{d.label}</span>
                </Button>
                {columns.map((a) => (
                  <div key={a}>{cell(a)}</div>
                ))}
              </div>
              {open === d.slug && (
                <div className="permissionDetails stack">
                  <div className="permissionChoices">
                    {action.options
                      .filter(
                        (a) =>
                          available(a) &&
                          !columns.includes(a) &&
                          (tab === 'Structure'
                            ? a.startsWith('schema.')
                            : tab === 'Views'
                              ? a === 'layouts.manage'
                              : !a.startsWith('schema.') &&
                                !a.startsWith('views.') &&
                                a !== 'layouts.manage'),
                      )
                      .map((a) => (
                        <label className="row" key={a}>
                          {cell(a)}
                          {label(a)}
                        </label>
                      ))}
                  </div>
                  {tab === 'Data' &&
                    (['readFields', 'writeFields'] as const).map((k) => (
                      <div key={k} className="stack">
                        <label className="row">
                          <Checkbox
                            checked={!!row[k]}
                            onChange={() => patch({ ...row, [k]: row[k] ? undefined : [] })}
                          />
                          Limit {k === 'readFields' ? 'readable' : 'writable'} properties
                        </label>
                        {row[k] && (
                          <div className="permissionChoices">
                            {fields.map((f) => (
                              <label className="row" key={f}>
                                <Checkbox
                                  checked={row[k]?.includes(f)}
                                  onChange={() => patch({ ...row, [k]: toggle(row[k] ?? [], f) })}
                                />
                                {d.fields.find((x) => x.key === f)?.label ?? label(f)}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  {!scopes && (
                    <Disclosure>
                      <DisclosureTitle>Explicit denials across groups</DisclosureTitle>
                      <div className="permissionChoices">
                        {action.options.map((a) => (
                          <label key={a} className="row">
                            <Checkbox
                              checked={row.deny.includes(a)}
                              onChange={() =>
                                patch({
                                  ...row,
                                  deny: toggle(row.deny, a),
                                  allow: row.allow.filter((x) => x !== a),
                                })
                              }
                            />
                            {label(a)}
                          </label>
                        ))}
                      </div>
                    </Disclosure>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <Disclosure>
        <DisclosureTitle>Spaces, records and workspace actions</DisclosureTitle>
        <div className="stack">
          {spaces.length > 0 && (
            <>
              <label className="row">
                <Checkbox
                  checked={!!value.spaces}
                  onChange={() => onChange({ ...value, spaces: value.spaces ? undefined : [] })}
                />
                Only selected spaces
              </label>
              {value.spaces &&
                spaces.map((s) => (
                  <label className="row" key={s.id}>
                    <Checkbox
                      checked={value.spaces?.includes(s.id)}
                      onChange={() => onChange({ ...value, spaces: toggle(value.spaces ?? [], s.id) })}
                    />
                    {s.name}
                  </label>
                ))}
            </>
          )}
          <Select
            aria-label="Record scope"
            value={value.records}
            onValueChange={(v) => onChange({ ...value, records: policy.shape.records.parse(v) })}
          >
            <Option value="accessible">All accessible records</Option>
            <Option value="owned">Owned by the account</Option>
            <Option value="assigned">Assigned to the account</Option>
            <Option value="shared">Shared with the account</Option>
            <Option value="created">Created by this credential</Option>
          </Select>
          <div className="permissionChoices">
            {workspaceAction.options
              .filter(
                (a) =>
                  !scopes ||
                  (a === 'mcp.code' && scopes.includes('mcp:code')) ||
                  (a === 'schema.objects.create' &&
                    (scopes.includes('objects:write') || scopes.includes('schema:write'))),
              )
              .map((a) => (
                <label key={a} className="row">
                  <Checkbox
                    checked={value.global.includes(a)}
                    onChange={() => onChange({ ...value, global: toggle(value.global, a) })}
                  />
                  {label(a)}
                </label>
              ))}
          </div>
          {!scopes && (
            <Disclosure>
              <DisclosureTitle>Future objects · {value.future.length} permissions</DisclosureTitle>
              <small>New objects are excluded unless selected here.</small>
              <div className="permissionChoices">
                {action.options.map((a) => (
                  <label className="row" key={a}>
                    <Checkbox
                      checked={value.future.includes(a)}
                      onChange={() => onChange({ ...value, future: toggle(value.future, a) })}
                    />
                    {label(a)}
                  </label>
                ))}
              </div>
            </Disclosure>
          )}
        </div>
      </Disclosure>
      <AccessSummary value={value} />
    </div>
  )
}
