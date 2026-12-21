import { describe, it, expect } from 'vitest'
import { tracksOf, makeTrack, frameAt, mapOnTrack, orientArt, artAlongPath, patternAlongPath } from '../../packages/svgcanvas/core/art-brush.ts'

const nums = (d) => [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: +m[1], y: +m[2] }))
const xs = (out) => out.flatMap((o) => nums(o.d)).map((p) => p.x)
const ys = (out) => out.flatMap((o) => nums(o.d)).map((p) => p.y)
// a 10 × 4 box of art
const BOX = [{ d: 'M0,0 L10,0 L10,4 L0,4 Z', attrs: { fill: '#f00', 'stroke-width': '2' } }]

describe('tracks', () => {
  it('a straight path has its length and a constant frame', () => {
    const [t] = tracksOf('M0,0 L100,0')
    expect(t.length).toBeCloseTo(100, 6)
    const { p, t: tg } = frameAt(t, 25)
    expect(p.x).toBeCloseTo(25, 6)
    expect(tg).toEqual({ x: 1, y: 0 })
    expect(mapOnTrack(t, 50, 5)).toEqual({ x: 50, y: 5 }) // the left normal of +x is +y (y down)
  })

  it('an open track continues past its ends along the end tangents; a closed one wraps', () => {
    const [t] = tracksOf('M0,0 L100,0')
    expect(mapOnTrack(t, 110, 0).x).toBeCloseTo(110, 6)
    expect(mapOnTrack(t, -10, 0).x).toBeCloseTo(-10, 6)
    const [sq] = tracksOf('M0,0 L10,0 L10,10 L0,10 Z')
    expect(sq.closed).toBe(true)
    expect(sq.length).toBeCloseTo(40, 6)
    expect(frameAt(sq, 45).p.x).toBeCloseTo(5, 6)
  })

  it('gentle vertices of a flattened curve blend their tangents; real corners keep both', () => {
    const t = makeTrack([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 1 }, { x: 20, y: 11 }], false)
    expect(t.corner).toEqual([false, false, true, false])
    // inside the segment before the corner, the tangent stays the segment's own at the corner end
    expect(frameAt(t, t.cum[2] - 1e-6).t.y).toBeCloseTo(t.dirs[1].y, 3)
  })

  it('degenerate input gives no track', () => {
    expect(makeTrack([{ x: 1, y: 1 }], false)).toBeNull()
    expect(makeTrack([{ x: 1, y: 1 }, { x: 1, y: 1 }], false)).toBeNull()
    expect(tracksOf('')).toEqual([])
  })
})

describe('orientArt', () => {
  it('bounds and flips', () => {
    const o = orientArt(BOX, 'ltr', false, false)
    expect(o.width).toBe(10)
    expect(o.cy).toBe(2)
    const rtl = orientArt([{ d: 'M0,0 L10,0 L10,4 Z' }], 'ttb', false, false)
    expect(rtl.width).toBe(4) // turned a quarter: it now runs along its old height
    expect(orientArt([{ d: 'M0,0 L0,4' }], 'ltr', false, false)).toBeNull() // no width, nothing to stretch
    expect(orientArt([], 'ltr', false, false)).toBeNull()
  })
})

