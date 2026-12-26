/**
 * Anchor-based path model — a small, DOM-free representation of a path as
 * subpaths of anchors with in/out Bézier handles, plus the geometry helpers
 * the live-effect pipeline needs (non-linear mapping, Catmull-Rom smoothing,
 * deterministic noise).
 *
 * An anchor is `{ p, hIn, hOut }` (absolute coordinates). A handle equal to its
 * anchor means "no handle" — a segment whose two facing handles are retracted
 * is a straight line. A subpath is `{ closed, anchors }`; a closed subpath has
 * an implicit segment from the last anchor back to the first. A closed subpath
 * of one anchor is a dot (`M Z`, drawn by round and square caps): no segment.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/effects/src/util.rs` (`seg_cubic`, `catmull_rom`, `normal_at`,
 * `noise`) and `crates/doc/src/live.rs` (`map_nonlinear`), MIT OR Apache-2.0.
 * The noise hash is a 32-bit integer hash rather than VectorCraft's splitmix64
 * (bit-exact parity is not a goal).
 *
 * @module anchor-path
 * @license MIT
 */

import SvgPath from 'svgpath'

export interface Pt { x: number, y: number }
export interface Anchor { p: Pt, hIn: Pt, hOut: Pt }
export interface SubPath { closed: boolean, anchors: Anchor[] }
export interface Cubic { p0: Pt, p1: Pt, p2: Pt, p3: Pt }

const EPS = 1e-9

/**
 * A closing anchor this near its start is the start (roadmap R10: the one close tolerance). Drawn paths often end a hair short
 * of where they began (`…L191.88,265.16 L191.87,265.16 z`), and path data written with two decimals moves a point by up to
 * 0.005. Two sides of one comparison must fold with the same tolerance, or the one that folds and the one that does not
 * differ by an anchor (184f99ae: a group's distortion then compounded on every move).
 */
export const CLOSE_TOL = 0.1
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6

const same = (a: Pt, b: Pt): boolean => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y)

/** Build an anchor with no handles. */
const makeAnchor = (x: number, y: number): Anchor => ({ p: { x, y }, hIn: { x, y }, hOut: { x, y } })

/**
 * A closed loop of one curve (a petal) has one end, and one anchor cannot hold a segment: cut the curve in the middle,
 * so both of its segments are real ones. A zero-length closing segment instead would be bent into a spur by the point
 * effects and left behind by a cut.
 * @param sp a closed subpath, changed in place when it is such a loop
 */
const splitLoop = (sp: SubPath, closeTol: number): void => {
  if (sp.anchors.length !== 2) return
  const [a, b] = sp.anchors
  if (Math.abs(a.p.x - b.p.x) > closeTol || Math.abs(a.p.y - b.p.y) > closeTol) return
  // the segment that is the loop is the one opposite the empty one (neither empty: two loops, both already whole)
  const empty = [0, 1].find((i) => isLineSegment(sp.anchors[i], sp.anchors[1 - i]))
  if (empty === undefined) return
  const loop = segCubic(sp, 1 - empty)
  const whole = { ...loop, p3: loop.p0 }
  const head = splitCubic(whole, 0, 0.5)
  const tail = splitCubic(whole, 0.5, 1)
  sp.anchors = [
    { p: head.p0, hIn: tail.p2, hOut: head.p1 },
    { p: head.p3, hIn: head.p2, hOut: tail.p1 }
  ]
}

/**
 * Parse path data into anchor subpaths. Relative commands, `H`/`V`, shorthand
 * curves, arcs and quadratics are normalised to absolute lines and cubics.
 * Subpaths that draw nothing (a lone `M`) are dropped; a dot (`M Z`) is kept (see `drawsInk`). A closing
 * segment that returns to the first anchor (explicit `L`/`C` before `Z`) is
 * folded into the closed subpath instead of producing a duplicate anchor. A loop of
 * one curve is never folded away (VectorCraft, `from_bezpath`): it comes back as two.
 * @param closeTol - How close the closing segment's end must be to
 *   the start to count as "returns to the first anchor" (default: exact).
 *   Path data re-serialised with rounding, or drawn by hand, needs `CLOSE_TOL`.
 */
