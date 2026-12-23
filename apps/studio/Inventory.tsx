import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ImagePlus, Minus, PackageOpen, Plus, Printer, ScanBarcode, Sparkles } from 'lucide-react'
import {
  Action,
  Button,
  Checkbox,
  Disclosure,
  DisclosureTitle,
  FilePicker,
  Form,
  IconButton,
  Input,
  Option,
  SearchPicker,
  Select,
  Textarea,
} from '../../packages/ui'
import { hierarchyEnabled, type Definition, type Entry } from '../../packages/contracts'
import { ancestors } from '../../packages/contracts/hierarchy'
import { mapped, readField } from '../../packages/contracts/productivity'
import {
  inventoryData,
  inventoryItem,
  labelURL,
  matchBarcode,
  parseScan,
  placeType,
  placeTypes,
  productCode,
  type InventoryDraft,
  type InventoryItem,
  type PhotoDraft,
} from '../../packages/contracts/inventory'
import { findFeature, selectFeature } from '../../packages/contracts/features'
import { useCapabilities } from './Capabilities'
import { Scanner } from './Scanner'
import {
  acceptRecord,
  active,
  activeById,
  api,
  close,
  Glyph,
  openRecord,
  problem,
  run,
  show,
  update,
  useStatus,
  useWorkspace,
} from './store'

const titles = {
  scan: 'Scan inventory',
  photo: 'Add from a photo',
  details: 'Fill in from a photo',
  label: 'Print labels',
}
type Mode = keyof typeof titles
const modeOf = (arg: string): Mode => {
  const mode = arg.split(':')[0]
  return mode === 'photo' || mode === 'details' || mode === 'label' ? mode : 'scan'
}
export const inventoryTitle = (arg: string) => titles[modeOf(arg)]
const open = (d: Definition, mode: Mode, id = '') => show('inventory', `${mode}:${id}:${d.slug}`)