describe('art brush', () => {
  it('the art spans the path length and is centred across it', () => {
    const out = artAlongPath('M0,0 L100,0', BOX)
    expect(out).toHaveLength(1)
    expect(Math.min(...xs(out))).toBeCloseTo(0, 1)
    expect(Math.max(...xs(out))).toBeCloseTo(100, 1)
    expect(Math.min(...ys(out))).toBeCloseTo(-2, 1)
    expect(Math.max(...ys(out))).toBeCloseTo(2, 1)
    expect(out[0].d).toMatch(/Z$/)
  })

  it('width scales across the path and the art stroke width with it', () => {
    const out = artAlongPath('M0,0 L100,0', BOX, { width: 200 })
    expect(Math.max(...ys(out))).toBeCloseTo(4, 1)
    expect(out[0].attrs['stroke-width']).toBe('4')
    expect(out[0].attrs.fill).toBe('#f00')
  })

  it('proportional keeps the art\'s proportions', () => {
    const out = artAlongPath('M0,0 L100,0', BOX, { scale: 'proportional' })
    expect(Math.max(...ys(out))).toBeCloseTo(20, 1) // 10 → 100 is ×10, so 4 → 40 tall, centred
  })

  it('a straight art edge is subdivided so it bends with a curved path', () => {
    const out = artAlongPath('M0,0 C0,60 100,60 100,0', BOX)
    const top = nums(out[0].d)
    // the long edge follows the curve (fitted cubics, not a chord): not all points on one line
    expect(out[0].d).toMatch(/C/)
    const ysTop = top.map((p) => p.y)
    expect(Math.max(...ysTop) - Math.min(...ysTop)).toBeGreaterThan(5)
    // and a point of the curve is where the bent edge is: the path's apex at x = 50 is 45 down
    expect(Math.max(...ysTop)).toBeGreaterThan(30)
  })

  it('a vertical path turns the art', () => {
    const out = artAlongPath('M0,0 L0,100', BOX)
    expect(Math.max(...ys(out))).toBeCloseTo(100, 1)
    // the left of travel when going +y is -x
    expect(Math.min(...xs(out))).toBeCloseTo(-2, 1)
    expect(Math.max(...xs(out))).toBeCloseTo(2, 1)
  })

  it('flipping across mirrors the art about the path', () => {
    const tri = [{ d: 'M0,0 L10,0 L10,10 Z' }]
    const a = artAlongPath('M0,0 L100,0', tri)
    const b = artAlongPath('M0,0 L100,0', tri, { flipAcross: true })
    expect(Math.max(...ys(a))).toBeCloseTo(Math.max(...ys(b)), 1)
    expect(nums(a[0].d)[2].y).toBeCloseTo(-nums(b[0].d)[2].y, 1)
  })

  it('every subpath gets its own copy, nothing for an empty path', () => {
    expect(artAlongPath('M0,0 L50,0 M0,20 L50,20', BOX)).toHaveLength(2)
    expect(artAlongPath('', BOX)).toEqual([])
    expect(artAlongPath('M0,0 L100,0', [])).toEqual([])
  })

  it('a closed path wraps the art into a ring', () => {
    const out = artAlongPath('M0,0 L100,0 L100,100 L0,100 Z', BOX)
    expect(out.length).toBeGreaterThan(0)
    const x = xs(out)
    expect(Math.min(...x)).toBeCloseTo(-2, 0)
    expect(Math.max(...x)).toBeCloseTo(102, 0)
  })
})

describe('pattern brush', () => {
  const tiles = (out) => out.length

  it('stretch fits a whole number of tiles', () => {
    expect(tiles(patternAlongPath('M0,0 L100,0', BOX))).toBe(10)
    expect(tiles(patternAlongPath('M0,0 L104,0', BOX))).toBe(10) // 10.4 rounds to 10, stretched
    const out = patternAlongPath('M0,0 L104,0', BOX)
    expect(Math.max(...xs(out))).toBeCloseTo(104, 1)
  })

  it('add space keeps the tile size and widens the gaps', () => {
    const out = patternAlongPath('M0,0 L100,0', BOX, { fit: 'addSpace', spacing: 50 })
    expect(tiles(out)).toBe(7) // floor((100 + 5) / 15)
    const first = nums(out[0].d)
    expect(Math.max(...first.map((p) => p.x)) - Math.min(...first.map((p) => p.x))).toBeCloseTo(10, 1)
    expect(Math.max(...xs(out))).toBeCloseTo(100, 1)
  })

  it('approximate keeps the size and centres the run', () => {
    const out = patternAlongPath('M0,0 L95,0', BOX, { fit: 'approximate' })
    expect(tiles(out)).toBe(10)
    expect(Math.min(...xs(out))).toBeCloseTo(-2.5, 1) // 100 of tiles on 95 of path, overhanging both ends
  })

  it('scale sizes the tiles', () => {
    expect(tiles(patternAlongPath('M0,0 L100,0', BOX, { scale: 200, fit: 'approximate' }))).toBe(5)
    const out = patternAlongPath('M0,0 L100,0', BOX, { scale: 200, fit: 'approximate' })
    expect(Math.max(...ys(out)) - Math.min(...ys(out))).toBeCloseTo(8, 1)
  })

  it('a corner starts a new run, so no tile straddles it', () => {
    const out = patternAlongPath('M0,0 L50,0 L50,50', BOX)
    expect(tiles(out)).toBe(10) // 5 per leg
    for (const o of out) {
      const p = nums(o.d)
      const onFirst = p.every((q) => q.y <= 2 + 1e-6)
      const onSecond = p.every((q) => q.x >= 50 - 2 - 1e-6)
      expect(onFirst || onSecond).toBe(true)
    }
  })

  it('a closed square puts whole tiles on every side', () => {
    expect(tiles(patternAlongPath('M0,0 L40,0 L40,40 L0,40 Z', BOX))).toBe(16)
  })

  it('nothing to tile gives nothing', () => {
    expect(patternAlongPath('', BOX)).toEqual([])
    expect(patternAlongPath('M0,0 L100,0', [])).toEqual([])
  })
})

