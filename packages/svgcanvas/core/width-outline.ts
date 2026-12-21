/**
 * Variable-width strokes: the filled outline of a path stroked with a width profile.
 *
 * Each subpath is flattened, and at every sample the left and right offsets `width/2 · factor(t)` are placed
 * along the normal (`t` = fraction of the subpath's length). Corners of the path take the stroke's miter,
 * round or bevel join on their outer side (smooth points bend round); open subpaths get butt, round or
 * square caps (the round cap blends the two side widths); a closed subpath becomes two loops of opposite
 * orientation, which the non-zero fill rule turns into a ring. Where the offset would fold over itself (a
 * corner sharper than the stroke is wide, a curve tighter than the half-width) only the outer side is
 * joined and the fold is left for the non-zero fill, as VectorCraft does, rather than cleaning the polygon.
 *
 * A dash pattern (`options.dashes`) cuts each subpath into dashes first; every dash is outlined on its own and reads the profile
 * where it sits along the whole subpath (VectorCraft's `outline_spans`), so a tapered stroke can be dashed and each dash is as
 * wide as the stroke is there. A zero-length dash is a dot: a disc with a round cap, a square with a square cap, nothing with a
 * butt cap.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/effects/src/stroke/width.rs`
 * (`width_outline`, `outline_spans`) and `dash.rs`, MIT OR Apache-2.0.
 *
 * @module width-outline
 * @license MIT
 */

import { parseAnchors, segCubic, segmentCount, isLineSegment, CLOSE_TOL } from './anchor-path.ts'
import type { Cubic, Pt, SubPath } from './anchor-path.ts'
import { fitCubics, isStraight } from './bezier-fit.ts'
import { profileAround } from './width-profile.ts'
import type { DashSpec, WidthPoint } from './width-profile.ts'

interface Vertex { p: Pt, a: Pt, b: Pt, la: number, lb: number, corner: boolean }

const EPS = 1e-9
/** Two segments meeting at more than about a degree are a corner of the path, not a smooth point. */
const KINK_COS = 0.9998

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k })
const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y
const cross = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x
const hypot = (a: Pt): number => Math.hypot(a.x, a.y)
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
const unit = (a: Pt): Pt => {
  const l = hypot(a)
  return l < EPS ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l }
}
/** Left normal in y-down space (left of the direction of travel). */
const left = (t: Pt): Pt => ({ x: t.y, y: -t.x })

/** The first non-zero of the vectors, as a direction. */
const firstDir = (...vs: Pt[]): Pt => unit(vs.find((v) => hypot(v) > EPS) ?? { x: 1, y: 0 })

/** Direction a cubic leaves its start / arrives at its end. */
const startDir = (c: Cubic): Pt => firstDir(sub(c.p1, c.p0), sub(c.p2, c.p0), sub(c.p3, c.p0))
const endDir = (c: Cubic): Pt => firstDir(sub(c.p3, c.p2), sub(c.p3, c.p1), sub(c.p3, c.p0))

const cubicAt = (c: Cubic, t: number): Pt => {
  const u = 1 - t
  const w0 = u * u * u
  const w1 = 3 * u * u * t
  const w2 = 3 * u * t * t
  const w3 = t * t * t
  return {
    x: w0 * c.p0.x + w1 * c.p1.x + w2 * c.p2.x + w3 * c.p3.x,
    y: w0 * c.p0.y + w1 * c.p1.y + w2 * c.p2.y + w3 * c.p3.y
  }
}

/**
 * Flatten an anchor subpath to points, each marked when it is a corner of the path.
 * Consecutive duplicates are dropped; a closed subpath does not repeat its start.
 * @param tol flatness tolerance
 */
export const flatten = (sp: SubPath, tol: number): { pts: Pt[], corner: boolean[] } => {
  const pts = [sp.anchors[0].p]
  const corner = [false]
  let first: Cubic | null = null
  let prev: Cubic | null = null
  for (let i = 0; i < segmentCount(sp); i++) {
    const a = sp.anchors[i]
    const b = sp.anchors[(i + 1) % sp.anchors.length]
    const c = segCubic(sp, i)
    const at = pts.length - 1
    const push = (p: Pt): void => {
      if (dist(pts[pts.length - 1], p) > EPS) {
        pts.push(p)
        corner.push(false)
      }
    }
    if (isLineSegment(a, b)) {
      push(c.p3)
    } else {
      const dd = Math.max(hypot(add(sub(c.p0, mul(c.p1, 2)), c.p2)), hypot(add(sub(c.p1, mul(c.p2, 2)), c.p3)))
      const n = Math.min(400, Math.max(2, Math.ceil(Math.sqrt((0.75 * dd) / tol))))
      for (let k = 1; k <= n; k++) push(k === n ? c.p3 : cubicAt(c, k / n))
    }
    if (pts.length > at + 1) {
      if (prev) corner[at] = dot(endDir(prev), startDir(c)) < KINK_COS
      else first = c
      prev = c
    }
  }
  if (sp.closed) {
    if (pts.length > 1 && dist(pts[0], pts[pts.length - 1]) <= EPS) {
      pts.pop()
      corner.pop()
    }
    if (prev && first) corner[0] = dot(endDir(prev), startDir(first)) < KINK_COS
  }
  return { pts, corner }
}