function useInventory(kind?: string) {
  const w = useWorkspace()
  const can = useCapabilities()
  const d =
    selectFeature(w.objects, 'assets', kind) ??
    selectFeature(w.objects, 'recognition', kind) ??
    selectFeature(w.objects, 'containers', kind) ??
    selectFeature(w.objects, 'labels', kind)
  const usable = !!d && can.allow(d.slug, 'records.read') && can.fullRead(d.slug)
  return { w, can, d: usable ? d : undefined }
}
function pathOf(rows: readonly Entry[], r: Entry) {
  return [...ancestors(rows, r), r].map((x) => x.title).join(' / ')
}
export function InventoryActions({
  d: input,
  r,
  ready = true,
}: {
  d: Definition
  r?: Entry
  ready?: boolean
}) {
  const { w, can, d } = useInventory(input.slug)
  if (!d) return null
  const inside = r ? active(w, d.slug).filter((x) => x.parent === r.id) : []
  const holds = !r || placeType(d, r) !== 'Item' || inside.length > 0
  const create = can.createKind(d.slug) && (!r || can.field(d.slug, '$parent'))
  return (
    <>
      <div className="row wrap my-3 inventoryActions">
        {create && holds && (
          <>
            {findFeature(d, 'assets') && (
              <Button onClick={() => open(d, 'scan', r?.id)}>
                <ScanBarcode />
                {r ? 'Scan into this' : 'Scan'}
              </Button>
            )}
            {findFeature(d, 'recognition') && (
              <Button variant="outline" onClick={() => open(d, 'photo', r?.id)}>
                <ImagePlus />
                Add from photo
              </Button>
            )}
          </>
        )}
        {r && !holds && can.edit(r.id) && findFeature(d, 'recognition') && (
          <Button variant="outline" disabled={!ready} onClick={() => open(d, 'details', r.id)}>
            <Sparkles />
            Fill in from photo
          </Button>
        )}
        {findFeature(d, 'labels') && (
          <Button variant="outline" onClick={() => open(d, 'label', r?.id)}>
            <Printer />
            {r ? 'Print label' : 'Labels'}
          </Button>
        )}
      </div>
      {r && holds && findFeature(d, 'containers') && <Contents d={d} rows={inside} />}
    </>
  )
}
// What is inside comes before the property list, so nobody scrolls past it with a box in hand.
function Contents({ d, rows }: { d: Definition; rows: Entry[] }) {
  const [all, expand] = useState(false)
  const sorted = rows.toSorted((a, b) => a.title.localeCompare(b.title))
  return (
    <section className="inventoryContents" aria-label="Inside">
      <strong>
        {rows.length} {rows.length === 1 ? 'thing' : 'things'} inside
      </strong>
      {sorted.slice(0, all ? undefined : 8).map((x) => {
        const photo = readField(d, x, 'photo')
        const count = Number(x.data[mapped(d, 'quantity')] ?? 1)
        return (
          <Action key={x.id} className="row" onClick={() => openRecord(x.id)}>
            {photo ? <img src={photo} alt="" loading="lazy" /> : <Glyph record={x} tile size={18} />}
            <span className="grow min-w-0 break-words">{x.title}</span>
            {count > 1 && <small>×{count}</small>}
          </Action>
        )
      })}
      {!all && rows.length > 8 && (
        <Button variant="ghost" onClick={() => expand(true)}>
          Show all {rows.length}
        </Button>
      )}
    </section>
  )
}
/** The on-screen keyboard covers fixed layouts on iPhone. Fit the tool to what is still visible. */
function useVisibleHeight() {
  useEffect(() => {
    const view = window.visualViewport
    if (!view) return
    const style = document.documentElement.style
    const fit = () => {
      // Pinch zoom also shrinks this viewport. Leave the layout alone for that.
      if (view.scale > 1.01) return
      style.setProperty('--visible-height', `${view.height}px`)
      style.setProperty('--visible-top', `${view.offsetTop}px`)
    }
    fit()
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => {
      view.removeEventListener('resize', fit)
      view.removeEventListener('scroll', fit)
      style.removeProperty('--visible-height')
      style.removeProperty('--visible-top')
    }
  }, [])
}
export function Inventory({ arg }: { arg: string }) {
  useVisibleHeight()
  const { w, can, d } = useInventory(arg.split(':')[2])
  const mode = modeOf(arg)
  const id = arg.split(':')[1] ?? ''
  if (!d || !findFeature(d, mode === 'label' ? 'labels' : mode === 'scan' ? 'assets' : 'recognition'))
    return <p>Enable this collection and its inventory tools in Settings → Modules first.</p>
  const r = id ? activeById(w, id, d.slug) : undefined
  if (id && !r) return <p>This record is unavailable.</p>
  if (mode === 'label') return <Labels d={d} r={r} />
  if (mode === 'details')
    return r && can.edit(r.id) ? <Details d={d} r={r} /> : <p>You can’t edit this item.</p>
  if (!can.createKind(d.slug)) return <p>You can’t add inventory.</p>
  return mode === 'photo' ? <PhotoTool d={d} start={id} /> : <ScanTool d={d} start={id} />
}

