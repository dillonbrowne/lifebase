import { useMemo, useState } from 'react'
import { tabStorage } from '../../packages/ui/storage'
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Plus,
} from 'lucide-react'
import { folderPath, type Definition, type Entry, type Patch } from '../../packages/contracts'
import { ancestors, descendants, folderPaths, outline } from '../../packages/contracts/hierarchy'
import { readField } from '../../packages/contracts/productivity'
import { useFeature } from '../../packages/contracts/features'
import { Action, Button, Dialog, Form, IconButton, Input, SearchPicker } from '../../packages/ui'
import { useCapabilities } from './Capabilities'
import { active, api, Glyph, go, openRecord, problem, show, update, useWorkspace } from './store'

export const hierarchyKey = (kind: string) => `${api.namespace}hierarchy:${kind}`
function createInFolder(kind: string, path: string) {
  show('create', `${kind}::::${encodeURIComponent(path)}`)
}

export function FolderField({
  rows,
  value,
  set,
}: {
  rows: Entry[]
  value: string
  set: (value: string) => void
}) {
  const paths = useMemo(
    () =>
      [...folderPaths(rows).keys()]
        .sort((a, b) => a.localeCompare(b))
        .map((path) => ({ id: path, title: path })),
    [rows],
  )
  const parsed = folderPath.safeParse(value)
  return (
    <div className="folderField">
      <div className="row">
        <Input
          aria-label="Folder path"
          placeholder="e.g. Home/Weeknight"
          value={value}
          aria-invalid={!parsed.success}
          onChange={(e) => set(e.target.value)}
        />
        <SearchPicker
          label="Choose folder"
          items={paths}
          selected={[value]}
          onSelect={set}
          clearLabel="Top level"
          trigger={
            <IconButton title="Choose folder">
              <FolderOpen />
            </IconButton>
          }
        />
      </div>
      {!parsed.success && <small className="formError">{parsed.error.issues[0]?.message}</small>}
    </div>
  )
}

export function Location({ entry }: { entry: Entry }) {
  const rows = active(useWorkspace())
  const parents = useMemo(() => ancestors(rows, entry), [rows, entry])
  if (!entry.folderPath && !parents.length) return null
  return (
    <nav className="row wrap location" aria-label="Record location">
      {entry.folderPath && (
        <Action
          className="row"
          title="Browse hierarchy"
          onClick={() => {
            tabStorage.set(hierarchyKey(entry.kind), '1')
            go('object/' + entry.kind)
          }}
        >
          <Folder size={15} />
          {entry.folderPath.split('/').join(' / ')}
        </Action>
      )}
      {parents.map((r) => (
        <Action key={r.id} className="row" onClick={() => openRecord(r.id)}>
          <ChevronRight size={14} />
          {r.title}
        </Action>
      ))}
    </nav>
  )
}

export function Hierarchy({ d, rows }: { d: Definition; rows: Entry[] }) {
  const can = useCapabilities()
  const [closed, collapse] = useState(new Set<string>())
  const [limit, more] = useState(100)
  const [moving, move] = useState<Entry | null | undefined>()
  const tree = outline(rows, closed)
  const writable = can.field(d.slug, '$parent')
  const create = writable && can.createKind(d.slug)
  const tx = useFeature(d, 'transactions'),
    standard = useFeature(d, 'standards')
  const movable = rows.filter(
    (r) =>
      can.move(d.slug, r.id) &&
      !(tx && readField(tx, r, 'status') === 'Posted') &&
      !(
        standard &&
        readField(standard, r, 'status') === 'Approved' &&
        !can.allow(d.slug, 'codex.approve')
      ),
  )
  const targets = new Set(movable.map((r) => r.id))
  const toggle = (key: string) => {
    const next = new Set(closed)
    if (!next.delete(key)) next.add(key)
    collapse(next)
  }
  return (
    <section aria-label="Collection hierarchy" className="hierarchy">
      <div className="row wrap between">
        <h2>Folders & nested records</h2>
        {(create || !!movable.length) && (
          <Button variant="outline" size="sm" onClick={() => move(null)}>
            <FolderPlus /> New folder
          </Button>
        )}
      </div>
      {!tree.length && (
        <p className="muted">
          {create ? 'Start with a new folder or add a record at the top level.' : 'No matching records.'}
        </p>
      )}
      {tree.slice(0, limit).map(({ key, depth, record: r, title, expandable, count }) => {
        const expanded = !closed.has(key)
        return (
          <div
            className="row branch"
            key={key}
            style={{ paddingInlineStart: `min(${depth * 22}px, 28%)` }}
          >
            {expandable ? (
              <IconButton
                title={`${expanded ? 'Collapse' : 'Expand'} ${title}`}
                aria-expanded={expanded}
                onClick={() => toggle(key)}
              >
                {expanded ? <ChevronDown /> : <ChevronRight />}
              </IconButton>
            ) : (
              <span className="size-8 shrink-0" />
            )}
            {r ? (
              <>
                <Glyph record={r} />
                <Action className="growText" onClick={() => openRecord(r.id)}>
                  {title}
                </Action>
                {targets.has(r.id) && (
                  <IconButton title={`Move ${title}`} onClick={() => move(r)}>
                    <FolderInput />
                  </IconButton>
                )}
                {create && can.edit(r.id) && (
                  <IconButton
                    title={`Add child to ${title}`}
                    onClick={() => show('create', `${d.slug}:${r.id}`)}
                  >
                    <Plus />
                  </IconButton>
                )}
              </>
            ) : (
              <>
                <Action className="row growText" aria-expanded={expanded} onClick={() => toggle(key)}>
                  {expanded ? <FolderOpen /> : <Folder />}
                  <strong className="truncate">{title}</strong>
                  <small>{count}</small>
                </Action>
                {create && (
                  <IconButton
                    title={`Add to folder ${title}`}
                    onClick={() => createInFolder(d.slug, key.slice('folder:'.length))}
                  >
                    <Plus />
                  </IconButton>
                )}
              </>
            )}
          </div>
        )
      })}
      {tree.length > limit && (
        <Button variant="ghost" onClick={() => more(limit + 100)}>
          Show more
        </Button>
      )}
      {moving !== undefined && (moving ? targets.has(moving.id) : create || movable.length > 0) && (
        <Move d={d} initial={moving} movable={movable} close={() => move(undefined)} />
      )}
    </section>
  )
}

