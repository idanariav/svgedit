import { describe, it, expect } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import {
  normalizeMarqueeMode, dragReadsRightward, marqueeEncloses, marqueeSelection, boxesTouch, boxContains,
  segmentTouchesBox, pointInPolys, splitAtJumps, flatTouchesBox, flatTouchesPolyline, flattenElement, takenByBox,
  takenByTrail, UNMEASURED, IDENTITY
} from '../../packages/svgcanvas/core/hit.ts'

const square = (x, y, s) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }, { x, y }] // closed: ends where it began
const flat = (polys, over = {}) => ({ polys, filled: false, evenOdd: false, halfStroke: 0, ...over })
const box = (x, y, width, height) => ({ x, y, width, height })

describe('marquee rules', () => {
  it('normalises an unknown mode to touching', () => {
    expect(normalizeMarqueeMode('enclose')).toBe('enclose')
    expect(normalizeMarqueeMode('direction')).toBe('direction')
    expect(normalizeMarqueeMode('nonsense')).toBe('touch')
    expect(normalizeMarqueeMode(undefined)).toBe('touch')
  })

  it('reads the drag direction on screen with a dead zone that keeps the previous reading', () => {
    expect(dragReadsRightward(100, 110, false)).toBe(true)
    expect(dragReadsRightward(100, 90, true)).toBe(false)
    expect(dragReadsRightward(100, 102, true)).toBe(true)
    expect(dragReadsRightward(100, 98, false)).toBe(false)
    expect(dragReadsRightward(100, 103, false)).toBe(false) // exactly the dead zone: not past it
  })

  it('encloses by mode, drag direction and the E inversion', () => {
    expect(marqueeEncloses('touch', false, true)).toBe(false)
    expect(marqueeEncloses('enclose', false, false)).toBe(true)
    expect(marqueeEncloses('direction', false, true)).toBe(true)
    expect(marqueeEncloses('direction', false, false)).toBe(false)
    expect(marqueeEncloses('touch', true, false)).toBe(true)
    expect(marqueeEncloses('enclose', true, false)).toBe(false)
    expect(marqueeEncloses('direction', true, true)).toBe(false)
  })

  it('selects exactly what the band takes, or with Shift flips it against the selection at the press', () => {
    expect(marqueeSelection(['a'], ['b', 'c'], false)).toEqual(['b', 'c'])
    expect(marqueeSelection(['a', 'b'], ['b', 'c'], true)).toEqual(['a', 'c'])
    expect(marqueeSelection([], ['x'], true)).toEqual(['x'])
    // the band moving back off an object puts it back as it was
    expect(marqueeSelection(['a', 'b'], [], true)).toEqual(['a', 'b'])
  })
})

describe('boxes', () => {
  it('touch on a shared edge and contain within a hair of tolerance', () => {
    expect(boxesTouch(box(0, 0, 10, 10), box(10, 0, 5, 5))).toBe(true)
    expect(boxesTouch(box(0, 0, 10, 10), box(11, 0, 5, 5))).toBe(false)
    expect(boxContains(box(0, 0, 10, 10), box(0, 0, 10, 10))).toBe(true)
    expect(boxContains(box(0, 0, 10, 10), box(-1, 0, 5, 5))).toBe(false)
  })
})

describe('pure geometry', () => {
  it('finds a segment that crosses a box with both ends outside it', () => {
    expect(segmentTouchesBox({ x: -5, y: 5 }, { x: 15, y: 5 }, box(0, 0, 10, 10))).toBe(true)
    expect(segmentTouchesBox({ x: -5, y: -5 }, { x: -5, y: 15 }, box(0, 0, 10, 10))).toBe(false)
    // a diagonal passing the empty corner of its own box
    expect(segmentTouchesBox({ x: 0, y: 0 }, { x: 100, y: 100 }, box(80, 0, 20, 20))).toBe(false)
    expect(segmentTouchesBox({ x: 5, y: 5 }, { x: 6, y: 6 }, box(0, 0, 10, 10))).toBe(true)
  })

  it('tests a point against a polygon by the nonzero and the even-odd rule', () => {
    const outer = square(0, 0, 100)
    const inner = square(25, 25, 50) // same winding: a hole by even-odd, filled by nonzero
    expect(pointInPolys({ x: 50, y: 50 }, [outer, inner], true)).toBe(false)
    expect(pointInPolys({ x: 50, y: 50 }, [outer, inner], false)).toBe(true)
    expect(pointInPolys({ x: 10, y: 10 }, [outer, inner], true)).toBe(true)
    expect(pointInPolys({ x: 200, y: 10 }, [outer], false)).toBe(false)
  })

  it('cuts a sampled outline where it jumps to the next subpath', () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 50, y: 50 }, { x: 51, y: 50 }]
    expect(splitAtJumps(pts, 1)).toEqual([pts.slice(0, 3), pts.slice(3)])
    expect(splitAtJumps(pts.slice(0, 3), 1)).toHaveLength(1)
  })
})

