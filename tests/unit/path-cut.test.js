import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { parseAnchors, anchorsToD } from '../../packages/svgcanvas/core/anchor-path.ts'
import { cutSubpath, nearestOnPath, isCuttable } from '../../packages/svgcanvas/core/path-cut.ts'

const sub = (d) => parseAnchors(d)[0]
const r = (v) => Math.round(v * 100) / 100 + 0
const pts = (sp) => sp.anchors.map((a) => [r(a.p.x), r(a.p.y)])

describe('nearestOnPath', () => {
  it('finds the segment, parameter and distance', () => {
    const spot = nearestOnPath(parseAnchors('M0,0 L100,0 L100,100'), { x: 60, y: 3 }, 10)
    expect(spot).toMatchObject({ sub: 0, seg: 0 })
    expect(spot.t).toBeCloseTo(0.6, 2)
    expect(spot.dist).toBeCloseTo(3, 2)
  })
  it('is null beyond the tolerance', () => {
    expect(nearestOnPath(parseAnchors('M0,0 L100,0'), { x: 50, y: 30 }, 10)).toBeNull()
  })
  it('follows a curve', () => {
    const spot = nearestOnPath(parseAnchors('M0,0 C0,100 100,100 100,0'), { x: 50, y: 80 }, 10)
    expect(spot.t).toBeCloseTo(0.5, 1)
  })
})

describe('cutSubpath', () => {
  it('splits an open path in two, both pieces keeping the cut point', () => {
    const [a, b] = cutSubpath(sub('M0,0 L100,0 L100,100'), 0, 0.5, false)
    expect(pts(a)).toEqual([[0, 0], [50, 0]])
    expect(pts(b)).toEqual([[50, 0], [100, 0], [100, 100]])
    expect(a.closed || b.closed).toBe(false)
  })

  it('cutting a curve splits it into two curves that meet the original ends', () => {
    const [a, b] = cutSubpath(sub('M0,0 C0,100 100,100 100,0'), 0, 0.5, false)
    expect(a.anchors[1].p.x).toBeCloseTo(50)
    expect(a.anchors[1].p.y).toBeCloseTo(75)
    expect(a.anchors[1].hOut).toEqual(a.anchors[1].p) // the cut end has no handle
    expect(b.anchors[0].hIn).toEqual(b.anchors[0].p)
    expect(b.anchors[0].hOut.x).toBeGreaterThan(50)
  })

  it('cutting a closed path opens it: one path that starts and ends at the cut', () => {
    const out = cutSubpath(sub('M0,0 L100,0 L100,100 L0,100 Z'), 0, 0.5, false)
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(false)
    expect(pts(out[0])).toEqual([[50, 0], [100, 0], [100, 100], [0, 100], [0, 0], [50, 0]])
  })

  it('a cut at a node of a closed path does not add a node', () => {
    const [p] = cutSubpath(sub('M0,0 L100,0 L100,100 L0,100 Z'), 1, 0, false)
    expect(pts(p)).toEqual([[100, 0], [100, 100], [0, 100], [0, 0], [100, 0]])
  })

  it('a cut at the end of an open path changes nothing', () => {
    expect(cutSubpath(sub('M0,0 L100,0 L100,100'), 0, 0, false)).toBeNull()
    expect(cutSubpath(sub('M0,0 L100,0 L100,100'), 1, 1, false)).toBeNull()
  })

  it('remove: takes the segment out of an open path, leaving two pieces', () => {
    const out = cutSubpath(sub('M0,0 L10,0 L20,0 L30,0 L40,0'), 1, 0.5, true)
    expect(out.map(pts)).toEqual([[[0, 0], [10, 0]], [[20, 0], [30, 0], [40, 0]]])
  })

  it('remove: drops a piece left with a single node', () => {
    const out = cutSubpath(sub('M0,0 L10,0 L20,0 L30,0'), 0, 0.5, true)
    expect(out.map(pts)).toEqual([[[10, 0], [20, 0], [30, 0]]])
    expect(cutSubpath(sub('M0,0 L10,0'), 0, 0.5, true)).toEqual([])
  })

  it('remove: an opening in a closed outline is one open path', () => {
    const out = cutSubpath(sub('M0,0 L100,0 L100,100 L0,100 Z'), 1, 0.5, true)
    expect(out).toHaveLength(1)
    expect(out[0].closed).toBe(false)
    expect(pts(out[0])).toEqual([[100, 100], [0, 100], [0, 0], [100, 0]])
  })

  it('does not change the subpath it is given', () => {
    const sp = sub('M0,0 L100,0 L100,100')
    const before = anchorsToD([sp])
    cutSubpath(sp, 0, 0.5, false)
    expect(anchorsToD([sp])).toBe(before)
  })
})

