/**
 * Freehand stroke helpers, DOM-free: what the Pencil, the Brush and the Blob Brush share between the pointer and the
 * path. The stabiliser and the sampler turn the pointer's samples into the stroke's points; `constrainStep`
 * is the straight-line modifier; `redrawSection` is "edit the selected path by drawing over part of it".
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/draw2/gesture.rs`
 * (the Pencil's `redraw`, `extend` and `connect_to`), MIT OR Apache-2.0.
 *
 * @module freehand-stroke
 * @license MIT
 */

import { segmentCount, segCubic, cubicLength } from './anchor-path.ts'
import type { Pt, SubPath, Anchor } from './anchor-path.ts'
import { insertAnchor, joinEnds, joinSubpaths, reversedSubpath } from './path-edit.ts'
import { nearestOnPath } from './path-cut.ts'
import type { CutSpot } from './path-cut.ts'

/** A point of a stroke, with what the pen knew there. */
export interface StrokePoint extends Pt {
  /** 0-1; undefined for a mouse or a finger */
  pressure?: number
  tiltX?: number
  tiltY?: number
}

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * The pencil's low-pass filter: each point trails the pointer by `k` (0 = raw, up to 0.95 = heavy lag). Applied per
 * sample, so a pen that delivers several coalesced samples per frame lags no more than a mouse's one: the lag is
 * `k ** samples`, i.e. it is the same in *distance* because the samples are closer together.
 */
export const createStabiliser = (k: number): { push: (p: StrokePoint) => StrokePoint, last: () => StrokePoint | null } => {
  const keep = Math.max(0, Math.min(0.95, Number.isFinite(k) ? k : 0))
  let prev: StrokePoint | null = null
  return {
    push (p) {
      prev = prev
        ? { ...p, x: prev.x * keep + p.x * (1 - keep), y: prev.y * keep + p.y * (1 - keep) }
        : { ...p }
      return prev
    },
    last: () => prev
  }
}

/**
 * Collects a stroke's points: a point closer than `spacing` to the previous kept one is dropped (it is jitter, and a
 * fit's cost grows with the points), except the very last, which `end()` always keeps so the stroke ends where the hand did.
 */
export const createStrokeSampler = (spacing: number) => {
  const pts: StrokePoint[] = []
  let pending: StrokePoint | null = null
  return {
    add (p: StrokePoint): boolean {
      const last = pts[pts.length - 1]
      if (last && dist(last, p) < spacing) {
        pending = p
        return false
      }
      pts.push(p)
      pending = null
      return true
    },
    /** Add the dropped newest point back so the stroke ends on it. */
    end (): StrokePoint[] {
      if (pending && pts.length) pts.push(pending)
      pending = null
      return pts
    },
    points: (): StrokePoint[] => pts
  }
}

/** `to` moved onto the nearest ray from `from` at a multiple of `stepDeg` (0° is along +x), at the same distance. */
export const constrainStep = (from: Pt, to: Pt, stepDeg: number): Pt => {
  const len = dist(from, to)
  if (len < 1e-9 || !(stepDeg > 0)) return { x: to.x, y: to.y }
  const step = (stepDeg * Math.PI) / 180
  const a = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step
  return { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }
}

/** Arc length from the path's first anchor to each anchor (a closed path's last entry is the full loop). */
const cumulative = (sp: SubPath): number[] => {
  const cum = [0]
  for (let i = 0; i < segmentCount(sp); i++) cum.push(cum[i] + cubicLength(segCubic(sp, i)))
  return cum
}

const copyAnchor = (a: Anchor): Anchor => ({ p: { ...a.p }, hIn: { ...a.hIn }, hOut: { ...a.hOut } })
const copySub = (sp: SubPath): SubPath => ({ closed: sp.closed, anchors: sp.anchors.map(copyAnchor) })

/** Distinct from a node: a spot this close to a segment's end already is that anchor. */
const NODE_EPS = 1e-3

/** Put an anchor at `spot` (none when it is a node already); returns its index. */
const anchorAt = (sp: SubPath, spot: CutSpot): number => {
  const n = sp.anchors.length
  if (spot.t <= NODE_EPS) return spot.seg % n
  if (spot.t >= 1 - NODE_EPS) return (spot.seg + 1) % n
  return insertAnchor(sp, spot.seg, spot.t)
}

/** How near the two ends of a redraw stroke must land on the path to be joined to it (the same point, to a sliver). */
const SEAM = 1e-6

/**
 * Redraw part of a path: `stroke` starts on the path at `a` and ends on it at `b`, and the stretch between them is
 * replaced by the stroke. An open path keeps its ends (the stretch between the two spots goes); a closed path loses the
 * shorter of its two arcs. The stroke's ends are placed exactly on the path so the seams are anchors, not gaps.
 * @param sp the path's subpath
 * @param stroke the fitted stroke, from `a` to `b`
 * @returns the new subpath, or null when `a` and `b` are the same spot (nothing to redraw)
 */
