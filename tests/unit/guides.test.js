import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { GUIDES_ATTR, parseGuides, formatGuides, validateGuides, visibleGuides, createGuides as init } from '../../packages/svgcanvas/core/guides.ts'
import { checkDrawing } from '../../packages/svgcanvas/core/drawing-invariants.ts'
import { collectSnapTargets } from '../../packages/svgcanvas/core/snap-targets.ts'
import { snapMoveBox, snapPoint } from '../../packages/svgcanvas/core/snap-engine.ts'
import { readSnapSettings } from '../../packages/svgcanvas/core/snap-settings.ts'

describe('parseGuides / formatGuides', () => {
  it('reads vertical and horizontal lists, sorted and de-duplicated', () => {
    expect(parseGuides('v:350,120,120;h:300.5')).toEqual({ v: [120, 350], h: [300.5] })
    expect(parseGuides('h:5;v:1')).toEqual({ v: [1], h: [5] })
  })

  it('drops what it cannot read and survives empty input', () => {
    expect(parseGuides('v:abc,12,;x:5;h:')).toEqual({ v: [12], h: [] })
    for (const empty of ['', null, undefined, ';;']) expect(parseGuides(empty)).toEqual({ v: [], h: [] })
  })

  it('writes the compact form and round-trips', () => {
    expect(formatGuides({ v: [350, 120], h: [300.5] })).toBe('v:120,350;h:300.5')
    expect(formatGuides({ v: [], h: [4] })).toBe('h:4')
    expect(formatGuides({})).toBe('')
    const text = 'v:-20,120;h:0.25,300'
    expect(formatGuides(parseGuides(text))).toBe(text)
  })

  it('rounds to a hundredth and ignores non-finite numbers', () => {
    expect(formatGuides({ v: [1.23456, NaN, Infinity, 7], h: [] })).toBe('v:1.23,7')
  })
})

describe('validateGuides', () => {
  it('accepts well-formed values and rejects corruption', () => {
    for (const ok of ['', 'v:1', 'v:1,2.5;h:-3', ' v : 1 , 2 ; h : 3 ']) expect(validateGuides(ok)).toBe(true)
    for (const bad of ['v:NaN', 'v:1,;h:2', 'x:1', 'v:undefined', 'v:1;;h:2', 'v:1e5']) expect(validateGuides(bad)).not.toBe(true)
  })

  it('checkDrawing flags a bad root attribute and passes a good one', () => {
    const root = document.createElementNS(NS.SVG, 'svg')
    const layer = document.createElementNS(NS.SVG, 'g')
    layer.setAttribute('class', 'layer')
    root.append(layer)
    root.setAttribute(GUIDES_ATTR, 'v:12;h:5')
    // the validator registers when the module is initialised
    init({ getSvgContent: () => root })
    expect(checkDrawing(root)).toEqual([])
    root.setAttribute(GUIDES_ATTR, 'v:NaN')
    expect(checkDrawing(root).map((f) => f.code)).toEqual(['se-attr-parse'])
  })
})

describe('svgCanvas.getGuides / setGuides', () => {
  let root
  let canvas
  let transacted

  beforeEach(() => {
    root = document.createElementNS(NS.SVG, 'svg')
    transacted = []
    canvas = {
      getSvgContent: () => root,
      transact: vi.fn((label, fn) => { transacted.push(label); return fn() }),
      getCurConfig: () => ({})
    }
    Object.assign(canvas, init(canvas))
  })

  it('reads the attribute and writes it inside one transaction with the given label', () => {
    expect(canvas.getGuides()).toEqual({ v: [], h: [] })
    expect(canvas.setGuides({ v: [30, 10], h: [5] }, 'Add guide')).toBe(true)
    expect(root.getAttribute(GUIDES_ATTR)).toBe('v:10,30;h:5')
    expect(transacted).toEqual(['Add guide'])
    expect(canvas.getGuides()).toEqual({ v: [10, 30], h: [5] })
  })

  it('removes the attribute when the last guide goes, and does nothing when nothing changes', () => {
    canvas.setGuides({ v: [10] })
    expect(canvas.setGuides({ v: [10] })).toBe(false)
    expect(transacted.length).toBe(1)
    expect(canvas.setGuides({})).toBe(true)
    expect(root.hasAttribute(GUIDES_ATTR)).toBe(false)
  })

  it('visibleGuides hides them when the user does, without losing them', () => {
    canvas.setGuides({ v: [10] })
    expect(visibleGuides(canvas)).toEqual({ v: [10], h: [] })
    canvas.getCurConfig = () => ({ showGuides: false })
    expect(visibleGuides(canvas)).toEqual({ v: [], h: [] })
    expect(canvas.getGuides()).toEqual({ v: [10], h: [] })
    expect(visibleGuides({})).toEqual({ v: [], h: [] }) // a canvas without guides support
  })
})

