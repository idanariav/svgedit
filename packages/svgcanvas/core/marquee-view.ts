/**
 * The marquee's rubber band as a view: which rule it shows (`data-rule`, styled by the editor) and hiding it. The band is an
 * overlay in the selection layer, never part of the drawing, so these writes are exempt from the `check-dom-writes` ratchet.
 * @module marquee-view
 * @license MIT
 */

/** Say which rule the band is selecting by: it encloses or it touches. */
export const markRubberBandRule = (box: Element | null | undefined, enclosed: boolean): void => {
  box?.setAttribute('data-rule', enclosed ? 'enclose' : 'touch')
}

/** Hide the band. */
export const hideRubberBandBox = (box: Element): void => {
  box.setAttribute('display', 'none')
}
