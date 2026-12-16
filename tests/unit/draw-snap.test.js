import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { collectSnapTargets } from '../../packages/svgcanvas/core/snap-targets.ts'
import { snapPoint } from '../../packages/svgcanvas/core/snap-engine.ts'
import { readSnapSettings } from '../../packages/svgcanvas/core/snap-settings.ts'
import { createSnap } from '../../packages/svgcanvas/core/snap.ts'
import { createDrawSnap, isDrawSnapMode } from '../../packages/svgcanvas/core/draw-snap.ts'

const make = (tag, attrs = {}, parent) => {
  const el = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent.append(el)
  return el
}

describe('snapPoint', () => {
  const s = readSnapSettings({})
  const sorted = (arr, key) => [...arr].sort((a, b) => a[key] - b[key])
  const targets = (points = [], xLines = [], yLines = []) => {
    const pts = points.map((p) => ({ kind: 'anchor', ...p }))
    return {
      points: sorted(pts, 'x'),
      pointsByY: sorted(pts, 'y'),
      xLines: sorted(xLines.map((l) => ({ role: 'edge', page: false, ...l })), 'pos'),
      yLines: sorted(yLines.map((l) => ({ role: 'edge', page: false, ...l })), 'pos'),
      boxes: [],
      segments: [],
      angles: [],
      truncated: false
    }
  }
  const at = (t, x, y) => snapPoint(t, s, { pt: { x, y }, tol: 8 })

  it('snaps to the nearest point target within tolerance, fixing both coordinates', () => {
    const hit = at(targets([{ x: 100, y: 100 }, { x: 104, y: 100 }]), 103, 101)
    expect(hit).toMatchObject({ x: 104, y: 100, how: 'point', xLine: null, yLine: null })
  })

  it('does not snap outside the tolerance, in either axis of a point target', () => {
    const t = targets([{ x: 100, y: 100 }])
    expect(at(t, 100, 110)).toMatchObject({ x: 100, y: 110, point: null })
    expect(at(t, 106, 106)).toMatchObject({ x: 106, y: 106, point: null }) // inside the box, outside the circle
  })

  it('a point target beats line targets', () => {
    const t = targets([{ x: 100, y: 100 }], [{ pos: 102, lo: 0, hi: 50 }], [{ pos: 98, lo: 0, hi: 50 }])
    const hit = at(t, 101, 99)
    expect(hit.point).toMatchObject({ x: 100, y: 100 })
    expect(hit.xLine).toBeNull()
  })

  it('without a point target each axis snaps on its own to the nearest line', () => {
    const t = targets([], [{ pos: 50, lo: 0, hi: 10 }, { pos: 54, lo: 5, hi: 20 }], [{ pos: 200, lo: 0, hi: 10 }])
    const hit = at(t, 53, 190)
    expect(hit.x).toBe(54)
    expect(hit.xLine).toMatchObject({ pos: 54, lo: 5, hi: 20 })
    expect(hit.y).toBe(190) // 10 away: no horizontal line within 8
    expect(hit.yLine).toBeNull()
    expect(at(t, 400, 197)).toMatchObject({ x: 400, y: 200 })
  })

  it('finds the nearby targets among thousands', () => {
    const points = Array.from({ length: 20000 }, (_, i) => ({ x: i * 10, y: (i * 37) % 500 }))
    const t = targets(points)
    const hit = at(t, 70002, points[7000].y + 1)
    expect(hit.point).toMatchObject(points[7000])
    expect(at(t, 70005, 9999).point).toBeNull()
  })

  it('draws a construction ray from the point a line leaves', () => {
    const t = targets()
    const hit = snapPoint(t, s, { pt: { x: 200, y: 103 }, tol: 8, from: { x: 100, y: 100 } })
    expect(hit.how).toBe('ray')
    expect(hit.y).toBeCloseTo(100)
    const off = snapPoint(t, readSnapSettings({ snapAngles: 'off' }), { pt: { x: 200, y: 103 }, tol: 8, from: { x: 100, y: 100 } })
    expect(off.how).toBeNull()
  })
})

