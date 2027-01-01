/**
 * Tools for blur event.
 * @module blur
 * @license MIT
 * @copyright 2011 Jeff Schiller
 */
import type SvgCanvas from '../svgcanvas.ts'
import { BLUR_ATTR, blurReach, blurRegion, ownsBlurRegion, plainBlurPrimitive } from './blur-region.ts'
import type { DocumentChangedDetail } from './document-changes.ts'
import { paintReach } from './fx-region.ts'
import { setAttrsById } from './model/edit.ts'

/**
* Reentrant init: each SvgCanvas instance gets its own copy of these functions,
* closed over its own `svgCanvas`. This lets several editors coexist in one
* realm without the module-level state of one clobbering another. The functions
* are attached to the instance (and cross-call each other through it), so
* svgcanvas.js no longer imports them by name.
*/
/** The members `blur-event.ts` gives its canvas. */
export interface BlurEventApi {
  setBlur(val: number): void
}

export const createBlurEvent = (canvas: SvgCanvas): BlurEventApi => {
  const svgCanvas = canvas

  /** The effect composer's filter (shadow, outline, glow): a blur on its element is part of it, not a filter of its own. */
  const isComposed = (filter: Element | null): boolean =>
    !!filter && (filter.hasAttribute('data-fx') || /_(fx|shadow)$/.test(filter.id))

  /** Does an element other than `elem` wear the filter `id`? (A duplicated layer once shared its blurs.) */
  const wornByOthers = (id: string, elem: Element): boolean =>
    Array.from(svgCanvas.getSvgContent().querySelectorAll('[filter]')).some((el) => el !== elem && el.getAttribute('filter') === `url(#${id})`)

  /**
   * Give `elem` its blur (0: none), through the model: its own filter, `{id}_blur`, is made anew (built detached, so one
   * that cannot be made leaves nothing behind) and replaces the one it had. A filter others wear too is left to them.
   * The caller's transaction makes it one step, and sizes the region when it lands (`followRegions`).
   */
  const applyBlur = (elem: Element, val: number): void => {
    const label = 'Change blur'
    if (val === 0) {
      svgCanvas.setElementAttributes(label, elem, { filter: null })
      return
    }
    elem.id ||= svgCanvas.getNextId()
    const named = `${elem.id}_blur`
    const id = wornByOthers(named, elem) ? svgCanvas.getNextId() : named
    const filter = svgCanvas.buildElementFromJson({
      element: 'filter',
      attr: { id, [BLUR_ATTR]: '1' },
      children: [{ element: 'feGaussianBlur', attr: { in: 'SourceGraphic', stdDeviation: String(val) } }]
    })
    if (!filter) return
    const existing = svgCanvas.getElement(id)
    if (existing) svgCanvas.removeElements(label, [existing])
    svgCanvas.insertLooseElements([{ parent: svgCanvas.findDefs(), el: filter }], label)
    if (elem.getAttribute('filter') !== `url(#${id})`) svgCanvas.setElementAttributes(label, elem, { filter: `url(#${id})` })
  }

  /**
  * Adds/updates the blur filter of the selected element: one undo step.
  * @param val - number with the new `stdDeviation` blur value (0: none)
  */
  const setBlur = (val: number): void => {
    const elem = svgCanvas.getSelectedElements()[0]
    if (!elem) return
    val = Number(val) || 0

    // An element wearing the effect composer's filter keeps its effects: the composer takes the blur into that filter
    // (the editor's fx-filter.ts registers itself). Without it the blur is not applied rather than replace the effects.
    const worn = svgCanvas.getRefElem(elem.getAttribute('filter'))
    if (isComposed(worn)) {
      svgCanvas.composedFilterBlur?.(elem, val)
      return
    }

    // One step, recorded as a whole: the drawing changes only inside the transaction, so nothing of it can be taken
    // into the state before it by a press or a 'change' event that lands while it is being made
    // no blur of its own to take off: a filter that is not a blur (an imported drop shadow) is not this field's to remove
    if (val === 0 && (!elem.getAttribute('filter') || (worn && !plainBlurPrimitive(worn)))) return
    svgCanvas.transact('Change blur', () => applyBlur(elem, val))
  }

  /**
   * Re-size the region of every blur a change reached (the element wearing it, something in it or around it, or the filter
   * itself), as part of that change: a move, a resize, a thicker stroke or a duplicate must not leave the blur clipped.
   */
  const followRegions = (elems: Element[]): void => {
    const content = svgCanvas.getSvgContent()
    const wearers = new Map<Element, Element[]>()
    for (const el of content.querySelectorAll('[filter]')) {
      const filter = svgCanvas.getRefElem(el.getAttribute('filter'))
      if (filter && ownsBlurRegion(filter)) wearers.set(filter, [...wearers.get(filter) ?? [], el])
    }
    const todo: Array<{ id: string, set: Record<string, string | null> }> = []
    for (const [filter, worn] of wearers) {
      const reached = [filter, ...worn].some((w) => elems.some((e) => w.contains(e) || e.contains(w)))
      if (!reached) continue
      const boxes = worn.flatMap((el) => {
        const box = (el as SVGGraphicsElement).getBBox?.()
        // all zero: nothing laid out to measure (hidden), so the region stays until it shows
        if (!box || !(box.x || box.y || box.width || box.height)) return []
        return [{ box, pad: paintReach(el) + blurReach(filter) }]
      })
      if (!boxes.length) continue
      const set = blurRegion(boxes)
      if (Object.entries(set).some(([name, value]) => filter.getAttribute(name) !== value)) todo.push({ id: filter.id, set })
    }
    if (!todo.length) return
    svgCanvas.snapshotHistory.derive((root) => todo.reduce((r, t) => setAttrsById(r, t.id, t.set), root))
  }
  svgCanvas.bind('documentChanged', (_win: Window, detail: DocumentChangedDetail) => {
    if (detail?.cause !== 'history') followRegions(detail?.elems ?? [])
  })

  // Expose on the instance; svgcanvas.js relies on these attachments rather
  // than importing the functions by name.

  return {
    setBlur
  }
}
