/**
 * Alignment boxes: a group (or link) can name one of its children as the box it is aligned by, so a figure with a
 * dangling cape or a desk grouped with its shadow lines up by the part that matters, not by everything it paints.
 *
 * The child carries `se:align-box="true"` (a mark on the child, not an id on the group, so copies, pastes and id
 * renumbering keep it right; at most one child per group). Align, distribute and smart snapping measure such a group
 * by that child's box, taken through the group's `transform` (a child that is itself a group with an alignment box is
 * measured by that one, and so on). The selection box, resizing and the X / Y fields keep the group's full painted box.
 * A viewer that ignores the mark sees the same picture. Ungroup and Group drop the mark (a new group starts with none);
 * a mark left on an element that is no longer a group's child (moved out by another route) is ignored, and of two marks
 * in one group the first counts.
 * @module align-box
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getBBox, getBoundsUnder } from './bbox-utils.ts'
import type { BBoxObject } from './bbox-utils.ts'
import Layer from './layer.ts'
import { NS } from './namespaces.ts'
import { getTransformList, matrixMultiply, transformBox, transformListToTransform } from './math.ts'
import { setAttrsById } from './model/edit.ts'
import type { ModelElement } from './model/node.ts'

const ATTR = 'align-box'
const QNAME = `se:${ATTR}`

const isGroup = (el: Element): boolean => (el.tagName === 'g' || el.tagName === 'a') && !Layer.isLayer(el)

/** Is `el` marked as its group's alignment box? */
export const isAlignBoxMark = (el: Element): boolean => el.getAttributeNS(NS.SE, ATTR) === 'true'

/** The child a group (or link) is aligned by, or null. */
export const alignBoxChild = (el: Element): Element | null => {
  if (!isGroup(el)) return null
  for (const child of el.children) {
    if (isAlignBoxMark(child)) return child
  }
  return null
}

/** A model edit that drops the mark from `els` (those with an id), so a group they end up in later does not pick it up. */
export const dropAlignBoxMarks = (els: readonly Element[]) => (root: ModelElement): ModelElement =>
  els.filter((el) => el.id && el.hasAttributeNS(NS.SE, ATTR))
    .reduce((r, el) => setAttrsById(r, el.id, { [QNAME]: null }), root)

/** `dropAlignBoxMarks` for the children of `group`, e.g. before the group is dissolved. */
export const clearAlignBoxMarks = (group: Element) => dropAlignBoxMarks([...group.children])

/** Can `el` be made its parent's alignment box? (Its parent is a group or link, not a layer.) */
export const canBeAlignBox = (el: Element): boolean => !!el.parentElement && isGroup(el.parentElement)

type Measure = Pick<SvgCanvas, 'getStrokedBBoxDefaultVisible'>

/** Which box align, distribute and snapping measure: the painted one (stroke included) or the geometry's own. */
export type BoundsMode = 'visual' | 'geometric'

/** The geometry's own box of `elem` (no stroke) in its parent's space: its `getBBox` under its own transform. */
const geometricBox = (elem: Element): BBoxObject | null => {
  const bb = getBBox(elem)
  if (!bb) return null
  const m = transformListToTransform(getTransformList(elem)).matrix
  return transformBox(bb.x, bb.y, bb.width, bb.height, m).aabox
}

/** The box `elem` paints (or, `geometric`, its geometry fills) in its parent's space, whatever alignment box it has. */
export const getPaintedBox = (canvas: Measure, elem: Element, bounds: BoundsMode = 'visual'): BBoxObject | null =>
  bounds === 'geometric' ? geometricBox(elem) : canvas.getStrokedBBoxDefaultVisible([elem]) || null