export const parseAnchors = (d: string, closeTol = EPS): SubPath[] => {
  let segments: Array<[string, ...number[]]>
  try {
    // svgpath keeps the parsed segments on a field its typings omit
    segments = (new SvgPath(d || '').abs().unarc().unshort() as unknown as { segments: Array<[string, ...number[]]> }).segments
  } catch (_err) {
    return []
  }
  const out: SubPath[] = []
  // the cast keeps TS from narrowing `cur` to null: it is assigned inside the closures below
  let cur = null as SubPath | null
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  const begin = (x: number, y: number): void => {
    cur = { closed: false, anchors: [makeAnchor(x, y)] }
    out.push(cur)
  }
  const last = (): Anchor => (cur as SubPath).anchors[(cur as SubPath).anchors.length - 1]
  const lineTo = (x: number, y: number): void => {
    if (!cur) begin(cx, cy)
    ;(cur as SubPath).anchors.push(makeAnchor(x, y))
    cx = x
    cy = y
  }
  const cubicTo = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): void => {
    if (!cur) begin(cx, cy)
    last().hOut = { x: x1, y: y1 }
    const a = makeAnchor(x, y)
    a.hIn = { x: x2, y: y2 }
    ;(cur as SubPath).anchors.push(a)
    cx = x
    cy = y
  }
  for (const seg of segments) {
    const [cmd, ...a] = seg
    switch (cmd) {
      case 'M':
        cx = a[0]
        cy = a[1]
        sx = cx
        sy = cy
        begin(cx, cy)
        break
      case 'L':
        lineTo(a[0], a[1])
        break
      case 'H':
        lineTo(a[0], cy)
        break
      case 'V':
        lineTo(cx, a[0])
        break
      case 'C':
        cubicTo(a[0], a[1], a[2], a[3], a[4], a[5])
        break
      case 'Q': {
        // Elevate to a cubic: c1 = p0 + 2/3 (q − p0), c2 = p3 + 2/3 (q − p3).
        const k = 2 / 3
        cubicTo(
          cx + k * (a[0] - cx), cy + k * (a[1] - cy),
          a[2] + k * (a[0] - a[2]), a[3] + k * (a[1] - a[3]),
          a[2], a[3]
        )
        break
      }
      case 'Z':
        if (cur) {
          cur.closed = true
          // Fold the closing segment(s) that return to the first anchor. With a
          // tolerance, a curve that stops just short of the start followed by a
          // tiny closing `L` (what the saver writes) folds too; the incoming
          // handle comes from the curve.
          const first = cur.anchors[0]
          let handle: Pt | null = null
          while (cur.anchors.length > 1 &&
            Math.abs(first.p.x - last().p.x) <= closeTol && Math.abs(first.p.y - last().p.y) <= closeTol &&
            // two ends with handles on one point are a loop, not a duplicate: folding them would erase it
            (cur.anchors.length > 2 || !cur.anchors.some((a) => hasIn(a) || hasOut(a)))) {
            const a = cur.anchors.pop() as Anchor
            if (!handle && !same(a.hIn, a.p)) handle = a.hIn
          }
          if (handle) first.hIn = handle
          splitLoop(cur, closeTol)
        }
        cx = sx
        cy = sy
        cur = null
        break
      default:
        break
    }
  }
  return out.filter(drawsInk)
}

/**
 * Whether a subpath puts anything on screen: it has a segment, or it is a closed dot. What a writer of path data keeps
 * (VectorCraft's model keeps every one-point subpath; a lone `M` is only dropped here because nothing can show it).
 */
export const drawsInk = (sp: SubPath): boolean => sp.anchors.length >= 2 || (sp.closed && sp.anchors.length === 1)

/**
 * `d` with the same outline written as absolute `M`, `L`, `C` and `Z` only, one segment for one segment except an arc,
 * which takes a cubic per quarter turn. This is what the node editor works on (VectorCraft holds paths as lines and cubics
 * only, so its node tools never meet anything else). The arc and shorthand maths are `parseAnchors`' own, so a live
 * feature that compares geometry reads the result as unedited.
 * @returns null when `d` does not parse
 */
