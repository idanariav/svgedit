/**
 * Corner-keeping path simplification, on the anchor model (`anchor-path.js`).
 *
 *  - `simplifyWith(subpaths, { tolerance, cornerAngleDeg })` refits every subpath
 *    with least-squares Béziers (`bezier-fit.js`): anchors where the path turns by
 *    more than `cornerAngleDeg` stay corners, each run between corners is sampled
 *    densely and refit with its end tangents fixed, a fit that is nearly straight
 *    becomes a line, and a subpath is never replaced by one with more anchors.
 *    Unlike paper.js' `simplify()`, sharp turns are not rounded off and
 *    `tolerance` is a distance in user units (paper compares squared distances).
 *  - `fitFreehand(points, tolerance)` turns a pencil stroke into a subpath: drop
 *    jitter, build a spline through the samples that keeps sharp turns as
 *    corners, then `simplifyWith` it. A turn is measured over a short stretch of
 *    the stroke (a few tolerances long) rather than at one sample, so it still
 *    shows in the dense, already smoothed points an editor's stabiliser and curve
 *    capture hand over; with sparse samples that stretch is one step, which is
 *    VectorCraft's rule.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/pathops/src/edit.rs` (`simplify_with`) and `crates/engine/src/cmd/draw2.rs`
 * (`fit_freehand`), MIT OR Apache-2.0.
 *
 * @module path-fit
 * @license MIT
 */

import { segmentCount, segCubic, isLineSegment, cubicLength } from './anchor-path.ts'
import { fitCubics, isStraight, sampleCubic, startTangent, endTangent, unit } from './bezier-fit.ts'
import type { Anchor, Cubic, Pt, SubPath } from './anchor-path.ts'

interface Seg { c: Cubic, line: boolean }

const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)

const cornerAnchor = (p: Pt): Anchor => ({ p: { x: p.x, y: p.y }, hIn: { x: p.x, y: p.y }, hOut: { x: p.x, y: p.y } })

const subpathSegs = (sp: SubPath): Seg[] => {
  const segs: Seg[] = []
  for (let i = 0; i < segmentCount(sp); i++) {
    segs.push({ c: segCubic(sp, i), line: isLineSegment(sp.anchors[i], sp.anchors[(i + 1) % sp.anchors.length]) })
  }
  return segs
}

/**
 * Anchors joined by `segs` (a line leaves its anchors handle-less). A closed result
 * ends where it began, so the last anchor folds into the first.
 */
const segsToSubpath = (segs: Seg[], closed: boolean): SubPath | null => {
  if (!segs.length) return null
  const anchors = [cornerAnchor(segs[0].c.p0)]
  for (const { c, line } of segs) {
    const from = anchors[anchors.length - 1]
    if (!line) from.hOut = { x: c.p1.x, y: c.p1.y }
    const to = cornerAnchor(c.p3)
    if (!line) to.hIn = { x: c.p2.x, y: c.p2.y }
    anchors.push(to)
  }
  if (closed && anchors.length > 2 && dist(anchors[0].p, anchors[anchors.length - 1].p) < 1e-6) {
    const last = anchors.pop() as Anchor
    anchors[0].hIn = last.hIn
  }
  return { closed, anchors }
}

/** The angle (degrees) the path turns by where segment `a` meets segment `b`. */
const turnDeg = (a: Seg, b: Seg): number => Math.acos(Math.max(-1, Math.min(1, dot(endTangent(a.c), startTangent(b.c))))) * 180 / Math.PI

/**
 * The Gaussian-weighted mean of the samples within `reach` of sample `i` (`s` = the arc length of each), the spread a
 * third of the reach, so the window is as wide on one side as on the other.
 */
const windowMean = (pts: Pt[], s: number[], i: number, reach: number): Pt => {
  const spread = reach / 3
  const c = s[i]
  // a sample exactly `reach` away counts on both sides, whatever the rounding of the running length
  const limit = reach * (1 + 1e-9)
  let j = i
  while (j > 0 && c - s[j - 1] <= limit) j--
  let wsum = 0
  let x = 0
  let y = 0
  for (; j < pts.length && s[j] - c <= limit; j++) {
    // trapezoid weight: half the distance to each neighbour
    const span = s[Math.min(j + 1, pts.length - 1)] - s[Math.max(j - 1, 0)]
    const w = Math.exp(-((s[j] - c) ** 2) / (2 * spread * spread)) * span / 2
    wsum += w
    x += w * pts[j].x
    y += w * pts[j].y
  }
  return wsum > 0 ? { x: x / wsum, y: y / wsum } : pts[i]
}

