import { useLayoutEffect, useState } from 'react'
import { excerpt } from './records/summary'
import type { Entry } from '../../packages/contracts'
import { useRef, useMemo } from 'react'
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from 'd3-force'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { Button, IconButton, Input, Select, Option } from '../../packages/ui'
import { mentions, related } from '../../packages/contracts'
import { useWorkspace, configure, openRecord } from './store'
import { useCapabilities } from './Capabilities'
type Point = SimulationNodeDatum & { r: Entry; links: string[] }
export function NetworkView({ rows, canvas = false }: { rows: Entry[]; canvas?: boolean }) {
  const w = useWorkspace()
  const saveLayout = useCapabilities().global('dashboards.manage')
  const [zoom, set] = useState(1)
  const [xy, move] = useState(w.prefs.positions)
  const drag = useRef<{
    x: number
    y: number
    id: string
    left: number
    top: number
    moved: boolean
  } | null>(null)
  const [query, search] = useState(''),
    [kind, filter] = useState('')
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const focalPoint = useRef<{ x: number; y: number } | null>(null)
  const matches = useMemo(() => rows.filter((x) => !kind || x.kind === kind), [rows, kind])
  const size = Math.max(820, Math.ceil(Math.sqrt(Math.min(350, matches.length))) * (canvas ? 230 : 185))
  const layout = useMemo(() => {
    const visible = matches.slice(0, 350)
    const ids = new Set(visible.map((r) => r.id))
    const titles = new Map(visible.map((r) => [r.title.toLowerCase(), r.id]))
    const nodes: Point[] = visible.map((r) => {
      const d = w.objects.find((o) => o.slug === r.kind)
      const references = mentions(r.body).flatMap((x) => titles.get(x) ?? [])
      return {
        r,
        links: [...new Set([...(d ? related(r, d) : []), ...references])].filter(
          (id) => ids.has(id) && id !== r.id,
        ),
      }
    })
    const edges = nodes.flatMap((n) => n.links.map((target) => ({ source: n.r.id, target })))
    const center = size / 2
    forceSimulation(nodes)
      .stop()
      .force(
        'links',
        forceLink<Point, (typeof edges)[number]>(edges)
          .id((p) => p.r.id)
          .distance(canvas ? 200 : 150),
      )
      .force('repel', forceManyBody().strength(-280))
      .force('collide', forceCollide(canvas ? 92 : 71).iterations(3))
      .force('x', forceX(center).strength(0.035))
      .force('y', forceY(size * 0.42).strength(0.06))
      .force('center', forceCenter(center, size * 0.42))
      .tick(90)
    // Fit the viewport to the simulation. Clamping each node to an edge collapses
    // distinct nodes and their connecting lines onto the same coordinates.
    const xs = nodes.map((n) => n.x ?? center)
    const ys = nodes.map((n) => n.y ?? size * 0.42)
    const left = Math.min(0, ...xs.map((x) => x - 92))
    const top = Math.min(0, ...ys.map((y) => y - 48))
    const width = Math.max(size, ...xs.map((x) => x + 92)) - left
    const height = Math.max(size * 0.84, ...ys.map((y) => y + 48)) - top
    return { nodes, left, top, width, height }
  }, [matches, size, canvas, w.objects])
  const { width, height, left, top } = layout
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    const center = focalPoint.current ?? { x: width / 2, y: height / 2 }
    el.scrollTo(center.x * zoom - el.clientWidth / 2, center.y * zoom - el.clientHeight / 2)
    focalPoint.current = null
  }, [width, height, zoom, kind])
  function scale(next: number) {
    const el = viewport.current
    if (!el || next === zoom) return
    focalPoint.current = {
      x: Math.min(width / 2, el.clientWidth / (2 * zoom)) + el.scrollLeft / zoom,
      y: Math.min(height / 2, el.clientHeight / (2 * zoom)) + el.scrollTop / zoom,
    }
    set(next)
  }
  const spread = () => {
    const [a, b] = [...touches.current.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
  function lift(e: React.PointerEvent) {
    touches.current.delete(e.pointerId)
    if (touches.current.size < 2) pinch.current = null
  }
  const boundX = (x: number) => Math.max(left + 82, Math.min(left + width - 82, x))
  const boundY = (y: number) => Math.max(top + 42, Math.min(top + height - 45, y))
  const points = layout.nodes.map(({ r, links, x, y }) => ({
    r,
    links,
    d: w.objects.find((d) => d.slug === r.kind),
    x: boundX(xy[r.id]?.[0] ?? x ?? 0),
    y: boundY(xy[r.id]?.[1] ?? y ?? 0),
  }))
  const byId = new Map(points.map((p) => [p.r.id, p]))
  return (
    <div className="graph">
      <div className="row wrap tools">
        <h1 className="grow">{canvas ? 'Canvas' : 'Graph view'}</h1>
        <Input
          className="graphSearch"
          aria-label="Highlight records"
          placeholder="Highlight records"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Select aria-label="Graph object type" value={kind} onValueChange={filter}>
          <Option value="">All objects</Option>
          {w.objects
            .filter((d) => rows.some((r) => r.kind === d.slug))
            .map((d) => (
              <Option key={d.slug} value={d.slug}>
                {d.label}
              </Option>
            ))}
        </Select>
        <IconButton title="Zoom out" onClick={() => scale(Math.max(0.35, zoom - 0.15))}>
          <ZoomOut />
        </IconButton>
        <IconButton title="Zoom in" onClick={() => scale(Math.min(2, zoom + 0.15))}>
          <ZoomIn />
        </IconButton>
        <Button
          variant="outline"
          onClick={() => {
            move({})
            set(1)
            viewport.current?.scrollTo(
              (width - viewport.current.clientWidth) / 2,
              (height - viewport.current.clientHeight) / 2,
            )
            if (saveLayout) configure(w, { prefs: { ...w.prefs, positions: {} } })
          }}
        >
          Reset
        </Button>
      </div>
      {matches.length > 350 && (
        <p>Showing 350 of {matches.length} records. Filter by object type to narrow the graph.</p>
      )}
      <div
        className="map"
        ref={viewport}
        onPointerDownCapture={(e) => {
          if (e.pointerType !== 'touch') return
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (touches.current.size === 2) {
            pinch.current = { distance: spread(), zoom }
            drag.current = null
          }
        }}
        onPointerMoveCapture={(e) => {
          if (!touches.current.has(e.pointerId)) return
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          const start = pinch.current
          if (start?.distance)
            scale(Math.max(0.35, Math.min(2, (start.zoom * spread()) / start.distance)))
        }}
        onPointerUpCapture={lift}
        onPointerCancelCapture={lift}
        onPointerDown={(e) => {
          // The browser already scrolls the map for a finger.
          if (e.pointerType === 'touch' || (e.target as Element).closest('g')) return
          const el = e.currentTarget
          pan.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
          el.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (pan.current) {
            const p = pan.current
            e.currentTarget.scrollTo(p.left + p.x - e.clientX, p.top + p.y - e.clientY)
          }
        }}
        onPointerUp={() => {
          pan.current = null
        }}
        onPointerCancel={() => {
          pan.current = null
          drag.current = null
        }}
      >
        <svg width={width * zoom} height={height * zoom} viewBox={`${left} ${top} ${width} ${height}`}>
          {points.map((p) =>
            p.links.map((id, i) => {
              const q = byId.get(id)
              return (
                q && (
                  <line
                    key={p.r.id + i}
                    x1={p.x}
                    y1={p.y}
                    x2={q.x}
                    y2={q.y}
                    stroke="currentColor"
                    opacity=".23"
                  />
                )
              )
            }),
          )}
          {points.map(({ r, x, y, d }) => (
            <g
              key={r.id}
              role="button"
              tabIndex={0}
              aria-label={r.title.length > 24 ? r.title.slice(0, 23) + '… ' + r.title : r.title}
              opacity={query && !r.title.toLowerCase().includes(query.toLowerCase()) ? 0.28 : 1}
              transform={`translate(${x} ${y})`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  openRecord(r.id)
                }
              }}
              onPointerDown={(e) => {
                if (touches.current.size > 1) return
                drag.current = { id: r.id, x: e.clientX, y: e.clientY, left: x, top: y, moved: false }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                const from = drag.current
                if (from?.id !== r.id || !e.buttons) return
                const by = [e.clientX - from.x, e.clientY - from.y] as const
                // A finger is less steady than a mouse. Don't treat a tap as a drag.
                if (!from.moved && Math.hypot(...by) < (e.pointerType === 'touch' ? 10 : 4)) return
                from.moved = true
                move({
                  ...xy,
                  [r.id]: [boundX(from.left + by[0] / zoom), boundY(from.top + by[1] / zoom)],
                })
              }}
              onPointerUp={(e) => {
                const from = drag.current
                drag.current = null
                if (from?.id !== r.id || !e.isPrimary) return
                if (!from.moved) openRecord(r.id)
                else if (saveLayout) configure(w, { prefs: { ...w.prefs, positions: xy } })
              }}
            >
              {canvas ? (
                <rect
                  width="144"
                  height="66"
                  x="-72"
                  y="-28"
                  rx="8"
                  fill="var(--paper)"
                  stroke={d?.color}
                />
              ) : (
                <>
                  <circle r="22" fill="transparent" />
                  <circle r="10" fill={d?.color} />
                </>
              )}
              <text y={canvas ? 0 : 27} textAnchor="middle" fill="currentColor" aria-hidden="true">
                {r.title.length > 24 ? r.title.slice(0, 23) + '…' : r.title}
              </text>
              {canvas && (
                <text y="20" textAnchor="middle" fill="currentColor" aria-hidden="true">
                  {excerpt(r.body, 20) || d?.label}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
    </div>
  )
}
