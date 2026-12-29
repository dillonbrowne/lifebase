import { useQuery, QueryClient } from '@tanstack/react-query'
import { deviceStorage } from '../../packages/ui/storage'
import type { Directory } from '../../packages/contracts/access'
import { create } from 'zustand'
import { toast } from 'sonner'
import {
  Dumbbell,
  Activity,
  Landmark,
  ArrowLeftRight,
  Wallet,
  CookingPot,
  CodeXml,
  FileCode,
  ListChecks,
  ShoppingBasket,
  ShieldCheck,
  FileText,
  NotebookPen,
  Users,
  FolderKanban,
  CircleCheckBig,
  Target,
  Building2,
  Bookmark,
  Plane,
  BookOpen,
  Car,
  Box,
  Mountain,
  PenTool,
  Leaf,
  CalendarDays,
  CreditCard,
  Sprout,
  Library,
  Music,
  Globe,
  Heart,
  Star,
  Flag,
  Lightbulb,
  Clapperboard,
  BookMarked,
  Coffee,
  Briefcase,
  House,
  Camera,
  Compass,
  Database,
  Layers,
  Palette,
  Map as MapIcon,
  type LucideIcon,
} from 'lucide-react'
import { navigate } from './navigation'
import type { Workspace, Definition, Entry, Patch, Settings, Input } from '../../packages/contracts'
import { day } from '../../packages/contracts'
import { Lifebase, ApiError, gatewayLogin } from '../../packages/sdk'
export const api = new Lifebase()
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
})
export const icons: Record<string, LucideIcon> = {
  Dumbbell,
  Activity,
  Landmark,
  ArrowLeftRight,
  Wallet,
  CookingPot,
  CodeXml,
  FileCode,
  ListChecks,
  ShoppingBasket,
  ShieldCheck,
  FileText,
  NotebookPen,
  Users,
  FolderKanban,
  CircleCheckBig,
  Target,
  Building2,
  Bookmark,
  Plane,
  BookOpen,
  Car,
  Box,
  Mountain,
  PenTool,
  Leaf,
  CalendarDays,
  CreditCard,
  Sprout,
  Library,
  Music,
  Globe,
  Heart,
  Star,
  Flag,
  Lightbulb,
  Clapperboard,
  BookMarked,
  Coffee,
  Briefcase,
  House,
  Camera,
  Compass,
  Database,
  Layers,
  Palette,
  Map: MapIcon,
}
const covers: Record<string, [string, string]> = {
  mountain: ['Mountain', '#387ac1'],
  studio: ['Palette', '#9767ba'],
  garden: ['Sprout', '#33876a'],
  books: ['BookOpen', '#c58637'],
}
export function Icon({
  name,
  color,
  tile = false,
  size = 17,
}: {
  name: string
  color?: string | undefined
  tile?: boolean
  size?: number
}) {
  const I = icons[name] ?? Box
  return tile ? (
    <span className="tile" style={color ? { color, backgroundColor: `${color}18` } : undefined}>
      <I size={size} />
    </span>
  ) : (
    <I size={size} color={color} />
  )
}
export type AppearancePrefs = Pick<
  Settings['prefs'],
  'accent' | 'accentColor' | 'theme' | 'coloredIcons' | 'density' | 'typeface'
>
export const usePreview = create<{ appearance: AppearancePrefs | null }>(() => ({ appearance: null }))

export function Glyph({
  record,
  def,
  tile = false,
  size = 17,
}: {
  record?: Entry
  def?: Definition | undefined
  tile?: boolean
  size?: number
}) {
  const { objects, prefs } = useWorkspace()
  const colored = usePreview(({ appearance }) => {
    const current = appearance ?? prefs
    return current.coloredIcons && current.accent !== 'Mono'
  })
  const obj = objects.find((d) => d.slug === record?.kind) ?? def
  const pair = covers[record?.cover ?? '']
  return (
    <Icon
      name={pair?.[0] ?? (record?.cover || obj?.icon || 'Box')}
      color={colored ? (pair?.[1] ?? obj?.color) : undefined}
      size={size}
      tile={tile}
    />
  )
}
type Modal =
  | 'search'
  | 'create'
  | 'settings'
  | 'schema'
  | 'capture'
  | 'assistant'
  | 'history'
  | 'layout'
  | 'bug'
  | 'feature'
  | 'inventory'