/**
 * Smooth a sampled run of points along its length: each point becomes the average of the stroke around it, weighted by a
 * Gaussian of the arc length between them. The window is centred on the point, reaches `3 sigma` to each side and narrows
 * towards either end of the run, so the ends stay where they are and a run smooths the same from either direction
 * (VectorCraft, `craft-libs` `crates/pathops/src/edit.rs`, `smooth_points`).
 * @param sigma the Gaussian's spread, in user units (arc length); 0 returns the points as they are
 * @param loop the run is a whole closed loop, its last point its first: the window goes round, so no point is an end
 */
export const gaussianSmooth = (pts: Pt[], sigma: number, loop = false): Pt[] => {
  const n = pts.length
  if (n < 3 || !(sigma > 1e-9)) return pts
  const s = [0]
  for (let i = 1; i < n; i++) s.push(s[i - 1] + dist(pts[i - 1], pts[i]))
  const total = s[n - 1]
  if (!(total > 0)) return pts
  if (!loop) {
    return pts.map((p, i) => {
      const reach = Math.min(3 * sigma, s[i], total - s[i])
      return reach > 1e-9 ? windowMean(pts, s, i, reach) : p
    })
  }
  // a turn before, the loop, a turn after: the window, at most half a turn to a side, never runs off the end
  const ring = pts.slice(0, -1)
  const turns = [-total, 0, total]
  const around = turns.flatMap(() => ring)
  const along = turns.flatMap((turn) => ring.map((_, i) => s[i] + turn))
  const reach = Math.min(3 * sigma, total / 2)
  const out = ring.map((_, i) => windowMean(around, along, ring.length + i, reach))
  return [...out, out[0]]
}

const simplifySubpath = (sp: SubPath, tol: number, cornerAngleDeg: number, sigma = 0): SubPath => {
  let segs = subpathSegs(sp)
  const n = segs.length
  if (n === 0) return sp
  const cornerAt = (i: number): boolean =>
    (!sp.closed && i === 0) || turnDeg(segs[(i + n - 1) % n], segs[i % n]) > cornerAngleDeg
  let corners: number[] = []
  for (let i = 0; i < n; i++) if (cornerAt(i)) corners.push(i)
  // A closed loop with no corner has no ends: it is only cut at anchor 0 to be fitted.
  const loop = sp.closed && !corners.length
  if (sp.closed) {
    if (corners.length) {
      const k = corners[0]
      segs = [...segs.slice(k), ...segs.slice(0, k)]
      corners = corners.map((c) => c - k)
    } else {
      corners = [0]
    }
    corners.push(n)
  } else if (corners[corners.length - 1] !== n) {
    corners.push(n)
  }

  const result: Seg[] = []
  for (let w = 0; w + 1 < corners.length; w++) {
    const run = segs.slice(corners[w], corners[w + 1])
    if (!run.length) continue
    const pts: Pt[] = []
    run.forEach((s, k) => {
      const m = Math.min(256, Math.max(4, Math.ceil(cubicLength(s.c) / (tol * 0.5))))
      sampleCubic(s.c, m, pts, k === 0)
    })
    const smoothed = gaussianSmooth(pts, sigma, loop)
    let t0 = startTangent(run[0].c)
    let t1 = endTangent(run[run.length - 1].c)
    if (loop) {
      // One tangent for both ends, so no kink is left where the loop was cut: the blurred path's own direction there,
      // or, with no blur, the mean of the two segments' ends.
      const seam = sigma > 0
        ? unit({ x: smoothed[1].x - smoothed[smoothed.length - 2].x, y: smoothed[1].y - smoothed[smoothed.length - 2].y })
        : unit({ x: t0.x + t1.x, y: t0.y + t1.y })
      if (seam) t0 = t1 = seam
    }
    for (const c of fitCubics(smoothed, t0, t1, tol)) {
      result.push({ c, line: isStraight(c, tol * 0.02) })
    }
  }
  const fitted = segsToSubpath(result, sp.closed)
  // Simplifying never adds anchors.
  return fitted && fitted.anchors.length <= sp.anchors.length ? fitted : sp
}

/**
 * Least-squares Bézier refit of every subpath, keeping the corners.
 * @param opts `tolerance`: largest distance between the original
 *   and the simplified path, in user units; `cornerAngleDeg`: turns sharper than this stay corners (default 30)
 */