const length = (pts: Pt[], closed: boolean): number => {
  const n = pts.length
  let len = 0
  for (let i = 0; i < (closed ? n : n - 1); i++) len += dist(pts[i], pts[(i + 1) % n])
  return len
}

/**
 * Insert samples where the profile has width points, so the piecewise-linear profile is exact along straight
 * runs (the two points of a discontinuous point share one sample).
 */
const densify = (
  pts: Pt[], corner: boolean[], closed: boolean, profile: ReadonlyArray<WidthPoint>, span: Span = [0, 1]
): { pts: Pt[], corner: boolean[] } => {
  const total = length(pts, closed)
  if (total <= 1e-12) return { pts, corner }
  // where the profile's width points lie along this piece (those outside it are not on it)
  const marks = profile.map((p) => ((p[0] - span[0]) / Math.max(span[1] - span[0], 1e-12)) * total)
  const n = pts.length
  const outPts: Pt[] = []
  const outCorner: boolean[] = []
  let acc = 0
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const len = dist(a, b)
    outPts.push(a)
    outCorner.push(corner[i])
    const inner = [...new Set(marks.filter((d) => d > acc + 1e-9 && d < acc + len - 1e-9).map((d) => Math.round(d * 1e9) / 1e9))].sort((x, y) => x - y)
    for (const d of inner) {
      const u = (d - acc) / len
      outPts.push({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u })
      outCorner.push(false)
    }
    acc += len
  }
  if (!closed && n > 0) {
    outPts.push(pts[n - 1])
    outCorner.push(corner[n - 1])
  }
  return { pts: outPts, corner: outCorner }
}

/** The part of a subpath's length (as fractions of it) a piece of the outline is made for. */
type Span = [number, number]

export interface OutlineOptions {
  cap?: 'butt' | 'round' | 'square'
  join?: 'miter' | 'round' | 'bevel'
  miterLimit?: number
  /** flatness tolerance in user units */
  tol?: number
  /** cut the stroke into dashes (null or absent: solid) */
  dashes?: DashSpec | null
  /** write the smooth runs of each ring as fitted cubics instead of a polygon of short lines (default: a polygon) */
  curves?: boolean
}

/**
 * The caps, joins and miter limit a width outline takes from an element's stroke attributes (the element is a filled outline, so
 * the stroke attributes only say how the stroke it stands for was drawn), and its dashes when it has them.
 */
export const outlineOptionsOf = (get: (name: string) => string | null, dashes: DashSpec | null = null): OutlineOptions => ({
  cap: (['round', 'square'].includes(get('stroke-linecap') ?? '') ? get('stroke-linecap') : 'butt') as 'round' | 'square' | 'butt',
  join: (['round', 'bevel'].includes(get('stroke-linejoin') ?? '') ? get('stroke-linejoin') : 'miter') as 'round' | 'bevel' | 'miter',
  miterLimit: parseFloat(get('stroke-miterlimit') ?? '') || 4,
  dashes,
  curves: true
})

/**
 * The offset points at a vertex on one side (`side` 1: left, −1: right), `w` from the path: the join on the
 * outer side of a turn, the inner miter point (or a detour through the vertex when that would overshoot a
 * segment) on the inner side.
 */
