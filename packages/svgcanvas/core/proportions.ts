/**
 * @file proportions.js
 *
 * Shared definitions for wireframe-mode proportion markers + snapping.
 * Consumed by:
 *  - `ext-proportion-markers` (editor) — renders the edge triangle markers and
 *    the snap guide lines, and owns the overlay coordinate space.
 *  - the snap service (core/snap.ts) — a dragged selection snaps to the proportion
 *    lines before anything else does, and the extension shows the matching guide.
 *
 * Keeping the fractions + colors here ensures the markers and the snap lines
 * always agree.
 *
 * @license Apache-2.0
 */

// Each tier groups proportion fractions of the canvas width/height and assigns
// them a distinct size + color. `len` = triangle protrusion into the canvas,
// `base` = triangle base width along the edge (both in screen px).
export const PROPORTION_TIERS = [
  { fracs: [0.5], len: 14, base: 14, color: '#e8462b' }, // half — largest
  { fracs: [1 / 3, 2 / 3], len: 11, base: 11, color: '#f5a623' }, // thirds
  { fracs: [0.25, 0.75], len: 8, base: 8, color: '#2d9cdb' }, // quarters
  { fracs: [0.2, 0.4, 0.6, 0.8], len: 6, base: 6, color: '#27ae60' } // fifths — smallest
]

// Flattened [{ frac, color }] for snap-line/color lookup.
export const PROPORTION_POINTS = PROPORTION_TIERS.flatMap(
  (t) => t.fracs.map((frac) => ({ frac, color: t.color }))
)

/** The proportion line a dragged selection snapped to on each axis (what `showSnapGuides` draws). */
export interface ProportionSnapGuides {
  x?: { pos: number, color: string } | null
  y?: { pos: number, color: string } | null
}

/** How near (screen px) a dragged edge or centre comes before a proportion line takes it. */
export const PROPORTION_PULL = 8

/**
 * Proportion lines for one canvas dimension, in user units.
 * @param dim canvas width or height in user units
 */
export const proportionLines = (dim: number): Array<{ pos: number, color: string }> =>
  PROPORTION_POINTS.map(({ frac, color }) => ({ pos: dim * frac, color }))

/** The nearest proportion line within `tol` of one of `refs`, and how far it is. */
const nearestProportion = (dim: number, refs: number[], tol: number): { delta: number, pos: number, color: string } | null => {
  let best: { delta: number, pos: number, color: string } | null = null
  for (const ln of proportionLines(dim)) {
    for (const r of refs) {
      const delta = ln.pos - r
      if (Math.abs(delta) <= tol && (best === null || Math.abs(delta) < Math.abs(best.delta))) best = { delta, ...ln }
    }
  }
  return best
}

/**
 * Snap the move of `box` by `(dx, dy)` to the page's proportion lines, its edges and centre on each axis. An axis a Shift
 * lock took away (`axis` names the one the drag runs along) neither snaps nor gets a guide.
 */
export const snapMoveProportions = (
  box: { x: number, y: number, width: number, height: number }, dx: number, dy: number,
  page: { w: number, h: number }, tol: number, axis: 'x' | 'y' | null = null
): ProportionSnapGuides & { dx: number, dy: number } => {
  const x = axis === 'y' ? null : nearestProportion(page.w, [box.x + dx, box.x + dx + box.width / 2, box.x + dx + box.width], tol)
  const y = axis === 'x' ? null : nearestProportion(page.h, [box.y + dy, box.y + dy + box.height / 2, box.y + dy + box.height], tol)
  return { x, y, dx: dx + (x?.delta ?? 0), dy: dy + (y?.delta ?? 0) }
}