export const simplifyWith = (subpaths: SubPath[], opts: { tolerance: number, cornerAngleDeg?: number }): SubPath[] => {
  const tol = Math.max(opts.tolerance, 1e-6)
  const angle = opts.cornerAngleDeg ?? 30
  return subpaths.map((sp) => simplifySubpath(sp, tol, angle))
}

/** cos of the sharpest turn that is still smooth: a turn of more than about 84° is a corner, so a right angle stays crisp. */
const CORNER_COS = 0.1
/**
 * How far (in tolerances) each side of a sample the turn is measured. It has to be several times the length a
 * stabilised or captured corner is rounded over, or the chords on both sides lean towards each other and a
 * true 130° turn reads as 70°. The price: a smooth curve tighter than about half of `CORNER_REACH × tolerance`
 * in radius also reads as a corner, which at the pen's scale it is.
 */
export const CORNER_REACH = 6

/**
 * Which samples are corners: the sharpest sample of each stretch where the stroke
 * turns by more than about 84°, the turn measured between the chords to the
 * samples `reach` of stroke length before and after (at least the neighbours).
 * @param reach arc length each side of a sample the chords span
 */
export const markCorners = (pts: Pt[], reach: number, cornerCos: number = CORNER_COS): boolean[] => {
  const n = pts.length
  const s = [0]
  for (let i = 1; i < n; i++) s.push(s[i - 1] + dist(pts[i - 1], pts[i]))
  const cosAt: number[] = new Array(n).fill(1)
  let before = 0
  let after = 0
  for (let i = 1; i + 1 < n; i++) {
    while (before + 1 < i && s[i] - s[before + 1] >= reach) before++
    after = Math.max(after, i + 1)
    while (after + 1 < n && s[after] - s[i] < reach) after++
    // Chords that run into either end of the stroke are shorter than `reach`: still the neighbours at least.
    const a = { x: pts[i].x - pts[before].x, y: pts[i].y - pts[before].y }
    const b = { x: pts[after].x - pts[i].x, y: pts[after].y - pts[i].y }
    cosAt[i] = dot(a, b) / Math.max(Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y), 1e-12)
  }
  const corner: boolean[] = new Array(n).fill(false)
  for (let i = 1; i + 1 < n; i++) {
    if (cosAt[i] >= cornerCos) continue
    // Only the sharpest sample of a stretch counts, or a rounded corner would flag a run of them.
    let sharpest = true
    for (let j = i - 1; j >= 1 && s[i] - s[j] < reach; j--) if (cosAt[j] < cosAt[i]) sharpest = false
    for (let j = i + 1; j + 1 < n && s[j] - s[i] < reach; j++) if (cosAt[j] <= cosAt[i]) sharpest = false
    corner[i] = sharpest
  }
  return corner
}

/**
 * The point `target` of stroke length from the start of `pts` (`s` = cumulative lengths), interpolated.
 */
const pointAtArc = (pts: Pt[], s: number[], target: number): Pt => {
  if (target <= 0) return pts[0]
  if (target >= s[s.length - 1]) return pts[pts.length - 1]
  let i = 1
  while (s[i] < target) i++
  const t = (target - s[i - 1]) / Math.max(s[i] - s[i - 1], 1e-12)
  return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }
}

/**
 * Unit direction of travel along `run` between `from` and `to` stroke length of its start (or, reversed,
 * its end), clipped to the run, so a rounded corner's flat bit can be skipped.
 * @param atEnd measure from the end of the run, travelling towards its end
 */
const legDirection = (run: Pt[], from: number, to: number, atEnd: boolean): Pt => {
  const s = [0]
  for (let i = 1; i < run.length; i++) s.push(s[i - 1] + dist(run[i - 1], run[i]))
  const len = s[s.length - 1]
  // A short run has no leg to speak of: use all of it.
  const a = Math.min(from, len / 3)
  const b = Math.min(to, len)
  const p = atEnd ? pointAtArc(run, s, len - b) : pointAtArc(run, s, a)
  const q = atEnd ? pointAtArc(run, s, len - a) : pointAtArc(run, s, b)
  return unit({ x: q.x - p.x, y: q.y - p.y }) ?? unit({ x: run[run.length - 1].x - run[0].x, y: run[run.length - 1].y - run[0].y }) ?? { x: 1, y: 0 }
}