const joinPoints = (out: Pt[], v: Vertex, w: number, side: number, o: Required<OutlineOptions>): void => {
  const na = mul(left(v.a), side)
  const nb = mul(left(v.b), side)
  const mid = add(na, nb)
  // Cosine of half the turn; the miter point is `w / c` out along `mid`.
  const c = hypot(mid) / 2
  const miter = () => out.push(add(v.p, mul(mid, w / (2 * c * c))))
  if (w <= 0) {
    out.push(v.p)
  } else if (dot(v.b, na) <= 0) {
    // Outer side: the path turns away from it.
    const excess = c > EPS ? w * (1 / c - 1) : Infinity
    if (excess <= o.tol) miter()
    else if (o.join === 'miter' && v.corner && 1 / c <= o.miterLimit) miter()
    else if ((o.join === 'miter' || o.join === 'bevel') && v.corner) out.push(add(v.p, mul(na, w)), add(v.p, mul(nb, w)))
    else arc(out, v, na, nb, w, o)
  } else if (c > EPS && (w * Math.sqrt(1 - c * c)) / c <= Math.min(v.la, v.lb)) {
    miter()
  } else {
    out.push(add(v.p, mul(na, w)), v.p, add(v.p, mul(nb, w)))
  }
}

/**
 * A round join from `na` to `nb` (unit normals) at radius `w` around the vertex; a full reversal rounds through the direction of travel.
 */
const arc = (out: Pt[], v: Vertex, na: Pt, nb: Pt, w: number, o: Required<OutlineOptions>): void => {
  const phi = hypot(add(na, nb)) < EPS
    ? (dot({ x: -na.y, y: na.x }, v.a) > 0 ? Math.PI : -Math.PI)
    : Math.atan2(cross(na, nb), dot(na, nb))
  const step = 2 * Math.acos(1 - Math.min(o.tol / w, 1))
  const steps = Math.min(256, Math.max(1, Math.ceil(Math.abs(phi) / Math.max(step, 1e-3))))
  for (let k = 0; k <= steps; k++) {
    const s = Math.sin((phi * k) / steps)
    const c = Math.cos((phi * k) / steps)
    out.push(add(v.p, mul({ x: na.x * c - na.y * s, y: na.x * s + na.y * c }, w)))
  }
}

/**
 * Cap points between `c + u·r0` and `c − u·r1`, bulging towards `v`.
 */
const capPoints = (ring: Pt[], c: Pt, u: Pt, v: Pt, r0: number, r1: number, cap: 'butt' | 'round' | 'square'): void => {
  if (cap === 'square') {
    const h = (r0 + r1) / 2
    ring.push(add(add(c, mul(u, r0)), mul(v, h)), add(sub(c, mul(u, r1)), mul(v, h)))
  } else if (cap === 'round') {
    const steps = 16
    for (let k = 1; k < steps; k++) {
      const a = (Math.PI * k) / steps
      const r = r0 + (r1 - r0) * (k / steps)
      ring.push(add(add(c, mul(u, Math.cos(a) * r)), mul(v, Math.sin(a) * r)))
    }
  }
}

/**
 * The outline polygons of one subpath: one ring for an open subpath, two opposite loops for a closed one.
 */
const outlinePiece = (
  flat: { pts: Pt[], corner: boolean[] }, closed: boolean, width: number, profile: ReadonlyArray<WidthPoint>, o: Required<OutlineOptions>, span: Span = [0, 1]
): Pt[][] => {
  if (flat.pts.length < 2) return []
  const { pts, corner } = densify(flat.pts, flat.corner, closed, profile, span)
  const n = pts.length
  const segCount = closed ? n : n - 1
  const segDir: Pt[] = []
  const cum = [0]
  for (let i = 0; i < segCount; i++) {
    segDir.push(unit(sub(pts[(i + 1) % n], pts[i])))
    cum.push(cum[i] + dist(pts[i], pts[(i + 1) % n]))
  }
  const total = cum[segCount]
  if (total <= 1e-12) return []
  const half = width / 2
  // Left and right offsets just before and just after `d` along the subpath (they differ at a discontinuous point).
  const widthAt = (d: number): { before: [number, number], after: [number, number] } => {
    const [b, a] = profileAround(profile, span[0] + ((span[1] - span[0]) * d) / total)
    const side = ([l, r]: [number, number]): [number, number] => [half * Math.max(l, 0), half * Math.max(r, 0)]
    return { before: side(b), after: side(a) }
  }
  const lpts: Pt[] = []
  const rpts: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p = pts[i]
    const { before, after } = widthAt(cum[i])
    if (!closed && (i === 0 || i === n - 1)) {
      const nm = left(segDir[Math.min(i, segCount - 1)])
      const [wl, wr] = i === 0 ? after : before
      lpts.push(add(p, mul(nm, wl)))
      rpts.push(sub(p, mul(nm, wr)))
      continue
    }
    const ip = i === 0 ? segCount - 1 : i - 1
    const v = { p, a: segDir[ip], b: segDir[i], la: cum[ip + 1] - cum[ip], lb: cum[i + 1] - cum[i], corner: corner[i] }
    // A step: the side goes straight out (or in) from the width before to the one after.
    ;[before, after].forEach(([wl, wr], k) => {
      if (k === 0 || wl !== before[0] || wr !== before[1]) {
        joinPoints(lpts, v, wl, 1, o)
        joinPoints(rpts, v, wr, -1, o)
      }
    })
  }
  if (closed) return [lpts, rpts.reverse()]
  const t0 = segDir[0]
  const t1 = segDir[segCount - 1]
  const [wl0, wr0] = widthAt(0).after
  const [wl1, wr1] = widthAt(total).before
  const ring = lpts
  // End cap: from the left side around the end to the right side.
  capPoints(ring, pts[n - 1], left(t1), t1, wl1, wr1, o.cap)
  ring.push(...rpts.reverse())
  // Start cap: from the right side around the start back to the left side.
  capPoints(ring, pts[0], mul(left(t0), -1), mul(t0, -1), wr0, wl0, o.cap)
  return [ring]
}

