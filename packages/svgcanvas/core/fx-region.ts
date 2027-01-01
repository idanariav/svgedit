/**
 * The filter region of an effect filter (outline, outer / inner glow, drop shadow: the editor's fx-filter composer), read
 * from the filter's own primitives by their `result` names. The editor's composer and the core's load-time realignment
 * (`convertDropShadowFilters`) both take it from here, so a loaded drawing gets the region the editor would give it.
 *
 * The region covers what the element paints, not just its geometry: miter tips, projecting caps and arrowheads reach well
 * past half the stroke, and whatever the region leaves out is not drawn at all. Which paint counts follows VectorCraft
 * (https://github.com/storytold/vectorcraft), `crates/doc/src/reach.rs` (`StrokeLayer::bounds_on`), MIT OR Apache-2.0.
 *
 * The region is absolute (`userSpaceOnUse`): an axis-aligned line's box is zero in one dimension, which collapses an
 * `objectBoundingBox` region and hides the line.
 * @module fx-region
 * @license MIT
 */

import { strokeOvershoot } from './bbox-utils.ts'
import { parseMatrix } from './model/matrix.ts'
import { NS } from './namespaces.ts'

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

/** `elem`'s stroke width, inherited if need be; a missing one is the SVG initial value of 1 (cleanupElement strips it at that value). */
const strokeWidthOf = (elem: Element): number => {
  const attr = elem.closest('[stroke-width]')?.getAttribute('stroke-width') ?? null
  return attr === null ? 1 : (Number(attr) || 0)
}

/** The `<marker>` `id` of `elem`'s own drawing: the one in its nearest ancestor (a page can hold several editors). */
const markerById = (elem: Element, id: string): Element | null => {
  for (let p = elem.parentElement; p; p = p.parentElement) {
    const found = Array.from(p.getElementsByTagName('marker')).find((m) => m.id === id)
    if (found) return found
  }
  return null
}

/** How far a marker paints from the vertex it sits on, whichever way it is turned: its viewport's furthest corner from `refX`/`refY`. */
const markerReach = (marker: Element, strokeWidth: number): number => {
  const w = num(marker, 'markerWidth', 3)
  const h = num(marker, 'markerHeight', 3)
  let refX = num(marker, 'refX')
  let refY = num(marker, 'refY')
  const vb = (marker.getAttribute('viewBox') ?? '').split(/[\s,]+/).filter(Boolean).map(Number)
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    // `refX` / `refY` are in viewBox units; the viewBox is fitted (and centred) into the marker's viewport
    const stretch = marker.getAttribute('preserveAspectRatio') === 'none'
    const meet = Math.min(w / vb[2], h / vb[3])
    const sx = stretch ? w / vb[2] : meet
    const sy = stretch ? h / vb[3] : meet
    refX = (w - vb[2] * sx) / 2 + (refX - vb[0]) * sx
    refY = (h - vb[3] * sy) / 2 + (refY - vb[1]) * sy
  }
  const units = marker.getAttribute('markerUnits') === 'userSpaceOnUse' ? 1 : strokeWidth
  return Math.hypot(Math.max(Math.abs(refX), Math.abs(w - refX)), Math.max(Math.abs(refY), Math.abs(h - refY))) * units
}

/** The furthest any arrowhead of `elem` (or of a shape inside it) paints beyond the geometry, in `elem`'s units. */
const arrowheadReach = (elem: Element): number => {
  let reach = 0
  for (const shape of [elem, ...Array.from(elem.querySelectorAll('*'))]) {
    for (const attr of ['marker-start', 'marker-mid', 'marker-end']) {
      const id = /url\(["']?#([^"')]+)/.exec(shape.getAttribute(attr) ?? '')?.[1]
      const marker = id ? markerById(shape, id) : null
      if (!marker) continue
      // a shape inside a scaled group paints its heads scaled with it
      let scale = 1
      for (let cur: Element | null = shape; cur && cur !== elem; cur = cur.parentElement) {
        const m = parseMatrix(cur.getAttribute('transform'))
        if (m) scale *= Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]))
      }
      reach = Math.max(reach, markerReach(marker, strokeWidthOf(shape)) * scale)
    }
  }
  return reach
}

/** The furthest a stroke's miter can spike past a glyph or a shape whose outline is not measured here. */
const spikeReach = (shape: Element): number => {
  const stroke = shape.closest('[stroke]')?.getAttribute('stroke') ?? 'none'
  if (stroke === 'none') return 0
  const join = shape.closest('[stroke-linejoin]')?.getAttribute('stroke-linejoin') ?? 'miter'
  const limit = Number(shape.closest('[stroke-miterlimit]')?.getAttribute('stroke-miterlimit') ?? 4) || 4
  return strokeWidthOf(shape) / 2 * (join === 'miter' ? limit : 1)
}

/** `spikeReach` of glyphs (`<text>`) and of what a `<use>` draws, whose outlines `strokeOvershoot` does not measure. */
const unmeasuredReach = (elem: Element): number => {
  const all = [elem, ...Array.from(elem.querySelectorAll('text, use'))]
  return Math.max(0, ...all.flatMap((el) => {
    if (el.tagName === 'text') return [spikeReach(el)]
    if (el.tagName !== 'use') return []
    const id = /^#(.+)$/.exec(el.getAttribute('href') ?? el.getAttributeNS(NS.XLINK, 'href') ?? '')?.[1]
    let root = el
    while (root.parentElement) root = root.parentElement
    const drawn = id ? root.querySelector(`[id="${id}"]`) : null
    // the content inherits from the `<use>` what it does not say itself
    return drawn ? [drawn, ...Array.from(drawn.querySelectorAll('*'))].map((s) => Math.max(spikeReach(s), spikeReach(el))) : []
  }))
}

/** How far `elem` paints past its geometry box: half its stroke, miter tips, square caps, arrowheads. */
export const paintReach = (elem: Element): number =>
  Math.max(strokeWidthOf(elem) / 2, strokeOvershoot(elem), arrowheadReach(elem), unmeasuredReach(elem))

/**
 * `filter`'s absolute region, as attributes: `box` (the filtered element's geometry) padded by what the element paints past
 * it ({@link paintReach}) and then by its effects' reach.
 */
export const effectRegion = (filter: Element, elem: Element, box: RegionBox): Record<string, string> => {
  const pad = paintReach(elem) + effectPad(filter)
  return {
    filterUnits: 'userSpaceOnUse',
    x: String(box.x - pad),
    y: String(box.y - pad),
    width: String(box.width + pad * 2),
    height: String(box.height + pad * 2)
  }
}
