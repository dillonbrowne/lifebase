import {
  PromptHost,
  Action,
  Button,
  Menu,
  Item,
  IconButton,
  cn,
  trackVisibleArea,
  usePanelWidth,
} from '../../packages/ui'
import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, lazy, Suspense, useMemo, useRef } from 'react'
import { accentPair, accents, selectedColor } from '../../packages/ui/accent'
import { Capabilities, capabilities } from './Capabilities'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { createRootRoute, createRouter, RouterProvider, useLocation } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronRight,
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
import { Toaster } from 'sonner'
import { inventoryObject, placeType } from '../../packages/contracts/inventory'
import { SignIn, Consent, Join, SharedPage, invitation, shared } from './Accounts'
import { ShareButton, useDirectory, Notifications } from './Sharing'
import { Sidebar, setCollapsed, useDesktop } from './Sidebar'
import { Brand } from './Brand'
import { OfflineReader } from './Offline'
import { repository } from './issues'
import { startMeasurements } from './telemetry'
import { ApiError } from '../../packages/sdk'
import {
  queryKey,
  api,
  loadWorkspace,
  show,
  client,
  useStudio,
  usePreview,
  useWorkspace,
  active,
  activeById,
  Glyph,
  change,
  history,
  go,
  openRecord,
  sortedObjects,
  recentRecords,
  close,
} from './store'
import { Home, RecordList, Actions } from './Home'
import { Collection, NetworkView } from './Views'
import { Overlays } from './Overlays'
import '@fontsource-variable/inter'
import '@fontsource-variable/source-serif-4'
import './style.css'
import './touch.css'
const Page = lazy(() => import('./Page'))
const code = /^#\/pair\/([\w-]{43})$/.exec(location.hash)?.[1]
if (code) {
  sessionStorage.setItem('devicePair', code)
  window.history.replaceState(null, '', '/')
}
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
  return <Session />
}
function Session() {
  const { data, error, refetch } = useQuery({
    queryKey,
    queryFn: loadWorkspace,
    refetchInterval: (q) => (q.state.data ? 5000 : false),
    refetchOnWindowFocus: true,
  })
  if (error instanceof ApiError && error.status === 401) return <SignIn />
  if (error instanceof ApiError && [403, 409].includes(error.status))
    return (
      <main className="login stack">
        <p>{error.message}</p>
        <Button onClick={() => location.assign('/')}>Reload workspace</Button>
      </main>
    )
  if (!data && !navigator.onLine)
    return (
      <main className="content">
        <OfflineReader />
      </main>
    )
  if (!data)
    return (
      <div className="login stack">
        <Brand compact />
        {error ? (
          <>
            {error.message}
            <Button onClick={() => void refetch()}>Retry</Button>
          </>
        ) : (
          'Opening Lifebase…'
        )}
      </div>
    )
  if (invitation) return <Join />
  if (location.pathname === '/consent') return <Consent />
  return <Studio />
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
    const chrome = document.querySelector('meta[name=theme-color]')
    const paint = () => chrome?.setAttribute('content', getComputedStyle(root).backgroundColor)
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
function Studio() {
  const { data: release } = useQuery({
    queryKey: ['release'],
    queryFn: () => api.releaseInfo(),
    staleTime: Infinity,
    retry: false,
  })
  useEffect(() => (release?.browser ? startMeasurements() : undefined), [release?.browser])
  const w = useWorkspace(),
    s = useStudio(),
    path = useLocation().pathname
  const [section = 'home', id = ''] = path.slice(1).split('/')
  const { data: directory } = useDirectory()
  const permissions = useMemo(
    () => capabilities(api.account, directory, w.objects),
    [directory, w.objects],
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
  const inbox = all.filter((x) => x.tags.includes('inbox'))
  const list =
    screen === 'inbox'
      ? inbox
      : screen === 'trash'
        ? w.records.filter((x) => x.trashed)
        : screen === 'recent'
          ? recentRecords(all)
          : all.filter((x) => subset.has(x.id))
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
      if (e.key === 'Escape' && !e.defaultPrevented && !s.modal) s.sidebar(false)
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const k = e.key.toLowerCase()
      const hot = w.prefs.shortcuts
      if (Object.values(hot).includes(k)) {
        e.preventDefault()
        if (k === hot.sidebar) {
          if (desktop) setCollapsed(!s.collapsed)
          else s.sidebar(!s.mobile)
        } else if (k !== hot.capture || canWrite)
          show(k === hot.capture ? 'capture' : 'search', k === hot.capture ? capture : '')
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [s, w.prefs.shortcuts, canWrite, desktop, capture])
  const captureRoute = screen === 'capture' ? capture : ''
  useEffect(() => {
    close()
    if (sessionStorage.getItem('devicePair')) show('settings', 'Device sync')
    document.querySelector('main')?.scrollTo(0, 0)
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
  const current = r && !r.favorite ? 'object/' + r.kind : path.slice(1) || 'home'
  const objects = sortedObjects(w).filter((x) => x.enabled)
  return (
    <Capabilities value={permissions}>
      <StudioTheme />
      <div className={cn('app', compact && 'collapsed', drawer && 'mobile')}>
        {drawer && (
          <Action aria-label="Dismiss sidebar" className="scrim" onClick={() => s.sidebar(false)} />
        )}
        <Sidebar
          compact={compact}
          directory={directory}
          inbox={inbox.length}
          current={current}
          objects={objects}
        />
        <div className="shell" inert={drawer}>
          <div className="bar row" role="banner">
            <IconButton
              ref={openDrawer}
              title="Open sidebar"
              aria-expanded={drawer}
              aria-controls="sidebar"
              className="mobileOnly"
              onClick={() => s.sidebar(true)}
            >
              <Bars />
            </IconButton>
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
            <div className="crumb row">
              {screen === 'home' ? <House /> : def ? <Glyph def={def} /> : <Layers />}
              {r && def && (
                <>
                  <Action onClick={() => go('object/' + def.slug)}>{def.label}</Action>
                  <ChevronRight size={14} />
                </>
              )}
              <strong className="truncate">{title}</strong>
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
            {canWrite && <div className="separator" />}
            {canWrite && (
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
          <div className="panes">
            <main>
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
                    <RecordList key={path} rows={list} inbox={screen === 'inbox'} />
                  ) : (
                    <p className="muted">Nothing here yet.</p>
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
                onClick={() => go('home')}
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
                onClick={() => go('inbox')}
              >
                <Inbox />
                Inbox
              </Button>
            </nav>
          )}
        </div>
        <Overlays />
      </div>
    </Capabilities>
  )
}
function Recovery() {
  return (
    <main className="login stack">
      <Brand compact />
      <h2>Studio couldn’t display this page.</h2>
      <Button onClick={() => location.assign('/')}>Return home</Button>
      <Button
        variant="outline"
        onClick={() =>
          window.open(repository + '/issues/new?template=bug.yml', '_blank', 'noopener,noreferrer')
        }
      >
        Report a bug
      </Button>
    </main>
  )
}
const rootRoute = createRootRoute({ component: Root, notFoundComponent: Root, errorComponent: Recovery })
const router = createRouter({ routeTree: rootRoute, history, defaultNotFoundComponent: Root })
const root = document.getElementById('root')
trackVisibleArea()
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  void navigator.serviceWorker.register('/sw.js').catch(() => {})
if (root)
  createRoot(root).render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <PromptHost />
      <Toaster
        position="bottom-right"
        closeButton
        // Stay clear of the navigation and form buttons at the bottom of a phone.
        mobileOffset={{ bottom: 'calc(76px + env(safe-area-inset-bottom))' }}
      />
    </QueryClientProvider>,
  )
