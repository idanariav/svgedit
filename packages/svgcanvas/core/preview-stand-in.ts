/**
 * Stand-ins for a preview of changed attributes: each element is hidden by a mark on the interaction sheet
 * (`interaction-style.ts`, roadmap R11) and a throwaway copy of it after it shows what it would become. The drawing is
 * not written, so a save, a delete, an undo or a nudge made while the preview is up sees the elements as they are, and
 * there is nothing to take back. The copy does sit among the drawing's elements (a group holds it), so whatever copies a
 * subtree skips it: `copyElem`, `getJsonFromSvgElements`, `cloneDrawn` (below).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/engine/src/interaction.rs` (a preview is
 * never part of the document until it is committed), MIT OR Apache-2.0.
 * @module preview-stand-in
 * @license MIT
 */

import { EPHEMERAL_ATTR } from './history.js'
import type { InteractionStyle } from './interaction-style.ts'

/**
 * A deep clone of `el` without the ephemeral nodes inside it: what a copier that puts the clone in the drawing (or saves
 * it) uses, so a preview that is up (a group holds its stand-ins) is not copied along as part of the drawing.
 */
export const cloneDrawn = (el: Element): Element => {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll(`[${EPHEMERAL_ATTR}]`).forEach((node) => node.remove())
  return copy
}

/**
 * @param style The canvas's interaction sheet.
 * @param mark Name of the mark that hides the elements (one preview per name at a time).
 * @param entries Each element with the attributes its stand-in gets (null = absent) and, where the result is another kind
 *   of element, the shape those attributes go on (the element itself, cloned, otherwise).
 * @param onStale Called once if an element is changed or removed under its stand-in; the preview is already gone then.
 * @returns Takes the preview off the screen.
 */
export const showStandIns = (
  style: InteractionStyle,
  mark: string,
  entries: Array<[Element, Record<string, string | null>, ((elem: Element) => Element)?]>,
  onStale: () => void
): (() => void) => {
  const shown = new Map<Element, Element>()
  for (const [elem, attrs, shape] of entries) {
    const copy = shape ? shape(elem) : elem.cloneNode(true) as Element
    for (const [name, value] of Object.entries(attrs)) {
      if (value == null) copy.removeAttribute(name)
      else copy.setAttribute(name, value)
    }
    // the copy is no object of its own: no id to find it by, no feature data to act on
    for (const { name } of Array.from(copy.attributes)) {
      if (name === 'id' || name.startsWith('se:')) copy.removeAttribute(name)
    }
    copy.setAttribute('pointer-events', 'none')
    copy.setAttribute(EPHEMERAL_ATTR, '')
    elem.after(copy)
    shown.set(elem, copy)
  }
  const clear = (): void => {
    watch.disconnect()
    for (const copy of shown.values()) copy.remove()
    style.unmark(mark)
  }
  const watch = new MutationObserver((records) => {
    const stale = records.some((r) => r.type === 'attributes'
      ? shown.has(r.target as Element)
      : Array.from(r.removedNodes).some((n) => shown.has(n as Element)))
    if (!stale) return
    clear()
    onStale()
  })
  for (const elem of shown.keys()) {
    watch.observe(elem, { attributes: true })
    if (elem.parentNode) watch.observe(elem.parentNode, { childList: true })
  }
  // `opacity`, not `visibility`: a press that dismisses a popover still finds the element under the pointer
  style.mark(mark, () => [...shown.keys()].filter((el) => el.isConnected), 'opacity: 0 !important')
  return clear
}
