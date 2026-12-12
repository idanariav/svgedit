import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { createPathSimplify as pathSimplifyInit, strengthToTolerance, smoothTargets, countAnchors } from '../../packages/svgcanvas/core/path-simplify.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { parseAnchors } from '../../packages/svgcanvas/core/anchor-path.ts'

// The fit itself is covered in path-fit.test.js; these tests cover the strength -> tolerance
// mapping, the Smooth Path preview / commit / cancel session and the pencil commit around it.

describe('strengthToTolerance', () => {
  it('maps 0 to the finest tolerance and 1 to the coarsest, in user units', () => {
    expect(strengthToTolerance(0)).toBe(0.5)
    expect(strengthToTolerance(1)).toBe(10)
  })

  it('maps 0.5 to the midpoint', () => {
    expect(strengthToTolerance(0.5)).toBe(5.25)
  })

  it('clamps out-of-range strength', () => {
    expect(strengthToTolerance(-1)).toBe(0.5)
    expect(strengthToTolerance(2)).toBe(10)
  })
})

describe('Smooth Path session', () => {
  const makeCanvas = (pathElement) => {
    const selector = { resize: vi.fn() }
    const addCommandToHistory = vi.fn()
    return {
      getSelectedElements: vi.fn(() => [pathElement]),
      addCommandToHistory,
      // no model here: the transaction runs its mutations and records one command
      transact: vi.fn((label, fn) => { fn(); addCommandToHistory({ label }) }),

      selectorManager: { requestSelector: vi.fn(() => selector) },
      call: vi.fn()
    }
  }

  const makePath = (d) => {
    const el = document.createElementNS(NS.SVG, 'path')
    el.setAttribute('d', d)
    return el
  }

  // A wobbly line with a sharp corner: 60 jittered points along a diagonal, then 40 back.
  const wobblyPolylineD = () => {
    const pts = []
    for (let i = 0; i <= 60; i++) pts.push([i * 3, i * 1.5 + Math.sin(i * 1.9) * 0.4])
    for (let i = 1; i <= 40; i++) pts.push([180 - i * 2.5, 90 + i * 2 + Math.cos(i * 2.1) * 0.4])
    return `M${pts.map((p) => p.join(',')).join(' L')}`
  }

  it('warns and no-ops when nothing is selected', () => {
    const canvas = { getSelectedElements: vi.fn(() => []) }
    Object.assign(canvas, pathSimplifyInit(canvas))
    expect(() => canvas.previewSmoothPath(0.4)).not.toThrow()
  })

  it('previewing refits the path with far fewer anchors and keeps its corner', () => {
    const baseline = wobblyPolylineD()
    const path = makePath(baseline)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const before = parseAnchors(baseline)[0].anchors.length
    const after = parseAnchors(path.getAttribute('d'))[0].anchors
    expect(before).toBe(101)
    expect(after.length).toBeLessThan(10)
    expect(after.some((a) => Math.hypot(a.p.x - 180, a.p.y - 90) < 3)).toBe(true) // the corner survived
    expect(canvas.call).toHaveBeenCalledWith('changed', [path])
  })

  it('the preview reports the anchors before and after', () => {
    const path = makePath(wobblyPolylineD())
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    const stats = canvas.previewSmoothPath(0.4)
    expect(stats).toEqual({ paths: 1, before: 101, after: countAnchors(path.getAttribute('d')) })
    expect(stats.after).toBeLessThan(10)
  })

  it('a selected group smooths every path in it, as one step; cancel puts them all back', () => {
    const g = document.createElementNS(NS.SVG, 'g')
    const a = makePath(wobblyPolylineD())
    const b = makePath(wobblyPolylineD())
    g.append(a, b)
    const canvas = makeCanvas(g)
    Object.assign(canvas, pathSimplifyInit(canvas))
    expect(canvas.canSmoothPaths([g])).toBe(true)
    expect(canvas.previewSmoothPath(0.4)).toMatchObject({ paths: 2, before: 202 })
    canvas.cancelSmoothPath()
    expect(countAnchors(a.getAttribute('d')) + countAnchors(b.getAttribute('d'))).toBe(202)
    canvas.previewSmoothPath(0.4)
    canvas.commitSmoothPath()
    expect(canvas.transact).toHaveBeenCalledTimes(1)
    expect(canvas.transact.mock.calls[0][0]).toBe('Smooth paths')
    expect(countAnchors(a.getAttribute('d'))).toBeLessThan(10)
    expect(countAnchors(b.getAttribute('d'))).toBeLessThan(10)
  })

  it('a new selection mid-session restores the paths of the old one', () => {
    const a = makePath(wobblyPolylineD())
    const b = makePath(wobblyPolylineD())
    const canvas = makeCanvas(a)
    Object.assign(canvas, pathSimplifyInit(canvas))
    a.id = 'a'
    b.id = 'b'
    canvas.previewSmoothPath(0.4)
    canvas.getSelectedElements.mockReturnValue([b])
    canvas.previewSmoothPath(0.4)
    expect(countAnchors(a.getAttribute('d'))).toBe(101)
    expect(countAnchors(b.getAttribute('d'))).toBeLessThan(10)
  })

  it('works on a plain hand-built path too: a sharp-cornered shape is left as it was', () => {
    const d = 'M10,10 L110,10 L110,70 L10,70 Z'
    const path = makePath(d)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const anchors = parseAnchors(path.getAttribute('d'))[0]
    expect(anchors.closed).toBe(true)
    expect(anchors.anchors.length).toBe(4)
  })

  it('repeated strength changes refit from the original shape and never compound', () => {
    const path = makePath(wobblyPolylineD())
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const first = path.getAttribute('d')
    canvas.previewSmoothPath(1)
    canvas.previewSmoothPath(0.4)
    expect(path.getAttribute('d')).toBe(first)
  })

  it('commit records baseline -> final as one undo step and ends the session', () => {
    const baseline = wobblyPolylineD()
    const path = makePath(baseline)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const smoothed = path.getAttribute('d')
    path.setAttribute('d', 'M0 0') // the transaction starts from the shape the session found, not the preview
    canvas.transact.mockImplementationOnce((label, fn) => {
      expect(path.getAttribute('d')).toBe(baseline)
      fn()
      canvas.addCommandToHistory({ label })
    })
    path.setAttribute('d', smoothed)
    canvas.commitSmoothPath()
    expect(canvas.transact.mock.calls[0][0]).toBe('Smooth path')
    expect(canvas.addCommandToHistory).toHaveBeenCalledTimes(1)
    expect(path.getAttribute('d')).toBe(smoothed)
    canvas.commitSmoothPath() // nothing left to commit
    expect(canvas.addCommandToHistory).toHaveBeenCalledTimes(1)
  })

  it('cancel restores the original d without an undo step, and a second cancel is a no-op', () => {
    const baseline = wobblyPolylineD()
    const path = makePath(baseline)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    canvas.cancelSmoothPath()
    expect(path.getAttribute('d')).toBe(baseline)
    expect(canvas.addCommandToHistory).not.toHaveBeenCalled()
    expect(() => canvas.cancelSmoothPath()).not.toThrow()
  })

  it('commit with no prior preview is a no-op (no undo command recorded)', () => {
    const path = makePath('M0,0 L10,1 L20,0')
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.commitSmoothPath()
    expect(canvas.transact).not.toHaveBeenCalled()
  })

  it('smoothTargets: paths, and paths in plain groups; not locked, hidden, generated, arrow-aligned or a blend part', () => {
    const p = (attrs = {}) => {
      const el = makePath('M0,0 L10,1 L20,0')
      for (const [k, v] of Object.entries(attrs)) el.setAttributeNS(k.startsWith('se:') ? NS.SE : null, k, v)
      return el
    }
    const plain = p()
    const group = document.createElementNS(NS.SVG, 'g')
    const inner = p()
    group.append(inner, p({ 'se:repeat-copy': '1' }), p({ 'se:draw-inside-stroke': '1' }))
    const blend = document.createElementNS(NS.SVG, 'g')
    blend.setAttributeNS(NS.SE, 'se:blend', '1')
    blend.append(p())
    const rect = document.createElementNS(NS.SVG, 'rect')
    const live = p({ 'se:taper-d': 'M0,0 L10,0' })
    const targets = smoothTargets([plain, group, blend, rect, p({ 'se:locked': 'true' }), p({ display: 'none' }), p({ 'se:arrow-d': 'M0,0' }), live, null])
    expect(targets).toEqual([plain, inner, live])
  })

  it('simplifyPathD (the one-shot refit used by ext-puppet-warp) returns absolute path data, or null for nothing', () => {
    const canvas = makeCanvas(makePath('M0,0'))
    Object.assign(canvas, pathSimplifyInit(canvas))
    const d = canvas.simplifyPathD(wobblyPolylineD(), 1)
    expect(d).toMatch(/^M[\d.,-]+( [LC][\d.,\s-]+)+$/)
    expect(parseAnchors(d)[0].anchors.length).toBeLessThan(20)
    expect(canvas.simplifyPathD('', 1)).toBeNull()
  })
})