describe('collectSnapTargets', () => {
  let content
  let layer
  let canvas

  beforeEach(() => {
    content = make('svg', {}, document.body)
    layer = make('g', { class: 'layer' }, content)
    make('title', {}, layer)
    canvas = {
      getSvgContent: () => content,
      getResolution: () => ({ w: 640, h: 480 }),
      getCurConfig: () => ({}),
      getGuides: () => ({ v: [], h: [] }),
      // the stroked box is the element's own x/y/width/height (enough for these shapes)
      getStrokedBBoxDefaultVisible: ([el]) => ({
        x: Number(el.dataset.x ?? el.getAttribute('x') ?? 0),
        y: Number(el.dataset.y ?? el.getAttribute('y') ?? 0),
        width: Number(el.dataset.w ?? el.getAttribute('width') ?? 10),
        height: Number(el.dataset.h ?? el.getAttribute('height') ?? 10)
      })
    }
  })
  afterEach(() => { document.body.textContent = '' })

  const has = (t, x, y) => t.points.some((p) => p.x === x && p.y === y)
  const collect = (opts) => collectSnapTargets(canvas, opts)

  it('adds a box\'s corners, edge midpoints and centre, its edge lines, and the page', () => {
    make('rect', { x: 100, y: 200, width: 50, height: 20 }, layer)
    const t = collect()
    for (const [x, y] of [[100, 200], [150, 220], [125, 200], [100, 210], [125, 210]]) expect(has(t, x, y)).toBe(true)
    expect(t.xLines).toContainEqual(expect.objectContaining({ pos: 125, lo: 200, hi: 220, role: 'center' }))
    expect(t.yLines).toContainEqual(expect.objectContaining({ pos: 210, lo: 100, hi: 150, role: 'center' }))
    expect(has(t, 0, 0)).toBe(true) // page corner
    expect(has(t, 320, 240)).toBe(true) // page centre
    expect(t.xLines).toContainEqual(expect.objectContaining({ pos: 640, lo: 0, hi: 480, page: true }))
    expect(t.boxes).toContainEqual({ x: 100, y: 200, width: 50, height: 20 })
  })

  it('types its points, so the overlay can name what a snap took hold of', () => {
    make('rect', { x: 100, y: 200, width: 50, height: 20 }, layer)
    const t = collect()
    const kind = (x, y) => t.points.find((p) => p.x === x && p.y === y)?.kind
    expect(kind(100, 200)).toBe('corner')
    expect(kind(125, 200)).toBe('midpoint')
    expect(kind(125, 210)).toBe('center')
    expect(kind(320, 240)).toBe('page')
  })

  it('is sorted, so the bisection lookup is valid', () => {
    make('rect', { x: 300, y: 5, width: 5, height: 5 }, layer)
    make('rect', { x: 10, y: 5, width: 5, height: 5 }, layer)
    const t = collect()
    expect(t.points.map((p) => p.x)).toEqual([...t.points.map((p) => p.x)].sort((a, b) => a - b))
    expect(t.pointsByY.map((p) => p.y)).toEqual([...t.pointsByY.map((p) => p.y)].sort((a, b) => a - b))
    expect(t.xLines.map((l) => l.pos)).toEqual([...t.xLines.map((l) => l.pos)].sort((a, b) => a - b))
  })

  it('adds the anchors of lines, polylines, polygons and paths', () => {
    make('line', { x1: 11, y1: 12, x2: 13, y2: 14 }, layer)
    make('polygon', { points: '31,32 33,34 35,36' }, layer)
    make('polyline', { points: '41,42 43,44' }, layer)
    make('path', { d: 'M 51 52 L 53 54 C 55 56 57 58 59 60' }, layer)
    const t = collect()
    for (const [x, y] of [[11, 12], [13, 14], [31, 32], [35, 36], [41, 42], [43, 44], [51, 52], [53, 54], [59, 60]]) {
      expect(has(t, x, y)).toBe(true)
    }
    expect(has(t, 55, 56)).toBe(false) // control points are not anchors
  })

  it('leaves out excluded objects, frames, titles and hidden layers', () => {
    make('rect', { x: 1000, y: 1000, width: 5, height: 5 }, layer)
    const skip = make('rect', { x: 2000, y: 2000, width: 5, height: 5 }, layer)
    make('rect', { x: 3000, y: 3000, width: 5, height: 5, 'data-frame': '1' }, layer)
    const hidden = make('g', { class: 'layer', display: 'none' }, content)
    make('rect', { x: 4000, y: 4000, width: 5, height: 5 }, hidden)
    const t = collect({ exclude: [skip] })
    expect(has(t, 1000, 1000)).toBe(true)
    expect(has(t, 2000, 2000)).toBe(false)
    expect(has(t, 3000, 3000)).toBe(false)
    expect(has(t, 4000, 4000)).toBe(false)
  })

  it('leaves out ephemeral scaffolding (a tool\'s own preview)', () => {
    make('rect', { x: 500, y: 500, width: 5, height: 5, 'data-se-ephemeral': '' }, layer)
    expect(has(collect(), 500, 500)).toBe(false)
  })

  it('an element whose geometry cannot be read still contributes its box', () => {
    make('path', { d: 'not a path', x: 7, y: 8 }, layer)
    expect(has(collect(), 7, 8)).toBe(true)
  })

  it('gathers outline pieces only when asked', () => {
    make('path', { d: 'M 0 0 L 100 0 L 100 100' }, layer)
    expect(collect().segments).toEqual([])
    expect(collect({ segments: true }).segments.length).toBeGreaterThanOrEqual(2)
  })

  it('collects the other children of a group being edited, but only a box for a group elsewhere', () => {
    const edited = make('g', { id: 'edited' }, layer)
    make('rect', { x: 600, y: 600, width: 5, height: 5 }, edited)
    const closed = make('g', { id: 'closed' }, layer)
    make('rect', { x: 700, y: 700, width: 5, height: 5 }, closed)
    const t = collect({ enter: edited })
    expect(has(t, 600, 600)).toBe(true) // inside the entered group
    expect(has(t, 700, 700)).toBe(false) // inside a closed one: only its own box
  })
})

