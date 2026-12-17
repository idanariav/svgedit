/**
 * The selected path a drawing tool may edit in place: one plain `<path>` of the current container (the layer, or the group
 * being entered), its anchors parsed and a way to take a point from the tool's space into the path's own space. The Pen and
 * the Curvature tool both read it, so they agree on what "the selected path" is and which ones they leave alone (a live
 * path, a path in a group that is not entered, a selection of several).
 *
 * @module selected-path
 * @license MIT
 */

import { parseAnchors, CLOSE_TOL } from './anchor-path.ts'
import { isCuttable } from './path-cut.ts'
import { ownMatrix, inverseOf, mapPt } from './pen-continue.ts'
import type { Pt, SubPath } from './anchor-path.ts'
import type { Mat } from './pen-continue.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** The selected path, its anchors, and how to map a point of the tool's space into the path's own. */
export interface PathTarget {
  sel: Element
  subs: SubPath[]
  /** the element's own transform (null when it has none) */
  m: Mat | null
  /** a point of the tool's space into the path's own space */
  toLocal: (p: Pt) => Pt
  /** a point of the path's own space into the tool's space */
  fromLocal: (p: Pt) => Pt
  /** the pick tolerance in the path's own units */
  tol: number
}

/** The element a tool draws into: the entered group, else the current layer. */
export const drawingContainer = (canvas: SvgCanvas): Element | null =>
  canvas.getCurrentGroup() || (canvas.getCurrentDrawing().getCurrentLayer() as Element | null)

/**
 * @param canvas the canvas
 * @param reachPx how near (screen pixels) a press picks a point; through the element's own transform it is that many local
 *   units, scaled
 * @returns null unless exactly one plain path of the current container is selected and its transform can be undone
 */
export const selectedPathTarget = (canvas: SvgCanvas, reachPx: number): PathTarget | null => {
  const [sel, ...rest] = canvas.getSelectedElements() as Element[]
  if (!sel || rest.length || !isCuttable(sel) || !sel.id || sel.parentNode !== drawingContainer(canvas)) return null
  const m = ownMatrix(sel)
  const inv = m ? inverseOf(m) : null
  if (m && !inv) return null
  const scale = inv ? Math.sqrt(Math.abs(inv.a * inv.d - inv.b * inv.c)) : 1
  return {
    sel,
    m,
    tol: (reachPx / canvas.getZoom()) * scale,
    subs: parseAnchors(sel.getAttribute('d') || '', CLOSE_TOL),
    toLocal: (p) => (inv ? mapPt(inv, p) : p),
    fromLocal: (p) => (m ? mapPt(m, p) : p)
  }
}