export const toLinesAndCubicsD = (d: string): string | null => {
  let segments: Array<[string, ...number[]]>
  try {
    const parsed = new SvgPath(d).abs().unarc().unshort() as unknown as { err: string, segments: Array<[string, ...number[]]> }
    if (parsed.err) return null
    segments = parsed.segments
  } catch (_err) {
    return null
  }
  let cur: Pt = { x: 0, y: 0 }
  let start = cur
  const pair = (x: number, y: number): string => `${round6(x)},${round6(y)}`
  return segments.map(([cmd, ...a]) => {
    if (cmd === 'Z') {
      cur = start
      return 'Z'
    }
    const end = cmd === 'H'
      ? { x: a[0], y: cur.y }
      : cmd === 'V' ? { x: cur.x, y: a[0] } : { x: a[a.length - 2], y: a[a.length - 1] }
    let out: string
    if (cmd === 'C') {
      out = `C${pair(a[0], a[1])} ${pair(a[2], a[3])} ${pair(end.x, end.y)}`
    } else if (cmd === 'Q') {
      // c1 = p0 + 2/3 (q - p0), c2 = p3 + 2/3 (q - p3)
      const k = 2 / 3
      out = `C${pair(cur.x + k * (a[0] - cur.x), cur.y + k * (a[1] - cur.y))} ` +
        `${pair(end.x + k * (a[0] - end.x), end.y + k * (a[1] - end.y))} ${pair(end.x, end.y)}`
    } else {
      out = `${cmd === 'M' ? 'M' : 'L'}${pair(end.x, end.y)}`
    }
    cur = end
    if (cmd === 'M') start = end
    return out
  }).join(' ')
}

/** Whether the segment between two anchors is a straight line. */
export const isLineSegment = (a: Anchor, b: Anchor): boolean => same(a.hOut, a.p) && same(b.hIn, b.p)

/** Whether an anchor has an incoming / outgoing handle. */
export const hasIn = (a: Anchor): boolean => !same(a.hIn, a.p)
export const hasOut = (a: Anchor): boolean => !same(a.hOut, a.p)

/**
 * Whether an anchor is smooth: both handles are out and in line through it, on opposite sides (dragging one turns the
 * other). This is the one definition of "smooth" the editor has: a node's kind is not stored, it is what its handles say.
 */
export const isSmooth = (a: Anchor): boolean => {
  if (!hasIn(a) || !hasOut(a)) return false
  const ix = a.hIn.x - a.p.x
  const iy = a.hIn.y - a.p.y
  const ox = a.hOut.x - a.p.x
  const oy = a.hOut.y - a.p.y
  const cross = ix * oy - iy * ox
  const dot = ix * ox + iy * oy
  return dot < 0 && Math.abs(cross) <= 1e-6 * Math.hypot(ix, iy) * Math.hypot(ox, oy)
}

/** Handle-less subpath through `pts`. */
export const polyline = (pts: Pt[], closed: boolean): SubPath => ({
  closed,
  anchors: pts.map((pt) => makeAnchor(pt.x, pt.y))
})

/** Number of segments in a subpath (a closed one has a closing segment). */
export const segmentCount = (sp: SubPath): number => (sp.anchors.length < 2 ? 0 : sp.closed ? sp.anchors.length : sp.anchors.length - 1)

/**
 * Segment `i` (anchor i → anchor i+1, wrapping when closed) as a cubic. A
 * straight segment gets handles at 1/3 and 2/3 so a non-linear map bends it.
 */
export const segCubic = (sp: SubPath, i: number): Cubic => {
  const n = sp.anchors.length
  const a = sp.anchors[i % n]
  const b = sp.anchors[(i + 1) % n]
  if (isLineSegment(a, b)) {
    return { p0: a.p, p1: lerp(a.p, b.p, 1 / 3), p2: lerp(a.p, b.p, 2 / 3), p3: b.p }
  }
  return { p0: a.p, p1: a.hOut, p2: b.hIn, p3: b.p }
}

/**
 * Serialise anchor subpaths to absolute `M/L/C/Z` path data. Closed subpaths
 * carry the explicit closing segment *and* `Z` (the node editor models the
 * closing lineto as the start anchor's grip).
 */
