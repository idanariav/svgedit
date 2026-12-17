/**
 * The curvature comb: teeth along a path that show how sharply it bends. At each sample the tooth stands on the outside of
 * the bend (away from the centre of curvature) and is as long as the curvature is large, so a straight run has no teeth, a
 * tight turn has long ones, and a bump in the curvature (the kink a smooth-looking curve can hide) shows as a bump in the
 * comb. Pure geometry on the anchor model: the caller maps the path into screen pixels first, so the lengths are pixels.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), the curvature comb of its View menu, MIT OR Apache-2.0.
 *
 * @module curvature-comb
 * @license MIT
 */

import { segmentCount, segCubic } from './anchor-path.ts'
import type { Cubic, Pt, SubPath } from './anchor-path.ts'

/** One tooth: where it stands on the path and where it ends. */
export interface Tooth { base: Pt, tip: Pt }

export interface CombOptions {
  /** samples per segment (default 24) */
  samples?: number
  /** tooth length per unit of curvature, in the caller's units (a radius of `gain` gives a tooth of 1) */
  gain?: number
  /** longest tooth (default: unlimited) */
  maxLength?: number
}

/** Signed curvature and the unit normal on the outside of the bend, at `t` on the cubic; null where the curve is stationary. */
export const curvatureAt = (c: Cubic, t: number): { base: Pt, k: number, normal: Pt } | null => {
  const u = 1 - t
  const d1x = 3 * (u * u * (c.p1.x - c.p0.x) + 2 * u * t * (c.p2.x - c.p1.x) + t * t * (c.p3.x - c.p2.x))
  const d1y = 3 * (u * u * (c.p1.y - c.p0.y) + 2 * u * t * (c.p2.y - c.p1.y) + t * t * (c.p3.y - c.p2.y))
  const d2x = 6 * (u * (c.p2.x - 2 * c.p1.x + c.p0.x) + t * (c.p3.x - 2 * c.p2.x + c.p1.x))
  const d2y = 6 * (u * (c.p2.y - 2 * c.p1.y + c.p0.y) + t * (c.p3.y - 2 * c.p2.y + c.p1.y))
  const speed = Math.hypot(d1x, d1y)
  if (speed < 1e-9) return null
  const k = (d1x * d2y - d1y * d2x) / (speed ** 3)
  const w0 = u * u * u
  const w1 = 3 * u * u * t
  const w2 = 3 * u * t * t
  const w3 = t * t * t
  const base = {
    x: w0 * c.p0.x + w1 * c.p1.x + w2 * c.p2.x + w3 * c.p3.x,
    y: w0 * c.p0.y + w1 * c.p1.y + w2 * c.p2.y + w3 * c.p3.y
  }
  // the left normal (-ty, tx) points to the centre of a left turn (k > 0): the tooth goes the other way
  const sign = k > 0 ? 1 : -1
  return { base, k, normal: { x: (d1y / speed) * sign, y: (-d1x / speed) * sign } }
}

/** The teeth of every segment of every subpath, in path order. */
export const curvatureComb = (subpaths: SubPath[], opts: CombOptions = {}): Tooth[][] => {
  const n = Math.max(2, Math.floor(opts.samples ?? 24))
  const gain = opts.gain ?? 1500
  const max = opts.maxLength ?? Infinity
  return subpaths.map((sp) => {
    const teeth: Tooth[] = []
    for (let i = 0; i < segmentCount(sp); i++) {
      const c = segCubic(sp, i)
      for (let s = 0; s <= n; s++) {
        if (i > 0 && s === 0) continue // the joint belongs to the segment before
        const at = curvatureAt(c, s / n)
        if (!at) continue
        const len = Math.min(max, Math.abs(at.k) * gain)
        teeth.push({ base: at.base, tip: { x: at.base.x + at.normal.x * len, y: at.base.y + at.normal.y * len } })
      }
    }
    return teeth
  })
}

/** The comb as path data: a line per tooth, and the polyline through the tips. */
export const combToD = (comb: Tooth[][]): { teeth: string, envelope: string } => {
  const f = (v: number): string => String(Math.round(v * 100) / 100)
  const teeth: string[] = []
  const envelope: string[] = []
  for (const run of comb) {
    run.forEach((t, i) => {
      teeth.push(`M${f(t.base.x)} ${f(t.base.y)}L${f(t.tip.x)} ${f(t.tip.y)}`)
      envelope.push(`${i === 0 ? 'M' : 'L'}${f(t.tip.x)} ${f(t.tip.y)}`)
    })
  }
  return { teeth: teeth.join(''), envelope: envelope.join('') }
}