/** One key per distinct request, so a retry after a lost response never adds twice. */
function useAdd(kind: string) {
  const last = useRef({ body: '', key: '' })
  return async (input: Parameters<typeof api.addInventory>[0]) => {
    const body = JSON.stringify(input)
    if (last.current.body !== body) last.current = { body, key: crypto.randomUUID() }
    const { records } = await api.addInventory({ ...input, kind }, last.current.key)
    last.current = { body: '', key: '' }
    records.forEach(acceptRecord)
    return records
  }
}
/** Re-encoding drops location and camera metadata and keeps the upload small. */
async function shrink(file: File) {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw Error('Choose a JPEG, PNG or WebP photo.')
  })
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw Error('This browser could not prepare the photo.')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  if (!blob) throw Error('This browser could not prepare the photo.')
  return new File([blob], 'inventory.jpg', { type: 'image/jpeg' })
}
type Photo = { file: File; url: string }
function usePhoto() {
  const [photo, set] = useState<Photo>()
  const uploaded = useRef<{ file: File; url: string } | null>(null)
  useEffect(
    () => () => {
      if (photo) URL.revokeObjectURL(photo.url)
    },
    [photo],
  )
  return {
    photo,
    choose: async (file: File) => {
      const small = await shrink(file)
      set({ file: small, url: URL.createObjectURL(small) })
    },
    // Upload only when the item is saved, and only once if saving is retried.
    upload: async () => {
      if (!photo) return undefined
      if (uploaded.current?.file !== photo.file)
        uploaded.current = { file: photo.file, url: await api.upload(photo.file) }
      return uploaded.current.url
    },
  }
}
function PhotoButtons({
  photo,
  choose,
  disabled,
}: {
  photo: Photo | undefined
  choose: (file: File) => Promise<void>
  disabled: boolean
}) {
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const pick = (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (file) run(choose(file))
  }
  return (
    <div className="stack">
      {photo && <img className="inventoryPhoto" src={photo.url} alt="Selected" />}
      <div className="row wrap">
        <FilePicker
          hidden
          ref={camera}
          aria-label="Take a photo"
          accept="image/*"
          capture="environment"
          onChange={(e) => pick(e.currentTarget)}
        />
        <FilePicker
          hidden
          ref={library}
          aria-label="Choose a photo"
          accept="image/*"
          onChange={(e) => pick(e.currentTarget)}
        />
        <Button
          type="button"
          className="takePhoto"
          variant="outline"
          disabled={disabled}
          onClick={() => camera.current?.click()}
        >
          Take photo
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => library.current?.click()}
        >
          {photo ? 'Replace photo' : 'Choose photo'}
        </Button>
      </div>
    </div>
  )
}
function ReadButton({
  photo,
  busy,
  read,
  children,
}: {
  photo: Photo | undefined
  busy: boolean
  read: () => void
  children: string
}) {
  const can = useCapabilities()
  const status = useStatus()
  if (!can.global('ai.ask') || !status) return null
  if (!status.vision)
    return <small>To fill this in with AI, choose a photo model in Settings → AI & search.</small>
  if (!photo) return null
  return (
    <div className="stack readPhoto">
      <Button type="button" disabled={busy} onClick={read}>
        <Sparkles />
        {busy ? 'Reading photo…' : children}
      </Button>
      <small>Sends this photo to {status.vision}. Review the result before saving.</small>
    </div>
  )
}
function Destination({ d, value, set }: { d: Definition; value: string; set: (id: string) => void }) {
  const w = useWorkspace()
  const rows = active(w, d.slug)
  const items = useMemo(() => {
    const parents = new Set(rows.map((r) => r.parent))
    return rows
      .filter((r) => r.id === value || placeType(d, r) !== 'Item' || parents.has(r.id))
      .map((r) => ({ id: r.id, title: pathOf(rows, r) }))
      .sort((a, b) => a.title.localeCompare(b.title))
  }, [rows, d, value])
  return (
    <div className="stack destination">
      <span className="muted">Put things in</span>
      <SearchPicker
        label="Destination"
        items={items}
        selected={value ? [value] : []}
        onSelect={set}
        clearLabel="No box or place"
      />
    </div>
  )
}

