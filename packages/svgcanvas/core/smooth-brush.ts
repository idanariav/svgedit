/**
 * The smoothing brush: dragging over part of a path refits only that part with as few cubics as stay within a
 * tolerance. The geometry is `markAnchorsNear` / `smoothRegion` in {@link module:path-fit}; this is the part of the
 * gesture the Smooth tool and the Pencil's Alt-drag share (the brush's reach and tolerance are in screen pixels, so it feels
 * the same at any zoom; the path is re-smoothed from its state at the press, so a long drag never compounds).
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/engine/src/cmd/draw2.rs`
 * (`smooth_region`), MIT OR Apache-2.0.
 *
 * @module smooth-brush
 * @license MIT
 */

import { parseAnchors, anchorsToD, sameAnchorGeometry, CLOSE_TOL } from './anchor-path.ts'
import type { SubPath } from './anchor-path.ts'
import { markAnchorsNear, smoothRegion, BRUSH_CORNER_ANGLE } from './path-fit.ts'
import { LIVE_ATTRS } from './path-join.ts'
import { screenMatrix } from './frames.ts'

/** Can the brush rewrite this element's geometry? A plain path: nothing live behind its `d`. */
export const isSmoothable = (el: Element | null | undefined): el is Element =>
  Boolean(el) && (el as Element).tagName === 'path' && !LIVE_ATTRS.some((a) => (el as Element).hasAttribute(a))

interface Target {
  el: Element
  /** `d` as it was at the press */
  d: string
  subpaths: SubPath[]
  marks: boolean[][]
  inverse: DOMMatrix
  scale: number
  touched: boolean
}

export interface SmoothBrush {
  /** Take the paths a drag will smooth (their state now is the one each step refits from). Those it cannot use are skipped. */
  begin(elements: Element[]): void
  /** Brush the step `from` → `to` (client coordinates) over every path; returns whether any path changed. */
  step(from: { x: number, y: number }, to: { x: number, y: number }): boolean
  /** The paths the drag has changed so far. */
  touched(): Element[]
  /** Forget the paths. */
  end(): void
}

/**
 * @param radius brush radius, screen px (read at each step so an options bar can change it)
 * @param tolerance how far the smoothed part may stray, screen px
 * @param smoothness 0 to 100: how far the part is blurred along its length before the refit (default 50); a turn sharper
 *   than 57.5° stays a corner
 */
export const createSmoothBrush = (radius: () => number, tolerance: () => number, smoothness: () => number = () => 50): SmoothBrush => {
  let targets: Target[] = []

  const prepare = (el: Element): Target | null => {
    const ctm = screenMatrix(el)
    const det = ctm ? ctm.a * ctm.d - ctm.b * ctm.c : 0
    if (!ctm || !Number.isFinite(det) || det === 0) return null
    const d = el.getAttribute('d') || ''
    const subpaths = parseAnchors(d, CLOSE_TOL)
    if (!subpaths.length) return null
    return { el, d, subpaths, marks: subpaths.map((sp) => sp.anchors.map(() => false)), inverse: ctm.inverse(), scale: Math.sqrt(Math.abs(det)), touched: false }
  }

  return {
    begin (elements) {
      targets = elements.flatMap((el) => prepare(el) ?? [])
    },
    step (from, to) {
      let changed = false
      for (const t of targets) {
        const a = new DOMPoint(from.x, from.y).matrixTransform(t.inverse)
        const b = new DOMPoint(to.x, to.y).matrixTransform(t.inverse)
        if (!markAnchorsNear(t.subpaths, t.marks, a, b, radius() / t.scale)) continue
        const smoothed = smoothRegion(t.subpaths, t.marks, tolerance() / t.scale, { smoothness: smoothness(), radius: radius() / t.scale, cornerAngleDeg: BRUSH_CORNER_ANGLE })
        // A part with nothing to smooth (a straight line) is left as written: no rewrite, no undo step.
        const touched = !sameAnchorGeometry(smoothed, t.subpaths, 1e-6)
        if (!touched && !t.touched) continue
        t.touched = touched
        t.el.setAttribute('d', touched ? anchorsToD(smoothed) : t.d)
        changed = true
      }
      return changed
    },
    touched: () => targets.filter((t) => t.touched).map((t) => t.el),
    end () {
      targets = []
    }
  }
}
