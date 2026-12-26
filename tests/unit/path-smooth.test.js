import { describe, it, expect } from 'vitest'
import { parseAnchors, anchorsToD, flattenSubpaths, polyline, segmentCount, isSmooth } from '../../packages/svgcanvas/core/anchor-path.ts'
import { markAnchorsNear, smoothRegion, gaussianSmooth, simplifyWith } from '../../packages/svgcanvas/core/path-fit.ts'

const P = (x, y) => ({ x, y })

const distToPolyline = (p, pts) => {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2)) : 0
    best = Math.min(best, Math.hypot(p.x - (a.x + (b.x - a.x) * t), p.y - (a.y + (b.y - a.y) * t)))
  }
  return best
}

/** An open path along x with a ±1.5 zig-zag, an anchor every 10 units. */
const jittery = (n = 40) => polyline(Array.from({ length: n }, (_, i) => P(i * 10, (i % 2 ? 1.5 : -1.5))), false)
/** A closed polygon approximating a circle of radius 100. */
const ring = (n = 48) => polyline(Array.from({ length: n }, (_, i) => {
  const a = 2 * Math.PI * i / n
  return P(200 + 100 * Math.cos(a), 200 + 100 * Math.sin(a))
}), true)
const marksFor = (sp, pick) => [sp.anchors.map((a, i) => pick(a, i))]

