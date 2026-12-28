/**
 * Who draws with a `<marker>`: asked before an arrowhead is removed, resized or given an id, because clone and paste give
 * a copy its own heads but an imported file, or a mirror twin, shares them.
 *
 * @license MIT
 */

import type SvgCanvas from '@svgedit/svgcanvas'

/** Where an element can name a marker (`se:head-*`: a width stroke, whose outline draws its heads). */
const REF_ATTRS = ['marker-start', 'marker-mid', 'marker-end', 'se:head-start', 'se:head-mid', 'se:head-end', 'style']

/**
 * Whether anything but `el`'s attribute `own` (`'*'`: any of its attributes) draws with `marker`. Mirror twins of `el` do not count: they are re-synced
 * from `el`, so they follow whatever it does.
 */
export const markerUsedElsewhere = (svgCanvas: SvgCanvas, marker: Element, el: Element, own = ''): boolean => {
  const ref = new RegExp(`#${marker.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["')]`)
  return [...svgCanvas.getSvgContent().querySelectorAll('*')].some((other) =>
    other.getAttribute('se:mirror-of') !== el.id &&
    REF_ATTRS.some((attr) => !(other === el && (own === '*' || attr === own)) && ref.test(other.getAttribute(attr) ?? '')))
}

/**
 * The id for a new head of `el` at `pos`: `mkr_<pos>_<id>`, numbered when others draw with the marker of that name.
 * A marker of that name that nobody else uses is removed.
 */
export const freeMarkerId = (svgCanvas: SvgCanvas, el: Element, pos: string): string => {
  const base = `mkr_${pos}_${el.id}`
  let id = base
  for (let n = 2; ; n++) {
    const taken = svgCanvas.getElement(id)
    if (!taken) return id
    if (!markerUsedElsewhere(svgCanvas, taken, el)) {
      taken.remove()
      return id
    }
    id = `${base}_${n}`
  }
}

/** A copy of `marker` (size, place and all) as `el`'s own head at `pos`; returns the url to point the element at. */
export const copyMarker = (svgCanvas: SvgCanvas, marker: Element, el: Element, pos: string): string => {
  const copy = marker.cloneNode(true) as Element
  copy.id = freeMarkerId(svgCanvas, el, pos)
  marker.after(copy)
  return `url(#${copy.id})`
}