describe('svgCanvas.drawSnap', () => {
  let canvas
  let drawSnap
  let config
  let mode
  let group
  let collected
  let undo
  let overlay

  beforeEach(() => {
    undo = 0
    config = { gridSnapping: false, smartSnapping: true }
    overlay = vi.fn()
    mode = 'rect'
    group = null
    const content = make('svg', {}, document.body)
    const layer = make('g', { class: 'layer' }, content)
    collected = 0
    make('rect', { x: 100, y: 100, width: 50, height: 50 }, layer)
    canvas = {
      getCurConfig: () => config,
      getCurrentMode: () => mode,
      getCurrentGroup: () => group,
      getZoom: () => 1,
      getSvgContent: () => content,
      getResolution: () => ({ w: 640, h: 480 }),
      getStrokedBBoxDefaultVisible: () => { collected++; return { x: 100, y: 100, width: 50, height: 50 } },
      getGuides: () => ({ v: [], h: [] }),
      showSnapOverlay: (m) => overlay(m),
      undoMgr: { getUndoStackSize: () => undo, getRedoStackSize: () => 0 },
      getCurrentDrawing: () => ({ getCurrentLayer: () => layer })
    }
    canvas.snap = createSnap(canvas)
    drawSnap = createDrawSnap(canvas)
  })
  afterEach(() => { document.body.textContent = '' })

  it('lists the built-in modes that place points, and never the pencil', () => {
    for (const m of ['rect', 'ellipse', 'line', 'path', 'text', 'frame', 'square', 'circle', 'image']) expect(isDrawSnapMode(m)).toBe(true)
    for (const m of ['fhpath', 'select', 'pathedit', 'resize', 'zoom']) expect(isDrawSnapMode(m)).toBe(false)
  })

  it('snaps to a nearby corner and shows the guide', () => {
    expect(drawSnap.snapDrawPoint(103, 98)).toEqual({ x: 100, y: 100 })
    expect(overlay).toHaveBeenCalledTimes(1)
    expect(overlay.mock.calls[0][0]).toContainEqual({ t: 'ring', x: 100, y: 100 })
  })

  it('clears the guide (null) when nothing is near', () => {
    drawSnap.snapDrawPoint(300, 300)
    expect(overlay).toHaveBeenLastCalledWith(null)
  })

  it('the tolerance is eight screen pixels, so it shrinks as you zoom in', () => {
    expect(drawSnap.snapDrawPoint(107, 100).x).toBe(100)
    canvas.getZoom = () => 4
    drawSnap.clearDrawSnap()
    expect(drawSnap.snapDrawPoint(107, 100).x).toBe(107) // 7 content units = 28 px away
    expect(drawSnap.snapDrawPoint(101, 100).x).toBe(100)
  })

  it('does nothing when grid snapping is on, when smart snapping is off, in group context or in other modes', () => {
    config.gridSnapping = true
    expect(drawSnap.snapDrawPoint(103, 98)).toEqual({ x: 103, y: 98 })
    config.gridSnapping = false
    config.smartSnapping = false
    expect(drawSnap.snapDrawPoint(103, 98)).toEqual({ x: 103, y: 98 })
    config.smartSnapping = true
    mode = 'fhpath'
    expect(drawSnap.snapDrawPoint(103, 98)).toEqual({ x: 103, y: 98 })
    mode = 'select'
    expect(drawSnap.snapDrawPoint(103, 98)).toEqual({ x: 103, y: 98 })
    expect(overlay).not.toHaveBeenCalled()
  })

  it('a registered tool that opted in snaps in any mode', () => {
    mode = 'spiral'
    expect(drawSnap.snapDrawPoint(103, 98)).toEqual({ x: 103, y: 98 })
    expect(drawSnap.snapDrawPoint(103, 98, { tool: true })).toEqual({ x: 100, y: 100 })
  })

  it('collects the targets once per gesture and again after clearDrawSnap', () => {
    drawSnap.snapDrawPoint(103, 98)
    drawSnap.snapDrawPoint(120, 120)
    drawSnap.snapDrawPoint(400, 400)
    expect(collected).toBe(1)
    drawSnap.clearDrawSnap()
    drawSnap.snapDrawPoint(103, 98)
    expect(collected).toBe(2)
  })
  describe('hover (no button down)', () => {
    it('shows the guide a press would snap to, and returns the snapped point', () => {
      expect(drawSnap.hoverDrawSnap(103, 98)).toEqual({ x: 100, y: 100 })
      expect(drawSnap.hoverDrawSnap(300, 300)).toEqual({ x: 300, y: 300 })
      expect(overlay.mock.calls[0][0]).toContainEqual({ t: 'ring', x: 100, y: 100 })
    })

    it('collects the targets once while the pointer roams, and again when the drawing changes', () => {
      drawSnap.hoverDrawSnap(103, 98)
      drawSnap.hoverDrawSnap(300, 300)
      drawSnap.hoverDrawSnap(120, 120)
      expect(collected).toBe(1)
      undo = 1 // an edit landed on the undo stack
      drawSnap.hoverDrawSnap(103, 98)
      expect(collected).toBe(2)
    })

    it('rebuilds the targets when a shape appears that is not an undo step yet (a pen path in progress)', () => {
      drawSnap.hoverDrawSnap(103, 98)
      expect(collected).toBe(1)
      make('path', { d: 'M 0 0' }, document.querySelector('g.layer'))
      drawSnap.hoverDrawSnap(103, 98)
      expect(collected).toBeGreaterThan(1)
    })

    it('shares its targets with the gesture that follows, and a gesture end drops them', () => {
      drawSnap.hoverDrawSnap(103, 98)
      drawSnap.snapDrawPoint(103, 98)
      expect(collected).toBe(1)
      drawSnap.clearDrawSnap()
      drawSnap.hoverDrawSnap(103, 98)
      expect(collected).toBe(2)
    })

    it('clears its guide when the pointer leaves or the mode stops snapping, and never touches a press\'s guide', () => {
      drawSnap.hoverDrawSnap(103, 98)
      overlay.mockClear()
      drawSnap.clearDrawHover()
      expect(overlay).toHaveBeenCalledWith(null)
      overlay.mockClear()
      drawSnap.clearDrawHover() // nothing shown any more
      expect(overlay).not.toHaveBeenCalled()

      drawSnap.hoverDrawSnap(103, 98)
      overlay.mockClear()
      mode = 'select'
      drawSnap.hoverDrawSnap(103, 98)
      expect(overlay).toHaveBeenCalledWith(null)

      mode = 'rect'
      drawSnap.hoverDrawSnap(103, 98) // a hover is up...
      drawSnap.snapDrawPoint(103, 98) // ...then a press takes the overlay over
      overlay.mockClear()
      drawSnap.clearDrawHover()
      expect(overlay).not.toHaveBeenCalled()
    })

    it('obeys the same switches as a press: grid, smart snapping off, tools that did not opt in', () => {
      config.gridSnapping = true
      drawSnap.hoverDrawSnap(103, 98)
      config.gridSnapping = false
      config.smartSnapping = false
      drawSnap.hoverDrawSnap(103, 98)
      config.smartSnapping = true
      mode = 'spiral'
      drawSnap.hoverDrawSnap(103, 98)
      expect(overlay).not.toHaveBeenCalled()
      drawSnap.hoverDrawSnap(103, 98, { tool: true })
      expect(overlay).toHaveBeenCalledTimes(1)
    })
  })
})