describe('guides as snap targets', () => {
  let content
  let canvas
  const res = { w: 640, h: 480 }

  beforeEach(() => {
    content = document.createElementNS(NS.SVG, 'svg')
    const layer = document.createElementNS(NS.SVG, 'g')
    layer.setAttribute('class', 'layer')
    content.append(layer)
    document.body.append(content)
    canvas = {
      getSvgContent: () => content,
      getResolution: () => res,
      getStrokedBBoxDefaultVisible: () => null,
      getCurConfig: () => ({}),
      getGuides: () => ({ v: [100], h: [200] })
    }
  })
  afterEach(() => { document.body.textContent = '' })

  const settings = readSnapSettings({})

  it('a moving box aligns to a vertical guide on x only, and a horizontal one on y only', () => {
    const targets = collectSnapTargets(canvas)
    // right edge 3 units past the guide at x=100 -> pull left; nothing near any horizontal line
    const snap = snapMoveBox(targets, settings, { box: { x: 83, y: 300, width: 20, height: 20 }, dx: 0, dy: 0, tol: 8 })
    expect(snap.dx).toBe(-3)
    expect(snap.dy).toBe(0)
    expect(snap.snapped).toEqual({ x: true, y: false })
    const snapY = snapMoveBox(targets, settings, { box: { x: 500, y: 203, width: 20, height: 20 }, dx: 0, dy: 0, tol: 8 })
    expect(snapY.dy).toBe(-3)
    expect(snapY.snapped).toEqual({ x: false, y: true })
  })

  it('guides are line targets with the guide role, and the snap-to-guides switch turns them off', () => {
    const targets = collectSnapTargets(canvas)
    expect(targets.xLines.some((l) => l.role === 'guide' && l.pos === 100)).toBe(true)
    const off = readSnapSettings({ snapGuides: false })
    const snap = snapMoveBox(targets, off, { box: { x: 83, y: 300, width: 20, height: 20 }, dx: 0, dy: 0, tol: 8 })
    expect(snap.snapped.x).toBe(false)
  })

  it('hidden guides are not targets', () => {
    canvas.getCurConfig = () => ({ showGuides: false })
    expect(collectSnapTargets(canvas).xLines.some((l) => l.role === 'guide')).toBe(false)
  })

  it('drawing snaps a point to a guide line per axis, but a point target still wins', () => {
    const targets = collectSnapTargets(canvas)
    const hit = snapPoint(targets, settings, { pt: { x: 103, y: 405 }, tol: 8 })
    expect(hit.x).toBe(100)
    expect(hit.xLine).toMatchObject({ pos: 100, role: 'guide' })
    expect(hit.y).toBe(405)
    const onGuideCross = snapPoint(targets, settings, { pt: { x: 103, y: 198 }, tol: 8 })
    expect(onGuideCross).toMatchObject({ x: 100, y: 200 })
    // near the page corner (a point target) the point target wins over the guide
    const corner = snapPoint(targets, settings, { pt: { x: 3, y: 4 }, tol: 8 })
    expect(corner.point).toMatchObject({ x: 0, y: 0 })
  })
})
