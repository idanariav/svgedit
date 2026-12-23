import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { registerCurvatureTool } from '../../packages/svgcanvas/core/curvature-tool.ts'
import { parseAnchors, isSmooth, hasIn, hasOut } from '../../packages/svgcanvas/core/anchor-path.ts'
import { isDrag } from '../../packages/svgcanvas/core/pointer-intent.ts'

describe('Curvature tool', () => {
  let svgCanvas
  let tool
  let layer
  let selected
  let rubber
  let ctx
  let calls

  beforeEach(() => {
    layer = document.createElementNS(NS.SVG, 'g')
    document.body.append(layer)
    selected = []
    rubber = true
    calls = []
    let id = 0
    const make = (opts) => {
      const el = document.createElementNS(NS.SVG, opts.element)
      for (const [k, v] of Object.entries(opts.attr)) el.setAttribute(k, v)
      return el
    }
    svgCanvas = {
      registerTool: vi.fn((def) => { tool = def }),
      getZoom: () => 1,
      getCurConfig: () => ({ penAutoEdit: true }),
      getSelectedElements: () => selected,
      getCurrentGroup: () => null,
      getCurrentDrawing: () => ({ getCurrentLayer: () => layer }),
      buildElementFromJson: vi.fn(make),
      insertElementFromJson: vi.fn((opts) => {
        const el = make({ ...opts, attr: { ...opts.attr, id: `path${++id}` } })
        layer.append(el)
        return el
      }),
      getStyle: () => ({ opacity: 1 }),
      beginTransaction: vi.fn(() => ({ commit: vi.fn(), cancel: vi.fn(), relabel: vi.fn() })),
      transact: vi.fn((label, fn) => { calls.push(['transact', label]); return fn() }),
      call: vi.fn(),
      finishCreatedElement: vi.fn(),
      setCursorHint: vi.fn(),
      activeGesture: () => null,
      setElementAttributes: vi.fn((label, el, attrs) => { calls.push(['set', label]); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v) })
    }
    registerCurvatureTool(svgCanvas, {
      rubberBand: () => rubber,
      setRubberBand: (on) => { rubber = on },
      rubberBandLabel: () => ({ label: 'Rubber band', title: 'Show the curve to the pointer' })
    })
    ctx = { addOverlay: vi.fn(), clearOverlays: vi.fn(), relabel: vi.fn((l) => calls.push(['relabel', l])) }
  })

  afterEach(() => { document.body.textContent = '' })

  let pressAt = null
  const ev = (x, y, { detail = 1, shift = false, alt = false, pointerType = null } = {}) => ({
    x,
    y,
    rawX: x,
    rawY: y,
    mods: { shift, alt },
    event: { detail },
    pen: pointerType ? { pointerType } : undefined,
    dragging: pressAt ? isDrag(x - pressAt.x, y - pressAt.y) : false
  })
  const down = (x, y, opts) => { pressAt = { x, y }; tool.pointerDown(ctx, ev(x, y, opts)) }
  const move = (x, y) => tool.pointerMove(ctx, ev(x, y))
  const up = (x, y, opts) => { const r = tool.pointerUp(ctx, ev(x, y, opts)); pressAt = null; return r }
  const click = (x, y, opts) => { down(x, y, opts); return up(x, y, opts) }
  const keyDown = (key) => tool.keyDown(ctx, { key, code: key })
  const made = () => svgCanvas.insertElementFromJson.mock.results.map((r) => r.value)
  const overlays = () => ctx.addOverlay.mock.calls.map((c) => c[0])

  /** A plain path in the layer, selected, as the Pen would leave it. */
  const select = (d) => {
    const el = document.createElementNS(NS.SVG, 'path')
    el.setAttribute('id', 'target')
    el.setAttribute('d', d)
    layer.append(el)
    selected = [el]
    return el
  }
  const anchorsOf = (el) => parseAnchors(el.getAttribute('d'))

  describe('drawing', () => {
    it('is the registered tool of mode curvature, with hover and snapping', () => {
      expect(tool.id).toBe('curvature')
      expect(tool.wantsHover).toBe(true)
      expect(tool.snap).toBe(true)
    })

    it('draws nothing into the drawing until it is finished: the preview is an overlay', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      expect(layer.children.length).toBe(0)
      expect(svgCanvas.insertElementFromJson).not.toHaveBeenCalled()
      expect(overlays().some((el) => el.id === 'curvature_preview')).toBe(true)
    })

    it('a double-click ends the path open on release, as one created path', () => {
      click(10, 10)
      click(60, 10)
      down(60, 10, { detail: 2 })
      expect(svgCanvas.insertElementFromJson).not.toHaveBeenCalled()
      const r = up(60, 10)
      expect(made()).toHaveLength(1)
      expect(r).toEqual({ created: made()[0] })
    })

    it('a double-click counted only on its second release (the automation, some browsers) ends the path too', () => {
      click(10, 10)
      click(60, 10)
      down(60, 10) // press 2 is numbered 1
      const r = up(60, 10, { detail: 2 })
      expect(made()).toHaveLength(1)
      expect(r).toEqual({ created: made()[0] })
    })

    it('a path of one point finishes nothing', () => {
      click(10, 10)
      down(10, 10, { detail: 2 })
      expect(up(10, 10)).toBeUndefined()
      expect(made()).toHaveLength(0)
    })

    it('Alt-click places a corner; a plain click places a smooth point', () => {
      click(10, 10)
      click(60, 10, { alt: true })
      click(110, 50)
      click(160, 10)
      down(160, 10, { detail: 2 })
      up(160, 10)
      const sp = anchorsOf(made()[0])[0]
      expect(sp.anchors).toHaveLength(4)
      expect(isSmooth(sp.anchors[1])).toBe(false)
      expect(isSmooth(sp.anchors[2])).toBe(true)
    })

    it('Shift-click places a smooth stop: the next point does not re-curve the segment into it', () => {
      click(10, 10)
      click(60, 60)
      click(110, 20, { shift: true })
      click(160, 80)
      keyDown('Enter')
      click(10, 110)
      click(60, 160)
      click(110, 120)
      click(160, 180)
      keyDown('Enter')
      const [stopped, plain] = made().map((el) => anchorsOf(el)[0].anchors)
      expect(isSmooth(stopped[2])).toBe(true)
      expect(stopped[2].hIn.y - stopped[2].p.y).not.toBeCloseTo(plain[2].hIn.y - plain[2].p.y)
    })

    it('clicking the first point of three or more closes and ends the path', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      const r = click(10, 10)
      expect(made()).toHaveLength(1)
      expect(made()[0].getAttribute('d')).toMatch(/Z\s*$/i)
      expect(r).toEqual({ created: made()[0] })
    })

    it('dragging a placed point moves it without flipping it', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      down(60, 10)
      move(70, 25)
      up(70, 25)
      click(100, 100)
      down(100, 100, { detail: 2 })
      up(100, 100)
      const sp = anchorsOf(made()[0])[0]
      expect(sp.anchors[1].p).toEqual({ x: 70, y: 25 })
      expect(isSmooth(sp.anchors[1])).toBe(true)
    })

    it('Alt-click on a placed point flips it, and a touch tap does too (a tablet has no Alt)', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      click(60, 10, { alt: true })
      click(60, 60, { pointerType: 'touch' })
      click(100, 100)
      down(100, 100, { detail: 2 })
      up(100, 100)
      const sp = anchorsOf(made()[0])[0]
      expect(isSmooth(sp.anchors[1])).toBe(false)
      expect(isSmooth(sp.anchors[2])).toBe(false)
    })

    it('a mouse click on a placed point does nothing (no accidental flip)', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      click(60, 10)
      keyDown('Enter')
      const sp = anchorsOf(made()[0])[0]
      expect(sp.anchors).toHaveLength(3)
      expect(isSmooth(sp.anchors[1])).toBe(true)
    })

    it('a touch double-tap on a placed point finishes without leaving it flipped', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      click(60, 60, { pointerType: 'touch' })
      down(60, 60, { detail: 2, pointerType: 'touch' })
      up(60, 60)
      const sp = anchorsOf(made()[0])[0]
      expect(sp.anchors).toHaveLength(3)
      expect(hasIn(sp.anchors[2]) || hasOut(sp.anchors[2])).toBe(true) // an end curves into its segment; flipped it would be a bare corner
    })

    it('Backspace takes the last point back, and the one before after it; the last point stays', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      expect(keyDown('Backspace')).toBe(true)
      expect(keyDown('Delete')).toBe(true)
      expect(keyDown('Backspace')).toBe(false) // one point left: nothing to take back
      click(100, 100)
      keyDown('Enter')
      const sp = anchorsOf(made()[0])[0]
      expect(sp.anchors.map((a) => a.p)).toEqual([{ x: 10, y: 10 }, { x: 100, y: 100 }])
    })

    it('Backspace removes the point last dragged, not necessarily the last placed', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      down(60, 10)
      move(66, 22)
      up(66, 22)
      keyDown('Backspace')
      keyDown('Enter')
      const sp = anchorsOf(made()[0])[0]
      expect(sp.anchors.map((a) => a.p)).toEqual([{ x: 10, y: 10 }, { x: 60, y: 60 }])
    })

    it('Enter finishes the path open as its own step through the registry\'s finishing', () => {
      click(10, 10)
      click(60, 10)
      expect(keyDown('Enter')).toBe(true)
      expect(made()).toHaveLength(1)
      expect(svgCanvas.finishCreatedElement).toHaveBeenCalledWith(made()[0], undefined, { keepOpacity: true })
      expect(keyDown('Enter')).toBe(false)
    })

    it('leaving the tool mid-path finishes it in its own transaction and stays in the new tool', () => {
      click(10, 10)
      click(60, 10)
      tool.deactivate(ctx)
      expect(made()).toHaveLength(1)
      expect(svgCanvas.beginTransaction).toHaveBeenCalledWith('Draw curvature path')
      expect(svgCanvas.call).toHaveBeenCalledWith('elementInserted', [made()[0]])
      expect(svgCanvas.finishCreatedElement).not.toHaveBeenCalled()
      expect(ctx.clearOverlays).toHaveBeenCalled()
    })

    it('leaving an idle tool finishes nothing', () => {
      tool.deactivate(ctx)
      expect(svgCanvas.beginTransaction).not.toHaveBeenCalled()
    })

    it('Escape mid-press takes the press back (a point that was being placed or dragged)', () => {
      click(10, 10)
      click(60, 10)
      down(60, 10)
      move(90, 40)
      tool.cancel(ctx)
      keyDown('Enter')
      expect(anchorsOf(made()[0])[0].anchors.map((a) => a.p)).toEqual([{ x: 10, y: 10 }, { x: 60, y: 10 }])
    })

    it('the rubber band follows the pointer unless the option turns it off', () => {
      click(10, 10)
      ctx.addOverlay.mockClear()
      tool.pointerMove(ctx, ev(80, 40))
      const hasBand = () => overlays().some((el) => el.tagName === 'path' && el.getAttribute('d')?.includes('80,40'))
      expect(hasBand()).toBe(true)
      tool.setOption('rubberBand', false)
      ctx.addOverlay.mockClear()
      tool.pointerMove(ctx, ev(80, 40))
      expect(hasBand()).toBe(false)
      expect(tool.options()[0]).toMatchObject({ id: 'rubberBand', type: 'checkbox', value: false })
    })

    it('hints the cursor: the first point closes, an Alt over a point converts', () => {
      click(10, 10)
      click(60, 10)
      click(60, 60)
      tool.pointerMove(ctx, ev(10, 10))
      expect(svgCanvas.setCursorHint).toHaveBeenLastCalledWith('close')
      tool.pointerMove(ctx, { ...ev(60, 10), mods: { alt: true, shift: false } })
      expect(svgCanvas.setCursorHint).toHaveBeenLastCalledWith('convert')
      tool.pointerMove(ctx, ev(60, 10))
      expect(svgCanvas.setCursorHint).toHaveBeenLastCalledWith('grab')
      tool.pointerMove(ctx, ev(200, 200))
      expect(svgCanvas.setCursorHint).toHaveBeenLastCalledWith(null)
    })
  })

  describe('editing the selected path', () => {
    const WAVE = 'M0,100 C20,60 60,60 100,100 C140,140 180,140 200,100 C220,60 260,60 300,100'

    it('shows the path\'s points while it is selected', () => {
      select(WAVE)
      tool.pointerMove(ctx, ev(500, 500))
      expect(overlays().filter((el) => el.tagName === 'circle')).toHaveLength(4)
    })

    it('a drag on a point moves it, recurving only the two segments at it, in one labelled step', () => {
      const el = select(WAVE)
      const before = anchorsOf(el)[0]
      down(100, 100)
      move(110, 130)
      up(110, 130)
      const after = anchorsOf(el)[0]
      expect(after.anchors[1].p).toEqual({ x: 110, y: 130 })
      // the segments beyond the neighbours do not move
      expect(after.anchors[3].p).toEqual(before.anchors[3].p)
      expect(after.anchors[2].hOut).toEqual(before.anchors[2].hOut)
      expect(calls).toContainEqual(['relabel', 'Move point'])
    })

    it('a click on a point without a drag changes nothing', () => {
      const el = select(WAVE)
      const d0 = el.getAttribute('d')
      click(100, 100)
      expect(el.getAttribute('d')).toBe(d0)
      expect(ctx.relabel).not.toHaveBeenCalled()
    })

    it('Alt-click on an inner point flips smooth ⇄ corner; a double-click does too', () => {
      const el = select(WAVE)
      const was = isSmooth(anchorsOf(el)[0].anchors[1])
      click(100, 100, { alt: true })
      expect(isSmooth(anchorsOf(el)[0].anchors[1])).toBe(!was)
      down(100, 100, { detail: 2 })
      up(100, 100)
      expect(isSmooth(anchorsOf(el)[0].anchors[1])).toBe(was)
      expect(calls).toContainEqual(['relabel', 'Convert point'])
    })

    it('a click on a segment adds a smooth point there without changing the shape', () => {
      const el = select(WAVE)
      click(50, 70) // on the first curve
      const sp = anchorsOf(el)[0]
      expect(sp.anchors).toHaveLength(5)
      expect(isSmooth(sp.anchors[1])).toBe(true)
      expect(calls).toContainEqual(['relabel', 'Add point'])
    })

    it('goes on from a current end: a click anywhere adds a point, the old segments keep their shape', () => {
      const el = select(WAVE)
      const before = anchorsOf(el)[0]
      click(300, 100, { alt: true }) // Alt on an end: it becomes the current point, nothing changes
      expect(anchorsOf(el)[0].anchors).toHaveLength(4)
      click(380, 40)
      const sp = anchorsOf(el)[0]
      expect(sp.anchors).toHaveLength(5)
      expect(sp.anchors[4].p).toEqual({ x: 380, y: 40 })
      expect(sp.anchors[0].p).toEqual(before.anchors[0].p)
      expect(sp.anchors[1]).toEqual(before.anchors[1])
      // the new point becomes the current end: the next click goes on from it
      click(450, 90)
      expect(anchorsOf(el)[0].anchors).toHaveLength(6)
    })

    it('a click on the other end of the open path going on closes it', () => {
      const el = select(WAVE)
      click(300, 100, { alt: true })
      click(0, 100)
      const sp = anchorsOf(el)[0]
      expect(sp.closed).toBe(true)
      expect(calls).toContainEqual(['relabel', 'Close path'])
    })

    it('Backspace removes the current point, the curve following the remaining points', () => {
      const el = select(WAVE)
      click(100, 100) // makes it current
      expect(keyDown('Backspace')).toBe(true)
      expect(anchorsOf(el)[0].anchors).toHaveLength(3)
      expect(calls).toContainEqual(['transact', 'Delete point'])
    })

    it('Backspace with no current point (or a two-point path) is left to the editor', () => {
      select(WAVE)
      expect(keyDown('Backspace')).toBe(false)
      const two = select('M0,0 L50,50')
      click(0, 0)
      expect(keyDown('Backspace')).toBe(false)
      expect(two.getAttribute('d')).toBe('M0,0 L50,50')
    })

    it('Shift starts a new path instead of editing the selected one', () => {
      const el = select(WAVE)
      const d0 = el.getAttribute('d')
      click(100, 100, { shift: true })
      click(200, 300)
      keyDown('Enter')
      expect(el.getAttribute('d')).toBe(d0)
      expect(made()).toHaveLength(1)
    })

    it('a click away from the selected path starts a new one', () => {
      const el = select(WAVE)
      const d0 = el.getAttribute('d')
      click(150, 400)
      click(250, 400)
      keyDown('Enter')
      expect(el.getAttribute('d')).toBe(d0)
      expect(made()).toHaveLength(1)
    })

    it('leaves a live path alone (its d is not its own)', () => {
      const el = select(WAVE)
      el.setAttribute('se:orig-d', 'M0,0')
      const d0 = el.getAttribute('d')
      down(100, 100)
      move(110, 130)
      up(110, 130)
      expect(el.getAttribute('d')).toBe(d0)
    })

    it('is off when the Pen\'s auto edit preference is off', () => {
      svgCanvas.getCurConfig = () => ({ penAutoEdit: false })
      const el = select(WAVE)
      const d0 = el.getAttribute('d')
      down(100, 100)
      move(110, 130)
      up(110, 130)
      expect(el.getAttribute('d')).toBe(d0)
    })
  })
})