/**
 * Where the leg arriving at a corner and the leg leaving it would meet, if that is close to the corner sample
 * (a rounded corner's sample sits inside the true vertex).
 * @param arriveFrom a point on the arriving leg, before the corner
 * @param arriveDir unit direction of travel along it
 * @param leaveTo a point on the leaving leg, after the corner
 * @param leaveDir unit direction of travel along it
 * @param reach farthest the vertex may lie from the corner sample
 */
const vertexOf = (corner: Pt, arriveFrom: Pt, arriveDir: Pt, leaveTo: Pt, leaveDir: Pt, reach: number): Pt => {
  const det = arriveDir.x * leaveDir.y - arriveDir.y * leaveDir.x
  if (Math.abs(det) < 1e-6) return corner // parallel legs: no vertex to find
  const dx = leaveTo.x - arriveFrom.x
  const dy = leaveTo.y - arriveFrom.y
  const t = (dx * leaveDir.y - dy * leaveDir.x) / det // along the arriving leg
  const u = (dx * arriveDir.y - dy * arriveDir.x) / det // along the leaving leg
  // The vertex is ahead of where the arriving leg was measured and behind where the leaving one was.
  if (t < 0 || u > 0) return corner
  const vertex = { x: arriveFrom.x + arriveDir.x * t, y: arriveFrom.y + arriveDir.y * t }
  return dist(vertex, corner) <= reach ? vertex : corner
}

/** A stroke ends "on its start" when the last sample is within this many tolerances of the first. */
const CLOSE_REACH = 2
/** A loop has to enclose at least this much area, relative to its length squared (a circle is 0.08), or it is a stroke that went back over itself. */
const MIN_LOOP_AREA = 0.01

/**
 * Whether a stroke is a loop drawn back onto its start: ends within `CLOSE_REACH` tolerances of each other
 * and encloses a real area.
 */
const isLoop = (pts: Pt[], tolerance: number): boolean => {
  if (pts.length < 4 || dist(pts[0], pts[pts.length - 1]) > CLOSE_REACH * tolerance) return false
  let length = 0
  let area2 = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    if (i + 1 < pts.length) length += dist(a, b)
    area2 += a.x * b.y - b.x * a.y
  }
  return length > 0 && Math.abs(area2) / 2 >= MIN_LOOP_AREA * length * length
}

/**
 * Fit a freehand stroke: drop jitter closer than a third of the tolerance, find the corners (a turn of
 * more than about 84°, measured over a few tolerances of stroke), put each corner where the two legs
 * meet, and fit the runs between corners with as few cubics as stay within `tolerance`.
 *
 * VectorCraft builds a Catmull-Rom spline through the samples and then runs `simplifyWith` on it; that
 * suits the sparse samples of a pen, but takes the end tangent at a corner from the local neighbours,
 * which on points an editor has already smoothed is the rounded bit, not the leg. Fitting the runs
 * straight from the points with leg tangents keeps the corner crisp.
 *
 * With `closeLoops`, a stroke that ends on its start (see `isLoop`) comes back closed: its end is joined to its start, and the
 * seam is smooth unless the stroke turns by more than a corner there.
 * @param pts the stroke's points, in order
 * @param tolerance the pencil's fidelity, in user units
 * @param opts `closeLoops`: return a stroke that ends on its
 *   start as a closed subpath (default: always open); `startDirection`: a unit direction the stroke should leave
 *   its first point in, so it joins a path arriving that way without a kink (ignored when the stroke itself sets
 *   off at a corner's angle to it); `cornerAngleDeg`: the turn, in degrees, from which a sample is a corner
 *   (default about 84); `forceClosed`: the points are a loop whatever their shape (a traced outline, however thin),
 *   so it comes back closed
 */
