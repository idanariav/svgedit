/**
 * Tools for blur event.
 * @module blur
 * @license MIT
 * @copyright 2011 Jeff Schiller
 */
import type SvgCanvas from '../svgcanvas.ts'

/**
* Reentrant init: each SvgCanvas instance gets its own copy of these functions,
* closed over its own `svgCanvas`. This lets several editors coexist in one
* realm without the module-level state of one clobbering another. The functions
* are attached to the instance (and cross-call each other through it), so
* svgcanvas.js no longer imports them by name.
*/
/** The members `blur-event.ts` gives its canvas. */
export interface BlurEventApi {
  setBlurOffsets(filterElem: Element, stdDev: number): void
  setBlur(val: number): void
}

export const createBlurEvent = (canvas: SvgCanvas): BlurEventApi => {
  const svgCanvas = canvas

  /**
  * Sets the `x`, `y`, `width`, `height` values of the filter element in order to
  * make the blur not be clipped. Removes them if not neeeded.
  * @param filterElem - The filter DOM element to update
  * @param stdDev - The standard deviation value on which to base the offset size
  */
  const setBlurOffsets = (filterElem: Element, stdDev: number): void => {
    if (!filterElem || filterElem.nodeType !== 1) {
      return
    }

    stdDev = Number(stdDev) || 0

    if (stdDev > 3) {
      // TODO: Create algorithm here where size is based on expected blur
      svgCanvas.assignAttributes(filterElem, {
        x: '-50%',
        y: '-50%',
        width: '200%',
        height: '200%'
      }, 100)
    } else {
      filterElem.removeAttribute('x')
      filterElem.removeAttribute('y')
      filterElem.removeAttribute('width')
      filterElem.removeAttribute('height')
    }
  }

  /** The effect composer's filter (shadow, outline, glow): a blur on its element is part of it, not a filter of its own. */
  const isComposed = (filter: Element | null): boolean =>
    !!filter && (filter.hasAttribute('data-fx') || /_(fx|shadow)$/.test(filter.id))

  /**
   * Give `elem` its blur (0: none), through the model: the `{id}_blur` filter is made anew (built detached, so one that
   * cannot be made leaves nothing behind) and replaces the one it had. The caller's transaction makes it one step.
   */
  const applyBlur = (elem: Element, val: number): void => {
    const label = 'Change blur'
    if (val === 0) {
      svgCanvas.setElementAttributes(label, elem, { filter: null })
      return
    }
    elem.id ||= svgCanvas.getNextId()
    const id = `${elem.id}_blur`
    // past a deviation of 3 the default region clips the blur (see setBlurOffsets)
    const region: Record<string, string> = val > 3 ? { x: '-50%', y: '-50%', width: '200%', height: '200%' } : {}
    const filter = svgCanvas.buildElementFromJson({
      element: 'filter',
      attr: { id, ...region },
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
    if (isComposed(svgCanvas.getRefElem(elem.getAttribute('filter')))) {
      svgCanvas.composedFilterBlur?.(elem, val)
      return
    }

    // One step, recorded as a whole: the drawing changes only inside the transaction, so nothing of it can be taken
    // into the state before it by a press or a 'change' event that lands while it is being made
    if (val === 0 && !elem.getAttribute('filter')) return
    svgCanvas.transact('Change blur', () => applyBlur(elem, val))
  }

  // Expose on the instance; svgcanvas.js relies on these attachments rather
  // than importing the functions by name.

  return {
    setBlurOffsets,
    setBlur
  }
}