type Step = { matches: Entry['id'][] } | { create: string } | null
function ScanTool({ d, start }: { d: Definition; start: string }) {
  const w = useWorkspace()
  const can = useCapabilities()
  const add = useAdd(d.slug)
  const [place, choose] = useState(start)
  const [step, go] = useState<Step>(null)
  const [text, type] = useState('')
  const [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const rows = active(w, d.slug)
  const here = place ? activeById(w, place, d.slug) : undefined
  const contents = here ? rows.filter((r) => r.parent === here.id) : []
  function enter(r: Entry) {
    choose(r.id)
    go(null)
    toast.success(`Now adding to ${r.title}`)
  }
  function scan(value: string) {
    const result = parseScan(value, location.origin)
    if (!result) return void toast.error('That code can’t be used.')
    if ('record' in result) {
      const r = activeById(w, result.record)
      if (!r) return void toast.error('This label’s record is unavailable.')
      if (r.kind !== d.slug) return openRecord(r.id)
      return placeType(d, r) === 'Item' ? go({ matches: [r.id] }) : enter(r)
    }
    const found = matchBarcode(d, rows, result.code)
    const only = found.length === 1 ? found[0] : undefined
    if (only && placeType(d, only) !== 'Item') enter(only)
    else go(found.length ? { matches: found.map((r) => r.id) } : { create: result.code })
  }
  function act(action: Promise<unknown>, message: string) {
    wait(true)
    run(
      action
        .then(() => {
          toast.success(message)
          go(null)
          if (matchMedia('(pointer: fine)').matches) input.current?.focus()
        })
        .finally(() => wait(false)),
    )
  }
  const creating = step && 'create' in step ? step : undefined
  const matches =
    step && 'matches' in step ? step.matches.flatMap((id) => activeById(w, id, d.slug) ?? []) : undefined
  const quantity = mapped(d, 'quantity')
  return (
    <div className="stack inventoryTool">
      {!creating && <Destination d={d} value={here?.id ?? ''} set={choose} />}
      <Scanner paused={!!step} onScan={scan} />
      {!creating && (
        // Most USB readers type the code and press Enter. Keep this field ready between scans.
        <Form
          className="row scanEntry"
          onSubmit={(e) => {
            e.preventDefault()
            const value = text
            type('')
            if (value.trim()) scan(value)
          }}
        >
          <Input
            ref={input}
            autoFocus={matchMedia('(pointer: fine)').matches}
            aria-label="Barcode"
            placeholder="Scan or type a barcode"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="go"
            value={text}
            onChange={(e) => type(e.target.value)}
          />
          <Button disabled={!text.trim()}>Find</Button>
        </Form>
      )}
      {matches && (
        <div className="stack" role="status">
          {matches.map((r) => {
            const count = Number(r.data[quantity] ?? 1)
            return (
              <div key={r.id} className="panel stack">
                <div className="row">
                  <Glyph record={r} />
                  <div className="grow min-w-0">
                    <strong className="break-words">{r.title}</strong>
                    <small className="block break-words">
                      Quantity {count} · {pathOf(rows, r)}
                    </small>
                  </div>
                </div>
                <div className="row wrap">
                  <Button onClick={() => openRecord(r.id)}>Open</Button>
                  {can.edit(r.id) &&
                    can.field(d.slug, quantity) &&
                    [1, -1].map(
                      (step) =>
                        count + step > 0 && (
                          <Button
                            key={step}
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              act(
                                update(r, { data: { ...r.data, [quantity]: count + step } }),
                                `${r.title}: ${count + step}`,
                              )
                            }
                          >
                            {step > 0 ? 'Add one' : 'Remove one'}
                          </Button>
                        ),
                    )}
                  {here && r.parent !== here.id && r.id !== here.id && can.move(d.slug, r.id) && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        act(
                          update(r, {
                            parent: here.id,
                            ...(hierarchyEnabled(d) ? { folderPath: here.folderPath ?? '' } : {}),
                          }),
                          `Moved to ${here.title}`,
                        )
                      }
                    >
                      Move to {here.title}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          <Button variant="ghost" onClick={() => go(null)}>
            Scan another
          </Button>
        </div>
      )}
      {creating && (
        <ItemForm
          key={creating.create}
          d={d}
          code={creating.create}
          submit={here ? `Add to ${here.title}` : 'Add item'}
          cancel={() => go(null)}
          save={async (item) => {
            const [r] = await add({ parent: here?.id ?? null, items: [item] })
            go(null)
            // A new box is usually about to be filled.
            if (r && item.type !== 'Item') choose(r.id)
            toast.success(`Added ${item.title}`)
          }}
        />
      )}
      {!step && (
        <div className="row wrap">
          <Button variant="outline" onClick={() => go({ create: '' })}>
            <Plus />
            Add without a barcode
          </Button>
          <Button
            variant="outline"
            disabled={!findFeature(d, 'recognition')}
            onClick={() => open(d, 'photo', here?.id)}
          >
            <ImagePlus />
            Add from photo
          </Button>
        </div>
      )}
      {!step && here && (
        <section className="stack" aria-label={`Inside ${here.title}`}>
          <div className="row between">
            <strong className="min-w-0 break-words">
              {contents.length} in {here.title}
            </strong>
            <Button size="sm" variant="ghost" onClick={() => openRecord(here.id)}>
              <PackageOpen />
              Open
            </Button>
          </div>
          {contents.slice(0, 8).map((r) => (
            <small key={r.id} className="break-words">
              {r.title}
            </small>
          ))}
          {contents.length > 8 && <small>And {contents.length - 8} more</small>}
        </section>
      )}
    </div>
  )
}

const extras = [
  ['category', 'Category', 'category'],
  ['brand', 'Brand', 'brand'],
  ['model', 'Model', 'model'],
  ['serial', 'Serial number', 'serial_number'],
] as const
type Values = Partial<
  Record<'title' | 'type' | 'quantity' | 'barcode' | 'notes' | (typeof extras)[number][0], string>
>
function draftValues(x: PhotoDraft['items'][number]): Values {
  return Object.fromEntries(
    Object.entries(x).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
  )
}
const filled = (v: Values): Values => Object.fromEntries(Object.entries(v).filter(([, x]) => x))
function parseItem(v: Values, photo?: string): InventoryItem {
  if (v.title && productCode(v.title.trim()))
    throw Error('That looks like a barcode. Enter a name for this item.')
  const { quantity, ...rest } = filled(v)
  const parsed = inventoryItem.safeParse({
    ...rest,
    ...(quantity ? { quantity: Number(quantity) } : {}),
    ...(photo ? { photo } : {}),
  })
  if (!parsed.success)
    throw Error(
      parsed.error.issues.some((x) => x.path[0] === 'quantity')
        ? 'Use a whole quantity of 1 or more.'
        : 'Check the item’s name and details.',
    )
  return parsed.data
}
function ItemForm({
  d,
  code = '',
  initial,
  submit,
  save,
  cancel,
  existingPhoto = false,
}: {
  d: Definition
  code?: string
  initial?: Values
  submit: string
  save: (item: InventoryItem) => Promise<void>
  cancel: () => void
  existingPhoto?: boolean
}) {
  const can = useCapabilities()
  const status = useStatus()
  const { photo, choose, upload } = usePhoto()
  const [edits, edit] = useState<Values>({})
  const [found, suggest] = useState<Values>({})
  const [busy, wait] = useState(false)
  const [replace, setReplace] = useState(false)
  const lookup = useQuery({
    queryKey: ['product', d.slug, code],
    queryFn: () => api.lookupBarcode(code, d.slug),
    enabled: !!findFeature(d, 'assets') && !!status?.productLookup && productCode(code),
    staleTime: Infinity,
    retry: false,
  })
  const product = lookup.data?.product
  // Suggestions only fill gaps. Anything typed or already saved always wins.
  const suggested: Values = {
    type: 'Item',
    quantity: initial?.quantity ?? '1',
    ...filled(found),
    ...(product
      ? filled({ title: product.title, brand: product.brand ?? '', model: product.model ?? '' })
      : {}),
    barcode: code,
    ...filled(initial ?? {}),
  }
  const values: Values = { ...suggested, ...edits }
  const set = (k: keyof Values) => (e: { target: { value: string } }) =>
    edit((x) => ({ ...x, [k]: e.target.value }))
  const keepPhoto = can.allow(d.slug, 'files.upload') && can.field(d.slug, mapped(d, 'photo'))
  async function working(action: () => Promise<void>) {
    wait(true)
    try {
      await action()
    } catch (error) {
      problem(error)
    } finally {
      wait(false)
    }
  }
  return (
    <Form
      className="stack recordForm itemForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        void working(async () => {
          const item = parseItem(values)
          const url = keepPhoto && (!existingPhoto || replace) ? await upload() : undefined
          await save(url ? { ...item, photo: url } : item)
        })
      }}
    >
      <PhotoButtons
        photo={photo}
        choose={(file) =>
          working(async () => {
            await choose(file)
            suggest({})
            setReplace(false)
          })
        }
        disabled={busy}
      />
      {photo && keepPhoto && existingPhoto && (
        <label className="row">
          <Checkbox checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          Replace the saved photo
        </label>
      )}
      {findFeature(d, 'recognition') && (
        <ReadButton
          photo={photo}
          busy={busy}
          read={() =>
            void working(async () => {
              if (!photo) return
              const [item] = (await api.readInventoryPhoto(photo.file, 'item', d.slug)).items
              suggest(item ? draftValues(item) : {})
              if (!item) toast.error('Nothing recognizable in this photo.')
            })
          }
        >
          Fill in details
        </ReadButton>
      )}
      {lookup.isFetching && <small role="status">Looking up this barcode…</small>}
      {lookup.error && <small role="status">{lookup.error.message}</small>}
      {lookup.data && !product && <small role="status">No product found. Enter a name.</small>}
      <label>
        Name
        <Input
          required
          maxLength={300}
          autoFocus={matchMedia('(pointer: fine)').matches}
          value={values.title ?? ''}
          onChange={set('title')}
        />
      </label>
      <div className="grid gap-3 grid-cols-2">
        <label>
          Type
          <Select
            aria-label="Type"
            value={values.type ?? 'Item'}
            onValueChange={(value) => edit((x) => ({ ...x, type: value }))}
          >
            {placeTypes.map((x) => (
              <Option key={x}>{x}</Option>
            ))}
          </Select>
        </label>
        <label>
          Quantity
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            max={1000000}
            step={1}
            value={values.quantity ?? ''}
            onChange={set('quantity')}
          />
        </label>
      </div>
      <label>
        Barcode
        <Input
          maxLength={300}
          autoComplete="off"
          autoCapitalize="none"
          value={values.barcode ?? ''}
          onChange={set('barcode')}
        />
      </label>
      <Disclosure open={extras.some(([k]) => !!suggested[k]) || undefined}>
        <DisclosureTitle>More details</DisclosureTitle>
        <div className="stack mt-2">
          {extras.map(([k, label]) => (
            <label key={k}>
              {label}
              <Input maxLength={300} value={values[k] ?? ''} onChange={set(k)} />
            </label>
          ))}
          {!initial && (
            <label>
              Notes
              <Textarea rows={3} maxLength={4000} value={values.notes ?? ''} onChange={set('notes')} />
            </label>
          )}
        </div>
      </Disclosure>
      <div className="row wrap end formFooter">
        <Button type="button" variant="ghost" onClick={cancel}>
          Back
        </Button>
        <Button disabled={busy || !values.title?.trim()}>{submit}</Button>
      </div>
    </Form>
  )
}
function Details({ d, r }: { d: Definition; r: Entry }) {
  const number = r.data[mapped(d, 'quantity')]
  return (
    <ItemForm
      d={d}
      existingPhoto={!!readField(d, r, 'photo')}
      submit="Save details"
      cancel={close}
      initial={{
        title: r.title,
        type: placeType(d, r),
        quantity: typeof number === 'number' ? String(number) : '',
        barcode: readField(d, r, 'barcode'),
        ...Object.fromEntries(extras.map(([k, , source]) => [k, readField(d, r, source)])),
      }}
      save={async (item) => {
        await update(r, { title: item.title, data: inventoryData(d, item, r.data) })
        close()
        toast.success('Details saved')
      }}
    />
  )
}