describe('simplifyFreehand (the pencil commit)', () => {
  const polyline = (pts) => {
    const el = document.createElementNS(NS.SVG, 'polyline')
    el.setAttribute('points', pts.map((p) => p.join(',')).join(' '))
    // jsdom has no SVGPointList; give it the part of the API the code reads
    el.points = { numberOfItems: pts.length, getItem: (i) => ({ x: pts[i][0], y: pts[i][1] }) }
    return el
  }
  const makeCanvas = () => ({
    getId: () => 'svg_7',
    addSVGElementsFromJson: vi.fn((json) => {
      const el = document.createElementNS(NS.SVG, json.element)
      for (const [k, v] of Object.entries(json.attr)) el.setAttribute(k, v)
      return el
    }),
    pathActions: { smoothPolylineIntoPath: vi.fn(() => 'legacy') }
  })

  it('swaps the polyline for a fitted, freehand-stamped path that reuses its id', () => {
    const canvas = makeCanvas()
    Object.assign(canvas, pathSimplifyInit(canvas))
    const wave = Array.from({ length: 120 }, (_, i) => [i * 2, 30 * Math.sin(i / 15)])
    const path = canvas.simplifyFreehand(polyline(wave), 2)
    expect(path.tagName).toBe('path')
    expect(path.getAttribute('id')).toBe('svg_7')
    expect(path.getAttribute('data-freehand')).toBe('1')
    expect(path.getAttribute('fill')).toBe('none')
    expect(canvas.addSVGElementsFromJson.mock.calls[0][0].curStyles).toBe(true)
    const anchors = parseAnchors(path.getAttribute('d'))[0].anchors
    expect(anchors.length).toBeLessThan(15)
    expect(anchors[0].p).toEqual({ x: 0, y: 0 })
  })

  it('a loop drawn back onto its start is committed as a closed path', () => {
    const canvas = makeCanvas()
    Object.assign(canvas, pathSimplifyInit(canvas))
    const ring = Array.from({ length: 200 }, (_, i) => [100 + 40 * Math.cos(i / 199 * 2 * Math.PI), 100 + 40 * Math.sin(i / 199 * 2 * Math.PI)])
    const path = canvas.simplifyFreehand(polyline(ring), 2)
    expect(parseAnchors(path.getAttribute('d'))[0].closed).toBe(true)
    expect(path.getAttribute('d')).toMatch(/Z$/)
  })

  it('a bigger fidelity gives a coarser curve', () => {
    const canvas = makeCanvas()
    Object.assign(canvas, pathSimplifyInit(canvas))
    const wiggle = Array.from({ length: 200 }, (_, i) => [i * 1.5, 12 * Math.sin(i / 3) + 40 * Math.sin(i / 30)])
    const count = (fidelity) => parseAnchors(canvas.simplifyFreehand(polyline(wiggle), fidelity).getAttribute('d'))[0].anchors.length
    expect(count(0.5)).toBeGreaterThan(count(8))
  })

  it('falls back to a sane default for a missing or invalid fidelity', () => {
    const canvas = makeCanvas()
    Object.assign(canvas, pathSimplifyInit(canvas))
    const wave = Array.from({ length: 60 }, (_, i) => [i * 2, 10 * Math.sin(i / 8)])
    for (const bad of [undefined, NaN, 0, -3]) {
      expect(canvas.simplifyFreehand(polyline(wave), bad).tagName).toBe('path')
    }
  })

  it('leaves a one-point polyline alone and uses the legacy smoothing if the fit throws', () => {
    const canvas = makeCanvas()
    Object.assign(canvas, pathSimplifyInit(canvas))
    const single = polyline([[1, 1]])
    expect(canvas.simplifyFreehand(single, 2)).toBe(single)
    canvas.addSVGElementsFromJson.mockImplementation(() => { throw new Error('boom') })
    expect(canvas.simplifyFreehand(polyline([[0, 0], [10, 10], [20, 0]]), 2)).toBe('legacy')
  })
})