describe('cutPathAt on the canvas', () => {
  let svgCanvas

  beforeEach(() => {
    document.body.textContent = ''
    const host = document.createElement('div')
    host.id = 'svgcanvas'
    const workarea = document.createElement('div')
    workarea.id = 'workarea'
    workarea.append(host)
    const toolsLeft = document.createElement('div')
    toolsLeft.id = 'tools_left'
    document.body.append(workarea, toolsLeft)
    svgCanvas = new SvgCanvas(host, {
      canvas_expansion: 3,
      dimensions: [640, 480],
      initFill: { color: 'FF0000', opacity: 1 },
      initStroke: { width: 5, color: '000000', opacity: 1 },
      initOpacity: 1,
      imgPath: '../editor/images',
      langPath: 'locale/',
      extPath: 'extensions/',
      extensions: [],
      initTool: 'select',
      wireframe: false
    })
  })

  afterEach(() => { document.body.textContent = '' })

  const add = (d, attr = {}) =>
    svgCanvas.addSVGElementsFromJson({ element: 'path', attr: { id: svgCanvas.getNextId(), d, stroke: '#f00', fill: 'none', ...attr } })

  it('an open line becomes two elements with the same style, in one undo step', () => {
    const el = add('M0,0 L100,0')
    const steps = svgCanvas.undoMgr.getUndoStackSize()
    const out = svgCanvas.cutPathAt(el, { x: 40, y: 2 }, { tolerance: 5 })
    expect(out).toHaveLength(2)
    expect(out[0]).toBe(el)
    expect(out[1].getAttribute('stroke')).toBe('#f00')
    expect(out[1].id).not.toBe(el.id)
    expect(parseAnchors(el.getAttribute('d'))[0].anchors.map((a) => r(a.p.x))).toEqual([0, 40])
    expect(parseAnchors(out[1].getAttribute('d'))[0].anchors.map((a) => r(a.p.x))).toEqual([40, 100])
    expect(svgCanvas.undoMgr.getUndoStackSize()).toBe(steps + 1)
    svgCanvas.undoMgr.undo()
    expect(el.getAttribute('d')).toBe('M0,0 L100,0')
    expect(out[1].isConnected).toBe(false)
  })

  it('a closed shape stays one element, now open', () => {
    const el = add('M0,0 L100,0 L100,100 L0,100 Z')
    const out = svgCanvas.cutPathAt(el, { x: 50, y: 1 }, { tolerance: 5 })
    expect(out).toEqual([el])
    expect(el.getAttribute('d')).not.toContain('Z')
  })

  it('remove takes the segment out: two elements without the stretch between', () => {
    const el = add('M0,0 L10,0 L20,0 L30,0 L40,0')
    const out = svgCanvas.cutPathAt(el, { x: 25, y: 0 }, { tolerance: 3, remove: true })
    expect(out).toHaveLength(2)
    expect(parseAnchors(el.getAttribute('d'))[0].anchors.map((a) => r(a.p.x))).toEqual([0, 10, 20])
    expect(parseAnchors(out[1].getAttribute('d'))[0].anchors.map((a) => r(a.p.x))).toEqual([30, 40])
  })

  it('a compound path keeps the pieces as its subpaths', () => {
    const el = add('M0,0 L100,0 M0,50 L100,50')
    const out = svgCanvas.cutPathAt(el, { x: 50, y: 0 }, { tolerance: 3 })
    expect(out).toEqual([el])
    expect(parseAnchors(el.getAttribute('d'))).toHaveLength(3)
  })

  it('removing the only segment of a line deletes the element', () => {
    const el = add('M0,0 L10,0')
    expect(svgCanvas.cutPathAt(el, { x: 5, y: 0 }, { tolerance: 3, remove: true })).toEqual([])
    expect(el.isConnected).toBe(false)
  })

  it('nothing near the point, or live geometry, is left alone', () => {
    const el = add('M0,0 L100,0')
    expect(svgCanvas.cutPathAt(el, { x: 50, y: 40 }, { tolerance: 5 })).toBeNull()
    const live = add('M0,0 L100,0', { 'se:orig-d': 'M0,0 L100,0' })
    expect(isCuttable(live)).toBe(false)
    expect(svgCanvas.cutPathAt(live, { x: 50, y: 0 }, { tolerance: 5 })).toBeNull()
  })
})