export const redrawSection = (sp: SubPath, stroke: SubPath, a: CutSpot, b: CutSpot): SubPath | null => {
  if (stroke.anchors.length < 2 || sp.anchors.length < 2) return null
  const work = copySub(sp)
  // Insert the later spot first, then find the earlier one again on the changed path (its segment may have been split).
  const aFirst = a.seg < b.seg || (a.seg === b.seg && a.t <= b.t)
  const [early, late] = aFirst ? [a, b] : [b, a]
  const lateAnchor = work.anchors[anchorAt(work, late)]
  const found = nearestOnPath([work], early.point, 1e-3)
  if (!found) return null
  const earlyAnchor = work.anchors[anchorAt(work, found)]
  // Positions shift as anchors go in, so each spot is followed by its anchor: a spot all but at a node became that node,
  // which can be further from the spot than a position match would allow.
  const ia = work.anchors.indexOf(aFirst ? earlyAnchor : lateAnchor)
  const ib = work.anchors.indexOf(aFirst ? lateAnchor : earlyAnchor)
  if (ia === ib) return null
  const pinned = copySub(stroke)
  pinned.anchors[0] = { ...pinned.anchors[0], p: { ...work.anchors[ia].p } }
  pinned.anchors[pinned.anchors.length - 1] = { ...pinned.anchors[pinned.anchors.length - 1], p: { ...work.anchors[ib].p } }
  const n = work.anchors.length

  if (!work.closed) {
    // head ... from, [stroke], to ... tail, with the stroke turned to run the way the path does
    const forward = ia < ib
    const [from, to] = forward ? [ia, ib] : [ib, ia]
    const run = forward ? pinned : reversedSubpath(pinned)
    const head: SubPath = { closed: false, anchors: work.anchors.slice(0, from + 1).map(copyAnchor) }
    const tail: SubPath = { closed: false, anchors: work.anchors.slice(to).map(copyAnchor) }
    const left = joinEnds(head, true, run, false, SEAM)
    return joinEnds(left, true, tail, false, SEAM)
  }

  // Closed: drop the shorter arc between the two spots.
  const cum = cumulative(work)
  const total = cum[n]
  const forwardLen = (from: number, to: number): number => (to >= from ? cum[to] - cum[from] : total - cum[from] + cum[to])
  const [p, q] = forwardLen(ia, ib) <= total / 2 ? [ia, ib] : [ib, ia]
  // the kept arc runs from q round to p
  const kept: Anchor[] = []
  for (let i = q; ; i = (i + 1) % n) {
    kept.push(copyAnchor(work.anchors[i]))
    if (i === p) break
  }
  const run = p === ia ? pinned : reversedSubpath(pinned) // from p to q
  const arc: SubPath = { closed: false, anchors: kept }
  const joined = joinEnds(arc, true, run, false, SEAM)
  return joinSubpaths([joined], 1e-3)[0] ?? null
}

/**
 * The stroke's pen pressure as a width profile (`se:width-profile` points `[t, left, right]`, t = fraction of the
 * stroke's length): a mouse or finger reports none, and a pen pressed the same all along gives a flat line, so both
 * return null and the stroke keeps its plain width. 0.5 pressure is the stroke's own width.
 * @param points the stroke's points with the pen's pressure
 * @param maxPoints the most profile points (the profile is thinned to a smooth sampling)
 */
export const pressureProfile = (points: StrokePoint[], maxPoints = 24): Array<[number, number, number]> | null => {
  const pressed = points.filter((p) => typeof p.pressure === 'number')
  if (pressed.length < 2 || pressed.length < points.length * 0.8) return null
  const ps = pressed.map((p) => p.pressure as number)
  if (Math.max(...ps) - Math.min(...ps) < 0.1) return null
  const cum = [0]
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + dist(points[i - 1], points[i]))
  const total = cum[cum.length - 1]
  if (!(total > 0)) return null
  const factor = (pressure: number): number => Math.round((0.4 + 1.2 * Math.max(0, Math.min(1, pressure))) * 1e3) / 1e3
  const out: Array<[number, number, number]> = []
  const n = Math.min(maxPoints, points.length)
  let j = 0
  for (let k = 0; k < n; k++) {
    const target = (k / (n - 1)) * total
    while (j < cum.length - 2 && cum[j + 1] < target) j++
    const span = cum[j + 1] - cum[j]
    const u = span > 0 ? Math.max(0, Math.min(1, (target - cum[j]) / span)) : 0
    const a = points[j].pressure ?? 0.5
    const b = points[j + 1].pressure ?? a
    const f = factor(a + (b - a) * u)
    out.push([Math.round((target / total) * 1e5) / 1e5, f, f])
  }
  return out
}
