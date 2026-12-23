/**
 * The Curvature tool's drawing in progress, as plain data: a list of points (each smooth, a smooth stop or a corner), whether the loop is
 * closed and which point was touched last. No DOM and no canvas: `curvature-tool.ts` keeps one of these between presses and
 * renders it as overlays, and the path is only written into the drawing when it is finished. Every function returns a new
 * draft.
 *
 * The curve through the points is `curvatureSpline`: each stretch of three points follows the circle through them, so a
 * point only ever changes the two segments beside it.
 *
 * Interaction model (VectorCraft's Curvature tool, `crates/tools/src/draw2/curvature.rs`, MIT OR Apache-2.0): a click adds a
 * point, a corner with Alt (and, here, a smooth stop with Shift); clicking the first point closes; Backspace takes the last touched point out again.
 *
 * @module curvature-draft
 * @license MIT
 */

import { curvatureSpline } from './curvature-spline.ts'
import type { CurvaturePoint } from './curvature-spline.ts'
import type { Pt, SubPath } from './anchor-path.ts'

export interface CurvatureDraft {
  points: CurvaturePoint[]
  closed: boolean
  /** the point touched last (Backspace removes it); null when none is */
  current: number | null
}

/** An empty draft. */
export const emptyDraft = (): CurvatureDraft => ({ points: [], closed: false, current: null })

/** The draft with a point added (a corner if `corner`, a smooth stop if `stop`); it becomes the current one. A closed draft takes no more points. */
export const addPoint = (d: CurvatureDraft, p: Pt, corner: boolean, stop = false): CurvatureDraft => {
  if (d.closed) return d
  return { ...d, points: [...d.points, { p: { x: p.x, y: p.y }, corner, ...(stop && !corner && { stop }) }], current: d.points.length }
}

/** The draft with point `i` moved to `p` (it also becomes the current one). */
export const movePoint = (d: CurvatureDraft, i: number, p: Pt): CurvatureDraft => {
  if (!d.points[i]) return d
  return { ...d, points: d.points.map((q, j) => (j === i ? { ...q, p: { x: p.x, y: p.y } } : q)), current: i }
}

/** The draft with point `i` flipped between smooth and corner. */
export const togglePoint = (d: CurvatureDraft, i: number): CurvatureDraft => {
  if (!d.points[i]) return d
  return { ...d, points: d.points.map((q, j) => (j === i ? { ...q, corner: !q.corner } : q)), current: i }
}

/** The draft closed, when it has the three points a loop needs. */
export const closeDraft = (d: CurvatureDraft): CurvatureDraft => (d.points.length >= 3 && !d.closed ? { ...d, closed: true } : d)

/**
 * The draft without its current point (the last one when none was touched). A loop with fewer than three points left opens
 * again. The last point of a one-point draft stays: an empty draft is not a path to keep drawing.
 */
export const removeCurrent = (d: CurvatureDraft): CurvatureDraft => {
  if (d.points.length <= 1) return d
  const i = Math.min(d.current ?? d.points.length - 1, d.points.length - 1)
  const points = d.points.filter((_, j) => j !== i)
  return { points, closed: d.closed && points.length >= 3, current: null }
}

/** The index of the first point within `tol` of `p`, or -1. */
export const hitPoint = (d: CurvatureDraft, p: Pt, tol: number): number =>
  d.points.findIndex((q) => Math.hypot(q.p.x - p.x, q.p.y - p.y) <= tol)

/** The path through the draft's points. A draft of fewer than two points is not a path (`null`). */
export const draftSubPath = (d: CurvatureDraft): SubPath | null =>
  d.points.length < 2 ? null : curvatureSpline(d.points, d.closed)

/** The path through the draft's points and one more at `p`, the segment a click there would add (the rubber band). */
export const rubberBand = (d: CurvatureDraft, p: Pt): SubPath | null =>
  d.closed || !d.points.length ? null : curvatureSpline([...d.points, { p, corner: false }], false)