/** The most dashes one subpath is cut into: a pattern much finer than the path is long is drawn solid. */
const MAX_DASHES = 20000

/** A zero-length dash: where it sits, the direction of the path there and the fraction of the subpath's length. */
interface Dot { p: Pt, dir: Pt, t: number }
interface Dash { flat: { pts: Pt[], corner: boolean[] }, span: Span }

/**
 * The dashes of a flattened subpath (and its dots): the stretches `[a, b]` of arc length the pattern paints, each as its
 * own polyline with the corners of the path kept, and where it lies along the whole subpath.
 * @returns null when the pattern has nothing to cut (no length, nothing finite) or would cut more than `MAX_DASHES`
 */
const dashSubpath = (flat: { pts: Pt[], corner: boolean[] }, closed: boolean, spec: DashSpec): { dashes: Dash[], dots: Dot[] } | null => {
  const base = spec.array.length % 2 ? [...spec.array, ...spec.array] : spec.array
  const period = base.reduce((a, b) => a + b, 0)
  if (!base.length || base.some((v) => !Number.isFinite(v) || v < 0) || !(period > 1e-9) || !Number.isFinite(spec.offset)) return null
  const { pts, corner } = flat
  const n = pts.length
  const segs = closed ? n : n - 1
  const cum = [0]
  for (let i = 0; i < segs; i++) cum.push(cum[i] + dist(pts[i], pts[(i + 1) % n]))
  const total = cum[segs]
  if (!(total > 1e-9) || (total / period) * (base.length / 2) > MAX_DASHES) return null
  /** the segment `s` is on (its start vertex), by binary search */
  const segAt = (s: number): number => {
    let lo = 0
    let hi = segs - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (cum[mid] <= s) lo = mid
      else hi = mid - 1
    }
    return lo
  }
  const pointAt = (s: number): { p: Pt, dir: Pt } => {
    const i = segAt(Math.min(Math.max(s, 0), total))
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const len = cum[i + 1] - cum[i]
    const u = len > 0 ? (Math.min(Math.max(s, 0), total) - cum[i]) / len : 0
    return { p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, dir: unit(sub(b, a)) }
  }
  const dashes: Dash[] = []
  const dots: Dot[] = []
  let pos = -(((spec.offset % period) + period) % period)
  for (let k = 0; pos < total - 1e-9 && k < 4 * MAX_DASHES; k++) {
    const len = base[k % base.length]
    if (k % 2 === 0) {
      const a = Math.max(pos, 0)
      const b = Math.min(pos + len, total)
      if (len === 0) {
        if (pos >= 0) dots.push({ ...pointAt(pos), t: pos / total })
      } else if (b > a + 1e-9) {
        const first = segAt(a)
        const last = segAt(Math.max(a, b - 1e-9))
        const dp = [pointAt(a).p]
        const dc = [false]
        for (let i = first + 1; i <= last; i++) {
          if (cum[i] > a + 1e-9 && cum[i] < b - 1e-9) {
            dp.push(pts[i % n])
            dc.push(corner[i % n])
          }
        }
        dp.push(pointAt(b).p)
        dc.push(false)
        dashes.push({ flat: { pts: dp, corner: dc }, span: [a / total, b / total] })
      }
    }
    pos += len
  }
  return { dashes, dots }
}

