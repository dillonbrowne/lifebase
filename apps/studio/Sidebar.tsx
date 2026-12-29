import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { deviceStorage } from '../../packages/ui/storage'
import {
  CalendarDays,
  CircleHelp,
  CircleArrowUp,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FolderClosed,
  FolderOpen,
  FolderTree,
  House,
  Inbox,
  ListChecks,
  Network,
  PanelLeftClose,
  Plug,
  Plus,
  Search,
  Settings2,
  Star,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import {
  Action,
  cn,
  Hint,
  HintGroup,
  IconButton,
  Item,
  Menu,
  TextLink,
  slideAway,
  useDragAway,
  useLayer,
  usePanelWidth,
} from '../../packages/ui'
import type { Definition } from '../../packages/contracts'
import type { Directory } from '../../packages/contracts/access'
import { Brand } from './Brand'
import { useCapabilities } from './Capabilities'
import { WorkspaceSwitcher } from './Sharing'
import { active, daily, Glyph, go, openRecord, show, useStudio, useWorkspace } from './store'

const desktop = matchMedia('(min-width: 901px)')
function subscribe(change: () => void) {
  desktop.addEventListener('change', change)
  return () => desktop.removeEventListener('change', change)
}
export function useDesktop() {
  return useSyncExternalStore(subscribe, () => desktop.matches)
}
export function setCollapsed(value: boolean) {
  const focusedToggle = document.activeElement?.matches('.desktop[aria-controls="sidebar"]')
  useStudio.setState({ collapsed: value })
  deviceStorage.set('collapsed', value ? '1' : '0')
  if (focusedToggle)
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>('.desktop[aria-controls="sidebar"]')?.focus(),
    )
}

/** Slides the drawer out before it goes. Opening a page skips this and shows the page at once. */
export async function closeDrawer() {
  const { mobile, sidebar } = useStudio.getState()
  if (!mobile) return
  await slideAway(document.getElementById('sidebar'), '-105% 0', () => sidebar(false))
}

type Destination = {
  key: string
  icon: ReactNode
  label: string
  action?: () => void
  count?: number
}
function NavItem({ item, compact, current }: { item: Destination; compact: boolean; current: string }) {
  const { key, icon, label, count, action } = item
  const selected = current === key
  const description = count ? `${label} · ${count}` : label
  return (
    <Hint label={compact ? description : undefined}>
      <Action
        aria-label={compact ? description : undefined}
        aria-current={selected ? 'page' : undefined}
        className={cn('nav', selected && 'selected')}
        onClick={action ?? (() => go(key))}
      >
        {icon}
        {!compact && <span>{label}</span>}
        {!!count && <small aria-hidden={compact}>{compact ? null : count}</small>}
      </Action>
    </Hint>
  )
}

function NavGroup({
  name,
  items,
  compact,
  current,
  icon,
  add,
  limit,
}: {
  name: string
  items: Destination[]
  compact: boolean
  current: string
  icon?: ReactNode
  add?: boolean
  limit?: number | undefined
}) {
  const [open, setOpen] = useState(true)
  const [all, setAll] = useState(false)
  if (!items.length && !add) return null
  if (compact && icon) {
    const selected = items.find((x) => x.key === current)
    return (
      <Menu
        hint={selected ? `${name} · ${selected.label}` : name}
        side="right"
        align="start"
        trigger={
          <Action
            aria-label={name}
            aria-current={selected ? 'true' : undefined}
            className={cn('nav', selected && 'selected')}
          >
            {icon}
          </Action>
        }
      >
        <div className="navMenuTitle">{name}</div>
        {items.map((x) => (
          <Item key={x.key} current={x === selected} onClick={x.action ?? (() => go(x.key))}>
            {x.icon}
            {x.label}
          </Item>
        ))}
      </Menu>
    )
  }
  return (
    <div className="navSection">
      {!compact && (
        <div className="row navHeading">
          <Action aria-expanded={open} onClick={() => setOpen(!open)}>
            {name}
            {open ? <ChevronDown /> : <ChevronRight />}
          </Action>
          {add && (
            <IconButton title="New object" onClick={() => show('schema')}>
              <Plus />
            </IconButton>
          )}
        </div>
      )}
      {(compact || open) &&
        items
          .filter((item, i) => !limit || all || compact || i < limit || item.key === current)
          .map((item) => <NavItem key={item.key} item={item} compact={compact} current={current} />)}
      {!compact && open && limit && items.length > limit && (
        <Action className="nav" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? <ChevronDown /> : <ChevronRight />}
          <span>{all ? 'Show fewer' : `All collections (${items.length})`}</span>
        </Action>
      )}
    </div>
  )
}

function UpdateNotice({ version, compact }: { version: string; compact: boolean }) {
  const [dismissed, dismiss] = useState(() => deviceStorage.get('dismissedUpdate') === version)
  if (dismissed) return null
  const label = `Update available ${version}. Open upgrade guide in a new tab`
  return (
    <div className="updateNotice">
      <Hint label={compact ? label : undefined}>
        <TextLink
          href="https://www.lifebase.dev/docs/upgrades/#upgrade-an-installation"
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
        >
          <CircleArrowUp size={18} aria-hidden />
          {!compact && (
            <span>
              Update available <small>{version}</small>
            </span>
          )}
        </TextLink>
      </Hint>
      {!compact && (
        <IconButton
          title="Dismiss update"
          onClick={() => {
            deviceStorage.set('dismissedUpdate', version)
            dismiss(true)
          }}
        >
          <X size={15} />
        </IconButton>
      )}
    </div>
  )
}

