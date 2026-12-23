import { describe, it, expect } from 'vitest'
import { evalCubic, segCubic, hasIn, hasOut, isSmooth, anchorsToD } from '../../packages/svgcanvas/core/anchor-path.ts'
import {
  arcHandle, smoothHandles, endHandle, curvatureSpline, curvatureMove, curvatureInsert, curvatureSmooth, curvatureCorner,
  curvatureToggle, curvatureRemove, curvatureExtend, curvatureClose, smoothThroughAnchors, cornerAnchor
} from '../../packages/svgcanvas/core/curvature-spline.ts'

// Cases follow VectorCraft's crates/tools/src/draw2/curvature/tests.rs (MIT OR Apache-2.0).

const pt = (x, y) => ({ x, y })
const anchor = (p, hIn, hOut) => ({ p, hIn, hOut })
const sub = (a, b) => pt(a.x - b.x, a.y - b.y)
const dot = (a, b) => a.x * b.x + a.y * b.y
const cross = (a, b) => a.x * b.y - a.y * b.x
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const collinear = (a, b) => Math.abs(cross(a, b)) < 1e-6 * Math.max(Math.hypot(a.x, a.y), 1) * Math.max(Math.hypot(b.x, b.y), 1)
const clone = (sp) => JSON.parse(JSON.stringify(sp))
const segs = (sp) => (sp.closed ? sp.anchors.length : sp.anchors.length - 1)
const segment = (sp, i) => segCubic(sp, i)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** An open pen-style path: a corner start, two smooth anchors with uneven handles, a cusp and an end with only an incoming handle. */
const wave = () => ({
  closed: false,
  anchors: [
    cornerAnchor(pt(0, 100)),
    anchor(pt(100, 0), pt(60, 10), pt(160, -15)),
    anchor(pt(250, 80), pt(220, 30), pt(280, 130)),
    anchor(pt(350, 150), pt(320, 160), pt(380, 100)),
    anchor(pt(450, 60), pt(420, 90), pt(450, 60))
  ]
})

const K = 100 * 0.55228474983079
const circle = () => ({
  closed: true,
  anchors: [
    anchor(pt(0, -100), pt(-K, -100), pt(K, -100)),
    anchor(pt(100, 0), pt(100, -K), pt(100, K)),
    anchor(pt(0, 100), pt(K, 100), pt(-K, 100)),
    anchor(pt(-100, 0), pt(-100, K), pt(-100, -K))
  ]
})

/** Every point of `a` lies on `b` (sampled; within a small distance). */
const liesOn = (a, b) => {
  const dense = []
  for (let i = 0; i < segs(b); i++) for (let k = 0; k <= 400; k++) dense.push(evalCubic(segment(b, i), k / 400))
  for (let i = 0; i < segs(a); i++) {
    for (let k = 0; k <= 20; k++) {
      const p = evalCubic(segment(a, i), k / 20)
      if (!dense.some((q) => dist(p, q) < 0.35)) return false
    }
  }
  return true
}