/** The ring of a dot: a disc (round cap) or a square (square cap) as wide as the stroke is there; none for a butt cap. */
const dotRing = (dot: Dot, profile: ReadonlyArray<WidthPoint>, width: number, o: Required<OutlineOptions>): Pt[] | null => {
  if (o.cap === 'butt') return null
  const [l, r] = profileAround(profile, dot.t)[1]
  const half = width / 2
  const [wl, wr] = [half * Math.max(l, 0), half * Math.max(r, 0)]
  if (wl + wr <= 1e-9) return null
  const u = left(dot.dir)
  const ring: Pt[] = []
  if (o.cap === 'square') {
    const h = (wl + wr) / 2
    ring.push(add(add(dot.p, mul(u, wl)), mul(dot.dir, h)), add(sub(dot.p, mul(u, wr)), mul(dot.dir, h)), sub(sub(dot.p, mul(u, wr)), mul(dot.dir, h)), sub(add(dot.p, mul(u, wl)), mul(dot.dir, h)))
    return ring
  }
  ring.push(add(dot.p, mul(u, wl)))
  capPoints(ring, dot.p, u, dot.dir, wl, wr, 'round')
  ring.push(sub(dot.p, mul(u, wr)))
  capPoints(ring, dot.p, mul(u, -1), mul(dot.dir, -1), wr, wl, 'round')
  return ring
}

/**
 * The outline polygons of one subpath: the whole stroke, or each dash of it.
 */
const outlineSubpath = (sp: SubPath, width: number, profile: ReadonlyArray<WidthPoint>, o: Required<OutlineOptions>): Pt[][] => {
  const flat = flatten(sp, o.tol)
  const cut = o.dashes && flat.pts.length > 1 ? dashSubpath(flat, sp.closed, o.dashes) : null
  if (!cut) return outlinePiece(flat, sp.closed, width, profile, o)
  const rings = cut.dashes.flatMap((d) => outlinePiece(d.flat, false, width, profile, o, d.span))
  for (const dot of cut.dots) {
    const ring = dotRing(dot, profile, width, o)
    if (ring) rings.push(ring)
  }
  return rings
}

const f = (n: number): string => String(Math.round(n * 1000) / 1000)

/** Fit error of the curves written for a ring: well under a device pixel at 800% zoom. */
const FIT_TOL = 0.05
/** A turn sharper than this (cosine of the angle between the two edges) is a corner of the outline, where a fitted run ends. */
const CORNER_COS = Math.cos(Math.PI / 6)

/**
 * A ring as path data: split at its corners (caps, mitres, the ends of dashes), each smooth run between two of them fitted with
 * cubics (`fitCubics`). Lines stay lines. A ring with no corner at all is one smooth loop, cut at its first point. A ring too short to be worth fitting is the polygon.
 */
const ringPath = (ring: Pt[], curves: boolean): string => {
  const poly = (): string => `M${ring.map((p) => `${f(p.x)},${f(p.y)}`).join(' L')} Z`
  const n = ring.length
  if (!curves || n < 8) return poly()
  const edge = (i: number): Pt => unit(sub(ring[(i + 1) % n], ring[i]))
  const corners: number[] = []
  for (let i = 0; i < n; i++) {
    if (dot(edge((i + n - 1) % n), edge(i)) < CORNER_COS) corners.push(i)
  }
  // a ring with no corner is smooth all round: it is cut anywhere, and the cut is not a corner (the tangent runs through it)
  const smooth = !corners.length
  if (smooth) corners.push(0)
  const through = (i: number): Pt => unit(sub(ring[(i + 1) % n], ring[(i + n - 1) % n]))
  let d = `M${f(ring[corners[0]].x)},${f(ring[corners[0]].y)}`
  for (let k = 0; k < corners.length; k++) {
    const from = corners[k]
    const to = corners[(k + 1) % corners.length]
    const run: Pt[] = []
    for (let i = from; ; i = (i + 1) % n) {
      run.push(ring[i])
      if (i === to && run.length > 1) break
      if (run.length > n + 1) break
    }
    if (run.length < 4) {
      for (const p of run.slice(1)) d += ` L${f(p.x)},${f(p.y)}`
      continue
    }
    const cubics = fitCubics(run, smooth ? through(from) : edge(from), smooth ? through(to) : edge((to + n - 1) % n), FIT_TOL)
    if (!cubics.length) {
      for (const p of run.slice(1)) d += ` L${f(p.x)},${f(p.y)}`
      continue
    }
    for (const c of cubics) {
      d += isStraight(c, FIT_TOL) ? ` L${f(c.p3.x)},${f(c.p3.y)}` : ` C${f(c.p1.x)},${f(c.p1.y)} ${f(c.p2.x)},${f(c.p2.y)} ${f(c.p3.x)},${f(c.p3.y)}`
    }
  }
  return `${d} Z`
}