/** `elem`'s painted box in the space `outer` takes its parent's space to (see `getAlignBox`), whatever alignment box it has. */
export const paintedBoxUnder = (canvas: Measure, elem: Element, bounds: BoundsMode, outer: DOMMatrixReadOnly | SVGMatrix): BBoxObject | null => {
  const { a, b, c, d, e, f } = outer
  if (a === 1 && d === 1 && !b && !c && !e && !f) return getPaintedBox(canvas, elem, bounds)
  // a map that keeps the axes takes a box to the exact box; any other needs the shape measured under it
  const square = (Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9) || (Math.abs(a) < 1e-9 && Math.abs(d) < 1e-9)
  const exact = !square && getBoundsUnder(elem, [a, b, c, d, e, f], bounds === 'visual')
  if (exact) return exact
  const box = getPaintedBox(canvas, elem, bounds)
  return box && transformBox(box.x, box.y, box.width, box.height, outer as SVGMatrix).aabox
}

/**
 * The box `elem` is aligned and snapped by, in its parent's space, or with `outer` in the space that matrix takes the
 * parent's space to: its painted box (or, with `bounds: 'geometric'`, the geometry's own box without the stroke), or for
 * a group with an alignment box, that child's alignment box under the group's transform (the axis-aligned box of it when
 * the group is turned).
 */
export const getAlignBox = (
  canvas: Measure, elem: Element, bounds: BoundsMode = 'visual', outer?: DOMMatrixReadOnly | SVGMatrix
): BBoxObject | null => {
  const child = alignBoxChild(elem)
  if (child) {
    const m = transformListToTransform(getTransformList(elem)).matrix
    const inner = getAlignBox(canvas, child, bounds, outer ? matrixMultiply(outer as SVGMatrix, m) : undefined)
    if (inner) return outer ? inner : transformBox(inner.x, inner.y, inner.width, inner.height, m).aabox
  }
  return outer ? paintedBoxUnder(canvas, elem, bounds, outer) : getPaintedBox(canvas, elem, bounds)
}

/** The union of the alignment boxes of `elems` (their painted box when none of them has an alignment box). */
export const getAlignBoxOf = (canvas: Measure, elems: Element[], bounds: BoundsMode = 'visual'): BBoxObject | null => {
  if (bounds === 'visual' && !elems.some(alignBoxChild)) return canvas.getStrokedBBoxDefaultVisible(elems) || null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const el of elems) {
    const bb = getAlignBox(canvas, el, bounds)
    if (!bb) continue
    minX = Math.min(minX, bb.x)
    minY = Math.min(minY, bb.y)
    maxX = Math.max(maxX, bb.x + bb.width)
    maxY = Math.max(maxY, bb.y + bb.height)
  }
  return minX === Infinity ? null : { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

type Host = Measure & Pick<SvgCanvas, 'snapshotHistory' | 'selectorManager' | 'getSelectedElements'>

/** Setting and clearing alignment boxes on one canvas (`svgCanvas.alignBox`). */
export interface AlignBox {
  /** Make `child` (which needs an id) its group's alignment box, replacing the one it had. One undo step. */
  set (child: Element): void
  /** Clear the alignment box of a group. One undo step. */
  clear (group: Element): void
  /** The box `elem` is aligned by, in its parent's space (see `getAlignBox`). */
  get (elem: Element): BBoxObject | null
}

export const createAlignBox = (svgCanvas: Host): AlignBox => {
  /** Redraw the selection boxes, which show a group's alignment box. */
  const refresh = (): void => {
    svgCanvas.selectorManager.resizeSelectors(svgCanvas.getSelectedElements().filter(Boolean) as Element[])
  }
  return {
    set (child) {
      const group = child.parentElement
      if (!group || !child.id || !canBeAlignBox(child) || isAlignBoxMark(child)) return
      svgCanvas.snapshotHistory.edit('Use as alignment box', (root) =>
        setAttrsById(clearAlignBoxMarks(group)(root), child.id, { [QNAME]: 'true' }))
      refresh()
    },
    clear (group) {
      if (!alignBoxChild(group)) return
      svgCanvas.snapshotHistory.edit('Clear alignment box', clearAlignBoxMarks(group))
      refresh()
    },
    get: (elem) => getAlignBox(svgCanvas, elem)
  }
}
