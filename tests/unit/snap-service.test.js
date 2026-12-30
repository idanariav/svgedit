import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { createSnap } from '../../packages/svgcanvas/core/snap.ts'
import { distanceMarks, gapMark, kindLabel, nodeGuideMarks } from '../../packages/svgcanvas/core/snap-overlay.ts'

const make = (tag, attrs, parent) => {
  const el = document.createElementNS(NS.SVG, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  parent.append(el)
  return el
}

describe('svgCanvas.snap', () => {
  let config
  let zoom
  let undo
  let collected
  let overlay
  let called
  let snap
  let layer
  let canvas

  beforeEach(() => {
    config = { smartSnapping: true }
    zoom = 1
    undo = 0
    collected = 0
    overlay = vi.fn()
    called = vi.fn()
    const content = make('svg', {}, document.body)
    layer = make('g', { class: 'layer' }, content)
    make('rect', { x: 100, y: 100, width: 50, height: 50 }, layer)
    canvas = {
      getCurConfig: () => config,
      getZoom: () => zoom,
      getSvgContent: () => content,
      getResolution: () => ({ w: 640, h: 480 }),
      getGuides: () => ({ v: [], h: [] }),
      getCurrentMode: () => 'select',
      getCurrentGroup: () => null,
      getStrokedBBoxDefaultVisible: () => { collected++; return { x: 100, y: 100, width: 50, height: 50 } },
      showSnapOverlay: overlay,
      undoMgr: { getUndoStackSize: () => undo, getRedoStackSize: () => 0 },
      getCurrentDrawing: () => ({ getCurrentLayer: () => layer }),
      call: called
    }
    snap = createSnap(canvas)
  })
  afterEach(() => { document.body.textContent = '' })

  describe('a drawing past the target budgets', () => {
    const move = () => snap.move({ x: 0, y: 0, width: 20, height: 20 }, 83, 0, {})

    it('says so once, however many gestures follow, and again after one that fits', () => {
      for (let i = 0; i < 3001; i++) make('rect', { x: i, y: 0, width: 1, height: 1 }, layer)
      move()
      snap.end()
      move()
      expect(called).toHaveBeenCalledTimes(1)
      expect(called).toHaveBeenCalledWith('snapTruncated')
    })

    it('counts the anchors budget too', () => {
      const points = Array.from({ length: 20001 }, (_, i) => `${i},${i % 7}`).join(' ')
      make('polygon', { points }, layer)
      move()
      expect(called).toHaveBeenCalledTimes(1)
    })

    it('stays quiet for an ordinary drawing', () => {
      move()
      expect(called).not.toHaveBeenCalled()
    })
  })

  it('picks the mode per op: the grid wins, then pixels, then smart guides', () => {
    expect(snap.mode('move')).toBe('smart')
    config.smartSnapping = false
    expect(snap.mode('move')).toBe('off')
    config.smartSnapping = true
    config.pixelSnapping = true
    expect(snap.mode('draw')).toBe('pixel')
    config.pixelSnapMove = false
    expect(snap.mode('move')).toBe('smart')
    config.gridSnapping = true
    expect(snap.mode('draw')).toBe('grid')
  })

  it('the tolerance is screen pixels, so it shrinks in content units as you zoom in', () => {
    expect(snap.tolerance()).toBe(8)
    zoom = 4
    expect(snap.tolerance()).toBe(2)
    config.snapTolerance = 16
    expect(snap.tolerance()).toBe(4)
  })

  it('snaps a move and draws its guides; a miss clears nothing it did not draw', () => {
    const r = snap.move({ x: 0, y: 0, width: 20, height: 20 }, 83, 0, {})
    expect(r.dx).toBe(80) // right edge to the rect's left edge at 100
    expect(overlay).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ t: 'line' })]))
    snap.move({ x: 0, y: 0, width: 20, height: 20 }, 40, 300, {})
    expect(overlay).toHaveBeenLastCalledWith(null)
  })

  it('does not move anything when snapping is off or the grid is on', () => {
    config.smartSnapping = false
    expect(snap.move({ x: 0, y: 0, width: 20, height: 20 }, 83, 0)).toEqual({ dx: 83, dy: 0 })
    config.smartSnapping = true
    config.gridSnapping = true
    expect(snap.move({ x: 0, y: 0, width: 20, height: 20 }, 83, 0)).toEqual({ dx: 83, dy: 0 })
  })

  it('a move with pixel snapping rounds instead', () => {
    config.pixelSnapping = true
    const r = snap.move({ x: 0.4, y: 0, width: 20, height: 20 }, 83.3, 0)
    expect(0.4 + r.dx).toBeCloseTo(84)
  })

  describe('wireframe proportion lines', () => {
    let guides
    beforeEach(() => {
      guides = vi.fn()
      canvas.showSnapGuides = guides
      config.wireframeSnapping = true
    })
    const box = { x: 0, y: 0, width: 20, height: 20 }

    it('takes an axis and holds it: nothing after pulls the box off the line', () => {
      // the right edge (125) is 3 short of the fifth line at 128
      const r = snap.move(box, 105, 300, {})
      expect(box.x + 20 + r.dx).toBe(128)
      expect(guides).toHaveBeenLastCalledWith(expect.objectContaining({ x: expect.objectContaining({ pos: 128 }) }))
    })

    it('holds it against whole pixels too, and rounds the free axis', () => {
      config.pixelSnapping = true
      const r = snap.move(box, 212, 30.4, {})
      expect(r.dx).toBeCloseTo(640 / 3)
      expect(r.dy).toBe(30)
    })

    it('leaves a Shift-locked axis alone: no snap, no guide', () => {
      const r = snap.move(box, 115, 300, { axis: 'y' })
      expect(r.dx).toBe(115)
      expect(guides.mock.lastCall[0].x).toBeNull()
    })

    it('pulls 8 screen pixels, so less content the further you zoom in', () => {
      config.smartSnapping = false
      expect(snap.move(box, 113, 30, {}).dx).toBe(118)
      zoom = 4
      expect(snap.move(box, 113, 30, {}).dx).toBe(113)
    })
  })

  it('a grab by an anchor snaps that point, not the box', () => {
    const r = snap.move({ x: 0, y: 0, width: 20, height: 20 }, 50, 50, { grab: { x: 45, y: 45 } })
    expect(r.dx).toBe(55) // the grabbed point (95, 95) lands on the rect's corner (100, 100)
    expect(r.dy).toBe(55)
  })

  it('collects the targets once per gesture, and again after end() or when the drawing changes', () => {
    snap.point({ x: 103, y: 98 })
    snap.point({ x: 120, y: 120 })
    expect(collected).toBe(1)
    undo = 1
    snap.point({ x: 103, y: 98 })
    expect(collected).toBe(2)
    snap.end()
    snap.point({ x: 103, y: 98 })
    expect(collected).toBe(3)
  })

  it('keeps separate targets for a different exclusion', () => {
    const a = snap.targets({ exclude: [] })
    const el = layer.firstElementChild
    el.id = 'r1'
    const b = snap.targets({ exclude: [el] })
    expect(b).not.toBe(a)
  })

  it('gathers outline pieces only when Snap to Path is on', () => {
    expect(snap.targets().segments).toEqual([])
    config.snapPaths = true
    make('path', { d: 'M 0 0 L 10 0' }, layer)
    expect(snap.targets().segments.length).toBeGreaterThan(0)
  })

  it('snaps a turn to the axes and ignores it when snapping is off', () => {
    expect(snap.turn(89, { x: 0, y: 0 })).toBe(90)
    config.smartSnapping = false
    expect(snap.turn(89, { x: 0, y: 0 })).toBe(89)
  })

  it('a point on a ruler line or object snaps; construction angles need a `from`', () => {
    expect(snap.point({ x: 103, y: 98 })).toMatchObject({ x: 100, y: 100, how: 'point' })
    const r = snap.point({ x: 400, y: 303 }, { from: { x: 300, y: 300 } })
    expect(r.how).toBe('ray')
  })

  it('show(null) and an empty list clear the overlay', () => {
    snap.show([])
    expect(overlay).toHaveBeenLastCalledWith(null)
  })
})

describe('snap overlay marks', () => {
  it('names the kind of thing a point took hold of', () => {
    expect(kindLabel('corner')).toBeTruthy()
    expect(kindLabel('perpendicular')).not.toBe(kindLabel('tangent'))
  })

  it('a node guide is a line and a ring per matched node, one ring when both axes matched the same node', () => {
    const target = { x: 50, y: 50, index: 1 }
    const marks = nodeGuideMarks({ pos: 50, target }, { pos: 50, target }, { x: 52, y: 52 })
    expect(marks.filter((m) => m.t === 'ring').length).toBe(1)
    expect(marks.filter((m) => m.t === 'line').length).toBe(2)
    expect(nodeGuideMarks(null, null, { x: 0, y: 0 })).toEqual([])
  })

  it('distance marks draw the box measured to, a gap and its label per measure', () => {
    const marks = distanceMarks([{ x1: 0, y1: 0, x2: 10, y2: 0, value: 10 }], { x: 10, y: -5, width: 5, height: 10 }, ['10'])
    expect(marks.map((m) => m.t)).toEqual(['box', 'gap', 'label'])
    expect(gapMark(0, 0, 1, 1)).toEqual({ t: 'gap', x1: 0, y1: 0, x2: 1, y2: 1 })
  })
})