describe('smoothHandles / arcHandle', () => {
  it('follows the circle through three points', () => {
    // three points on a circle of radius 100: the handles are the arc's cubic handles (4/3·tan(θ/4)·r)
    const a = pt(-100, 0)
    const b = pt(0, -100)
    const c = pt(100, 0)
    const [hIn, hOut] = smoothHandles(a, b, c)
    expect(hIn.y).toBeCloseTo(-100, 6)
    expect(hOut.y).toBeCloseTo(-100, 6)
    expect(dist(hOut, b)).toBeCloseTo(K, 3)
  })

  it('gives three points in a line a straight tangent, and a fold or a zero chord no direction', () => {
    const [hIn, hOut] = smoothHandles(pt(0, 0), pt(100, 0), pt(300, 0))
    expect(hIn.y).toBeCloseTo(0, 9)
    expect(hOut.y).toBeCloseTo(0, 9)
    expect(dist(hIn, pt(100, 0))).toBeCloseTo(100 / 3, 6)
    expect(dist(hOut, pt(100, 0))).toBeCloseTo(200 / 3, 6)
    expect(smoothHandles(pt(0, 0), pt(100, 0), pt(0, 0))).toBeNull()
    expect(smoothHandles(pt(100, 0), pt(100, 0), pt(300, 0))).toBeNull()
  })

  it('shortens the handles of a narrow V so it comes to a point', () => {
    const wide = smoothHandles(pt(-100, 100), pt(0, 0), pt(100, 100))
    const narrow = smoothHandles(pt(-10, 100), pt(0, 0), pt(10, 100))
    expect(dist(narrow[1], pt(0, 0))).toBeLessThan(dist(wide[1], pt(0, 0)) / 3)
  })

  it('caps the handle at two thirds of the chord', () => {
    expect(arcHandle(pt(100, 0), pt(1, 0))).toBeCloseTo(100 / 3, 9)
    expect(arcHandle(pt(100, 0), pt(0, 1))).toBeCloseTo(200 / 3, 9)
    expect(arcHandle(pt(100, 0), pt(-1, 0))).toBeCloseTo(200 / 3, 9)
    expect(arcHandle(pt(0, 0), pt(1, 0))).toBe(0)
  })
})

describe('curvatureSpline', () => {
  const pts = [pt(0, 0), pt(100, 60), pt(200, 0), pt(300, 50)].map((p) => ({ p, corner: false }))

  it('is a straight line through two points and a corner-only path through corners', () => {
    expect(curvatureSpline(pts.slice(0, 2), false).anchors.every((a) => !hasIn(a) && !hasOut(a))).toBe(true)
    const corners = curvatureSpline(pts.map((q) => ({ ...q, corner: true })), false)
    expect(corners.anchors.every((a) => !hasIn(a) && !hasOut(a))).toBe(true)
  })

  it('curves the inside points smoothly and gives an open path ends a handle into the curve only', () => {
    const sp = curvatureSpline(pts, false)
    expect(isSmooth(sp.anchors[1]) && isSmooth(sp.anchors[2])).toBe(true)
    expect(hasOut(sp.anchors[0]) && !hasIn(sp.anchors[0])).toBe(true)
    expect(hasIn(sp.anchors[3]) && !hasOut(sp.anchors[3])).toBe(true)
  })

  it('has no ends when closed, and a corner flag keeps a point sharp', () => {
    const sp = curvatureSpline(pts, true)
    expect(sp.closed).toBe(true)
    expect(sp.anchors.every(isSmooth)).toBe(true)
    const flagged = curvatureSpline(pts.map((q, i) => ({ ...q, corner: i === 1 })), false)
    expect(isSmooth(flagged.anchors[1])).toBe(false)
  })

  it('a stop keeps the segment into it when points follow, and goes on along its tangent', () => {
    const stopped = pts.map((q, i) => (i === 2 ? { ...q, stop: true } : q))
    const before = curvatureSpline(stopped.slice(0, 3), false)
    const after = curvatureSpline(stopped, false)
    expect(same(segment(after, 1), segment(before, 1))).toBe(true)
    expect(isSmooth(after.anchors[2])).toBe(true)
    // the same curve as going on from that end of a finished path
    const extended = clone(before)
    curvatureExtend(extended, false, pts[3].p, 'keep', false)
    expect(anchorsToD([after])).toBe(anchorsToD([extended]))
  })

  it('a stop second point stays on a straight first segment, and a stop holds in a closed loop', () => {
    const two = curvatureSpline(pts.slice(0, 3).map((q, i) => ({ ...q, stop: i === 1 })), false)
    expect(hasIn(two.anchors[1])).toBe(false)
    expect(cross(sub(two.anchors[1].hOut, pts[1].p), sub(pts[1].p, pts[0].p))).toBeCloseTo(0)
    const loop = curvatureSpline(pts.map((q, i) => ({ ...q, stop: i === 3 })), true)
    expect(isSmooth(loop.anchors[3])).toBe(true)
  })

  it('is local: a point only changes the handles of its neighbours', () => {
    const base = curvatureSpline(pts, false)
    const moved = curvatureSpline(pts.map((q, i) => (i === 3 ? { ...q, p: pt(300, 120) } : q)), false)
    // anchor 0 and 1 do not depend on point 3
    expect(same(moved.anchors[0], base.anchors[0])).toBe(true)
    expect(same(moved.anchors[1], base.anchors[1])).toBe(true)
  })
})