describe('Smooth Path on the canvas: live geometry', () => {
  let svgCanvas

  beforeEach(() => {
    document.body.textContent = ''
    const editor = document.createElement('div')
    editor.id = 'svg_editor'
    const workarea = document.createElement('div')
    workarea.id = 'workarea'
    const svgcanvas = document.createElement('div')
    svgcanvas.id = 'svgcanvas'
    svgcanvas.style.visibility = 'hidden'
    workarea.append(svgcanvas)
    const toolsLeft = document.createElement('div')
    toolsLeft.id = 'tools_left'
    editor.append(workarea, toolsLeft)
    document.body.append(editor)
    svgCanvas = new SvgCanvas(svgcanvas, {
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

  afterEach(() => {
    document.body.textContent = ''
  })

  it('a path with live corners is smoothed at its source and keeps its corners; undo brings back both', () => {
    // a wobbly run, then a sharp corner
    const pts = []
    for (let i = 0; i <= 60; i++) pts.push([20 + i * 3, 20 + Math.sin(i * 1.9) * 0.3])
    for (let i = 1; i <= 40; i++) pts.push([200 + Math.cos(i * 2.1) * 0.3, 20 + i * 3])
    const path = svgCanvas.addSVGElementsFromJson({ element: 'path', attr: { id: 'p', d: `M${pts.map((pt) => pt.join(',')).join(' L')}`, fill: 'none', stroke: '#000', 'stroke-width': 2 } })
    svgCanvas.selectOnly([path], true)
    svgCanvas.applyCornerRadius(10)
    const source = path.getAttribute('se:orig-d')
    const d = path.getAttribute('d')
    expect(source).toBeTruthy()
    expect(countAnchors(source)).toBe(101)
    svgCanvas.undoMgr.snapshots.baseline()
    expect(svgCanvas.canSmoothPaths([path])).toBe(true)

    const stats = svgCanvas.previewSmoothPath(0.4)
    expect(stats.before).toBe(101) // counted on the source, the geometry being refit
    expect(stats.after).toBeLessThan(10)
    svgCanvas.commitSmoothPath()
    expect(countAnchors(path.getAttribute('se:orig-d'))).toBe(stats.after)
    expect(path.getAttribute('se:corner-radius')).toBeTruthy()
    expect(path.getAttribute('d')).not.toBe(d)
    expect(svgCanvas.checkDrawing()).toEqual([])
    expect(svgCanvas.undoMgr.getNextUndoCommandText()).toBe('Smooth path')

    svgCanvas.undoMgr.undo()
    expect(path.getAttribute('se:orig-d')).toBe(source)
    expect(path.getAttribute('d')).toBe(d)
  })
})
