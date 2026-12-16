/**
 * The key object: one object of a selection of two or more that Align lines the others up to, and that itself stays put.
 * It lives while it is selected with at least one other object; any selection change that ends that drops it. The
 * selection box of the key is drawn heavier (`data-key` on its box, styled by the editor) so it is always clear which
 * object the others will follow. VectorCraft's `Selection::key` is the model.
 * @module key-object
 * @license MIT
 */
import type SvgCanvas from '../svgcanvas.ts'

export interface KeyObject {
  /** The key object, or null when there is none (or it is no longer one of two or more selected objects). */
  get(): Element | null
  /** Make `el` the key object, or drop it when it already is. Only a member of a selection of two or more can be one. @returns whether `el` is the key now */
  toggle(el: Element): boolean
  /** Drop the key object. */
  clear(): void
  /** Re-read the selection: drop a key that is no longer valid and redraw the mark. Called whenever the selection changes. */
  sync(): void
}

const MARK = 'data-key'

export const createKeyObject = (canvas: SvgCanvas): KeyObject => {
  let key: Element | null = null

  const selected = (): Element[] => canvas.getSelectedElements().filter((el): el is Element => Boolean(el))
  const valid = (el: Element | null): el is Element => Boolean(el?.isConnected) && selected().length > 1 && selected().includes(el as Element)

  const paint = (): void => {
    const parent = canvas.selectorManager?.selectorParentGroup
    if (!parent) return
    parent.querySelectorAll(`[${MARK}]`).forEach((n) => n.removeAttribute(MARK))
    if (key) canvas.selectorManager.requestSelector(key)?.selectorRect.setAttribute(MARK, '')
  }

  const sync = (): void => {
    if (key && !valid(key)) key = null
    paint()
  }

  return {
    get: () => {
      if (key && !valid(key)) { key = null; paint() }
      return key
    },
    toggle: (el) => {
      if (key === el) key = null
      else if (valid(el)) key = el
      paint()
      return key === el
    },
    clear: () => {
      key = null
      paint()
    },
    sync
  }
}