describe('curvatureMove', () => {
  it('recurves only its two segments', () => {
    const before = wave()
    const sp = clone(before)
    expect(isSmooth(sp.anchors[2])).toBe(true)
    expect(curvatureMove(sp, 2, pt(260, 140))).toBe(true)
    expect(sp.anchors[2].p).toEqual(pt(260, 140))
    expect(same(segment(sp, 0), segment(before, 0))).toBe(true)
    expect(same(segment(sp, 3), segment(before, 3))).toBe(true)
    // the neighbours keep their handle directions on its segments, and their other handles
    expect(collinear(sub(sp.anchors[1].hOut, sp.anchors[1].p), sub(before.anchors[1].hOut, before.anchors[1].p))).toBe(true)
    expect(collinear(sub(sp.anchors[3].hIn, sp.anchors[3].p), sub(before.anchors[3].hIn, before.anchors[3].p))).toBe(true)
    expect(sp.anchors[1].hIn).toEqual(before.anchors[1].hIn)
    expect(sp.anchors[3].hOut).toEqual(before.anchors[3].hOut)
    // the moved point is still smooth, between a third and two thirds of its chord
    const a = sp.anchors[2]
    expect(isSmooth(a)).toBe(true)
    for (const [h, to] of [[a.hIn, sp.anchors[1].p], [a.hOut, sp.anchors[3].p]]) {
      const r = dist(a.p, h) / dist(a.p, to)
      expect(r).toBeGreaterThanOrEqual(1 / 3 - 1e-9)
      expect(r).toBeLessThanOrEqual(2 / 3 + 1e-9)
    }
    // a cusp keeps its handle directions; a moved end changes its one segment only
    expect(isSmooth(sp.anchors[3])).toBe(false)
    expect(curvatureMove(sp, 3, pt(360, 170))).toBe(true)
    expect(collinear(sub(sp.anchors[3].hOut, sp.anchors[3].p), sub(before.anchors[3].hOut, before.anchors[3].p))).toBe(true)
    const end = clone(before)
    expect(curvatureMove(end, 4, pt(470, 20))).toBe(true)
    expect(same(segment(end, 2), segment(before, 2))).toBe(true)
    expect(curvatureMove(end, 5, pt(0, 0))).toBe(false)
  })

  it('keeps the sides of a handle-less corner straight', () => {
    const rect = { closed: true, anchors: [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)].map(cornerAnchor) }
    expect(curvatureMove(rect, 0, pt(-20, -10))).toBe(true)
    expect(rect.anchors.every((a) => !hasIn(a) && !hasOut(a))).toBe(true)
    expect(rect.anchors[0].p).toEqual(pt(-20, -10))
  })

  it('narrows a stretched circle toward the dragged point instead of swinging out wider than it', () => {
    const near = circle()
    expect(curvatureMove(near, 0, pt(0, -100))).toBe(true)
    near.anchors.forEach((a, i) => {
      expect(dist(a.hIn, circle().anchors[i].hIn)).toBeLessThan(1e-6)
      expect(dist(a.hOut, circle().anchors[i].hOut)).toBeLessThan(1e-6)
    })
    for (const top of [-150, -250, -400, -800]) {
      const sp = circle()
      expect(curvatureMove(sp, 0, pt(0, top))).toBe(true)
      expect(isSmooth(sp.anchors[0])).toBe(true)
      for (const [seg, side] of [[0, 1], [3, -1]]) {
        const c = segment(sp, seg)
        let last = null
        for (let j = 0; j <= 200; j++) {
          const t = j / 200
          const p = evalCubic(c, side > 0 ? t : 1 - t)
          expect(Math.abs(p.x)).toBeLessThanOrEqual(100 + 1e-9)
          if (last !== null) expect(Math.abs(p.x)).toBeGreaterThanOrEqual(last - 1e-9)
          last = Math.abs(p.x)
        }
      }
    }
  })

  it('changes the moved point\'s handles continuously as it crosses a neighbour\'s tangent line', () => {
    const handles = (sp, i, q) => {
      const s = clone(sp)
      curvatureMove(s, i, q)
      return [sub(s.anchors[i].hIn, q), sub(s.anchors[i].hOut, q)]
    }
    const near = (a, b) => Math.hypot(a[0].x - b[0].x, a[0].y - b[0].y) < 0.05 && Math.hypot(a[1].x - b[1].x, a[1].y - b[1].y) < 0.05
    const away = {
      closed: false,
      anchors: [cornerAnchor(pt(-100, 0)), anchor(pt(0, -20), pt(-30, -20), pt(30, -20)), anchor(pt(100, 0), pt(200, 10), pt(0, -10))]
    }
    expect(near(handles(away, 1, pt(0, -0.001)), handles(away, 1, pt(0, 0.001)))).toBe(true)
    const parallel = {
      closed: false,
      anchors: [cornerAnchor(pt(-100, 0)), anchor(pt(0, -50), pt(-30, -50), pt(30, -50)), anchor(pt(100, 0), pt(150, 0), pt(50, 0))]
    }
    expect(near(handles(parallel, 1, pt(-0.001, -50)), handles(parallel, 1, pt(0.001, -50)))).toBe(true)
    const rot = { closed: true, anchors: [circle().anchors[3], circle().anchors[0], circle().anchors[1], circle().anchors[2]] }
    for (const y of [-150, -300]) expect(near(handles(rot, 2, pt(99.999, y)), handles(rot, 2, pt(100.001, y)))).toBe(true)
  })
})

