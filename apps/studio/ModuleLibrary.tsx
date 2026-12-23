import { useState } from 'react'
import { ChevronRight, ArrowLeft } from 'lucide-react'
import {
  library,
  moduleFor,
  suggestedBindings,
  type Bindings,
  type Kit,
} from '../../packages/module-sdk/library'
import { planModule, type Module } from '../../packages/module-sdk'
import { Button, Input, Option, Select, Disclosure, DisclosureTitle } from '../../packages/ui'
import { api, Glyph, refresh, run, useWorkspace } from './store'
import { useCapabilities } from './Capabilities'
import { ModuleBuilder } from './Recipes'

type Install = (data: Module) => Promise<void>
export function ModuleLibrary({ install }: { install: Install }) {
  const [filter, search] = useState('')
  const [selected, select] = useState<Kit>()
  const [pending, setPending] = useState('')
  const can = useCapabilities()
  const { objects } = useWorkspace()
  async function toggle(id: string, enabled: boolean) {
    setPending(id)
    try {
      await api.setModuleEnabled(id, enabled)
      await refresh()
    } finally {
      setPending('')
    }
  }
  const matches = library.filter((x) =>
    [x.category, x.name, x.summary, ...x.manifest.objects.map((d) => d.label)]
      .join(' ')
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  )
  if (selected) return <Preview kit={selected} install={install} back={() => select(undefined)} />
  return (
    <div className="stack">
      <h3>Module library</h3>
      {can.admin && <ModuleBuilder objects={objects} install={install} />}
      {can.admin &&
        [
          ...new Set(
            objects.flatMap((o) =>
              o.module && !library.some((k) => k.id === o.module?.id) ? [o.module.id] : [],
            ),
          ),
        ].map((id) => {
          const active = objects.some((o) => o.module?.id === id && o.enabled)
          return (
            <div key={id} className="row wrap kit">
              <strong className="grow">{id}</strong>
              <Button
                variant="outline"
                disabled={!!pending}
                aria-label={`${active ? 'Disable' : 'Enable'} ${id}`}
                onClick={() => run(toggle(id, !active))}
              >
                {active ? 'Disable' : 'Enable'}
              </Button>
            </div>
          )
        })}
      <p>Turn off a module for this workspace without deleting its records or saved views.</p>
      <Input
        type="search"
        aria-label="Search modules"
        placeholder="Search by module or object"
        value={filter}
        onChange={(e) => search(e.target.value)}
      />
      {!matches.length && <small>No matching modules.</small>}
      {matches.map((kit) => {
        const icon = kit.manifest.objects[0]
        const bound = objects.filter((d) => d.module?.id === kit.id)
        const enabled = bound.filter((d) => d.enabled).length
        const action = enabled ? 'Disable' : 'Enable'
        const current = kit.manifest.objects.every((source) =>
          bound.some(
            (d) =>
              d.module?.source === source.slug && d.module?.version === kit.manifest.package?.revision,
          ),
        )
        return (
          <div key={kit.id} className="row kit">
            {icon && <Glyph def={icon} tile size={18} />}
            <div className="grow min-w-0">
              <strong>{kit.name}</strong> <small>· {kit.category}</small>
              <small className="block">{kit.summary}</small>
              {!!bound.length && (
                <small className="block">
                  {!enabled
                    ? 'Disabled'
                    : enabled === bound.length
                      ? 'Enabled'
                      : `${enabled} of ${bound.length} enabled`}
                </small>
              )}
            </div>
            {can.admin && !!bound.length && (
              <Button
                aria-label={`${action} ${kit.name}`}
                variant="outline"
                size="sm"
                disabled={!!pending}
                onClick={() => run(toggle(kit.id, !enabled))}
              >
                {pending === kit.id ? 'Saving…' : action}
              </Button>
            )}
            {!current && (
              <Button
                aria-label={`Preview ${kit.name}`}
                variant="outline"
                size="sm"
                onClick={() => select(kit)}
              >
                Preview
                <ChevronRight size={14} />
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
function Preview({ kit, back, install }: { kit: Kit; back: () => void; install: Install }) {
  const { objects } = useWorkspace()
  const can = useCapabilities()
  const [bindings, bind] = useState<Bindings>(() => suggestedBindings(kit, objects))
  const [busy, setBusy] = useState(false)
  const manifest = moduleFor(kit, objects, bindings)
  let reason = ''
  try {
    planModule(manifest, objects)
  } catch (err) {
    reason = err instanceof Error ? err.message : 'Invalid mapping'
  }
  if (!can.admin && Object.keys(bindings).length)
    reason = 'Ask an administrator to attach a module to an existing object.'
  return (
    <div className="stack">
      <div>
        <Button size="sm" variant="ghost" onClick={back}>
          <ArrowLeft />
          Module library
        </Button>
      </div>
      <h3>{kit.name}</h3>
      <p>{kit.summary}</p>
      <small>
        Version {manifest.version} · Existing records, names and views are kept. Only missing properties
        are added.
      </small>
      {manifest.objects.map((d) => {
        const binding = bindings[d.slug]
        const target = objects.find((o) => o.slug === binding?.target)
        return (
          <div className="stack fieldCard" key={d.slug}>
            <div className="row">
              <Glyph def={d} />
              <strong>{d.label}</strong>
            </div>
            <Select
              aria-label={`Destination for ${d.label}`}
              value={binding?.target ?? ''}
              disabled={!can.admin || !!target?.module}
              onValueChange={(slug) => {
                const next = { ...bindings }
                if (!slug) delete next[d.slug]
                else next[d.slug] = { target: slug, from: 0, fields: {} }
                bind(next)
              }}
            >
              {!objects.some((o) => o.slug === d.slug) && <Option value="">Create new object</Option>}
              {objects
                .filter((o) => !o.module || o === target)
                .map((o) => (
                  <Option key={o.slug} value={o.slug}>{`Use ${o.label}`}</Option>
                ))}
            </Select>
            {!binding && (
              <small>
                {d.fields.map((f) => f.label).join(' · ')}
                <br />
                Default view: {d.layout}
              </small>
            )}
            {target && binding && (
              <Disclosure>
                <DisclosureTitle>Map properties</DisclosureTitle>
                {d.fields.map((f) => (
                  <div key={f.key} className="property">
                    <span>{f.label}</span>
                    <Select
                      aria-label={`Map ${d.label} ${f.label}`}
                      value={binding.fields[f.key] ?? f.key}
                      disabled={!!target.module?.fields[f.key]}
                      onValueChange={(k) =>
                        bind({
                          ...bindings,
                          [d.slug]: { ...binding, fields: { ...binding.fields, [f.key]: k } },
                        })
                      }
                    >
                      {!target.fields.some((x) => x.key === f.key) && (
                        <Option value={f.key}>{`Add ${f.label}`}</Option>
                      )}
                      {target.fields
                        .filter((x) => x.type === f.type || x.key === f.key)
                        .map((x) => (
                          <Option key={x.key} value={x.key}>
                            {x.label}
                          </Option>
                        ))}
                    </Select>
                  </div>
                ))}
              </Disclosure>
            )}
          </div>
        )
      })}
      {reason && <small role="alert">{reason}</small>}
      <Button
        disabled={!!reason || busy}
        onClick={() => {
          setBusy(true)
          run(
            install(manifest)
              .then(back)
              .finally(() => setBusy(false)),
          )
        }}
      >
        {busy ? 'Installing…' : `Install ${kit.name}`}
      </Button>
    </div>
  )
}