describe('markAnchorsNear', () => {
  it('marks the anchors within the radius of a drag step, and only adds', () => {
    const sp = jittery()
    const marks = [sp.anchors.map(() => false)]
    expect(markAnchorsNear([sp], marks, P(100, 0), P(200, 0), 3)).toBe(true)
    expect(marks[0].map((m, i) => (m ? i : -1)).filter((i) => i >= 0)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
    expect(markAnchorsNear([sp], marks, P(120, 0), P(150, 0), 3)).toBe(false) // nothing new
    expect(markAnchorsNear([sp], marks, P(200, 0), P(220, 0), 3)).toBe(true)
    expect(marks[0].filter(Boolean)).toHaveLength(13)
  })
})

describe('smoothRegion', () => {
  it('returns an untouched subpath as it is', () => {
    const sp = jittery()
    const out = smoothRegion([sp], [sp.anchors.map(() => false)], 2)
    expect(out[0]).toBe(sp)
  })

  it('refits only the marked run: anchors outside it keep their place and the run loses anchors', () => {
    const sp = jittery()
    const [out] = smoothRegion([sp], marksFor(sp, (a) => a.p.x >= 100 && a.p.x <= 200), 2.5)
    expect(out.closed).toBe(false)
    expect(out.anchors.length).toBeLessThan(sp.anchors.length - 5)
    // Everything from x=0..90 and x=210..390 is an anchor of the result, at the same place with the same handles.
    for (const a of sp.anchors.filter((q) => q.p.x <= 90 || q.p.x >= 210)) {
      expect(out.anchors.some((b) => b.p.x === a.p.x && b.p.y === a.p.y)).toBe(true)
    }
    // The ends of the path are not moved.
    expect(out.anchors[0].p).toEqual(sp.anchors[0].p)
    expect(out.anchors.at(-1).p).toEqual(sp.anchors.at(-1).p)
  })

  it('keeps the refit within the tolerance of the original', () => {
    const sp = jittery()
    const tol = 2.5
    const [out] = smoothRegion([sp], marksFor(sp, (a) => a.p.x >= 100 && a.p.x <= 200), tol)
    const flat = flattenSubpaths([out]).flatMap((s) => s.pts)
    for (const a of sp.anchors) expect(distToPolyline(a.p, flat)).toBeLessThanOrEqual(tol + 1e-6)
  })

  it('a bigger tolerance smooths more', () => {
    const sp = jittery()
    const marks = marksFor(sp, () => true)
    const fine = smoothRegion([sp], marks, 0.5)[0].anchors.length
    const coarse = smoothRegion([sp], marks, 4)[0].anchors.length
    expect(coarse).toBeLessThan(fine)
    expect(coarse).toBeLessThan(5)
  })

  it('smooths a run that touches the start of the path and keeps its end points', () => {
    const sp = jittery()
    const [out] = smoothRegion([sp], marksFor(sp, (a) => a.p.x <= 100), 2.5)
    expect(out.anchors[0].p).toEqual(sp.anchors[0].p)
    expect(out.anchors.length).toBeLessThan(sp.anchors.length)
    expect(out.anchors.at(-1).p).toEqual(sp.anchors.at(-1).p)
  })

  it('two runs with one unmarked anchor between them leave that anchor where it was', () => {
    const sp = jittery()
    const [out] = smoothRegion([sp], marksFor(sp, (a) => (a.p.x >= 50 && a.p.x < 150) || (a.p.x > 150 && a.p.x <= 250)), 2.5)
    const keep = sp.anchors.find((a) => a.p.x === 150)
    expect(out.anchors.some((b) => b.p.x === keep.p.x && b.p.y === keep.p.y)).toBe(true)
    expect(out.anchors.length).toBeLessThan(sp.anchors.length)
    // A continuous path: every anchor is finite.
    expect(anchorsToD([out])).not.toMatch(/NaN/)
  })

  it('opens a closed subpath at an unmarked anchor and closes it again', () => {
    const sp = ring()
    const [out] = smoothRegion([sp], marksFor(sp, (a) => a.p.x > 250), 1.5)
    expect(out.closed).toBe(true)
    expect(out.anchors.length).toBeLessThan(sp.anchors.length)
    // The far side (x < 150) is untouched, anchor for anchor.
    for (const a of sp.anchors.filter((q) => q.p.x < 150)) {
      expect(out.anchors.some((b) => Math.abs(b.p.x - a.p.x) < 1e-9 && Math.abs(b.p.y - a.p.y) < 1e-9)).toBe(true)
    }
    expect(anchorsToD([out])).toMatch(/Z$/)
  })

  it('refits a whole closed subpath when every anchor is marked', () => {
    const sp = ring(60)
    const [out] = smoothRegion([sp], marksFor(sp, () => true), 1.5)
    expect(out.closed).toBe(true)
    expect(out.anchors.length).toBeLessThan(sp.anchors.length / 2)
    const flat = flattenSubpaths([out]).flatMap((s) => s.pts)
    for (const a of sp.anchors) expect(distToPolyline(a.p, flat)).toBeLessThanOrEqual(1.5 + 1e-6)
  })

  it('works on parsed path data and leaves other subpaths alone', () => {
    const subs = parseAnchors('M0,0 L10,3 L20,-3 L30,3 L40,-3 L50,0 M0,100 L50,100')
    const marks = [subs[0].anchors.map(() => true), subs[1].anchors.map(() => false)]
    const out = smoothRegion(subs, marks, 4)
    expect(out[1]).toBe(subs[1])
    expect(out[0].anchors.length).toBeLessThan(subs[0].anchors.length)
  })
})

describe('smoothRegion options (Smoothness, corner keep) and segment sampling', () => {
  const noise = (n = 60) => polyline(Array.from({ length: n }, (_, i) => P(i * 5, (i % 3 === 0 ? 4 : i % 3 === 1 ? -3 : 1))), false)
  const roughness = (sp) => sp.anchors.reduce((s, a, i) => (i ? s + Math.abs(a.p.y - sp.anchors[i - 1].p.y) : s), 0)

  it('Smoothness blurs the run along its length: the result strays less from a straight line the more of it', () => {
    const sp = noise()
    const marks = [sp.anchors.map(() => true)]
    const dev = (out) => Math.max(...flattenSubpaths([out])[0].pts.map((p) => Math.abs(p.y)))
    const none = smoothRegion([sp], marks, 3, { smoothness: 0, radius: 18 })[0]
    const lots = smoothRegion([sp], marks, 3, { smoothness: 100, radius: 18 })[0]
    expect(dev(lots)).toBeLessThan(dev(none))
    expect(roughness(sp)).toBeGreaterThan(0)
  })

  it('Smoothness keeps the ends of the run where they are', () => {
    const sp = noise()
    const [out] = smoothRegion([sp], marksFor(sp, (a) => a.p.x >= 50 && a.p.x <= 200), 3, { smoothness: 100, radius: 18 })
    expect(out.anchors[0].p).toEqual(sp.anchors[0].p)
    // the unmarked anchor beside the run (x = 45) is where it was
    expect(out.anchors.some((a) => a.p.x === 45 && a.p.y === sp.anchors[9].p.y)).toBe(true)
  })

  it('a corner turning more than the corner angle survives, one below it is smoothed away', () => {
    const v = (deg) => {
      const r = (deg * Math.PI) / 180
      const pts = []
      for (let i = 0; i <= 20; i++) pts.push(P(i * 5, 0))
      for (let i = 1; i <= 20; i++) pts.push(P(100 + Math.cos(r) * i * 5, Math.sin(r) * i * 5))
      return polyline(pts, false)
    }
    const all = (sp) => [sp.anchors.map(() => true)]
    const corners = (sp, ang) => smoothRegion([sp], all(sp), 1, { cornerAngleDeg: ang })[0].anchors.filter((a) => Math.hypot(a.p.x - 100, a.p.y) < 2).length
    expect(corners(v(90), 57.5)).toBeGreaterThan(0) // a 90° turn is kept
    // a 30° bend is not a corner: whatever anchor is left there has its handles in line
    const bend = smoothRegion([v(30)], all(v(30)), 1, { cornerAngleDeg: 57.5 })[0].anchors.find((a) => Math.hypot(a.p.x - 100, a.p.y) < 2)
    if (bend) expect(Math.abs((bend.hIn.x - bend.p.x) * (bend.hOut.y - bend.p.y) - (bend.hIn.y - bend.p.y) * (bend.hOut.x - bend.p.x))).toBeLessThan(1e-6)
  })

  it('marks both ends of a long segment the brush crosses between its anchors', () => {
    const sp = polyline([P(0, 0), P(200, 0)], false)
    const marks = [[false, false]]
    expect(markAnchorsNear([sp], marks, P(100, -5), P(100, 5), 3)).toBe(true)
    expect(marks[0]).toEqual([true, true])
    const far = [[false, false]]
    expect(markAnchorsNear([sp], far, P(100, 50), P(100, 60), 3)).toBe(false)
  })
})

describe('gaussianSmooth', () => {
  const bend = Array.from({ length: 101 }, (_, i) => P(i, 3 * Math.sin(i / 3) + 0.02 * i * i))

  it('smooths a run the same from either end, and keeps both ends', () => {
    const forward = gaussianSmooth(bend, 6)
    const back = gaussianSmooth([...bend].reverse(), 6).reverse()
    forward.forEach((p, i) => {
      expect(p.x).toBeCloseTo(back[i].x, 6)
      expect(p.y).toBeCloseTo(back[i].y, 6)
    })
    expect(forward[0]).toEqual(bend[0])
    expect(forward[100]).toEqual(bend[100])
  })

  it('does not drag the samples next to either end along the path', () => {
    const line = Array.from({ length: 101 }, (_, i) => P(i, 0))
    gaussianSmooth(line, 6).forEach((p, i) => expect(p.x).toBeCloseTo(i, 1))
  })
})

describe('a closed loop has no seam', () => {
  // a ring with one bump, at anchor `at`: nothing about the start anchor makes it special
  const bumped = (at) => {
    const sp = ring()
    const a = sp.anchors[at]
    const p = P(200 + (a.p.x - 200) * 1.04, 200 + (a.p.y - 200) * 1.04)
    sp.anchors[at] = { p, hIn: p, hOut: p }
    return sp
  }
  const radiusAt = (out, angle) => {
    const near = flattenSubpaths([out])[0].pts.map((p) => ({ r: Math.hypot(p.x - 200, p.y - 200), d: Math.abs(Math.atan2(Math.sin(Math.atan2(p.y - 200, p.x - 200) - angle), Math.cos(Math.atan2(p.y - 200, p.x - 200) - angle))) }))
    return near.reduce((best, q) => (q.d < best.d ? q : best)).r
  }
  const brushed = (sp) => smoothRegion([sp], marksFor(sp, () => true), 0.5, { smoothness: 100, radius: 36 })[0]

  it('a bump at the start anchor is smoothed like a bump anywhere else', () => {
    const atStart = radiusAt(brushed(bumped(0)), 0)
    const halfway = radiusAt(brushed(bumped(24)), Math.PI)
    expect(atStart).toBeCloseTo(halfway, 0)
    expect(atStart).toBeLessThan(102)
  })

  it('leaves the start anchor smooth', () => {
    expect(isSmooth(brushed(bumped(0)).anchors[0])).toBe(true)
    const polygon = simplifyWith([ring()], { tolerance: 1, cornerAngleDeg: 30 })[0]
    expect(isSmooth(polygon.anchors[0])).toBe(true)
  })
})

describe('a one-point subpath is a dot, not nothing', () => {
  it('parses and writes back, and has no segment', () => {
    expect(anchorsToD(parseAnchors('M10,10 Z M20,20 L30,30'))).toBe('M10,10 Z M20,20 L30,30')
    expect(anchorsToD(parseAnchors('M10,10 L10,10 Z'))).toBe('M10,10 Z')
    expect(segmentCount(parseAnchors('M10,10 Z')[0])).toBe(0)
  })

  it('a move with nothing after it draws nothing, and is dropped', () => {
    expect(anchorsToD(parseAnchors('M20,20 L30,30 M50,50'))).toBe('M20,20 L30,30')
  })
})
