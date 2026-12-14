/**
 * The filter region of an effect filter (outline, outer / inner glow, drop shadow: the editor's fx-filter composer), read
 * from the filter's own primitives by their `result` names. The editor's composer and the core's load-time realignment
 * (`convertDropShadowFilters`) both take it from here, so a loaded drawing gets the region the editor would give it.
 *
 * The region is absolute (`userSpaceOnUse`): an axis-aligned line's box is zero in one dimension, which collapses an
 * `objectBoundingBox` region and hides the line.
 * @module fx-region
 * @license MIT
 */

/** A box in the element's user space. */
export interface RegionBox { x: number, y: number, width: number, height: number }

const prims = (filter: Element, tag: string): Element[] => Array.from(filter.querySelectorAll(tag))

const byResult = (filter: Element, tag: string, result: string): Element | null =>
  prims(filter, tag).find((el) => el.getAttribute('result') === result) ?? null

const num = (el: Element | null | undefined, attr: string, fallback = 0): number =>
  Number(el?.getAttribute(attr) ?? fallback) || 0

/**
 * How far past the element's box (stroke excluded) the filter's effects reach: the furthest of the outline plus the
 * outer glow, an edge-sourced inner glow, and the shadow plus the outer glow (the shadow is cast by the glowing shape),
 * all of it past the object's own blur. A blur reaches 3σ past what it blurs.
 */
export const effectPad = (filter: Element): number => {
  // the outline: its dilate and its flood, never the outer glow's spread or flood
  const dilate = byResult(filter, 'feMorphology', 'fx_dil') ??
    prims(filter, 'feMorphology').find((el) => el.getAttribute('result') !== 'fx_oglow_dil')
  const flood = byResult(filter, 'feFlood', 'fx_flood') ??
    prims(filter, 'feFlood').find((el) => !/^fx_[oi]glow/.test(el.getAttribute('result') ?? ''))
  const outline = dilate && flood ? Math.abs(num(dilate, 'radius')) : 0

  const outerBlur = byResult(filter, 'feGaussianBlur', 'fx_oglow_blur')
  const outer = outerBlur && byResult(filter, 'feFlood', 'fx_oglow_flood')
    ? num(outerBlur, 'stdDeviation') * 3 + num(byResult(filter, 'feMorphology', 'fx_oglow_dil'), 'radius')
    : 0

  const innerBlur = byResult(filter, 'feGaussianBlur', 'fx_iglow_blur')
  const inner = innerBlur && byResult(filter, 'feFlood', 'fx_iglow_flood') &&
    byResult(filter, 'feComponentTransfer', 'fx_iglow_inv')
    ? num(innerBlur, 'stdDeviation') * 3
    : 0

  const ds = filter.querySelector('feDropShadow')
  const shadow = ds ? Math.hypot(num(ds, 'dx'), num(ds, 'dy')) + num(ds, 'stdDeviation', 4) * 3 : 0

  // a blur of the object (the composer's blur slice) spreads the object itself, and every effect cast from it
  const blur = num(byResult(filter, 'feGaussianBlur', 'fx_blur'), 'stdDeviation') * 3

  return blur + Math.max(outline + outer, inner, shadow + outer)
}

/** `elem`'s stroke width; a missing one is the SVG initial value of 1 (cleanupElement strips it at that value). */
const strokeWidthOf = (elem: Element): number => {
  const attr = elem.getAttribute('stroke-width')
  return attr === null ? 1 : (Number(attr) || 0)
}

/** `filter`'s absolute region, as attributes: `box` (the filtered element's) padded by its effects' reach and half its stroke. */
export const effectRegion = (filter: Element, elem: Element, box: RegionBox): Record<string, string> => {
  const pad = strokeWidthOf(elem) / 2 + effectPad(filter)
  return {
    filterUnits: 'userSpaceOnUse',
    x: String(box.x - pad),
    y: String(box.y - pad),
    width: String(box.width + pad * 2),
    height: String(box.height + pad * 2)
  }
}