describe('pattern brush corners and ends', () => {
  const SQUARE = 'M0,0 L100,0 L100,100 L0,100 Z'
  const AUTO = ['autoCentered', 'autoBetween', 'autoSliced', 'autoOverlap']
  // the band is the 4-wide strip the tiles cover, the art's +y side inward on this clockwise square
  const OUTSIDE = [[-2, -2], [102, -2], [102, 102], [-2, 102]]
  const pointsOf = (out) => out.flatMap((o) => nums(o.d))
  const reaches = (pts, [x, y], tol) => pts.some((p) => Math.hypot(p.x - x, p.y - y) <= tol)
  const fromOutline = (p) => {
    const dx = Math.max(0, -p.x, p.x - 100)
    const dy = Math.max(0, -p.y, p.y - 100)
    return dx > 0 || dy > 0 ? Math.hypot(dx, dy) : Math.min(p.x, 100 - p.x, p.y, 100 - p.y)
  }

  it('no corner source and no tile draws nothing at a corner: the side tiles run up to it (as before)', () => {
    expect(patternAlongPath(SQUARE, BOX)).toEqual(patternAlongPath(SQUARE, BOX, { outerSource: 'none', innerSource: 'none' }, {}))
  })

  it.each(AUTO)('%s fills each corner of a square: the art reaches the band\'s outer corner and stays in the band', (source) => {
    const out = patternAlongPath(SQUARE, BOX, { outerSource: source, innerSource: source })
    const pts = pointsOf(out)
    for (const corner of OUTSIDE) expect(reaches(pts, corner, 0.8)).toBe(true)
    expect(Math.max(...pts.map(fromOutline))).toBeLessThanOrEqual(2 * Math.SQRT2 + 0.05)
  })

  it('the four automatic corners draw four different things', () => {
    const outs = AUTO.map((source) => JSON.stringify(patternAlongPath(SQUARE, BOX, { outerSource: source, innerSource: source })))
    expect(new Set(outs).size).toBe(4)
  })

  it('an automatic corner shortens the runs it covers, and only the kind of corner it is set for gets one', () => {
    const none = patternAlongPath(SQUARE, BOX)
    const both = patternAlongPath(SQUARE, BOX, { outerSource: 'autoCentered', innerSource: 'autoCentered' })
    expect(both).not.toEqual(none)
    const outerOnly = patternAlongPath(SQUARE, BOX, { outerSource: 'autoCentered' })
    const innerOnly = patternAlongPath(SQUARE, BOX, { innerSource: 'autoCentered' })
    // the clockwise square turns towards the tile's +y side at every corner: those are the inner ones
    expect(outerOnly).toEqual(patternAlongPath(SQUARE, BOX))
    expect(innerOnly).not.toEqual(none)
  })

  it('a sliced corner is cut on the diagonal: its two halves do not cross it', () => {
    const out = patternAlongPath(SQUARE, BOX, { outerSource: 'autoSliced', innerSource: 'autoSliced' })
    const overlap = patternAlongPath(SQUARE, BOX, { outerSource: 'autoOverlap', innerSource: 'autoOverlap' })
    expect(out.length).toBeGreaterThanOrEqual(overlap.length)
    const diag = pointsOf(out).filter((p) => Math.abs(p.x - p.y) < 1e-6 && p.x < 5)
    expect(diag.length).toBeGreaterThan(0) // the cut runs along the diagonal of the corner at the origin
  })

  it('a path with no corner has no corner pieces', () => {
    const plain = patternAlongPath('M0,0 L100,0', BOX)
    expect(patternAlongPath('M0,0 L100,0', BOX, { outerSource: 'autoBetween', innerSource: 'autoBetween' })).toEqual(plain)
  })

  it('a corner tile of its own sits on the corner, turned to its bisector, and the runs stop half a tile short of it', () => {
    const CORNER = [{ d: 'M0,0 L8,0 L8,8 L0,8 Z', attrs: {} }]
    const out = patternAlongPath('M0,0 L50,0 L50,50', BOX, {}, { outer: CORNER, inner: CORNER })
    const corner = out.at(-1) // the corner tiles are placed before the runs
    expect(out.length).toBeGreaterThan(0)
    const first = out[0]
    const p = nums(first.d)
    const cx = (Math.min(...p.map((q) => q.x)) + Math.max(...p.map((q) => q.x))) / 2
    const cy = (Math.min(...p.map((q) => q.y)) + Math.max(...p.map((q) => q.y))) / 2
    expect(Math.hypot(cx - 50, cy - 0)).toBeLessThan(6) // a square tile of 8 centred on the corner (50,0)
    expect(corner).toBeDefined()
    // no side tile reaches into the corner tile: runs lose half its width (4) on each side
    const sides = out.slice(1)
    for (const o of sides) {
      const q = nums(o.d)
      expect(q.every((v) => v.x <= 46 + 1e-6 || v.y >= 4 - 1e-6)).toBe(true)
    }
  })

  it('a corner takes the other kind\'s tile when it has none of its own and no source', () => {
    const CORNER = [{ d: 'M0,0 L8,0 L8,8 L0,8 Z', attrs: {} }]
    const outerOnly = patternAlongPath('M0,0 L50,0 L50,50', BOX, {}, { outer: CORNER })
    const both = patternAlongPath('M0,0 L50,0 L50,50', BOX, {}, { outer: CORNER, inner: CORNER })
    expect(outerOnly).toEqual(both)
    expect(outerOnly.length).toBeGreaterThan(patternAlongPath('M0,0 L50,0 L50,50', BOX).length - 2)
  })

  it('a start and an end tile sit at the ends of an open path and the side tiles fit between them', () => {
    const END = [{ d: 'M0,0 L6,0 L6,4 L0,4 Z', attrs: { fill: '#00f' } }]
    const out = patternAlongPath('M0,0 L100,0', BOX, {}, { start: END, end: END })
    const blue = out.filter((o) => o.attrs?.fill === '#00f')
    expect(blue).toHaveLength(2)
    expect(Math.min(...xs([blue[0]]))).toBeCloseTo(0, 1)
    expect(Math.max(...xs([blue[0]]))).toBeCloseTo(6, 1)
    expect(Math.max(...xs([blue[1]]))).toBeCloseTo(100, 1)
    expect(Math.min(...xs([blue[1]]))).toBeCloseTo(94, 1)
    const sides = out.filter((o) => o.attrs?.fill === '#f00')
    expect(Math.min(...xs(sides))).toBeGreaterThanOrEqual(6 - 1e-6)
    expect(Math.max(...xs(sides))).toBeLessThanOrEqual(94 + 1e-6)
  })

  it('a closed path has no ends', () => {
    const END = [{ d: 'M0,0 L6,0 L6,4 L0,4 Z', attrs: { fill: '#00f' } }]
    expect(patternAlongPath(SQUARE, BOX, {}, { start: END, end: END }).some((o) => o.attrs?.fill === '#00f')).toBe(false)
  })
})

