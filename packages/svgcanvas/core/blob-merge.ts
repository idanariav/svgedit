/**
 * The Blob Brush's merge: a finished blob is united with the filled shapes it overlaps, so painting over a shape grows it
 * instead of stacking a second path on it (Illustrator's Blob Brush, VectorCraft's `blobBrush`).
 *
 * A shape takes part when it is a plain filled `<path>` in the same layer or group as the blob, painted the same way
 * (fill, fill and element opacity, no stroke), without a transform of its own or live geometry behind its `d`, and it
 * touches the blob (its outline crosses the blob's, or one lies inside the other). With `onlySelected`, only the selected
 * ones; never a locked or hidden shape. The union is the Pathfinder's (`boolean-ops.ts`), so a blob that bridges two shapes joins all three.
 *
 * @module blob-merge
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getPaperScope } from './paper-utils.ts'
import { LIVE_ATTRS } from './path-join.ts'
import { BRUSH_ATTR } from './brush-model.ts'
import { isOutOfReach } from './object-state.ts'
import { warn } from '../common/logger.ts'

/** The paint a blob is merged by: shapes with the same one are one shape. */
const lookOf = (el: Element): string => [
  (el.getAttribute('fill') ?? '').trim().toLowerCase(),
  el.getAttribute('fill-opacity') ?? '1',
  el.getAttribute('opacity') ?? '1',
  (el.getAttribute('stroke') ?? 'none').trim().toLowerCase()
].join('|')

/** Whether a shape could be merged into at all: a plain painted path with nothing derived behind its `d`. */
const mergeable = (el: Element): boolean =>
  el.tagName === 'path' &&
  !el.hasAttribute('transform') &&
  !el.hasAttribute(BRUSH_ATTR) &&
  !LIVE_ATTRS.some((a) => el.hasAttribute(a)) &&
  (el.getAttribute('stroke') ?? 'none') === 'none' &&
  !['none', ''].includes((el.getAttribute('fill') ?? '').trim().toLowerCase())

/** Whether two outlines touch: they cross, or one has a point inside the other. */
export const outlinesTouch = (a: string, b: string): boolean => {
  const scope = getPaperScope()
  const pa = new scope.CompoundPath(a)
  const pb = new scope.CompoundPath(b)
  try {
    if (!pa.bounds.intersects(pb.bounds)) return false
    if (pa.getIntersections(pb).length > 0) return true
    const firstOf = (p: paper.CompoundPath): paper.Point | null => (p.children?.[0] as paper.Path | undefined)?.firstSegment?.point ?? null
    const [qa, qb] = [firstOf(pa), firstOf(pb)]
    return Boolean((qa && pb.contains(qa)) || (qb && pa.contains(qb)))
  } catch (err) {
    warn('Blob merge could not compare outlines', err, 'blob-merge')
    return false
  } finally {
    pa.remove()
    pb.remove()
  }
}

/**
 * Unite `blob` with the shapes it merges into (inside the caller's undo step).
 * @param onlySelected merge only with the selected shapes
 * @returns the element that now holds the blob: the blob itself when nothing took part, else the union
 */
export const mergeBlob = (canvas: SvgCanvas, blob: Element, onlySelected: boolean): Element => {
  const look = lookOf(blob)
  const selected = new Set(canvas.getSelectedElements().filter(Boolean))
  const touching = [...(blob.parentElement?.children ?? [])].filter((el) =>
    el !== blob && mergeable(el) && !isOutOfReach(el) && lookOf(el) === look && (!onlySelected || selected.has(el)) &&
    outlinesTouch(el.getAttribute('d') ?? '', blob.getAttribute('d') ?? ''))
  if (!touching.length) return blob
  canvas.selectOnly([...touching, blob], true)
  const outcome = canvas.booleanOps.union()
  if (!outcome.ok) return blob
  return canvas.getSelectedElements().find(Boolean) ?? blob
}