describe('a shape against a box', () => {
  it('takes a stroke the box crosses and leaves the empty corner of a diagonal alone', () => {
    const diagonal = flat([[{ x: 0, y: 0 }, { x: 100, y: 100 }]])
    expect(flatTouchesBox(diagonal, box(40, 40, 20, 20))).toBe(true)
    expect(flatTouchesBox(diagonal, box(80, 0, 20, 20))).toBe(false)
  })

  it('widens the reach by half the stroke', () => {
    const thick = flat([[{ x: 0, y: 0 }, { x: 100, y: 0 }]], { halfStroke: 5 })
    expect(flatTouchesBox(thick, box(40, 3, 10, 10))).toBe(true)
    expect(flatTouchesBox(flat([[{ x: 0, y: 0 }, { x: 100, y: 0 }]]), box(40, 3, 10, 10))).toBe(false)
  })

  it('takes a filled shape from inside and not an unfilled ring', () => {
    const ring = flat([square(0, 0, 100)])
    const disc = flat([square(0, 0, 100)], { filled: true })
    const middle = box(40, 40, 10, 10)
    expect(flatTouchesBox(disc, middle)).toBe(true)
    expect(flatTouchesBox(ring, middle)).toBe(false)
    expect(flatTouchesBox(ring, box(-5, 40, 10, 10))).toBe(true)
  })

  it('honours a hole by the even-odd rule when the box lies in it', () => {
    const holed = flat([square(0, 0, 100), square(25, 25, 50)], { filled: true, evenOdd: true })
    expect(flatTouchesBox(holed, box(45, 45, 10, 10))).toBe(false)
    expect(flatTouchesBox(holed, box(5, 5, 5, 5))).toBe(true)
  })
})

describe('a trail against a shape (the lasso)', () => {
  const trail = [{ x: -5, y: 50 }, { x: 105, y: 50 }]
  it('crosses a stroke, or runs inside a fill unless the fill is ignored', () => {
    expect(flatTouchesPolyline(flat([square(0, 0, 100)]), trail)).toBe(true)
    const inside = [{ x: 40, y: 40 }, { x: 60, y: 60 }]
    expect(flatTouchesPolyline(flat([square(0, 0, 100)], { filled: true }), inside)).toBe(true)
    expect(flatTouchesPolyline(flat([square(0, 0, 100)], { filled: true }), inside, { ignoreFill: true })).toBe(false)
    expect(flatTouchesPolyline(flat([square(0, 0, 100)]), inside)).toBe(false)
  })

  it('reaches a stroke by its half width', () => {
    const line = flat([[{ x: 0, y: 0 }, { x: 100, y: 0 }]], { halfStroke: 4 })
    expect(flatTouchesPolyline(line, [{ x: 10, y: 3 }, { x: 20, y: 3 }])).toBe(true)
    expect(flatTouchesPolyline(line, [{ x: 10, y: 6 }, { x: 20, y: 6 }])).toBe(false)
  })
})

