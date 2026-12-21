/**
 * Polylines written as fitted curves: a dense polyline (the flattened outline of a width profile, the art of a brush bent along a
 * path) as path data whose smooth runs are cubics. The polyline is split at its corners (a turn sharper than 30°), each run
 * between two corners is fitted with `fitCubics` to well under a device pixel at 800% zoom, and a run that is straight stays a
 * line. A ring with no corner is one smooth loop, cut at its first point; a polyline too short to be worth fitting is written
 * as it is.
 *
 * @module polyline-fit
 * @license MIT
 */

import { fitCubics, isStraight } from './bezier-fit.ts'
import type { Pt } from './anchor-path.ts'

/** Fit error of the curves written: well under a device pixel at 800% zoom. */
export const FIT_TOL = 0.05
/** A turn sharper than this (cosine of the angle between the two edges) is a corner, where a fitted run ends. */
const CORNER_COS = Math.cos(Math.PI / 6)
/** Fewer points than this are not worth fitting. */
const MIN_POINTS = 8

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const unit = (a: Pt): Pt => {
  const l = Math.hypot(a.x, a.y)
  return l < 1e-9 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l }
}

/** Path data of `pts` as lines only (closed: ends with `Z`). */
const lines = (pts: readonly Pt[], closed: boolean, fmt: (n: number) => string): string =>
  `M${pts.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' L')}${closed ? ' Z' : ''}`

/**
 * Path data of the polyline `pts` (closed: a ring) with its smooth runs as cubics.
 * @param fmt how a coordinate is written
 */
export const fitPolyline = (pts: readonly Pt[], closed: boolean, fmt: (n: number) => string): string => {
  const n = pts.length
  if (n < MIN_POINTS) return lines(pts, closed, fmt)
  const at = (i: number): Pt => pts[((i % n) + n) % n]
  const edge = (i: number): Pt => unit(sub(at(i + 1), at(i)))
  // the vertices where a run ends: the corners, and for an open polyline its two ends
  const cuts: number[] = []
  const sharp = (i: number): boolean => edge(i - 1).x * edge(i).x + edge(i - 1).y * edge(i).y < CORNER_COS
  if (closed) for (let i = 0; i < n; i++) { if (sharp(i)) cuts.push(i) } else {
    cuts.push(0)
    for (let i = 1; i < n - 1; i++) if (sharp(i)) cuts.push(i)
    cuts.push(n - 1)
  }
  // a ring with no corner is smooth all round: it is cut anywhere, and the cut is not a corner (the tangent runs through it)
  const smooth = closed && !cuts.length
  if (smooth) cuts.push(0)
  const through = (i: number): Pt => unit(sub(at(i + 1), at(i - 1)))
  const runs = closed ? cuts.length : cuts.length - 1
  let d = `M${fmt(at(cuts[0]).x)},${fmt(at(cuts[0]).y)}`
  const line = (p: Pt): string => ` L${fmt(p.x)},${fmt(p.y)}`
  for (let k = 0; k < runs; k++) {
    const from = cuts[k]
    const to = cuts[(k + 1) % cuts.length]
    const run: Pt[] = []
    for (let i = from; ; i = closed ? (i + 1) % n : i + 1) {
      run.push(pts[i])
      if (i === to && run.length > 1) break
      if (run.length > n + 1) break
    }
    const cubics = run.length < 4 ? [] : fitCubics(run, smooth ? through(from) : edge(from), smooth ? through(to) : edge(to - 1), FIT_TOL)
    if (!cubics.length) {
      for (const p of run.slice(1)) d += line(p)
      continue
    }
    for (const c of cubics) {
      d += isStraight(c, FIT_TOL) ? line(c.p3) : ` C${fmt(c.p1.x)},${fmt(c.p1.y)} ${fmt(c.p2.x)},${fmt(c.p2.y)} ${fmt(c.p3.x)},${fmt(c.p3.y)}`
    }
  }
  return closed ? `${d} Z` : d
}
