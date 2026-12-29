import {
  PromptHost,
  Action,
  Button,
  SearchPicker,
  Menu,
  Item,
  IconButton,
  cn,
  trackVisibleArea,
  useCompact,
  usePanelWidth,
  TextLink,
} from '../../packages/ui'
import { createRoot } from 'react-dom/client'
import { deviceStorage, tabStorage } from '../../packages/ui/storage'
import { workspaceRecovery } from './workspace-recovery'
import {
  useEffect,
  useLayoutEffect,
  lazy,
  Suspense,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { accentPair, accents, selectedColor } from '../../packages/ui/accent'
import { Capabilities, capabilities } from './Capabilities'
import { mobileSession, openingMode } from './mode'
import type { StudioMode } from '../../packages/contracts'
import { ModeSwitch } from './ModeSwitch'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { createRootRoute, createRouter, RouterProvider, useLocation } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  PanelLeftOpen,
  House,
  Plus,
  Sparkles,
  Star,
  Menu as Bars,
  X,
  Clock3,
  Layers,
  PanelRight,
  SquarePen,
  ScanBarcode,
  Inbox,
  Search,
} from 'lucide-react'
import { Toaster, toast } from 'sonner'
import { inventoryObject, placeType } from '../../packages/contracts/inventory'
import { SignIn, Consent, Join, SharedPage, invitation, shared, WorkspaceUnavailable } from './Accounts'
import { ShareButton, useDirectory, Notifications } from './Sharing'
import { closeDrawer, Sidebar, setCollapsed, useDesktop } from './Sidebar'
import { AccountScreen } from './AccountScreen'
import { OfflineReader } from './Offline'
import { repository } from './issues'
import { startMeasurements } from './telemetry'
import { ApiError, gatewayLogin } from '../../packages/sdk'
import {
  queryKey,
  api,
  loadWorkspace,
  everydayObjects,
  show,
  client,
  useStudio,
  usePreview,
  useWorkspace,
  active,
  activeById,
  Glyph,
  change,
  go,
  unreachable,
  openRecord,
  sortedObjects,
  recentRecords,
  close,
} from './store'
import { freshShell, goBack, history, openStudio, rememberScroll, restoreScroll } from './navigation'
import { Home, RecordList, Actions } from './Home'
import { Collection, NetworkView } from './Views'
import { Overlays } from './Overlays'
import '@fontsource-variable/inter'
import '@fontsource-variable/source-serif-4'
import './style.css'
import './touch.css'
const Page = lazy(() => import('./Page'))
const code = /^#\/pair\/([\w-]{43})$/.exec(location.hash)?.[1]
if (code) window.history.replaceState(null, '', '/')
const pairingFailed = !!code && !tabStorage.set('devicePair', code)
if (pairingFailed) tabStorage.set('devicePair', null)
const titles: Record<string, string> = {
  home: 'Home',
  trash: 'Trash',
  inbox: 'Inbox',
  graph: 'Graph view',
  recent: 'Recently opened',
  shared: 'Shared with me',
  assigned: 'Assigned to me',
  external: 'Shared page',
}
function Root() {
  if (shared) return <SharedPage />
  if (['/setup', '/reset-password', '/sign-in'].includes(location.pathname)) return <SignIn />
  if (invitation) return <Join />
  if (location.pathname === '/consent') return <Consent />
  return <Session />
}
function Session() {
  const { data, error, refetch } = useQuery({
    queryKey,
    queryFn: loadWorkspace,
    refetchInterval: (q) => (q.state.data ? 5000 : false),
    refetchOnWindowFocus: true,
  })
  const expired = gatewayLogin(error)
  const recovery = workspaceRecovery(error, {
    loaded: !!data,
    online: navigator.onLine,
    fresh: freshShell,
    pathname: location.pathname,
    search: location.search,
  })
  useEffect(() => {
    if (recovery === 'refresh') openStudio(location.hash)
  }, [recovery])
  useEffect(() => {
    if (!expired) toast.dismiss('gateway')
  }, [expired])
  if (!data && expired)
    return (
      <AccountScreen title="Sign in again">
        <p>The login in front of Lifebase has expired.</p>
        <Button onClick={() => location.reload()}>Continue</Button>
      </AccountScreen>
    )
  if (!expired && error instanceof ApiError && error.status === 401) return <SignIn />
  if (error instanceof ApiError && error.status === 403 && error.message === 'Workspace unavailable')
    return <WorkspaceUnavailable />
  if (error instanceof ApiError && [403, 409].includes(error.status))
    return (
      <AccountScreen>
        <p>{error.message}</p>
        <Button onClick={() => location.assign('/')}>Reload workspace</Button>
      </AccountScreen>
    )
  if (!data && !navigator.onLine)
    return (
      <main className="content">
        <OfflineReader />
      </main>
    )
  if (!data && error)
    return (
      <AccountScreen>
        <p>
          {unreachable(error)
            ? 'Can’t reach Lifebase. Check your connection, then try again.'
            : recovery
              ? 'Studio couldn’t read this workspace. Check that the server upgrade is complete, then try again.'
              : error.message}
        </p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </AccountScreen>
    )
  // The same mark index.html shows, so opening the app is one steady picture.
  if (!data)
    return (
      <div className="splash" role="status" aria-label="Opening Lifebase">
        <img src="/mark.svg" alt="" width={64} height={64} />
      </div>
    )
  return <Studio offline={unreachable(error)} expired={expired} />
}
import { Captures } from './Captures'
function StudioTheme() {
  const { prefs } = useWorkspace()
  const appearance = usePreview((s) => s.appearance) ?? prefs
  useLayoutEffect(() => {
    const root = document.documentElement
    const color = selectedColor(appearance)
    const { light, dark } = accentPair(color)
    root.style.setProperty('--palette', `light-dark(${light}, ${dark})`)
    root.dataset['theme'] = appearance.theme
    root.dataset['density'] = appearance.density
    root.dataset['typeface'] = appearance.typeface
    root.dataset['accent'] =
      appearance.accent === 'Mono' ? 'Mono' : color === accents.Forest ? 'Forest' : 'Custom'
    // Read by public/theme.js, so the next visit starts in the right colors.
    deviceStorage.set('theme', appearance.theme)
    const paint = () => {
      const color = getComputedStyle(root).backgroundColor
      for (const meta of document.querySelectorAll('meta[name=theme-color]'))
        meta.setAttribute('content', color)
    }
    const system = matchMedia('(prefers-color-scheme: dark)')
    paint()
    system.addEventListener('change', paint)
    return () => {
      system.removeEventListener('change', paint)
      root.style.removeProperty('--palette')
      for (const key of ['theme', 'density', 'typeface', 'accent']) delete root.dataset[key]
    }
  }, [appearance])
  return null
}
function subscribe(change: () => void) {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  return () => {
    window.removeEventListener('online', change)
    window.removeEventListener('offline', change)
  }
}
function Studio({ offline, expired }: { offline: boolean; expired: boolean }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine)
  const { data: release } = useQuery({
    queryKey: ['release'],
    queryFn: () => api.releaseInfo(),
    staleTime: 6 * 60 * 60 * 1000,
    refetchInterval: 6 * 60 * 60 * 1000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  useEffect(() => (release?.browser ? startMeasurements() : undefined), [release?.browser])
  const w = useWorkspace(),
    s = useStudio(),
    path = useLocation().pathname
  const [section = 'home', id = ''] = path.slice(1).split('/')
  const { data: directory } = useDirectory()
  const [temporary] = useState(mobileSession)
  const [override, switchMode] = useState<StudioMode>()
  const mode = override ?? openingMode(temporary, w.prefs.desktopMode, api.account, directory)
  const permissions = useMemo(
    () => capabilities(api.account, directory, w.objects, mode),
    [directory, w.objects, mode],
  )
  const capture = permissions.capture ?? ''
  const canWrite = permissions.create
  const space = directory?.spaces.find((x) => section === 'space' && x.id === id)
  const subset = new Set(
    section === 'shared'
      ? directory?.shared
      : section === 'assigned'
        ? directory?.assigned
        : space
          ? directory?.placements.filter((x) => x.space === space.id).map((x) => x.record)
          : [],
  )
  const screen = section || 'home',
    all = active(w),
    r = screen === 'page' ? activeById(w, id) : undefined
  const view = w.views.find((v) => v.id === id && screen === 'view')
  const def = w.objects.find((x) => x.slug === (view?.kind ?? r?.kind ?? id))
  const split = s.split !== id ? activeById(w, s.split) : undefined
  const inbox = useMemo(() => all.filter((x) => x.tags.includes('inbox')), [all])
  const list =
    screen === 'inbox'
      ? inbox
      : screen === 'trash'
        ? w.records.filter((x) => x.trashed)
        : screen === 'recent'
          ? recentRecords(all)
          : subset.size
            ? all.filter((x) => subset.has(x.id))
            : []
  const title =
    r?.title ?? view?.label ?? space?.name ?? def?.label ?? titles[screen] ?? 'Page unavailable'
  // Only the scan shortcut depends on module availability. Toggling inventory in
  // Settings must not trigger the navigation effect and close the dialog.
  const inventory = screen === 'scan' ? inventoryObject(w.objects)?.slug : undefined
  const scanning = def?.enabled && permissions.createKind(def.slug) ? inventoryObject([def]) : undefined
  const desktop = useDesktop()
  const compact = desktop && s.collapsed
  const drawer = !desktop && s.mobile
  const openDrawer = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  // The heading in the page is the title. The bar repeats it once that has scrolled away.
  const [scrolled, setScrolled] = useState(false)
  // Pages reached from a list or a link, rather than from the navigation.
  const deeper = !desktop && ['page', 'recent', 'external'].includes(screen)
  const phone = useCompact()
  const creates = canWrite && !(phone && deeper)
  const { mobile, sidebar } = s
  const secondary = usePanelWidth('split-width', 300, 820, 480)
  useEffect(() => {
    if (desktop && mobile) sidebar(false)
  }, [desktop, mobile, sidebar])
  useEffect(() => {
    if (!drawer) return
    const opener = openDrawer.current
    document.querySelector<HTMLButtonElement>('#sidebar .mobileOnly')?.focus()
    return () => opener?.focus()
  }, [drawer])
  useEffect(() => {
    document.title = `${title} · Lifebase`
  }, [title])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented && !s.modal) void closeDrawer()
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const k = e.key.toLowerCase()
      const hot = w.prefs.shortcuts
      if (Object.values(hot).includes(k)) {
        e.preventDefault()
        if (k === hot.sidebar) {
          if (desktop) setCollapsed(!s.collapsed)
          else if (s.mobile) void closeDrawer()
          else s.sidebar(true)
        } else if (k !== hot.capture || canWrite)
          show(k === hot.capture ? 'capture' : 'search', k === hot.capture ? capture : '')
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [s, w.prefs.shortcuts, canWrite, desktop, capture])
  useLayoutEffect(() => (content.current ? restoreScroll(content.current) : undefined), [path])
  const captureRoute = screen === 'capture' ? capture : ''
  useEffect(() => {
    close()
    if (tabStorage.get('devicePair')) show('settings', 'Device sync')
    if (screen === 'capture' || screen === 'search') {
      history.replace('/home')
      window.requestAnimationFrame(() => show(screen, captureRoute))
    }
    // A Home Screen shortcut or bookmark can open the scanner directly.
    if (screen === 'scan') {
      history.replace(inventory ? '/object/' + inventory : '/home')
      if (inventory) window.requestAnimationFrame(() => show('inventory', `scan::${inventory}`))
    }
  }, [path, screen, inventory, captureRoute])
  // Tapping the tab you are on goes back to its top.
  const visit = (tab: string) =>
    screen === tab ? content.current?.scrollTo({ top: 0, behavior: 'smooth' }) : go(tab)
  const current = r && !r.favorite ? 'object/' + r.kind : path.slice(1) || 'home'
  const objects = useMemo(
    () => (permissions.studio ? sortedObjects(w) : everydayObjects(w)).filter((x) => x.enabled),
    [w, permissions.studio],
  )
  return (
    <Capabilities value={permissions}>
      <StudioTheme />
      <div data-mode={mode} className={cn('app', compact && 'collapsed', drawer && 'mobile')}>
        {drawer && (
          <Action aria-label="Dismiss sidebar" className="scrim" onClick={() => void closeDrawer()} />
        )}
        <Sidebar
          compact={compact}
          update={release?.update}
          directory={directory}
          inbox={inbox.length}
          current={current}
          objects={objects}
        />
        <div className="shell" inert={drawer} data-scrolled={scrolled}>
          <div className="bar row" role="banner">
            {deeper && (
              <IconButton title="Back" onClick={() => goBack(def ? '/object/' + def.slug : '/home')}>
                <ChevronLeft size={24} />
              </IconButton>
            )}
            {compact && (
              <IconButton
                className="desktop"
                title="Expand sidebar"
                aria-expanded={false}
                aria-controls="sidebar"
                onClick={() => setCollapsed(false)}
              >
                <PanelLeftOpen />
              </IconButton>
            )}
            <div className="crumb row" data-workspace={!desktop && screen === 'home' && !!directory}>
              {screen === 'home' ? <House /> : def ? <Glyph def={def} /> : <Layers />}
              {r && def && (
                <>
                  <Action onClick={() => go('object/' + def.slug)}>{def.label}</Action>
                  <ChevronRight size={14} />
                </>
              )}
              <strong className="truncate">
                {!desktop && screen === 'home' && directory
                  ? directory.workspaces.find((x) => x.id === directory.tenant)?.name
                  : title}
              </strong>
            </div>
            {r && (
              <>
                <ShareButton id={r.id} />
                <IconButton
                  className="roomy"
                  title="Toggle favorite"
                  onClick={() => change(r, { favorite: !r.favorite })}
                >
                  <Star fill={r.favorite ? 'var(--accent)' : 'none'} />
                </IconButton>
                <Menu
                  trigger={
                    <IconButton className="desktop" title="Split view">
                      <PanelRight />
                    </IconButton>
                  }
                >
                  {split && <Item onClick={() => useStudio.setState({ split: '' })}>Close split</Item>}
                  {all
                    .filter((x) => x !== r)
                    .map((x) => (
                      <Item key={x.id} onClick={() => useStudio.setState({ split: x.id })}>
                        <Glyph record={x} />
                        {x.title}
                      </Item>
                    ))}
                </Menu>
                <Actions r={r} />
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              aria-label="Ask AI"
              disabled={!permissions.global('ai.ask')}
              onClick={() => show('assistant', r?.id)}
            >
              <Sparkles className="sparkles" />
              <span className="desktop">Ask AI</span>
            </Button>
            {creates && <div className="separator" />}
            {creates && !permissions.studio && (
              <SearchPicker
                label="collections"
                selected={[]}
                items={objects
                  .filter((d) => permissions.createKind(d.slug))
                  .map((d) => ({ id: d.slug, title: d.singular }))}
                onSelect={(slug) => show('create', slug)}
                trigger={
                  <Button className="newButton" size="sm" aria-label="New">
                    <Plus />
                    <span className="roomy">New</span>
                    <ChevronDown className="roomy" />
                  </Button>
                }
              />
            )}
            {creates && permissions.studio && (
              <Menu
                trigger={
                  <Button className="newButton" size="sm" aria-label="New">
                    <Plus />
                    <span className="roomy">New</span>
                    <ChevronDown className="roomy" size={14} />
                  </Button>
                }
              >
                {objects
                  .filter((d) => permissions.createKind(d.slug))
                  .map((d) => (
                    <Item key={d.slug} onClick={() => show('create', d.slug)}>
                      <Glyph def={d} />
                      {d.singular}
                    </Item>
                  ))}
                {permissions.design('') && <hr />}
                {permissions.design('') && (
                  <Item onClick={() => show('schema')}>
                    <Plus />
                    New object
                  </Item>
                )}
              </Menu>
            )}
          </div>
          {r && s.tabs.length > 1 && (
            <div className="row tabs" role="navigation" aria-label="Open pages">
              {s.tabs.map((t) => {
                const page = activeById(w, t)
                return (
                  page && (
                    <span className={cn('row', t === id && 'on')} key={t}>
                      <Action className="truncate" onClick={() => openRecord(t)}>
                        {page.title}
                      </Action>
                      <IconButton
                        title="Close tab"
                        onClick={() => {
                          const tabs = s.tabs.filter((x) => x !== t)
                          useStudio.setState({ tabs })
                          if (t === id) go(tabs.length ? 'page/' + tabs.at(-1) : 'home')
                        }}
                      >
                        <X size={13} />
                      </IconButton>
                    </span>
                  )
                )
              })}
            </div>
          )}
          {(offline || !online) && (
            <div className="row offlineNote" role="status">
              <CloudOff size={16} />
              {expired ? (
                <span>
                  Your login has expired.{' '}
                  <TextLink href="/" target="_blank" rel="noopener">
                    Sign in again
                  </TextLink>
                </span>
              ) : (
                'You’re offline. Check the save status before closing this tab.'
              )}
            </div>
          )}
          <div className="panes">
            <main
              ref={content}
              onScroll={(e) => {
                if (e.target !== e.currentTarget) return
                rememberScroll(e.currentTarget.scrollTop)
                setScrolled(e.currentTarget.scrollTop > 48)
              }}
            >
              {screen === 'home' ? (
                <Home />
              ) : screen === 'external' ? (
                <SharedPage key={id} id={id} />
              ) : screen === 'graph' ? (
                <NetworkView rows={all} />
              ) : r ? (
                <Suspense>
                  <Page key={id} r={r} />
                </Suspense>
              ) : def?.module && !def.enabled && screen === 'object' ? (
                <div className="content">
                  <h1>{def.label}</h1>
                  <p>
                    This collection is disabled. A workspace administrator can enable it in Settings →
                    Modules.
                  </p>
                </div>
              ) : def && screen !== 'page' ? (
                <Collection key={path} d={def} saved={view} />
              ) : (
                <div className="content">
                  <div className="row between">
                    <h1>{title}</h1>
                    {screen === 'inbox' && canWrite ? (
                      <Button onClick={() => show('capture', capture)}>
                        <SquarePen />
                        Capture
                      </Button>
                    ) : screen === 'recent' ? (
                      <Clock3 />
                    ) : null}
                  </div>
                  {screen === 'shared' && <Notifications />}
                  {screen === 'inbox' && <Captures />}
                  {screen === 'page' ? (
                    <p>This page is missing or in Trash.</p>
                  ) : list.length ? (
                    <RecordList key={path} keep={screen} rows={list} inbox={screen === 'inbox'} />
                  ) : (
                    <p className="muted">
                      {screen === 'shared'
                        ? 'Pages shared with you will appear here. Joining a workspace doesn’t share private pages.'
                        : screen === 'inbox'
                          ? 'Use Quick capture to save something for later.'
                          : 'Nothing here yet.'}
                    </p>
                  )}
                </div>
              )}
            </main>
            {split && r && secondary.separator('Split width', true)}
            {split && r && (
              <div className="split" style={{ flexBasis: secondary.width }}>
                <IconButton title="Close split" onClick={() => useStudio.setState({ split: '' })}>
                  <X />
                </IconButton>
                <Suspense>
                  <Page key={split.id} r={split} />
                </Suspense>
              </div>
            )}
          </div>
          {!desktop && (
            <nav aria-label="Mobile navigation" className="mobileNav">
              <Button
                variant="ghost"
                aria-current={screen === 'home' ? 'page' : undefined}
                onClick={() => visit('home')}
              >
                <House />
                Home
              </Button>
              <Button variant="ghost" onClick={() => show('search')}>
                <Search />
                Search
              </Button>
              {scanning ? (
                <Button
                  onClick={() =>
                    show(
                      'inventory',
                      `scan:${r && placeType(scanning, r) !== 'Item' ? r.id : ''}:${scanning.slug}`,
                    )
                  }
                >
                  <ScanBarcode />
                  Scan
                </Button>
              ) : (
                canWrite && (
                  <Button onClick={() => show('capture', capture)}>
                    <SquarePen />
                    Capture
                  </Button>
                )
              )}
              <Button
                variant="ghost"
                aria-current={screen === 'inbox' ? 'page' : undefined}
                onClick={() => visit('inbox')}
              >
                <Inbox />
                Inbox
                {inbox.length > 0 && (
                  <span className="badge" aria-hidden>
                    {inbox.length > 99 ? '99+' : inbox.length}
                  </span>
                )}
              </Button>
              <Button
                variant="ghost"
                ref={openDrawer}
                aria-expanded={drawer}
                aria-controls="sidebar"
                onClick={() => s.sidebar(true)}
              >
                <Bars />
                Menu
              </Button>
            </nav>
          )}
        </div>
        <ModeSwitch value={temporary ? switchMode : null}>
          <Overlays />
        </ModeSwitch>
      </div>
    </Capabilities>
  )
}
function Messages() {
  useEffect(() => {
    if (pairingFailed)
      toast.error('Allow session storage in this browser, then scan the pairing code again.')
  }, [])
  // The bottom of a phone holds the navigation, form buttons and the keyboard.
  const phone = useCompact()
  return (
    <Toaster
      position={phone ? 'top-center' : 'bottom-right'}
      closeButton={!phone}
      mobileOffset={{ top: 'calc(8px + env(safe-area-inset-top))' }}
      {...(phone && { offset: { top: 'calc(8px + env(safe-area-inset-top))' } })}
    />
  )
}
function Recovery() {
  return (
    <AccountScreen title="Studio couldn’t display this page.">
      <Button onClick={() => location.assign('/')}>Return home</Button>
      <Button
        variant="outline"
        onClick={() =>
          window.open(repository + '/issues/new?template=bug.yml', '_blank', 'noopener,noreferrer')
        }
      >
        Report a bug
      </Button>
    </AccountScreen>
  )
}
const rootRoute = createRootRoute({ component: Root, notFoundComponent: Root, errorComponent: Recovery })
const router = createRouter({ routeTree: rootRoute, history, defaultNotFoundComponent: Root })
const root = document.getElementById('root')
trackVisibleArea()
// Safari only shows pressed styles when the page listens for touches.
document.addEventListener('touchstart', () => {}, { passive: true })
// An update can remove a file this copy of the app still points to. Start again on the new one.
window.addEventListener('vite:preloadError', () => {
  const last = Number(tabStorage.get('reloaded'))
  if (Date.now() - last < 60_000) return
  if (tabStorage.set('reloaded', String(Date.now()))) location.reload()
})
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
if (root)
  createRoot(root).render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <PromptHost />
      <Messages />
    </QueryClientProvider>,
  )