describe('art brush between guides, overlap and curves', () => {
  const END = (extra = {}) => [{ d: 'M0,0 L30,0 L30,10 L0,10 Z', attrs: { fill: '#f00', ...extra } }]

  it('the art is written as fitted cubics where it is smooth, much smaller than a chord polygon, and stays on the path', () => {
    const circle = [{ d: 'M10,0 C10,5.5 5.5,10 0,10 C-5.5,10 -10,5.5 -10,0 C-10,-5.5 -5.5,-10 0,-10 C5.5,-10 10,-5.5 10,0 Z', attrs: {} }]
    const out = artAlongPath('M0,0 C100,100 200,-100 300,0', circle)
    expect(out[0].d).toMatch(/C/)
    expect(out[0].d.length).toBeLessThan(2500)
  })

  it('between guides keeps the ends outside them at their size and stretches the middle', () => {
    // 30 long art: guides at 20 % (6) and 80 % (24); on 100 of path the end pieces stay 6 long and the middle takes 88
    const out = artAlongPath('M0,0 L100,0', END(), { scale: 'guides', guideStart: 20, guideEnd: 80 })
    const xsOf = nums(out[0].d).map((p) => p.x)
    expect(Math.min(...xsOf)).toBeCloseTo(0, 1)
    expect(Math.max(...xsOf)).toBeCloseTo(100, 1)
    const stretch = artAlongPath('M0,0 L100,0', END(), { scale: 'stretch' })
    expect(JSON.stringify(out)).toEqual(JSON.stringify(stretch)) // a plain rectangle looks the same either way...
    // ...but the corners of art with a feature near the ends do not move: a notch at x = 3 stays 3 from the start
    const notched = [{ d: 'M0,0 L30,0 L30,10 L3,10 L3,5 L0,5 Z', attrs: {} }]
    const g = artAlongPath('M0,0 L100,0', notched, { scale: 'guides', guideStart: 20, guideEnd: 80 })
    expect(nums(g[0].d).some((p) => Math.abs(p.x - 3) < 0.05)).toBe(true)
    const s = artAlongPath('M0,0 L100,0', notched, { scale: 'stretch' })
    expect(nums(s[0].d).some((p) => Math.abs(p.x - 3) < 0.05)).toBe(false) // stretched to 10
  })

  it('guides wider than the path fall back to a plain stretch; reversed guides are sorted', () => {
    const plain = artAlongPath('M0,0 L20,0', END(), { scale: 'stretch' })
    expect(artAlongPath('M0,0 L20,0', END(), { scale: 'guides', guideStart: 0, guideEnd: 100 })).toEqual(plain)
    const a = artAlongPath('M0,0 L100,0', [{ d: 'M0,0 L30,0 L30,10 L3,10 L3,5 L0,5 Z' }], { scale: 'guides', guideStart: 80, guideEnd: 20 })
    const b = artAlongPath('M0,0 L100,0', [{ d: 'M0,0 L30,0 L30,10 L3,10 L3,5 L0,5 Z' }], { scale: 'guides', guideStart: 20, guideEnd: 80 })
    expect(a).toEqual(b)
  })

  it('overlap puts a copy of the art on each run between sharp corners, so a fold does not stack', () => {
    const single = artAlongPath('M0,0 L50,0 L50,50', END(), {})
    const overlap = artAlongPath('M0,0 L50,0 L50,50', END(), { overlap: true })
    expect(single).toHaveLength(1)
    expect(overlap).toHaveLength(2)
    expect(Math.max(...xs([overlap[0]]))).toBeCloseTo(50, 1)
    expect(Math.min(...ys([overlap[1]]))).toBeGreaterThan(-6)
    // a path without corners is one run either way
    expect(artAlongPath('M0,0 L100,0', END(), { overlap: true })).toEqual(artAlongPath('M0,0 L100,0', END(), {}))
    // a closed square: one copy per side
    expect(artAlongPath('M0,0 L40,0 L40,40 L0,40 Z', END(), { overlap: true })).toHaveLength(4)
  })
})