export const fitFreehand = (pts: Pt[], tolerance: number, opts: { closeLoops?: boolean, startDirection?: Pt | null, cornerAngleDeg?: number, forceClosed?: boolean } = {}): SubPath => {
  const { closeLoops = false, startDirection = null, cornerAngleDeg, forceClosed = false } = opts
  const cornerCos = cornerAngleDeg === undefined ? CORNER_COS : Math.cos(cornerAngleDeg * Math.PI / 180)
  if (!pts.length) return { closed: false, anchors: [] }
  const min = Math.max(tolerance * 0.3, 0.05)
  const last = pts[pts.length - 1]
  const kept = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    if (dist(kept[kept.length - 1], pts[i]) >= min) kept.push(pts[i])
  }
  // The last sample always ends the stroke.
  if (kept.length > 1) kept[kept.length - 1] = last
  else if (pts.length > 1) kept.push(last)
  if (kept.length < 3) return { closed: false, anchors: kept.map(cornerAnchor) }

  const closed = (closeLoops && isLoop(kept, tolerance)) || (forceClosed && kept.length >= 4)
  if (closed) kept[kept.length - 1] = { x: kept[0].x, y: kept[0].y }

  const reach = tolerance * CORNER_REACH
  const flags = markCorners(kept, reach, cornerCos)
  const cuts = [0]
  flags.forEach((f, i) => { if (f) cuts.push(i) })
  cuts.push(kept.length - 1)

  const runs: Pt[][] = []
  for (let k = 0; k + 1 < cuts.length; k++) runs.push(kept.slice(cuts[k], cuts[k + 1] + 1))
  // Tangents of every run end, before any corner moves: along the legs, skipping the rounding at a corner.
  const outDir = runs.map((run, k) => legDirection(run, k === 0 ? 0 : reach / 3, reach, false))
  const inDir = runs.map((run, k) => legDirection(run, k === runs.length - 1 ? 0 : reach / 3, reach, true))
  // A stroke that sets off roughly the way a path arrives carries on in exactly that direction.
  if (startDirection && dot(outDir[0], startDirection) > cornerCos) outDir[0] = startDirection
  // The seam of a closed stroke is smooth (one shared tangent) unless the turn there is a corner.
  if (closed && dot(inDir[runs.length - 1], outDir[0]) > cornerCos) {
    const seam = unit({ x: inDir[runs.length - 1].x + outDir[0].x, y: inDir[runs.length - 1].y + outDir[0].y })
    if (seam) { inDir[runs.length - 1] = seam; outDir[0] = seam }
  }
  // A corner sits where the leg before it and the leg after it meet.
  for (let k = 0; k + 1 < runs.length; k++) {
    const arrive = runs[k]
    const leave = runs[k + 1]
    const corner = arrive[arrive.length - 1]
    const s = [0]
    for (let i = 1; i < arrive.length; i++) s.push(s[i - 1] + dist(arrive[i - 1], arrive[i]))
    const sl = [0]
    for (let i = 1; i < leave.length; i++) sl.push(sl[i - 1] + dist(leave[i - 1], leave[i]))
    const from = pointAtArc(arrive, s, s[s.length - 1] - Math.min(reach, s[s.length - 1]))
    const to = pointAtArc(leave, sl, Math.min(reach, sl[sl.length - 1]))
    const vertex = vertexOf(corner, from, inDir[k], to, outDir[k + 1], reach)
    arrive[arrive.length - 1] = vertex
    leave[0] = vertex
  }

  const segs: Seg[] = []
  runs.forEach((run, k) => {
    for (const c of fitCubics(run, outDir[k], inDir[k], tolerance)) segs.push({ c, line: isStraight(c, tolerance * 0.02) })
  })
  return segsToSubpath(segs, closed) ?? { closed: false, anchors: kept.map(cornerAnchor) }
}

/** Turns up to this are smoothed away by a plain refit (`smoothRegion` without options): only a path that doubles back keeps a corner. */
const SMOOTH_CORNER_ANGLE = 179
/** The Smooth brush keeps a corner where the path turns by more than this (VectorCraft's 57.5°). */
export const BRUSH_CORNER_ANGLE = 57.5
/** The Smooth brush's Smoothness at 100 spreads the Gaussian over this many brush radii (VectorCraft: sigma = radius/3 at 50). */
const SIGMA_PER_RADIUS = 1 / 3

/** How the Smooth brush smooths a region beyond the tolerance. */
export interface SmoothOptions {
  /** 0 to 100: how far the part is blurred along its length before it is refit (0: not at all) */
  smoothness?: number
  /** the brush radius in user units; the blur's spread is a share of it */
  radius?: number
  /** turns sharper than this stay corners (degrees; default: only a path that doubles back keeps one) */
  cornerAngleDeg?: number
}

/** Distance from `p` to the segment `a`–`b`. */
const distToSegment = (p: Pt, a: Pt, b: Pt): number => {
  const vx = b.x - a.x
  const vy = b.y - a.y
  const len2 = vx * vx + vy * vy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2))
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy))
}

/**
 * Mark the anchors within `radius` of the segment `from`–`to` (a step of the Smooth tool's drag).
 * Marks are only ever added, so a drag's reach grows monotonically.
 * @param marks per subpath, per anchor; updated in place
 * @returns whether an anchor was newly marked
 */