describe('curvatureExtend / curvatureClose', () => {
  it('goes on from an end and keeps the old segments', () => {
    const before = wave()
    const sp = clone(before)
    curvatureExtend(sp, false, pt(550, 120), 'keep', false)
    expect(sp.anchors).toHaveLength(6)
    for (let i = 0; i < 4; i++) expect(same(segment(sp, i), segment(before, i))).toBe(true)
    // the old end turns smooth, going on along its incoming handle, a third of the chord out
    const e = sp.anchors[4]
    expect(isSmooth(e)).toBe(true)
    expect(dist(e.hOut, e.p)).toBeCloseTo(dist(e.p, pt(550, 120)) / 3, 9)
    // the new end has no outer handle and one into the curve, mirroring the old end's tangent
    const n = sp.anchors[5]
    expect(hasOut(n)).toBe(false)
    expect(n.hIn).toEqual(endHandle(n.p, e, false))
    // the point placed then curves through its neighbours as a drawn path's points do
    curvatureExtend(sp, false, pt(650, 60), 'smooth', false)
    const drawn = curvatureSpline([pt(450, 60), pt(550, 120), pt(650, 60)].map((p) => ({ p, corner: false })), false)
    expect(sp.anchors[5].hIn).toEqual(drawn.anchors[1].hIn)
    expect(sp.anchors[5].hOut).toEqual(drawn.anchors[1].hOut)
    // a corner stays one
    curvatureExtend(sp, false, pt(700, 100), 'corner', false)
    expect(hasIn(sp.anchors[6]) || hasOut(sp.anchors[6])).toBe(false)
    // from the start the new end is the first anchor
    const s2 = clone(before)
    curvatureExtend(s2, true, pt(-100, 50), 'keep', false)
    expect(s2.anchors[0].p).toEqual(pt(-100, 50))
    expect(!hasIn(s2.anchors[0]) && hasOut(s2.anchors[0])).toBe(true)
    for (let i = 0; i < 4; i++) expect(same(segment(s2, i + 1), segment(before, i))).toBe(true)
  })

  it('closes keeping the old segments, with no kink at the first anchor', () => {
    const before = wave()
    const sp = clone(before)
    curvatureClose(sp, false, 'keep')
    expect(sp.closed).toBe(true)
    expect(sp.anchors).toHaveLength(5)
    for (let i = 0; i < 4; i++) expect(same(segment(sp, i), segment(before, i))).toBe(true)
    const f = sp.anchors[0]
    expect(hasIn(f)).toBe(true)
    // the first anchor gains an incoming handle along its tangent
    expect(collinear(sub(f.p, f.hIn), sub(before.anchors[1].hIn, f.p))).toBe(true)
  })
})