type Studio = {
  modal: Modal | null
  arg: string
  mobile: boolean
  collapsed: boolean
  split: string
  tabs: string[]
  sidebar: (mobile: boolean) => void
}
export const useStudio = create<Studio>((set) => ({
  modal: null,
  arg: '',
  mobile: false,
  collapsed: deviceStorage.get('collapsed') === '1',
  split: '',
  tabs: [],
  sidebar: (mobile) => set({ mobile }),
}))
export const show = (modal: Modal | null, arg = '') => useStudio.setState({ modal, arg })
export const close = () => show(null)
export function go(path: string) {
  useStudio.setState({ modal: null, mobile: false, split: '' })
  navigate('/' + path)
}
export function openRecord(id: string) {
  const tabs = useStudio.getState().tabs
  useStudio.setState({ tabs: tabs.includes(id) ? tabs : [...tabs.slice(-5), id] })
  deviceStorage.set(`${api.namespace}opened:${id}`, String(Date.now()))
  go('page/' + id)
}
export const queryKey = ['workspace']
const snapshot: { tag: string; value?: Workspace } = { tag: '' }
export const loadWorkspace = () => api.workspace(snapshot)
export function useWorkspace() {
  const { data } = useQuery({ queryKey, queryFn: loadWorkspace, staleTime: Infinity })
  if (!data) throw Error('No workspace')
  return data
}
export function useStatus() {
  return useQuery({
    queryKey: ['status'],
    queryFn: () => api.status(),
    refetchInterval: 15000,
  }).data
}
const indexes = new WeakMap<
  Entry[],
  { active: Entry[]; byKind: Map<string, Entry[]>; byId: Map<string, Entry> }
>()
function visibleRows(w: Workspace) {
  let index = indexes.get(w.records)
  if (!index) {
    const rows = w.records.filter((x) => !x.trashed)
    const byKind = new Map<string, Entry[]>()
    const byId = new Map<string, Entry>()
    for (const row of rows) {
      byId.set(row.id, row)
      const group = byKind.get(row.kind)
      if (group) group.push(row)
      else byKind.set(row.kind, [row])
    }
    index = { active: rows, byKind, byId }
    indexes.set(w.records, index)
  }
  return index
}
export function active(w: Workspace, kind?: string) {
  const index = visibleRows(w)
  return kind ? (index.byKind.get(kind) ?? []) : index.active
}
export function activeById(w: Workspace, id: string, kind?: string) {
  const row = visibleRows(w).byId.get(id)
  return !kind || row?.kind === kind ? row : undefined
}
/** The request never got to Lifebase: no signal, the server is down, or a login in front expired. */
export const unreachable = (err: unknown) =>
  gatewayLogin(err) || (err instanceof TypeError && /fetch|load failed|network/i.test(err.message))
