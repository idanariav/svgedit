/**
 * Distance guides: how far a selection is from another object (or from the page's edges), as measure segments between their
 * boxes, shown while Alt is held over the object (or over empty page). Pure geometry; the editor words and draws them
 * (`showDistanceGuides`). VectorCraft's `distance_guides` (`guides.rs`) is the model.
 * @module distance-guides
 * @license MIT
 */
import type { Box } from './hit.ts'

/** One measure: a segment in content space and its length. */
export interface Measure { x1: number, y1: number, x2: number, y2: number, value: number }
/** What `showDistanceGuides` draws (`null` clears it): the measures and the boxes they run between. */
export interface DistanceGuidesPayload { measures: Measure[], from: Box, to: Box | null, labels: string[] }

const EPS = 1e-6

const horizontal = (y: number, x1: number, x2: number): Measure => ({ x1, y1: y, x2, y2: y, value: Math.abs(x2 - x1) })
const vertical = (x: number, y1: number, y2: number): Measure => ({ x1: x, y1, x2: x, y2, value: Math.abs(y2 - y1) })

const overlapSpan = (a0: number, a1: number, b0: number, b1: number): [number, number] | null => {
  const lo = Math.max(a0, b0)
  const hi = Math.min(a1, b1)
  return hi >= lo - EPS ? [lo, hi] : null
}

/**
 * The measures from box `a` (the selection) to box `b`:
 *  - apart on one axis, overlapping on the other: the gap, drawn across the middle of the overlap;
 *  - apart on both: both gaps (the corner-to-corner offsets), the horizontal one along `a`'s near edge row, the vertical one
 *    along its near edge column;
 *  - `b` wholly around `a` (or `a` around `b`): the four insets from the inner box to the outer one, from the middle of its sides;
 *  - a partial overlap: nothing to measure.
 */
export const measureBetween = (a: Box, b: Box): Measure[] => {
  const ar = a.x + a.width; const ab = a.y + a.height
  const br = b.x + b.width; const bb = b.y + b.height
  const ox = overlapSpan(a.x, ar, b.x, br)
  const oy = overlapSpan(a.y, ab, b.y, bb)
  const gapX = ar < b.x - EPS ? [ar, b.x] : br < a.x - EPS ? [br, a.x] : null
  const gapY = ab < b.y - EPS ? [ab, b.y] : bb < a.y - EPS ? [bb, a.y] : null
  const out: Measure[] = []
  if (gapX && gapY) {
    const row = ab < b.y ? ab : a.y // a's edge row nearest b
    const col = ar < b.x ? ar : a.x // a's edge column nearest b
    out.push(horizontal(row, gapX[0], gapX[1]), vertical(col, gapY[0], gapY[1]))
    return out
  }
  if (gapX && oy) return [horizontal((oy[0] + oy[1]) / 2, gapX[0], gapX[1])]
  if (gapY && ox) return [vertical((ox[0] + ox[1]) / 2, gapY[0], gapY[1])]
  const inner = a.x >= b.x - EPS && ar <= br + EPS && a.y >= b.y - EPS && ab <= bb + EPS ? a : b.x >= a.x - EPS && br <= ar + EPS && b.y >= a.y - EPS && bb <= ab + EPS ? b : null
  if (!inner) return []
  const outer = inner === a ? b : a
  const ir = inner.x + inner.width; const ib = inner.y + inner.height
  const cx = inner.x + inner.width / 2; const cy = inner.y + inner.height / 2
  return [
    horizontal(cy, outer.x, inner.x), horizontal(cy, ir, outer.x + outer.width),
    vertical(cx, outer.y, inner.y), vertical(cx, ib, outer.y + outer.height)
  ].filter((m) => m.value > EPS)
}

/** The measures from `a` to the four edges of the page: from the middle of each side of `a`. */
export const measureToPage = (a: Box, page: { w: number, h: number }): Measure[] => {
  const cx = a.x + a.width / 2; const cy = a.y + a.height / 2
  return [
    horizontal(cy, 0, a.x), horizontal(cy, a.x + a.width, page.w),
    vertical(cx, 0, a.y), vertical(cx, a.y + a.height, page.h)
  ].filter((m) => m.value > EPS)
}