export const markAnchorsNear = (subpaths: SubPath[], marks: boolean[][], from: Pt, to: Pt, radius: number): boolean => {
  let added = false
  subpaths.forEach((sp, s) => {
    const n = sp.anchors.length
    const near = sp.anchors.map((a) => distToSegment(a.p, from, to) <= radius)
    sp.anchors.forEach((_, i) => {
      if (!marks[s][i] && near[i]) {
        marks[s][i] = true
        added = true
      }
    })
    // A long segment the brush crosses between its anchors: sample along it, and mark both ends when no end is in reach.
    for (let i = 0; i < segmentCount(sp); i++) {
      const j = (i + 1) % n
      if (near[i] || near[j] || (marks[s][i] && marks[s][j])) continue
      const c = segCubic(sp, i)
      const m = Math.min(64, Math.max(4, Math.ceil(cubicLength(c) / Math.max(radius * 0.5, 1e-6))))
      const samples: Pt[] = []
      sampleCubic(c, m, samples, true)
      if (samples.some((q) => distToSegment(q, from, to) <= radius)) {
        marks[s][i] = true
        marks[s][j] = true
        added = true
      }
    }
  })
  return added
}

/**
 * Smooth the part of a subpath whose anchors are marked: each run of marked anchors, together with the
 * unmarked anchor on either side of it, is refit with as few cubics as stay within `tolerance`. The unmarked
 * anchors keep their position and the direction of their outer handle. A closed subpath is opened at an
 * unmarked anchor first (so it comes out starting there); when every anchor of a closed subpath is marked the
 * whole of it is refit.
 */
const smoothSubpath = (sp: SubPath, marked: boolean[], tolerance: number, opts: SmoothOptions): SubPath => {
  const corner = opts.cornerAngleDeg ?? SMOOTH_CORNER_ANGLE
  const sigma = (opts.radius ?? 0) * SIGMA_PER_RADIUS * Math.max(0, Math.min(100, opts.smoothness ?? 0)) / 50
  if (!marked.some(Boolean)) return sp
  let anchors = sp.anchors
  let flags = marked
  if (sp.closed) {
    const k = marked.indexOf(false)
    if (k < 0) return simplifySubpath(sp, tolerance, corner, sigma)
    // Open the loop at the unmarked anchor `k`; the path ends on a copy of it.
    anchors = [...sp.anchors.slice(k), ...sp.anchors.slice(0, k)]
    anchors.push(anchors[0])
    flags = [...marked.slice(k), ...marked.slice(0, k), false]
  }
  const last = anchors.length - 1
  const out: Anchor[] = []
  let i = 0
  while (i <= last) {
    if (!flags[i]) {
      out.push(anchors[i])
      i++
      continue
    }
    let j = i
    while (j < last && flags[j + 1]) j++
    const a = Math.max(i - 1, 0)
    const b = Math.min(j + 1, last)
    const fitted = simplifySubpath({ closed: false, anchors: anchors.slice(a, b + 1) }, tolerance, corner, sigma).anchors
    // The section's end anchors keep their own outer handles; only the handles facing the run come from the fit.
    // (The anchor before the run may already be the end of the previous run's fit: keep its fitted `hIn`.)
    if (a === i) out.push({ ...anchors[a], hOut: fitted[0].hOut })
    else out[out.length - 1] = { ...out[out.length - 1], hOut: fitted[0].hOut }
    out.push(...fitted.slice(1, -1))
    out.push({ ...fitted[fitted.length - 1], hOut: anchors[b].hOut })
    i = b + 1
  }
  if (!sp.closed) return { closed: false, anchors: out }
  const end = out.pop() as Anchor
  out[0] = { ...out[0], hIn: end.hIn }
  return { closed: true, anchors: out }
}

/**
 * The Smooth tool's geometry: smooth every subpath where its anchors are marked, leaving the rest alone.
 * @param marks per subpath, per anchor
 * @param tolerance largest distance between the original and the smoothed part, in user units
 * @returns subpaths without a mark are returned as they are
 */
export const smoothRegion = (subpaths: SubPath[], marks: boolean[][], tolerance: number, opts: SmoothOptions = {}): SubPath[] => {
  const tol = Math.max(tolerance, 1e-6)
  return subpaths.map((sp, s) => smoothSubpath(sp, marks[s], tol, opts))
}
