/**
 * Grabbing a selection by a point: a drag that began on an anchor of the selected shapes, or on their centre point, snaps
 * that point (not the box) onto other objects' anchors, box corners / midpoints / centres, box edge lines, ruler guides and
 * the page, so two shapes meet corner to corner. The point is the one the user took hold of; the box-edge smart guides
 * (`snap-engine.ts` `snapMoveBox`) still serve a drag that took hold of nothing in particular. VectorCraft's `Grip::Anchor` /
 * `Grip::Point` (`select.rs`) are the model.
 * @module grab-snap
 * @license MIT
 */
import { localAnchors } from './snap-targets.ts'
import { getTransformList, transformListToTransform, transformPoint } from './math.ts'
import type { Pt } from './snap-targets.ts'

/** The anchors of `el` (a group's members', through their transforms) in the space of the element's parent. */
export const anchorsOf = (el: Element, depth = 0): Pt[] => {
  if (depth > 6) return []
  if (el.tagName === 'g' || el.tagName === 'a') {
    const own = transformListToTransform(getTransformList(el)).matrix
    return Array.from(el.children).flatMap((child) => anchorsOf(child, depth + 1)).map((p) => transformPoint(p.x, p.y, own))
  }
  const local = localAnchors(el)
  if (!local.length) return []
  const m = transformListToTransform(getTransformList(el)).matrix
  return local.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => transformPoint(p.x, p.y, m))
}

/**
 * The point a press took the selection by: the nearest anchor of the selected shapes within `reach` of the press, else the
 * selection's centre when that is within `reach`, else null (the drag took hold of nothing in particular).
 * @param centre the centre of the selection's box, if it has one
 * @param reach content units (callers divide screen pixels by zoom)
 * @param toContent maps the space the anchors are in (their parent's) to content space, inside a group being edited
 */
export const findGrab = (selected: readonly Element[], press: Pt, centre: Pt | null, reach: number, toContent: SVGMatrix | null = null): Pt | null => {
  let best: Pt | null = null
  let bestDist = reach
  const consider = (p: Pt): void => {
    const d = Math.hypot(p.x - press.x, p.y - press.y)
    if (d <= bestDist) { best = p; bestDist = d }
  }
  for (const el of selected) for (const p of anchorsOf(el)) consider(toContent ? transformPoint(p.x, p.y, toContent) : p)
  // an anchor beats the centre when both are in reach: it is what the user can see and aim at
  if (!best && centre) consider(centre)
  return best
}

/** Whether the Cmd / Ctrl held at this move was pressed after the press: only then does it lift snapping for the rest of the drag. */
export const snappingSuspended = (evt: { metaKey?: boolean, ctrlKey?: boolean }, heldAtPress: boolean): boolean =>
  Boolean(evt.metaKey || evt.ctrlKey) && !heldAtPress
