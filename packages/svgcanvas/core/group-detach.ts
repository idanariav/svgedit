/**
 * Helpers for detaching content from group nesting so it becomes independent
 * top-level content (used by Duplicate and Paste) while staying in the same
 * visual position.
 * @module group-detach
 * @license MIT
 */

import Layer from './layer.ts'
import {
  getTransformList,
  matrixMultiply,
  transformListToTransform,
  isIdentity
} from './math.ts'
import { getRotationAngle } from './dom-utils.ts'
import { rotationFirst } from './rotation-first.ts'

/**
 * Walks up from `parent` through any nested `<g>`/`<a>` group ancestors,
 * accumulating their combined transform, and returns the first ancestor that
 * isn't a plain group (a layer, or the SVG content root) along with that
 * matrix.
 * @param parent - Ancestor to start walking up from (inclusive)
 */
export const getGroupDetachTarget = (parent: Element): { targetParent: Element, matrix: SVGMatrix } => {
  let matrix = transformListToTransform(null).matrix
  let el = parent as Element | null
  while (el && (el.tagName === 'g' || el.tagName === 'a') && !Layer.isLayer(el)) {
    const tlist = getTransformList(el)
    if (tlist?.numberOfItems) {
      matrix = matrixMultiply(transformListToTransform(tlist).matrix, matrix)
    }
    el = el.parentNode as Element | null
  }
  return { targetParent: el as Element, matrix }
}

/**
 * Bakes a `getGroupDetachTarget` matrix into an element's own transform, so
 * it lands in the same visual position after being moved out of its group
 * ancestors.
 * @param el - Element whose transform is updated in place
 */
export const applyGroupDetachTransform = (el: Element, groupMatrix: SVGMatrix): void => {
  const ownMatrix = transformListToTransform(getTransformList(el)).matrix
  const combined = matrixMultiply(groupMatrix, ownMatrix)
  // written rotation-first (core/rotation-first.ts): a turn folded into a bare matrix() would no longer be the element's
  // readable rotation, and the selection box and the next turn would read it as unturned
  const box = (el as SVGGraphicsElement).getBBox?.()
  const value = isIdentity(combined)
    ? ''
    : box
      ? rotationFirst(combined, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, getRotationAngle(el))
      : `matrix(${combined.a} ${combined.b} ${combined.c} ${combined.d} ${combined.e} ${combined.f})`
  if (!value) {
    el.removeAttribute('transform')
  } else {
    el.setAttribute('transform', value)
  }
}