function Move({
  d,
  initial,
  movable,
  close,
}: {
  d: Definition
  initial: Entry | null
  movable: Entry[]
  close: () => void
}) {
  const w = useWorkspace()
  const can = useCapabilities()
  const all = active(w, d.slug)
  const [selected, choose] = useState(initial?.id)
  const record = movable.find((r) => r.id === selected)
  const [path, set] = useState(initial?.folderPath ?? '')
  const [parent, select] = useState(initial?.parent ?? null)
  const [busy, wait] = useState(false)
  const blocked = descendants(active(w), record?.id ?? '')
  const parents = all.filter((r) => !blocked.has(r.id) && can.edit(r.id))
  const valid = folderPath.safeParse(path).success
  const duplicate = !initial && folderPaths(all).has(path)
  const creating = !initial && !record && can.createKind(d.slug) && can.field(d.slug, '$parent')
  const disabled = busy || (!record && !creating) || !valid || duplicate || (!initial && !path)
  async function save() {
    if (disabled) return
    if (creating) {
      close()
      createInFolder(d.slug, path)
      return
    }
    if (!record) return
    const patch: Patch = { folderPath: path }
    if (initial && initial.parent !== parent) patch.parent = parent
    wait(true)
    try {
      await update(initial ?? record, patch)
      close()
    } catch (err) {
      problem(err)
      wait(false)
    }
  }
  return (
    <Dialog title={initial ? `Move ${initial.title}` : 'New folder'} close={close}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div>
          <strong>Folder</strong>
          <FolderField rows={all} value={path} set={set} />
          {duplicate ? (
            <small className="formError">This folder already exists.</small>
          ) : (
            <small>Use / for subfolders. Folders appear while they contain records.</small>
          )}
        </div>
        {!initial ? (
          movable.length > 0 && (
            <div className="stack">
              <strong>First {d.singular.toLowerCase()} in this folder</strong>
              <SearchPicker
                label="Choose a record"
                items={movable}
                selected={[record?.id ?? '']}
                {...(can.createKind(d.slug) ? { clearLabel: `New ${d.singular.toLowerCase()}` } : {})}
                onSelect={choose}
              />
            </div>
          )
        ) : (
          <div className="stack">
            <strong>Parent page</strong>
            <SearchPicker
              label="Parent page"
              items={parents.concat(
                active(w).filter((x) => x.id === initial.parent && !parents.includes(x)),
              )}
              selected={[parent ?? '']}
              clearLabel="No parent"
              onSelect={(id) => {
                select(id || null)
                const target = parents.find((r) => r.id === id)
                if (target) set(target.folderPath ?? '')
              }}
            />
            <small>
              Changing the parent can change inherited access. Folder names alone don’t affect sharing.
            </small>
          </div>
        )}
        <div className="row end">
          <Button type="button" variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button disabled={disabled}>
            {initial
              ? 'Move'
              : creating
                ? `Continue to new ${d.singular.toLowerCase()}`
                : 'Create folder'}
          </Button>
        </div>
      </Form>
    </Dialog>
  )
}
