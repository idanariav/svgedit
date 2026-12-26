import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import SvgCanvas from '../../packages/svgcanvas/svgcanvas.ts'
import { createPathSimplify as pathSimplifyInit, strengthToTolerance, strengthToRoundTurn, smoothTargets, countAnchors } from '../../packages/svgcanvas/core/path-simplify.ts'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { parseAnchors, anchorsToD } from '../../packages/svgcanvas/core/anchor-path.ts'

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

describe('strengthToRoundTurn', () => {
  it('maps 0 to a gentle limit (30°) and 1 to nearly every turn (150°)', () => {
    expect(strengthToRoundTurn(0)).toBe(30)
    expect(strengthToRoundTurn(1)).toBe(150)
    expect(strengthToRoundTurn(0.5)).toBe(90)
    expect(strengthToRoundTurn(9)).toBe(150)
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
      interactionStyle: { mark: vi.fn(), unmark: vi.fn() },
      call: vi.fn()
    }
  }

  /** What the preview shows for `el`: the `d` of its stand-in, the next sibling. */
  const shownD = (el) => el.nextElementSibling?.hasAttribute('data-se-ephemeral') ? el.nextElementSibling.getAttribute('d') : null

  const makePath = (d) => {
    const el = document.createElementNS(NS.SVG, 'path')
    el.setAttribute('d', d)
    // in a parent, as in a drawing: a preview's stand-in goes beside it
    document.createElementNS(NS.SVG, 'g').append(el)
    document.body.append(el.parentNode)
    return el
  }

  afterEach(() => { document.body.textContent = '' })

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
    const after = parseAnchors(shownD(path))[0].anchors
    expect(before).toBe(101)
    expect(after.length).toBeLessThan(10)
    expect(after.some((a) => Math.hypot(a.p.x - 180, a.p.y - 90) < 3)).toBe(true) // the corner survived
    // the drawing is not written and nothing is announced
    expect(path.getAttribute('d')).toBe(baseline)
    expect(canvas.call).not.toHaveBeenCalled()
  })

  it('Keep anchors mode curves the path through the same anchors: none added, none moved, a sharp corner kept', () => {
    const d = 'M0,0 L100,60 L200,0 L220,200 L300,150'
    const path = makePath(d)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    const stats = canvas.previewSmoothPath(0.4, 'round') // turns up to 78° are rounded
    const [sp] = parseAnchors(shownD(path))
    expect(sp.anchors.map((a) => a.p)).toEqual(parseAnchors(d)[0].anchors.map((a) => a.p))
    expect(stats).toEqual({ paths: 1, before: 5, after: 5 })
    const handled = (a) => a.hIn.x !== a.p.x || a.hIn.y !== a.p.y
    expect(handled(sp.anchors[1])).toBe(true) // a 62° turn: rounded
    expect(handled(sp.anchors[2])).toBe(false) // a ~100° turn: stays a corner at this strength
    // a stronger setting rounds it too, and re-fits from the original, so the two never compound
    canvas.previewSmoothPath(1, 'round')
    expect(handled(parseAnchors(shownD(path))[0].anchors[2])).toBe(true)
    canvas.previewSmoothPath(0.4, 'round')
    expect(shownD(path)).toBe(anchorsToD(parseAnchors(anchorsToD([sp]))))
  })

  it('the preview reports the anchors before and after', () => {
    const path = makePath(wobblyPolylineD())
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    const stats = canvas.previewSmoothPath(0.4)
    expect(stats).toEqual({ paths: 1, before: 101, after: countAnchors(shownD(path)) })
    expect(stats.after).toBeLessThan(10)
  })

  it('a selected group smooths every path in it, as one step; cancel puts them all back', () => {
    const g = document.createElementNS(NS.SVG, 'g')
    const a = makePath(wobblyPolylineD())
    const b = makePath(wobblyPolylineD())
    g.append(a, b)
    document.body.append(g)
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

  it('a new selection mid-session moves the preview to it', () => {
    const a = makePath(wobblyPolylineD())
    const b = makePath(wobblyPolylineD())
    const canvas = makeCanvas(a)
    Object.assign(canvas, pathSimplifyInit(canvas))
    a.id = 'a'
    b.id = 'b'
    canvas.previewSmoothPath(0.4)
    canvas.getSelectedElements.mockReturnValue([b])
    canvas.previewSmoothPath(0.4)
    expect(shownD(a)).toBeNull()
    expect(countAnchors(shownD(b))).toBeLessThan(10)
  })

  it('works on a plain hand-built path too: a sharp-cornered shape is left as it was', () => {
    const d = 'M10,10 L110,10 L110,70 L10,70 Z'
    const path = makePath(d)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const anchors = parseAnchors(shownD(path))[0]
    expect(anchors.closed).toBe(true)
    expect(anchors.anchors.length).toBe(4)
  })

  it('repeated strength changes refit from the original shape and never compound', () => {
    const path = makePath(wobblyPolylineD())
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const first = shownD(path)
    canvas.previewSmoothPath(1)
    canvas.previewSmoothPath(0.4)
    expect(shownD(path)).toBe(first)
    expect(path.parentNode.children).toHaveLength(2)
  })

  it('commit writes what the preview showed as one undo step and ends the session', () => {
    const path = makePath(wobblyPolylineD())
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    const smoothed = shownD(path)
    canvas.commitSmoothPath()
    expect(canvas.transact.mock.calls[0][0]).toBe('Smooth path')
    expect(canvas.addCommandToHistory).toHaveBeenCalledTimes(1)
    expect(path.getAttribute('d')).toBe(smoothed)
    expect(path.parentNode.children).toHaveLength(1)
    canvas.commitSmoothPath() // nothing left to commit
    expect(canvas.addCommandToHistory).toHaveBeenCalledTimes(1)
  })

  it('commit smooths the path as it is then, not as the preview found it', () => {
    const path = makePath(wobblyPolylineD())
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    path.setAttribute('d', `${path.getAttribute('d')} L400,400`)
    canvas.commitSmoothPath()
    expect(parseAnchors(path.getAttribute('d'))[0].anchors.at(-1).p).toEqual({ x: 400, y: 400 })
  })

  it('cancel drops the preview without an undo step, and a second cancel is a no-op', () => {
    const baseline = wobblyPolylineD()
    const path = makePath(baseline)
    const canvas = makeCanvas(path)
    Object.assign(canvas, pathSimplifyInit(canvas))
    canvas.previewSmoothPath(0.4)
    canvas.cancelSmoothPath()
    expect(path.getAttribute('d')).toBe(baseline)
    expect(path.parentNode.children).toHaveLength(1)
    expect(canvas.interactionStyle.unmark).toHaveBeenCalled()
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