export const anchorsToD = (subpaths: SubPath[]): string => {
  const f = (pt: Pt): string => `${round6(pt.x)},${round6(pt.y)}`
  return subpaths.map((sp) => {
    const n = sp.anchors.length
    if (n === 0) return ''
    const parts = [`M${f(sp.anchors[0].p)}`]
    const segs = segmentCount(sp)
    for (let i = 0; i < segs; i++) {
      const a = sp.anchors[i]
      const b = sp.anchors[(i + 1) % n]
      parts.push(isLineSegment(a, b)
        ? `L${f(b.p)}`
        : `C${f(a.hOut)} ${f(b.hIn)} ${f(b.p)}`)
    }
    if (sp.closed) parts.push('Z')
    return parts.join(' ')
  }).filter(Boolean).join(' ')
}

/** Evaluate a cubic at `t`. */
export const evalCubic = (c: Cubic, t: number): Pt => {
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
 * The sub-curve of `c` between parameters `t0` and `t1` (de Casteljau).
 */
export const splitCubic = (c: Cubic, t0: number, t1: number): Cubic => {
  const right = (q: Cubic, t: number): Cubic => { // keep [t, 1]
    const a = lerp(q.p0, q.p1, t)
    const b = lerp(q.p1, q.p2, t)
    const cc = lerp(q.p2, q.p3, t)
    const ab = lerp(a, b, t)
    const bc = lerp(b, cc, t)
    const m = lerp(ab, bc, t)
    return { p0: m, p1: bc, p2: cc, p3: q.p3 }
  }
  const left = (q: Cubic, t: number): Cubic => { // keep [0, t]
    const a = lerp(q.p0, q.p1, t)
    const b = lerp(q.p1, q.p2, t)
    const cc = lerp(q.p2, q.p3, t)
    const ab = lerp(a, b, t)
    const bc = lerp(b, cc, t)
    const m = lerp(ab, bc, t)
    return { p0: q.p0, p1: a, p2: ab, p3: m }
  }
  const tail = t0 > 0 ? right(c, t0) : c
  if (t1 >= 1) return tail
  // Re-express t1 relative to the remaining [t0, 1] interval.
  return left(tail, (t1 - t0) / (1 - t0))
}

/** Unit normal at `t` (left of the travel direction in y-down coordinates). */
export const normalAt = (c: Cubic, t: number): Pt => {
  const eps = 1e-4
  const a = evalCubic(c, Math.max(0, t - eps))
  const b = evalCubic(c, Math.min(1, t + eps))
  let dx = b.x - a.x
  let dy = b.y - a.y
  if (Math.hypot(dx, dy) < 1e-12) {
    dx = c.p3.x - c.p0.x
    dy = c.p3.y - c.p0.y
  }
  const len = Math.hypot(dx, dy)
  return len < 1e-12 ? { x: 0, y: 0 } : { x: dy / len, y: -dx / len }
}

/** Approximate arc length of a cubic (20-sample polyline). */
export const cubicLength = (c: Cubic): number => {
  let len = 0
  let prev = c.p0
  for (let k = 1; k <= 20; k++) {
    const q = evalCubic(c, k / 20)
    len += dist(prev, q)
    prev = q
  }
  return len
}

/**
 * Flatten subpaths to polylines. Closed subpaths come back with the start
 * point repeated at the end.
 */
export const flattenSubpaths = (subpaths: SubPath[]): Array<{ closed: boolean, pts: Pt[] }> => subpaths.map((sp) => {
  const pts = [sp.anchors[0].p]
  const n = sp.anchors.length
  for (let i = 0; i < segmentCount(sp); i++) {
    if (isLineSegment(sp.anchors[i], sp.anchors[(i + 1) % n])) {
      pts.push(sp.anchors[(i + 1) % n].p)
      continue
    }
    const c = segCubic(sp, i)
    const steps = Math.min(100, Math.max(2, Math.ceil(polyLen(c) / 3)))
    for (let k = 1; k <= steps; k++) pts.push(evalCubic(c, k / steps))
  }
  return { closed: sp.closed, pts }
})

const polyLen = (c: Cubic): number => dist(c.p0, c.p1) + dist(c.p1, c.p2) + dist(c.p2, c.p3)

/**
 * Map every control point of `subpaths` through the non-linear function `f`.
 * Segments are first split into pieces no longer than about `maxPiece` (up to
 * 64 per segment) so the image curve is approximated to O(h²). Closedness and
 * subpath structure are preserved.
 */
export const mapNonlinear = (subpaths: SubPath[], maxPiece: number, f: (p: Pt) => Pt): SubPath[] => {
  const piece = Math.max(maxPiece, 1e-3)
  const result: SubPath[] = []
  for (const sp of subpaths) {
    const n = sp.anchors.length
    if (n === 0) continue
    const segs = segmentCount(sp)
    const res: Anchor[] = []
    let pendingIn: Pt | null = null
    for (let i = 0; i < n; i++) {
      const a = sp.anchors[i]
      const hIn = pendingIn ?? f(a.hIn)
      pendingIn = null
      res.push({ p: f(a.p), hIn, hOut: f(a.hOut) })
      if (i < segs) {
        const c = segCubic(sp, i)
        const k = Math.min(64, Math.max(1, Math.ceil(polyLen(c) / piece)))
        for (let j = 0; j < k; j++) {
          const sub = splitCubic(c, j / k, (j + 1) / k)
          res[res.length - 1].hOut = f(sub.p1)
          if (j + 1 < k) {
            const p3 = f(sub.p3)
            res.push({ p: p3, hIn: f(sub.p2), hOut: p3 })
          } else {
            pendingIn = f(sub.p2)
          }
        }
      }
    }
    if (pendingIn && sp.closed) res[0].hIn = pendingIn
    result.push({ closed: sp.closed, anchors: res })
  }
  return result
}

/**
 * Smooth closed/open subpath through `pts` using Catmull-Rom tangents.
 * @param tension - 1 gives standard Catmull-Rom.
 */
export const catmullRom = (pts: Pt[], closed: boolean, tension: number): SubPath => {
  const n = pts.length
  if (n < 3) {
    return { closed, anchors: pts.map((pt) => makeAnchor(pt.x, pt.y)) }
  }
  const anchors = pts.map((pt, i) => {
    const prev = i === 0 ? (closed ? pts[n - 1] : pts[0]) : pts[i - 1]
    const next = i === n - 1 ? (closed ? pts[0] : pts[n - 1]) : pts[i + 1]
    const tx = (next.x - prev.x) * (tension / 6)
    const ty = (next.y - prev.y) * (tension / 6)
    return {
      p: { x: pt.x, y: pt.y },
      hIn: { x: pt.x - tx, y: pt.y - ty },
      hOut: { x: pt.x + tx, y: pt.y + ty }
    }
  })
  return { closed, anchors }
}

/**
 * Deterministic hash noise in [-1, 1] for `(seed, a, b, c)`. 32-bit integer
 * hash (murmur3 finaliser over a mixed key).
 */
export const seededNoise = (seed: number, a: number, b = 0, c = 0): number => {
  let x = Math.imul(seed | 0, 0x9E3779B1) ^ Math.imul(a | 0, 0x85EBCA6B) ^
    Math.imul(b | 0, 0xC2B2AE35) ^ Math.imul(c | 0, 0x27D4EB2F)
  x = Math.imul(x ^ (x >>> 16), 0x85EBCA6B)
  x = Math.imul(x ^ (x >>> 13), 0xC2B2AE35)
  x ^= x >>> 16
  return (x >>> 0) / 4294967295 * 2 - 1
}

/**
 * Bounding box of the path geometry itself (anchors plus samples along every
 * segment — handles are not included, so a circle's box is its true extent).
 */
export const anchorBBox = (subpaths: SubPath[]): { x: number, y: number, width: number, height: number } => {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (pt: Pt): void => {
    if (pt.x < minX) minX = pt.x
    if (pt.x > maxX) maxX = pt.x
    if (pt.y < minY) minY = pt.y
    if (pt.y > maxY) maxY = pt.y
  }
  for (const sp of subpaths) {
    sp.anchors.forEach((a) => add(a.p))
    const segs = segmentCount(sp)
    for (let i = 0; i < segs; i++) {
      if (isLineSegment(sp.anchors[i], sp.anchors[(i + 1) % sp.anchors.length])) continue
      const c = segCubic(sp, i)
      for (let k = 1; k < 24; k++) add(evalCubic(c, k / 24))
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/** A subpath as a polyline: every segment sampled `per` times (a line is its two ends). */
const sampleSubPath = (sp: SubPath, per: number): Pt[] => {
  const pts: Pt[] = sp.anchors.length ? [sp.anchors[0].p] : []
  for (let i = 0; i < segmentCount(sp); i++) {
    const c = segCubic(sp, i)
    const line = isLineSegment(sp.anchors[i % sp.anchors.length], sp.anchors[(i + 1) % sp.anchors.length])
    for (let k = 1; k <= (line ? 1 : per); k++) pts.push(k === (line ? 1 : per) ? c.p3 : evalCubic(c, k / per))
  }
  return pts
}

/** The distance from `p` to the nearest edge of the polyline `poly` (closed: its last point joins its first). */
const distToPolyline = (p: Pt, poly: Pt[], closed: boolean): number => {
  let best = Infinity
  const last = closed ? poly.length : poly.length - 1
  for (let i = 0; i < last; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const l2 = dx * dx + dy * dy
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy))
  }
  return best
}

/**
 * Whether two anchor models draw the same outline, however they are built: the same number of subpaths, open or closed alike,
 * and every point of one within `tol` of the other's curve and the other way round. This is what tells a polygon outline saved
 * by an earlier version from the same outline written as fitted curves, which `sameAnchorGeometry` (anchor by anchor) cannot.
 */
export const sameInk = (a: SubPath[], b: SubPath[], tol = 0.15): boolean => {
  if (a.length !== b.length) return false
  return a.every((sp, i) => {
    const other = b[i]
    if (sp.closed !== other.closed) return false
    const pa = sampleSubPath(sp, 32)
    const pb = sampleSubPath(other, 32)
    return pa.every((p) => distToPolyline(p, pb, other.closed) <= tol) && pb.every((p) => distToPolyline(p, pa, sp.closed) <= tol)
  })
}

/**
 * Whether two anchor models describe the same geometry: same subpath/anchor
 * structure and every anchor and handle within `tol` of its counterpart. Used
 * to recognise a path that was only re-serialised (the saver rewrites `d` as
 * relative commands rounded to 2 decimals) as unchanged.
 */
export const sameAnchorGeometry = (a: SubPath[], b: SubPath[], tol = 0.1): boolean => {
  if (a.length !== b.length) return false
  const near = (p: Pt, q: Pt): boolean => Math.abs(p.x - q.x) <= tol && Math.abs(p.y - q.y) <= tol
  return a.every((sp, i) => {
    const other = b[i]
    return sp.closed === other.closed && sp.anchors.length === other.anchors.length &&
      sp.anchors.every((an, j) => {
        const bn = other.anchors[j]
        return near(an.p, bn.p) && near(an.hIn, bn.hIn) && near(an.hOut, bn.hOut)
      })
  })
}

/** Path data as absolute commands, `H` / `V` as `L`, without the line a closing `Z` would draw anyway. */
const absoluteCommands = (d: string, tol: number): Array<[string, ...number[]]> => {
  const parsed = new SvgPath(d || '').abs().unshort() as unknown as { segments: Array<[string, ...number[]]> }
  const out: Array<[string, ...number[]]> = []
  let start = [0, 0]
  let cur = [0, 0]
  for (const [cmd, ...n] of parsed.segments) {
    if (cmd === 'Z') {
      const last = out[out.length - 1]
      if (last?.[0] === 'L' && Math.abs(last[1] - start[0]) <= tol && Math.abs(last[2] - start[1]) <= tol) out.pop()
      out.push(['Z'])
      cur = start
      continue
    }
    const seg: [string, ...number[]] = cmd === 'H' ? ['L', n[0], cur[1]] : cmd === 'V' ? ['L', cur[0], n[0]] : [cmd, ...n]
    cur = [seg[seg.length - 2] as number, seg[seg.length - 1] as number]
    if (cmd === 'M') start = cur
    out.push(seg)
  }
  return out
}

/**
 * Whether two path data strings are the same commands with numbers within `tol`: a re-serialised path, its arcs
 * still arcs (`parseAnchors` turns an arc into as many cubics as its sweep asks for, which rounding can change).
 */
export const samePathCommands = (a: string, b: string, tol = 0.1): boolean => {
  const pa = absoluteCommands(a, tol)
  const pb = absoluteCommands(b, tol)
  return pa.length === pb.length && pa.every(([cmd, ...n], i) =>
    cmd === pb[i][0] && n.every((v, j) => Math.abs(v - (pb[i][j + 1] as number)) <= tol))
}