type Row = { key: string; include: boolean; values: Values }
const blank = (values: Values = { quantity: '1' }): Row => ({
  key: crypto.randomUUID(),
  include: true,
  values,
})
function PhotoTool({ d, start }: { d: Definition; start: string }) {
  const w = useWorkspace()
  const can = useCapabilities()
  const add = useAdd(d.slug)
  const { photo, choose, upload } = usePhoto()
  const [place, move] = useState(start)
  const [box, name] = useState('')
  const [keep, retain] = useState(true)
  const [rows, set] = useState<Row[]>([])
  const [busy, wait] = useState(false)
  const here = place ? activeById(w, place, d.slug) : undefined
  const field = mapped(d, 'photo')
  const canKeep =
    can.allow(d.slug, 'files.upload') &&
    can.field(d.slug, field) &&
    (!!box.trim() || (!!here && !here.data[field] && can.edit(here.id)))
  const chosen = rows.filter((x) => x.include && x.values.title?.trim())
  const change = (key: string, next: Partial<Row>) =>
    set((all) => all.map((x) => (x.key === key ? { ...x, ...next } : x)))
  async function working(action: () => Promise<void>) {
    wait(true)
    try {
      await action()
    } catch (error) {
      problem(error)
    } finally {
      wait(false)
    }
  }
  async function save() {
    const items = chosen.map((x) => parseItem(x.values))
    const url = keep && canKeep ? await upload() : undefined
    const container: InventoryDraft | undefined = box.trim()
      ? { title: box.trim(), type: 'Box', ...(url ? { photo: url } : {}) }
      : undefined
    const records = await add({
      parent: here?.id ?? null,
      items,
      ...(container ? { container } : {}),
    })
    // The items are saved. A photo problem must not suggest adding them again.
    if (!container && here && url)
      await update(here, { data: { ...here.data, [field]: url } }).catch(problem)
    const target = container ? records[0] : here
    toast.success(`Added ${items.length} ${items.length === 1 ? 'item' : 'items'}`)
    if (target) openRecord(target.id)
    else close()
  }
  return (
    <Form
      className="stack inventoryTool recordForm"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        void working(save)
      }}
    >
      <PhotoButtons
        photo={photo}
        choose={(file) =>
          working(async () => {
            await choose(file)
            set((all) => all.filter((x) => x.key.startsWith('own:')))
          })
        }
        disabled={busy}
      />
      <ReadButton
        photo={photo}
        busy={busy}
        read={() =>
          void working(async () => {
            if (!photo) return
            const { items } = await api.readInventoryPhoto(photo.file, 'contents', d.slug)
            if (!items.length) toast.error('Nothing recognizable in this photo.')
            // Keep rows someone added by hand. Replace only the previous photo's suggestions.
            set((all) => [
              ...all.filter((x) => x.key.startsWith('own:')),
              ...items.map((x) => blank(draftValues(x))),
            ])
          })
        }
      >
        Find items
      </ReadButton>
      <Destination d={d} value={here?.id ?? ''} set={move} />
      <label>
        New box (optional)
        <Input
          maxLength={300}
          placeholder="Holiday decorations"
          value={box}
          onChange={(e) => name(e.target.value)}
        />
      </label>
      {photo && canKeep && (
        <label className="row">
          <Checkbox checked={keep} onChange={(e) => retain(e.target.checked)} />
          Save this photo on {box.trim() || here?.title}
        </label>
      )}
      {!!rows.length && (
        <fieldset className="stack draftItems" disabled={busy}>
          <legend>Review items</legend>
          {rows.map((row, i) => (
            <div key={row.key} className="panel stack">
              <div className="row">
                <label className="includeItem">
                  <Checkbox
                    aria-label={`Include item ${i + 1}`}
                    checked={row.include}
                    onChange={(e) => change(row.key, { include: e.target.checked })}
                  />
                </label>
                <Input
                  className="grow min-w-0"
                  aria-label={`Name of item ${i + 1}`}
                  maxLength={300}
                  value={row.values.title ?? ''}
                  onChange={(e) => change(row.key, { values: { ...row.values, title: e.target.value } })}
                />
                <Input
                  className="quantityField"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1000000}
                  aria-label={`Quantity of item ${i + 1}`}
                  value={row.values.quantity ?? ''}
                  onChange={(e) =>
                    change(row.key, { values: { ...row.values, quantity: e.target.value } })
                  }
                />
                <IconButton
                  type="button"
                  title={`Remove item ${i + 1}`}
                  onClick={() => set((all) => all.filter((x) => x.key !== row.key))}
                >
                  <Minus />
                </IconButton>
              </div>
              <Disclosure>
                <DisclosureTitle>
                  {[row.values.brand, row.values.model, row.values.category]
                    .filter(Boolean)
                    .join(' · ') || 'Details'}
                </DisclosureTitle>
                <div className="stack mt-2">
                  {extras.map(([k, label]) => (
                    <label key={k}>
                      {label}
                      <Input
                        maxLength={300}
                        value={row.values[k] ?? ''}
                        onChange={(e) =>
                          change(row.key, { values: { ...row.values, [k]: e.target.value } })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    Notes
                    <Textarea
                      rows={2}
                      maxLength={4000}
                      value={row.values.notes ?? ''}
                      onChange={(e) =>
                        change(row.key, { values: { ...row.values, notes: e.target.value } })
                      }
                    />
                  </label>
                </div>
              </Disclosure>
            </div>
          ))}
        </fieldset>
      )}
      <div>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || rows.length >= 50}
          onClick={() => set((all) => [...all, { ...blank(), key: 'own:' + crypto.randomUUID() }])}
        >
          <Plus />
          Add an item yourself
        </Button>
      </div>
      <div className="row wrap end formFooter">
        <Button type="button" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button disabled={busy || (!chosen.length && !box.trim()) || chosen.length > 50}>
          {chosen.length
            ? `Add ${chosen.length} ${chosen.length === 1 ? 'item' : 'items'}`
            : box.trim()
              ? 'Add box'
              : 'Add items'}
        </Button>
      </div>
    </Form>
  )
}