describe('curvatureInsert / curvatureSmooth / curvatureToggle', () => {
  it('inserts a smooth point without changing the shape', () => {
    const before = wave()
    const sp = clone(before)
    expect(curvatureInsert(sp, 1, 0.3)).toBe(2)
    expect(sp.anchors).toHaveLength(6)
    expect(isSmooth(sp.anchors[2])).toBe(true)
    expect(liesOn(sp, before) && liesOn(before, sp)).toBe(true)
    expect(curvatureInsert(sp, 99, 0.5)).toBeNull()
  })

  it('gives a point inserted on a straight side handles along it, a third of each part, and drags smooth', () => {
    const rect = { closed: true, anchors: [pt(0, 0), pt(200, 0), pt(200, 100), pt(0, 100)].map(cornerAnchor) }
    const sp = clone(rect)
    const i = curvatureInsert(sp, 0, 0.25)
    const a = sp.anchors[i]
    const prev = sp.anchors[i - 1].p
    const next = sp.anchors[i + 1].p
    expect(isSmooth(a)).toBe(true)
    expect(dist(a.p, a.hIn)).toBeCloseTo(dist(a.p, prev) / 3, 9)
    expect(dist(a.p, a.hOut)).toBeCloseTo(dist(a.p, next) / 3, 9)
    const q = pt(a.p.x, a.p.y - 40)
    expect(curvatureMove(sp, i, q)).toBe(true)
    const m = sp.anchors[i]
    const want = smoothHandles(prev, q, next)
    expect(m.hIn).toEqual(want[0])
    expect(m.hOut).toEqual(want[1])
  })

  it('smooths a corner by the rule, curves an end into its segment, and leaves a fold alone', () => {
    const sp = curvatureSpline([pt(0, 0), pt(100, 60), pt(200, 0), pt(300, 50)].map((p, i) => ({ p, corner: i < 2 })), false)
    expect(curvatureSmooth(sp, 1)).toBe(true)
    const a = sp.anchors[1]
    expect([a.hIn, a.hOut]).toEqual(smoothHandles(pt(0, 0), a.p, pt(200, 0)))
    expect(curvatureSmooth(sp, 0)).toBe(true)
    expect(hasIn(sp.anchors[0])).toBe(false)
    expect(sp.anchors[0].hOut).toEqual(endHandle(sp.anchors[0].p, sp.anchors[1], true))
    const fold = { closed: false, anchors: [pt(0, 0), pt(100, 0), pt(0, 0)].map(cornerAnchor) }
    const snap = clone(fold)
    expect(curvatureSmooth(fold, 1) || curvatureSmooth(fold, 0) || curvatureSmooth(fold, 9)).toBe(false)
    expect(fold).toEqual(snap)
  })

  it('makes a corner (handles retracted) and toggles; a curved end counts as smooth', () => {
    const sp = curvatureSpline([pt(100, 300), pt(200, 200), pt(300, 300)].map((p) => ({ p, corner: false })), false)
    expect(curvatureToggle(sp, 0)).toBe(true) // a curved end becomes a corner
    expect(hasOut(sp.anchors[0])).toBe(false)
    expect(curvatureToggle(sp, 0)).toBe(true) // and curves again
    expect(hasOut(sp.anchors[0])).toBe(true)
    const wavy = wave()
    expect(curvatureCorner(wavy, 1)).toBe(true)
    expect(isSmooth(wavy.anchors[1])).toBe(false)
    expect(curvatureCorner(wavy, 9)).toBe(false)
  })
})