export function Sidebar({
  compact,
  update,
  directory,
  objects,
  inbox,
  current,
}: {
  compact: boolean
  update: string | undefined
  directory: Directory | undefined
  objects: Definition[]
  inbox: number
  current: string
}) {
  const w = useWorkspace()
  const can = useCapabilities()
  const sidebar = usePanelWidth('sidebar-width', 210, 390, 250)
  const wide = useDesktop()
  const open = useStudio((s) => s.mobile) && !wide
  const panel = useRef<HTMLElement>(null)
  useLayer(open, () => void closeDrawer())
  useDragAway(panel, open, 'left', () => void closeDrawer())
  const nav = (item: Destination) => <NavItem item={item} compact={compact} current={current} />
  const rows = active(w)
  const favorites = useMemo(() => rows.filter((r) => r.favorite), [rows]).filter((r) =>
    objects.some((d) => d.slug === r.kind),
  )
  const searchKey = w.prefs.shortcuts.search.toUpperCase()
  return (
    <HintGroup>
      <aside
        ref={panel}
        id="sidebar"
        aria-label="Workspace"
        style={{ width: compact ? 64 : sidebar.width }}
      >
        <div className="brand row">
          <Hint label={compact ? 'Lifebase home' : undefined}>
            <Action aria-label="Lifebase home" onClick={() => go('home')}>
              <Brand compact={compact} />
            </Action>
          </Hint>
          {!compact && (
            <IconButton
              className="desktop"
              title="Collapse sidebar"
              aria-expanded
              aria-controls="sidebar"
              onClick={() => setCollapsed(true)}
            >
              <PanelLeftClose />
            </IconButton>
          )}
          <IconButton className="mobileOnly" title="Close sidebar" onClick={() => void closeDrawer()}>
            <X />
          </IconButton>
        </div>
        <WorkspaceSwitcher compact={compact} />
        <Hint label={compact ? `Search  ⌘ ${searchKey}` : undefined}>
          <Action
            className="searchBar"
            aria-label={compact ? 'Search' : undefined}
            onClick={() => show('search')}
          >
            <Search size={16} />
            {!compact && (
              <>
                Search<kbd>⌘ {searchKey}</kbd>
              </>
            )}
          </Action>
        </Hint>
        <div className="navScroll">
          {nav({ key: 'home', icon: <House />, label: 'Home' })}
          {nav({ key: 'inbox', icon: <Inbox />, label: 'Inbox', count: inbox })}
          {can.dailyNote &&
            nav({ key: 'daily', icon: <CalendarDays />, label: 'Daily note', action: () => daily(w) })}
          {can.studio && nav({ key: 'graph', icon: <Network />, label: 'Graph view' })}
          {directory &&
            nav({
              key: 'shared',
              icon: <Users />,
              label: 'Shared with me',
              count:
                directory.notices.filter((n) => !n.seen).length +
                directory.requests.filter((r) => r.collection || directory.administrator).length,
            })}
          {!!directory?.assigned.length &&
            nav({ key: 'assigned', icon: <ListChecks />, label: 'Assigned to me' })}
          <NavGroup
            name="Spaces"
            compact={compact}
            current={current}
            icon={<FolderOpen />}
            items={
              directory?.spaces.map((x) => ({
                key: 'space/' + x.id,
                icon: <FolderClosed />,
                label: x.name,
              })) ?? []
            }
          />
          <NavGroup
            name="Saved views"
            compact={compact}
            current={current}
            icon={<Table2 />}
            items={w.views.map((x) => ({
              key: 'view/' + x.id,
              icon: x.hierarchy ? <FolderTree /> : <Table2 />,
              label: x.label,
            }))}
          />
          <NavGroup
            name="Favorites"
            compact={compact}
            current={current}
            icon={<Star />}
            items={favorites.map((r) => ({
              key: 'page/' + r.id,
              icon: <Glyph record={r} />,
              label: r.title,
              action: () => openRecord(r.id),
            }))}
          />
          <NavGroup
            name={can.studio ? 'Workspace' : 'Collections'}
            limit={can.studio ? undefined : 6}
            compact={compact}
            current={current}
            add={can.design('')}
            items={objects.map((d) => ({
              key: 'object/' + d.slug,
              icon: <Glyph def={d} />,
              label: d.label,
            }))}
          />
        </div>
        {can.studio && can.instanceOwner && update && (
          <UpdateNotice key={update} version={update} compact={compact} />
        )}
        <div className="navFoot">
          {nav({ key: 'trash', icon: <Trash2 />, label: 'Trash' })}
          {!can.studio &&
            directory &&
            nav({
              key: 'connections',
              icon: <Plug />,
              label: 'Connected apps',
              action: () => show('settings', 'Connected apps'),
            })}
          {can.studio &&
            !compact &&
            nav({
              key: 'help',
              icon: <CircleHelp />,
              label: 'Help & feedback',
              action: () => show('settings', 'Help & feedback'),
            })}
          {nav({
            key: 'settings',
            icon: <Settings2 />,
            label: 'Settings',
            action: () => show('settings'),
          })}
          <Hint label={compact ? w.prefs.name : undefined}>
            <Action
              aria-label={compact ? w.prefs.name : undefined}
              className="profile row"
              onClick={() => show('settings', 'General')}
            >
              <span className="avatar" aria-hidden data-initial={w.prefs.name[0]?.toUpperCase()} />
              {!compact && (
                <>
                  <strong>
                    {w.prefs.name}
                    <small className="block">{can.studio ? 'Studio mode' : 'User mode'}</small>
                  </strong>
                  <Ellipsis />
                </>
              )}
            </Action>
          </Hint>
        </div>
        {!compact && sidebar.separator('Sidebar width')}
      </aside>
    </HintGroup>
  )
}
