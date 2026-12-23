import { useState } from 'react'
import { strToU8 } from 'fflate'
import {
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  FilePicker,
  Input,
  Option,
  Select,
} from '../../packages/ui'
import { definition, slug, type Definition } from '../../packages/contracts'
import { protectedType, recipeError } from '../../packages/contracts/recipes'
import {
  attachFeature,
  availableKey,
  copyModule,
  dependencies,
  extractComponent,
  featureTypes,
  insertComponent,
  updateComponent,
  planModule,
  recipeOf,
  spec,
  type FeatureType,
  type Module,
  type Recipe,
} from '../../packages/module-sdk'
import { Scanner } from './Scanner'
import { download } from './Portability'
import { problem, run } from './store'

export function ScanField({ label, set }: { label: string; set: (v: string) => void }) {
  const [scanning, start] = useState(false)
  return (
    <div>
      <Button size="sm" variant="outline" type="button" onClick={() => start(!scanning)}>
        {scanning ? 'Close scanner' : `Scan ${label}`}
      </Button>
      {scanning && (
        <Scanner
          paused={false}
          onScan={(text) => {
            set(text)
            start(false)
          }}
        />
      )}
    </div>
  )
}
function saveFile(name: string, data: unknown) {
  download(`${name}.json`, strToU8(JSON.stringify(data, null, 2)))
}
function toggle(keys: string[], key: string) {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
}
type Props = { d: Definition; objects: Definition[]; creating: boolean; set: (next: Definition) => void }
export function RecipeEditor({ d, objects, creating, set }: Props) {
  const [type, select] = useState<FeatureType>()
  const [target, choose] = useState('')
  const [label, name] = useState('')
  const [query, search] = useState('')
  const [bindings, map] = useState<Record<string, string>>({})
  const [editing, edit] = useState<string>()
  const r = recipeOf(d)
  const update = (changes: Partial<Recipe>) => set({ ...d, recipe: { ...r, ...changes } })
  const source = objects.find((o) => o.slug === d.slug)
  const issue = recipeError(d) ?? dependencies(d, objects)
  const features = featureTypes.filter(
    (t) =>
      spec(t).title.toLowerCase().includes(query.toLowerCase()) &&
      (spec(t).multiple || !r.features.some((f) => f.type === t)) &&
      (creating || !protectedType(t)),
  )
  const destinations = objects.filter(
    (o) => type && recipeOf(o).features.some((f) => f.type === spec(type).target),
  )
  const draft = { ...d, fields: d.fields.map((p) => ({ ...p, key: p.key || slug(p.label) })) }
  function start(t?: FeatureType) {
    edit(undefined)
    select(t)
    choose('')
    name('')
    map(
      Object.fromEntries(
        draft.fields
          .filter((p) => t && (spec(t).slots[p.key] ?? spec(t).optional?.[p.key]) === p.type)
          .map((p) => [p.key, p.key]),
      ),
    )
  }
  return (
    <Disclosure>
      <DisclosureTitle>Features & components</DisclosureTitle>
      <div className="stack">
        {!!issue && <small role="alert">{issue}</small>}
        {r.features.map((f) => (
          <div className="fieldCard stack" key={f.id}>
            <div className="row wrap">
              <strong className="grow">{f.label ?? spec(f.type).title}</strong>
              {(!protectedType(f.type) || !source) && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`Edit ${f.label ?? spec(f.type).title}`}
                    onClick={() => {
                      edit(f.id)
                      select(f.type)
                      choose(f.target ?? '')
                      name(f.label ?? '')
                      map(f.fields)
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${f.label ?? spec(f.type).title}`}
                    onClick={() => {
                      if (editing === f.id) start()
                      update({
                        features: r.features.filter((x) => x !== f),
                        components: r.components?.map((c) => ({
                          ...c,
                          features: c.features.filter((id) => id !== f.id),
                        })),
                      })
                    }}
                  >
                    Remove
                  </Button>
                </>
              )}
            </div>
            <small>
              {Object.entries(f.fields)
                .map(
                  ([slot, k]) =>
                    `${slot.replaceAll('_', ' ')} → ${d.fields.find((p) => p.key === k)?.label ?? k}`,
                )
                .join(' · ')}
              {f.target ? ` → ${objects.find((o) => o.slug === f.target)?.label ?? f.target}` : ''}
            </small>
          </div>
        ))}
        {!editing && (
          <>
            <label>
              Find features
              <Input
                type="search"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Try timers or barcode"
              />
            </label>
            <Select
              aria-label="Add feature"
              value={type ?? ''}
              onValueChange={(v) => start(featureTypes.find((t) => t === v))}
            >
              <Option value="">Choose a feature</Option>
              {features.map((t) => (
                <Option key={t} value={t}>
                  {spec(t).title}
                </Option>
              ))}
            </Select>
          </>
        )}
        {type && (
          <div className="fieldCard stack">
            <strong>{spec(type).title}</strong>
            {spec(type).target && (
              <label>
                Destination
                <Select aria-label="Feature destination" value={target} onValueChange={choose}>
                  <Option value="">Choose destination</Option>
                  {destinations.map((o) => (
                    <Option key={o.slug} value={o.slug}>
                      {o.label}
                    </Option>
                  ))}
                </Select>
                {!destinations.length && (
                  <small>Add a collection with the {spec(type).target} feature first.</small>
                )}
              </label>
            )}
            {Object.entries({ ...spec(type).slots, ...spec(type).optional }).map(([slot, kind]) => (
              <label key={slot}>
                {slot.replaceAll('_', ' ')}
                <Select
                  aria-label={`Map ${slot}`}
                  value={bindings[slot] ?? ''}
                  onValueChange={(k) => map({ ...bindings, [slot]: k })}
                >
                  <Option value="">
                    {spec(type).optional?.[slot] ? 'Not mapped' : `Create ${kind} property`}
                  </Option>
                  {draft.fields
                    .filter((p) => p.type === kind && p.key)
                    .map((p) => (
                      <Option key={p.key} value={p.key}>
                        {p.label}
                      </Option>
                    ))}
                </Select>
              </label>
            ))}
            <label>
              Feature label
              <Input
                value={label}
                placeholder={spec(type).title}
                onChange={(e) => name(e.target.value)}
              />
            </label>
            <Button
              type="button"
              disabled={!d.slug || (!!spec(type).target && !target)}
              onClick={() => {
                try {
                  set(attachFeature(draft, type, bindings, target || undefined, label, editing))
                  start()
                  search('')
                } catch {
                  problem(
                    'Check the collection name, field types, options and mappings. Choose each property once.',
                  )
                }
              }}
            >
              {editing ? 'Update feature' : 'Add feature'}
            </Button>
            {editing && (
              <Button type="button" variant="ghost" onClick={() => start()}>
                Cancel edit
              </Button>
            )}
          </div>
        )}
        <Disclosure>
          <DisclosureTitle>Card summary & photos</DisclosureTitle>
          <label>
            Photo shape
            <Select
              value={r.photo ?? 'product'}
              onValueChange={(v) =>
                update({ photo: v === 'avatar' || v === 'landscape' ? v : 'product' })
              }
            >
              <Option value="product">Product</Option>
              <Option value="avatar">Avatar</Option>
              <Option value="landscape">Landscape</Option>
            </Select>
          </label>
          <small>Choose up to four properties in display order.</small>
          {draft.fields
            .filter((p) => p.key)
            .map((p) => (
              <label key={p.key} className="row">
                <Checkbox
                  checked={!!r.summary?.includes(p.key)}
                  disabled={r.summary?.length === 4 && !r.summary.includes(p.key)}
                  onChange={() => update({ summary: toggle(r.summary ?? [], p.key) })}
                />
                {p.label}
              </label>
            ))}
        </Disclosure>
        <Disclosure>
          <DisclosureTitle>Form layout</DisclosureTitle>
          <small>
            Select properties in the order they should appear first. Compact fields can share a row.
          </small>
          {draft.fields
            .filter((p) => p.key)
            .map((p) => (
              <div key={p.key} className="row wrap">
                <label className="row grow">
                  <Checkbox
                    checked={!!r.order?.includes(p.key)}
                    onChange={() => update({ order: toggle(r.order ?? [], p.key) })}
                  />
                  {r.order?.includes(p.key) ? `${r.order.indexOf(p.key) + 1}. ` : ''}
                  {p.label}
                </label>
                <label className="row">
                  <Checkbox
                    aria-label={`Compact ${p.label}`}
                    checked={!!r.brief?.includes(p.key)}
                    onChange={() => update({ brief: toggle(r.brief ?? [], p.key) })}
                  />
                  Compact
                </label>
              </div>
            ))}
        </Disclosure>
        <Disclosure>
          <DisclosureTitle>New record defaults</DisclosureTitle>
          <small>Prefill the creation form. Leave a value blank to use the feature default.</small>
          {draft.fields
            .filter(
              (p) =>
                p.key &&
                [
                  'text',
                  'select',
                  'status',
                  'timezone',
                  'number',
                  'percentage',
                  'rating',
                  'date',
                  'time',
                  'checkbox',
                ].includes(p.type) &&
                !r.features.some((f) => protectedType(f.type) && f.fields['status'] === p.key),
            )
            .map((p) => {
              const value = String(r.defaults?.[p.key] ?? '')
              function change(raw: string) {
                const defaults = { ...r.defaults }
                if (!raw) delete defaults[p.key]
                else
                  defaults[p.key] =
                    p.type === 'checkbox'
                      ? raw === 'true'
                      : ['number', 'rating', 'percentage'].includes(p.type)
                        ? Number(raw)
                        : raw
                update({ defaults })
              }
              return (
                <label key={p.key}>
                  {p.label}
                  {p.type === 'select' || p.type === 'status' || p.type === 'checkbox' ? (
                    <Select aria-label={`Default ${p.label}`} value={value} onValueChange={change}>
                      <Option value="">Use feature default</Option>
                      {(p.type === 'checkbox' ? ['true', 'false'] : p.options).map((v) => (
                        <Option key={v} value={v}>
                          {v}
                        </Option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      aria-label={`Default ${p.label}`}
                      type={
                        p.type === 'timezone'
                          ? 'text'
                          : ['date', 'time', 'text'].includes(p.type)
                            ? p.type
                            : 'number'
                      }
                      step="any"
                      value={value}
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                </label>
              )
            })}
        </Disclosure>
        <Components d={draft} set={set} objects={objects} />
      </div>
    </Disclosure>
  )
}

function Components({ d, objects, set }: Omit<Props, 'creating'>) {
  const r = recipeOf(d)
  const [title, name] = useState('')
  const [parent, nest] = useState('')
  const [fields, pick] = useState<string[]>([])
  const [features, include] = useState<string[]>([])
  const [prefix, change] = useState('')
  const [part, select] = useState<Definition>()
  const [bindings, bind] = useState<Record<string, string>>({})
  const [editing, edit] = useState('')
  const library = objects.flatMap(
    (o) => recipeOf(o).components?.map((c) => ({ o, c, id: `${o.slug}:${c.id}` })) ?? [],
  )
  const [choice, choose] = useState('')
  const components = r.components ?? []
  const root = part?.recipe?.components?.find((c) => !c.parent)
  const installed = components.find((c) => c.id === `${slug(prefix)}_${root?.id}`)
  let preview: Definition | undefined,
    issue = ''
  if (part && slug(prefix)) {
    try {
      preview = (installed ? updateComponent : insertComponent)(d, part, slug(prefix), bindings)
      issue = dependencies(preview, objects) ?? ''
    } catch (e) {
      issue =
        e instanceof Error && e.name !== 'ZodError'
          ? e.message
          : 'Check for duplicate properties, incompatible features or long names.'
    }
  }
  return (
    <>
      <Disclosure>
        <DisclosureTitle>Save a component</DisclosureTitle>
        <div className="stack">
          {components.length > 0 && (
            <Select
              aria-label="Component to revise"
              value={editing}
              onValueChange={(id) => {
                const c = components.find((x) => x.id === id)
                edit(id)
                name(c?.name ?? '')
                pick(c?.fields ?? [])
                include(c?.features ?? [])
                nest(c?.parent ?? '')
              }}
            >
              <Option value="">New component</Option>
              {components.map((c) => (
                <Option key={c.id} value={c.id}>{`Revise ${c.name} v${c.version}`}</Option>
              ))}
            </Select>
          )}
          <label>
            Component name
            <Input value={title} onChange={(e) => name(e.target.value)} placeholder="Inspection" />
          </label>
          {!!components.length && (
            <Select aria-label="Parent component" value={parent} onValueChange={nest}>
              <Option value="">Top level</Option>
              {components.map((c) => (
                <Option key={c.id} value={c.id}>
                  {c.name}
                </Option>
              ))}
            </Select>
          )}
          {d.fields
            .filter((p) => p.key)
            .map((p) => (
              <label key={p.key} className="row">
                <Checkbox
                  checked={fields.includes(p.key)}
                  onChange={() => pick(toggle(fields, p.key))}
                />
                {p.label}
              </label>
            ))}
          {r.features.map((f) => (
            <label key={f.id} className="row">
              <Checkbox
                checked={features.includes(f.id)}
                onChange={() => include(toggle(features, f.id))}
              />
              {f.label ?? spec(f.type).title}
            </label>
          ))}
          <small>
            Feature properties are included automatically. Save the collection to publish to the
            workspace.
          </small>
          <Button
            type="button"
            disabled={!slug(title) || !(fields.length || features.length)}
            onClick={() => {
              const id =
                editing ||
                availableKey(
                  slug(title),
                  components.map((c) => c.id),
                )
              const version = (components.find((c) => c.id === id)?.version ?? 0) + 1
              const next = {
                ...d,
                recipe: {
                  ...r,
                  components: [
                    ...components.filter((c) => c.id !== id),
                    { id, name: title, version, fields, features, parent: parent || undefined },
                  ],
                },
              }
              const error = recipeError(next)
              if (error) {
                problem(error)
                return
              }
              set(next)
              name('')
              pick([])
              include([])
              nest('')
              edit('')
            }}
          >
            {editing ? 'Save next version' : 'Save component'}
          </Button>
        </div>
      </Disclosure>
      {components.map((c) => (
        <div key={c.id} className="row wrap">
          <strong className="grow">
            {c.name} · v{c.version}
          </strong>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => saveFile(c.id, extractComponent(d, c.id))}
          >
            Export component
          </Button>
        </div>
      ))}
      <Disclosure>
        <DisclosureTitle>Reuse a component</DisclosureTitle>
        <div className="stack">
          <Select
            aria-label="Workspace components"
            value={choice}
            onValueChange={(v) => {
              choose(v)
              bind({})
              const item = library.find((x) => x.id === v)
              select(item && extractComponent(item.o, item.c.id))
            }}
          >
            <Option value="">Choose component</Option>
            {library.map(({ o, c, id }) => (
              <Option key={id} value={id}>{`${o.label} · ${c.name} v${c.version}`}</Option>
            ))}
          </Select>
          <label>
            Import component
            <FilePicker
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file)
                  run(
                    file.text().then((text) => {
                      select(definition.parse(JSON.parse(text)))
                      choose('')
                      bind({})
                    }),
                  )
              }}
            />
          </label>
          {part && (
            <>
              <small>{part.fields.map((f) => f.label).join(' · ')}</small>
              <label>
                Instance name
                <Input value={prefix} onChange={(e) => change(e.target.value)} placeholder="Annual" />
              </label>
              {part.fields.map((f) => (
                <label key={f.key}>
                  {f.label}
                  <Select
                    aria-label={`Bind ${f.label}`}
                    value={bindings[f.key] ?? ''}
                    onValueChange={(k) => bind({ ...bindings, [f.key]: k })}
                  >
                    <Option value="">Use instance property</Option>
                    {d.fields
                      .filter((p) => p.type === f.type && p.key)
                      .map((p) => (
                        <Option key={p.key} value={p.key}>
                          {p.label}
                        </Option>
                      ))}
                  </Select>
                </label>
              ))}
              {issue && <small role="alert">{issue}</small>}
              {preview && !issue && (
                <small>
                  {installed ? `v${installed.version} → v${root?.version} · ` : ''}
                  {preview.fields.length - d.fields.length} new{' '}
                  {preview.fields.length - d.fields.length === 1 ? 'property' : 'properties'} ·{' '}
                  {recipeOf(preview).features.length - r.features.length} new{' '}
                  {recipeOf(preview).features.length - r.features.length === 1 ? 'feature' : 'features'}
                </small>
              )}
              <Button
                type="button"
                disabled={!preview || !!issue}
                onClick={() => {
                  if (preview) {
                    set(preview)
                    change('')
                    select(undefined)
                    choose('')
                    bind({})
                  }
                }}
              >
                {installed ? 'Update component' : 'Insert component'}
              </Button>
            </>
          )}
        </div>
      </Disclosure>
    </>
  )
}

export function ModuleBuilder({
  objects,
  install,
}: {
  objects: Definition[]
  install: (data: Module) => Promise<void>
}) {
  const [title, name] = useState('')
  const [selected, choose] = useState<string[]>([])
  const [collections, rename] = useState<Record<string, string>>({})
  const [properties, remap] = useState<Record<string, Record<string, string>>>({})
  const [busy, wait] = useState(false)
  const id = slug(title)
  const source = objects.filter((o) => selected.includes(o.slug))
  let manifest: Module | undefined,
    issue = ''
  if (id && source.length) {
    try {
      if (objects.some((o) => o.module?.id === id)) throw Error('Choose a new module name.')
      const names = Object.fromEntries(
        source.map((o) => [o.slug, slug(collections[o.slug] ?? '') || `${id}_${o.slug}`]),
      )
      const keys = Object.fromEntries(
        source.map((o) => [
          o.slug,
          Object.fromEntries(
            o.fields.map((p) => [p.key, slug(properties[o.slug]?.[p.key] ?? '') || p.key]),
          ),
        ]),
      )
      manifest = copyModule(title, id, source, names, keys)
      for (const d of manifest.objects) d.label = source.length === 1 ? title : `${title} · ${d.label}`
      const planned = planModule(manifest, objects)
      for (const d of planned) {
        const error = dependencies(d, [...objects, ...planned])
        if (error) throw Error(error)
      }
    } catch (e) {
      issue =
        e instanceof Error && e.name !== 'ZodError'
          ? e.message
          : 'Choose distinct collection and property keys of up to 63 characters.'
    }
  }
  return (
    <Disclosure>
      <DisclosureTitle>Create a module or duplicate collections</DisclosureTitle>
      <div className="stack">
        <label>
          Module name
          <Input value={title} onChange={(e) => name(e.target.value)} />
        </label>
        <small>
          Copy configuration only. Include linked collections to give them independent copies too.
        </small>
        <Select
          aria-label="Start from module"
          value=""
          onValueChange={(v) => choose(objects.filter((o) => o.module?.id === v).map((o) => o.slug))}
        >
          <Option value="">Select a whole module</Option>
          {[...new Set(objects.flatMap((o) => (o.module ? [o.module.id] : [])))].map((k) => (
            <Option key={k} value={k}>
              {k}
            </Option>
          ))}
        </Select>
        <div className="recipeList">
          {objects.map((o) => (
            <label key={o.slug} className="row">
              <Checkbox
                checked={selected.includes(o.slug)}
                onChange={() => choose(toggle(selected, o.slug))}
              />
              {o.label}
            </label>
          ))}
        </div>
        {!!source.length && (
          <Disclosure>
            <DisclosureTitle>Customize copy keys</DisclosureTitle>
            <small>
              Change the keys used by the API. Linked collections and feature mappings will follow.
            </small>
            {source.map((o) => (
              <Disclosure key={o.slug}>
                <DisclosureTitle>
                  {o.label} · {o.slug}
                </DisclosureTitle>
                <div className="stack">
                  <label>
                    Collection key
                    <Input
                      value={collections[o.slug] ?? ''}
                      placeholder={`${id}_${o.slug}`}
                      onChange={(e) => rename({ ...collections, [o.slug]: e.target.value })}
                    />
                  </label>
                  {o.fields.map((p) => (
                    <label key={p.key}>
                      {p.label}
                      <Input
                        aria-label={`Copy key for ${o.label} ${p.label}`}
                        value={properties[o.slug]?.[p.key] ?? ''}
                        placeholder={p.key}
                        onChange={(e) =>
                          remap({
                            ...properties,
                            [o.slug]: { ...properties[o.slug], [p.key]: e.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </Disclosure>
            ))}
          </Disclosure>
        )}
        {issue && <small role="alert">{issue}</small>}
        {manifest && !issue && (
          <>
            <strong>Preview</strong>
            {manifest.objects.map((o) => (
              <small key={o.slug}>
                {o.label} · {o.slug} · {o.fields.length} properties ·{' '}
                {recipeOf(o)
                  .features.map((f) => spec(f.type).title)
                  .join(', ') || o.layout}
              </small>
            ))}
            <div className="row wrap">
              <Button
                disabled={busy}
                onClick={() => {
                  if (manifest) {
                    wait(true)
                    run(
                      install(manifest)
                        .then(() => {
                          choose([])
                          name('')
                          rename({})
                          remap({})
                        })
                        .finally(() => wait(false)),
                    )
                  }
                }}
              >
                Create module
              </Button>
              <Button variant="outline" onClick={() => saveFile(id, manifest)}>
                Export module
              </Button>
            </div>
          </>
        )}
      </div>
    </Disclosure>
  )
}