describe('curvatureRemove', () => {
  it('leaves the path the rule draws through the remaining points, open or closed', () => {
    const base = [pt(0, 0), pt(100, -80), pt(220, 30), pt(300, -60), pt(420, 10), pt(500, -40)]
    const at = (corners) => base.map((p, j) => ({ p, corner: corners.includes(j) }))
    for (const pts of [at([2]), at([1, 4]), at([])]) {
      for (const closed of [false, true]) {
        for (let i = 0; i < pts.length; i++) {
          const sp = curvatureSpline(pts, closed)
          expect(curvatureRemove(sp, i)).toBe(true)
          const want = curvatureSpline(pts.filter((_, j) => j !== i), closed)
          expect(sp.closed).toBe(want.closed)
          sp.anchors.forEach((a, k) => {
            expect(dist(a.hIn, want.anchors[k].hIn)).toBeLessThan(1e-6)
            expect(dist(a.hOut, want.anchors[k].hOut)).toBeLessThan(1e-6)
          })
        }
      }
    }
    for (const closed of [false, true]) {
      const sp = curvatureSpline(at([2]).slice(0, 3), closed)
      expect(curvatureRemove(sp, 1)).toBe(true)
      expect(sp.closed).toBe(false)
      expect(sp.anchors.every((a) => !hasIn(a) && !hasOut(a))).toBe(true)
    }
    const sp = curvatureSpline(at([2]), false)
    const snap = clone(sp)
    expect(curvatureRemove(sp, 9)).toBe(false)
    expect(sp).toEqual(snap)
  })

  it('keeps a corner neighbour\'s handle direction, its handle on the new segment scaled with the chord', () => {
    const corner = anchor(pt(100, 0), pt(80, -20), pt(120, -30))
    const sp = { closed: false, anchors: [cornerAnchor(pt(0, 0)), clone(corner), cornerAnchor(pt(200, 0)), cornerAnchor(pt(300, 0))] }
    expect(curvatureRemove(sp, 2)).toBe(true)
    const c = sp.anchors[1]
    expect(c.hIn).toEqual(corner.hIn)
    const old = sub(corner.hOut, corner.p)
    const neu = sub(c.hOut, c.p)
    expect(Math.abs(cross(old, neu))).toBeLessThan(1e-9)
    expect(dot(old, neu)).toBeGreaterThan(0)
    expect(Math.hypot(neu.x, neu.y) / Math.hypot(old.x, old.y)).toBeCloseTo(2, 9)
    const two = { closed: false, anchors: [cornerAnchor(pt(0, 0)), clone(corner), cornerAnchor(pt(200, 0))] }
    expect(curvatureRemove(two, 2)).toBe(true)
    expect(two.anchors[1].hIn).toEqual(corner.hIn)
    expect(two.anchors[1].hOut).toEqual(corner.p)
  })
})

describe('smoothThroughAnchors', () => {
  it('rounds a polyline without moving any anchor, keeping sharp corners', () => {
    const sp = { closed: false, anchors: [pt(0, 0), pt(100, 60), pt(200, 0), pt(220, 200), pt(300, 150)].map(cornerAnchor) }
    const before = clone(sp)
    expect(smoothThroughAnchors(sp, 120)).toBe(true)
    sp.anchors.forEach((a, i) => expect(a.p).toEqual(before.anchors[i].p))
    expect(isSmooth(sp.anchors[1])).toBe(true)
    expect(hasOut(sp.anchors[0]) && hasIn(sp.anchors[4])).toBe(true)
    // a 100° turn is within 120°; with a limit of 60° it stays a corner
    const sharp = clone(before)
    smoothThroughAnchors(sharp, 60)
    expect(anchorsToD([sharp])).toContain('L')
  })

  it('does nothing to a path of two anchors', () => {
    expect(smoothThroughAnchors({ closed: false, anchors: [pt(0, 0), pt(10, 0)].map(cornerAnchor) })).toBe(false)
  })
})