/**
 * The outline of a path stroked with `width` scaled by `profile`, as absolute `M/L/Z` path data to fill
 * with the non-zero rule.
 * @param d the centerline
 * @param width the stroke's full width
 * @returns null when there is nothing to stroke (no path, no width)
 */
export const widthOutline = (d: string, width: number, profile: ReadonlyArray<WidthPoint>, options: OutlineOptions = {}): string | null => {
  if (!(width > 0) || !profile?.length) return null
  const o: Required<OutlineOptions> = { cap: 'butt', join: 'miter', miterLimit: 4, tol: 0.1, dashes: null, curves: false, ...options }
  const rings = parseAnchors(d || '', CLOSE_TOL).flatMap((sp) => (sp.anchors.length > 1 ? outlineSubpath(sp, width, profile, o) : []))
  const out = rings.filter((r) => r.length > 2).map((r) => ringPath(r, o.curves))
  return out.length ? out.join(' ') : null
}

/**
 * The area of the polygons in outline path data (shoelace, summed with sign): for tests and sanity checks.
 */
export const outlineArea = (d: string): number => {
  let area = 0
  for (const ring of d.split('Z')) {
    const pts = [...ring.matchAll(/(-?[\d.]+(?:e-?\d+)?),(-?[\d.]+(?:e-?\d+)?)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }))
    let a = 0
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]
      const q = pts[(i + 1) % pts.length]
      a += p.x * q.y - q.x * p.y
    }
    area += a / 2
  }
  return area
}

/** A path's centerline prepared for locating points along it by fraction of its length (the profile's `t`). */
export interface Centerline {
  /** flattened points (a closed path does not repeat its start) */
  pts: Pt[]
  closed: boolean
  /** arc length at each point, plus the total (closing segment included for a closed path) */
  cum: number[]
  total: number
}

/**
 * @param d path data of a single subpath
 * @param tol flatness tolerance
 * @returns null when there is no line to follow
 */
export const centerline = (d: string, tol = 0.2): Centerline | null => {
  const sp = parseAnchors(d || '', CLOSE_TOL)[0]
  if (!sp || sp.anchors.length < 2) return null
  const { pts } = flatten(sp, tol)
  if (pts.length < 2) return null
  const cum = [0]
  const n = pts.length
  for (let i = 0; i < (sp.closed ? n : n - 1); i++) cum.push(cum[i] + dist(pts[i], pts[(i + 1) % n]))
  return cum[cum.length - 1] > 1e-12 ? { pts, closed: sp.closed, cum, total: cum[cum.length - 1] } : null
}

/**
 * The point at fraction `t` of the centerline, with its left normal (the side a profile's `left` factor is on).
 */
export const pointAt = (c: Centerline, t: number): { p: Pt, n: Pt } => {
  const d = Math.min(Math.max(t, 0), 1) * c.total
  const n = c.pts.length
  const segs = c.cum.length - 1
  let i = 0
  while (i < segs - 1 && c.cum[i + 1] < d) i++
  const a = c.pts[i]
  const b = c.pts[(i + 1) % n]
  const len = c.cum[i + 1] - c.cum[i]
  const u = len > 0 ? (d - c.cum[i]) / len : 0
  return { p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, n: left(unit(sub(b, a))) }
}

/**
 * The closest point of the centerline to `q`.
 */
export const locate = (c: Centerline, q: Pt): { t: number, p: Pt, n: Pt, dist: number } => {
  const n = c.pts.length
  let best: { t: number, p: Pt, n: Pt, dist: number } | null = null
  for (let i = 0; i < c.cum.length - 1; i++) {
    const a = c.pts[i]
    const b = c.pts[(i + 1) % n]
    const ab = sub(b, a)
    const len2 = dot(ab, ab)
    const u = len2 > 0 ? Math.min(1, Math.max(0, dot(sub(q, a), ab) / len2)) : 0
    const p = { x: a.x + ab.x * u, y: a.y + ab.y * u }
    const dd = dist(p, q)
    if (!best || dd < best.dist) best = { t: (c.cum[i] + (c.cum[i + 1] - c.cum[i]) * u) / c.total, p, n: left(unit(ab)), dist: dd }
  }
  return best as { t: number, p: Pt, n: Pt, dist: number }
}