export function problem(err: unknown) {
  if (gatewayLogin(err)) {
    // An open form covers the notice in the page, so this stays until the login works again.
    toast.error('Sign in again to continue', {
      id: 'gateway',
      duration: Infinity,
      description: 'Your changes are still here. Save them after signing in.',
      action: { label: 'Sign in', onClick: () => window.open('/', '_blank', 'noopener') },
    })
    return
  }
  if (unreachable(err)) {
    toast.error('Can’t reach Lifebase', {
      id: 'unreachable',
      description: 'Check your connection, then try again.',
    })
    return
  }
  toast.error(
    err instanceof Error ? err.message : String(err),
    err instanceof ApiError && err.status >= 500
      ? {
          description: err.requestId ? `Request ID: ${err.requestId}` : '',
          action: { label: 'Report bug', onClick: () => show('bug', `${err.code} ${err.requestId}`) },
        }
      : undefined,
  )
  if (err instanceof ApiError && err.status === 401) location.reload()
}
export function run(action: Promise<unknown>) {
  void action.catch(problem)
}
export async function refresh() {
  await client.invalidateQueries({ queryKey })
}
export function acceptRecord(saved: Entry) {
  if (
    api.account &&
    client.getQueryData<Workspace>(queryKey)?.records.find((r) => r.id === saved.id)?.kind !== saved.kind
  )
    void client.invalidateQueries({ queryKey: ['directory'] })
  client.setQueryData<Workspace>(queryKey, (w) => {
    if (!w) return w
    const old = w.records.find((r) => r.id === saved.id)
    if (old && old.version > saved.version) return w
    return { ...w, records: [saved, ...w.records.filter((x) => x.id !== saved.id)] }
  })
}
export async function update(r: Entry, changes: Patch) {
  const saved = await api.update(r.id, { version: r.version, ...changes })
  acceptRecord(saved)
  return saved
}
export function change(r: Entry, changes: Patch) {
  run(update(r, changes))
}
export async function add(
  data: Input,
  open = true,
  idempotencyKey?: string,
  share?: { targets: string[]; level: 'view' | 'edit' },
) {
  const r = share
    ? await api.createShared({ input: data, ...share })
    : await api.create(data, idempotencyKey)
  const policy = client.getQueryData<Directory>(['directory'])?.policy
  if (
    policy &&
    (!policy.objects.find((x) => x.kind === data.kind)?.allow.includes('records.read') ||
      ['assigned', 'shared', 'created'].includes(policy.records))
  ) {
    close()
    toast.success('Saved to ' + data.kind)
    await refresh()
    return
  }
  acceptRecord(r)
  if (open) openRecord(r.id)
  else {
    close()
    toast.success('Saved to ' + data.kind, {
      action: { label: 'Open', onClick: () => openRecord(r.id) },
    })
  }
}
import { selectFeature } from '../../packages/contracts/features'
export function daily(w: Workspace, kind?: string) {
  const d = selectFeature(w.objects, 'daily', kind)
  if (!d) return
  const today = day(),
    note =
      !api.account &&
      active(w, d.slug).find((r) => r.data[d.instance?.fields['date'] ?? 'date'] === today)
  if (note) openRecord(note.id)
  else
    run(
      api.daily(today, d.slug).then((r) => {
        acceptRecord(r)
        openRecord(r.id)
      }),
    )
}
export function configure(_w: Workspace, patch: Partial<Settings>) {
  run(api.configure(patch).then(refresh))
}
export function ago(date: string | number) {
  const m = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  return m < 1
    ? 'Just now'
    : m < 60
      ? `${m}m ago`
      : m < 1440
        ? `${Math.floor(m / 60)}h ago`
        : `${Math.floor(m / 1440)}d ago`
}
export function last(r: Entry) {
  return Number(deviceStorage.get(`${api.namespace}opened:${r.id}`)) || Date.parse(r.updated)
}
export function recentRecords(rows: Entry[], limit = rows.length) {
  // Read the small set of locally opened pages once instead of accessing storage on every sort comparison.
  const opened = new Map<string, number>()
  const prefix = api.namespace + 'opened:'
  deviceStorage.access((store) => {
    for (let i = 0, length = store.length; i < length; i++) {
      const key = store.key(i)
      if (key?.startsWith(prefix)) opened.set(key.slice(prefix.length), Number(store.getItem(key)))
    }
  })
  const recent: { row: Entry; time: number }[] = []
  for (const row of rows) {
    const time = opened.get(row.id) || Date.parse(row.updated)
    if (limit >= rows.length) recent.push({ row, time })
    else if (recent.length < limit || time > (recent.at(-1)?.time ?? 0)) {
      recent.push({ row, time })
      recent.sort((a, b) => b.time - a.time)
      if (recent.length > limit) recent.pop()
    }
  }
  return recent.sort((a, b) => b.time - a.time).map((x) => x.row)
}
export function everydayObjects(w: Workspace) {
  const weights = new Map<string, number>()
  for (const r of recentRecords(active(w), 40)) weights.set(r.kind, (weights.get(r.kind) ?? 0) + 1)
  const rank = (slug: string) => {
    const pinned = w.prefs.shortcutsHome?.indexOf(slug) ?? -1
    return pinned >= 0 ? 100 - pinned : (weights.get(slug) ?? 0)
  }
  return sortedObjects(w).sort((a, b) => rank(b.slug) - rank(a.slug))
}
export function sortedObjects(w: Workspace) {
  const order = [
    ...w.prefs.order,
    'notes',
    'tasks',
    'projects',
    'goals',
    'people',
    'organizations',
    'bookmarks',
    'journal',
  ]
  const index = (x: string) => (order.includes(x) ? order.indexOf(x) : 100)
  return [...w.objects].sort((a, b) => index(a.slug) - index(b.slug))
}