describe('flattenElement', () => {
  const probe = (over = {}) => ({
    own: () => IDENTITY,
    paint: () => ({ fill: true, stroke: false, strokeWidth: 1, evenOdd: false }),
    length: () => null,
    at: () => ({ x: 0, y: 0 }),
    box: () => null,
    ...over
  })
  const make = (tag, attrs = {}, parent) => {
    const el = document.createElementNS(NS.SVG, tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    if (parent) parent.append(el)
    return el
  }

  it('turns a rect, a line and a polygon into outlines in content space', () => {
    const [r] = flattenElement(make('rect', { x: 10, y: 20, width: 30, height: 40 }), { ...IDENTITY, e: 5 }, probe())
    expect(r.polys[0][0]).toEqual({ x: 15, y: 20 })
    expect(r.filled).toBe(true)
    const [l] = flattenElement(make('line', { x1: 0, y1: 0, x2: 10, y2: 10 }), IDENTITY, probe())
    expect(l.filled).toBe(false)
    const [p] = flattenElement(make('polygon', { points: '0,0 10,0 10,10' }), IDENTITY, probe())
    // as minified files write them: a number starts itself
    const [m] = flattenElement(make('polygon', { points: '0 0 10-5 .5.5' }), IDENTITY, probe())
    expect(m.polys[0].slice(0, 3)).toEqual([{ x: 0, y: 0 }, { x: 10, y: -5 }, { x: 0.5, y: 0.5 }])
    expect(p.polys[0]).toHaveLength(4) // closed: it ends where it began
  })

  it('applies the element own transform and scales the stroke with it', () => {
    const el = make('line', { x1: 0, y1: 0, x2: 10, y2: 0 })
    const [l] = flattenElement(el, IDENTITY, probe({
      own: () => ({ a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 }),
      paint: () => ({ fill: false, stroke: true, strokeWidth: 4, evenOdd: false })
    }))
    expect(l.polys[0][1]).toEqual({ x: 20, y: 0 })
    expect(l.halfStroke).toBe(4)
  })

  it('samples a curve through the geometry API and cuts it at subpath jumps', () => {
    const el = make('path', { d: 'M0 0 L10 0 M50 50 L60 50' })
    // a 20 long path sampled in 8 steps of 2.5: the jump from (10,0) to (50,50) is far over one step
    const at = (_el, d) => (d <= 10 ? { x: d, y: 0 } : { x: 50 + (d - 10), y: 50 })
    const out = flattenElement(el, IDENTITY, probe({ length: () => 20, at }))
    expect(out[0].polys.length).toBe(2)
  })

  it('leaves what it cannot measure to the box, a group included', () => {
    expect(flattenElement(make('text'), IDENTITY, probe())).toBe(UNMEASURED)
    expect(flattenElement(make('path', { d: 'M0 0 L1 1' }), IDENTITY, probe())).toBe(UNMEASURED) // no geometry API (jsdom)
    const g = make('g')
    make('rect', { width: 5, height: 5 }, g)
    make('image', {}, g)
    expect(flattenElement(g, IDENTITY, probe())).toBe(UNMEASURED)
  })

  it('stands a group member with no outline as its own box, and leaves a hidden one out', () => {
    const g = make('g')
    make('text', {}, g).textContent = 'a'
    make('text', {}, g) // empty: nothing drawn
    make('rect', { width: 5, height: 5, display: 'none' }, g)
    make('line', { x2: 5, y2: 5, visibility: 'hidden' }, g)
    const out = flattenElement(g, { ...IDENTITY, e: 100 }, probe({ box: () => box(0, 0, 10, 4) }))
    expect(out).toHaveLength(1)
    expect(out[0].polys[0][2]).toEqual({ x: 110, y: 4 })
    // a box is the whole shape, so a lasso that leaves fills out still reaches inside it
    expect(flatTouchesPolyline(out[0], [{ x: 104, y: 2 }, { x: 106, y: 2 }], { ignoreFill: true })).toBe(true)
  })

  it('does not read a percent or unit length as a plain number', () => {
    expect(flattenElement(make('rect', { width: '50%', height: 10 }), IDENTITY, probe())).toBe(UNMEASURED)
    expect(flattenElement(make('line', { x2: '1in' }), IDENTITY, probe())).toBe(UNMEASURED)
  })

  it('flattens a group into its shapes', () => {
    const g = make('g')
    make('rect', { width: 5, height: 5 }, g)
    make('line', { x2: 5, y2: 5 }, g)
    make('defs', {}, g)
    expect(flattenElement(g, IDENTITY, probe())).toHaveLength(2)
  })
})

describe('what a region takes', () => {
  const make = (tag, attrs) => {
    const el = document.createElementNS(NS.SVG, tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    return el
  }
  const probe = {
    own: () => IDENTITY,
    paint: () => ({ fill: false, stroke: true, strokeWidth: 0, evenOdd: false }),
    length: () => null,
    at: () => ({ x: 0, y: 0 }),
    box: () => null
  }
  const diagonal = make('line', { x1: 0, y1: 0, x2: 100, y2: 100 })
  const small = make('rect', { x: 10, y: 10, width: 10, height: 10 })
  const candidates = [
    { elem: diagonal, bbox: box(0, 0, 100, 100) },
    { elem: small, bbox: box(10, 10, 10, 10) }
  ]

  it('touching: the box test, then the shape', () => {
    const corner = box(80, 0, 20, 20)
    expect(takenByBox(candidates, corner, { enclosed: false })).toEqual([diagonal]) // by box only
    expect(takenByBox(candidates, corner, { enclosed: false, probe })).toEqual([]) // by shape
    expect(takenByBox(candidates, box(0, 0, 30, 30), { enclosed: false, probe })).toEqual([diagonal, small])
  })

  it('enclosed: only what lies wholly inside', () => {
    expect(takenByBox(candidates, box(0, 0, 30, 30), { enclosed: true, probe })).toEqual([small])
    expect(takenByBox(candidates, box(-1, -1, 200, 200), { enclosed: true })).toEqual([diagonal, small])
  })

  it('keeps the flattened shapes for the next move of the same band', () => {
    const cache = new Map()
    takenByBox(candidates, box(0, 0, 30, 30), { enclosed: false, probe, cache })
    expect(cache.size).toBe(2)
  })

  it('a lasso reaches what has no outline by the trail itself, not by the box around the trail', () => {
    const label = [{ elem: make('text', {}), bbox: box(50, 20, 20, 10) }]
    const around = [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }]
    expect(takenByTrail(label, around, { probe })).toEqual([])
    expect(takenByTrail(label, [{ x: 40, y: 25 }, { x: 80, y: 25 }], { probe })).toHaveLength(1)
  })

  it('a lasso takes what its trail crosses', () => {
    const trail = [{ x: 0, y: 100 }, { x: 100, y: 0 }]
    expect(takenByTrail(candidates, trail, { probe })).toEqual([diagonal])
    expect(takenByTrail(candidates, [{ x: 60, y: 0 }, { x: 60, y: 10 }], { probe })).toEqual([])
  })
})