function Labels({ d, r }: { d: Definition; r: Entry | undefined }) {
  const w = useWorkspace()
  const rows = active(w, d.slug)
  const [query, search] = useState('')
  const [selected, select] = useState(
    () => new Set(r ? [r.id] : rows.filter((x) => placeType(d, x) !== 'Item').map((x) => x.id)),
  )
  const chosen = rows.filter((x) => selected.has(x.id))
  const { data: codes, error } = useQuery({
    queryKey: ['labels', location.origin, chosen.map((x) => x.id)],
    queryFn: async () => {
      const { toDataURL } = await import('qrcode')
      return new Map(
        await Promise.all(
          chosen.map(
            async (x) =>
              [
                x.id,
                await toDataURL(labelURL(location.origin, x.id), { width: 360, margin: 2 }),
              ] as const,
          ),
        ),
      )
    },
    enabled: !!chosen.length,
    staleTime: Infinity,
    networkMode: 'always',
  })
  const term = query.trim().toLowerCase()
  const visible = rows
    .map((x) => ({ r: x, path: pathOf(rows, x) }))
    .filter((x) => x.path.toLowerCase().includes(term))
    .sort(
      (a, b) =>
        Number(selected.has(b.r.id)) - Number(selected.has(a.r.id)) || a.path.localeCompare(b.path),
    )
  const sheet = chosen.map((x) => (
    <div className="inventoryLabel" key={x.id}>
      {codes?.get(x.id) && <img src={codes.get(x.id)} alt={`QR code for ${x.title}`} />}
      <div>
        <strong>{x.title}</strong>
        <span>
          {ancestors(rows, x)
            .map((p) => p.title)
            .join(' / ')}
        </span>
      </div>
    </div>
  ))
  return (
    <div className="stack inventoryTool">
      <p>Scan a label with your phone’s camera or Lifebase to open that box or item.</p>
      {r && <div className="labelPreview">{sheet}</div>}
      <Input
        type="search"
        aria-label="Search inventory"
        placeholder="Search inventory"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="stack labelChoices" role="group" aria-label="Labels to print">
        {visible.slice(0, 200).map(({ r: x, path }) => (
          <label className="row" key={x.id}>
            <Checkbox
              checked={selected.has(x.id)}
              onChange={(e) => {
                const next = new Set(selected)
                if (e.target.checked) next.add(x.id)
                else next.delete(x.id)
                select(next)
              }}
            />
            <span className="min-w-0 break-words">{path}</span>
          </label>
        ))}
        {!visible.length && <small>No matching inventory.</small>}
        {visible.length > 200 && <small>Search to see more.</small>}
      </div>
      {error && <small role="alert">The labels could not be prepared. Try again.</small>}
      <div className="row wrap end formFooter">
        <Button variant="ghost" onClick={close}>
          Close
        </Button>
        <Button disabled={!chosen.length || !codes} onClick={() => window.print()}>
          <Printer />
          Print {chosen.length} {chosen.length === 1 ? 'label' : 'labels'}
        </Button>
      </div>
      {createPortal(<div className="printSheet">{sheet}</div>, document.body)}
    </div>
  )
}
