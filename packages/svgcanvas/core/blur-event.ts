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
  setBlurNoUndo(val: number): void
  setBlurOffsets(filterElem: Element, stdDev: number): void
  setBlur(val: number, complete?: boolean): void
}

export const createBlurEvent = (canvas: SvgCanvas): BlurEventApi => {
  const svgCanvas = canvas

  const getFeGaussianBlurElem = (filterElem: Element): Element | null => {
    if (!filterElem || filterElem.nodeType !== 1) return null
    return filterElem.querySelector('feGaussianBlur') || filterElem.firstElementChild
  }

  /**
  * Sets the `stdDeviation` blur value on the selected element without being undoable.
  * @param val - The new `stdDeviation` value
  */
  const setBlurNoUndo = (val: number): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    const elem = selectedElements[0]
    if (!elem) return

    let filter: Element | null | undefined = svgCanvas.getFilter()
    if (!filter) {
      filter = svgCanvas.getElement(`${elem.id}_blur`)
    }

    if (val === 0) {
      // Don't change the StdDev, as that will hide the element.
      // Instead, just remove the value for "filter"
      svgCanvas.changeSelectedAttributeNoUndo('filter', '')
      svgCanvas.setFilterHidden(true)
    } else {
      if (!filter) {
        // Create the filter if missing, but don't add history.
        const blurElem = svgCanvas.buildElementFromJson({
          element: 'feGaussianBlur',
          attr: {
            in: 'SourceGraphic',
            stdDeviation: val
          }
        })
        filter = svgCanvas.buildElementFromJson({
          element: 'filter',
          attr: {
            id: `${elem.id}_blur`
          }
        })
        // Built detached: a filter or primitive that cannot be made leaves nothing behind (see applyBlur)
        if (!filter || !blurElem) return
        filter.append(blurElem)
        svgCanvas.findDefs().append(filter)
      }

      if (svgCanvas.getFilterHidden() || !elem.getAttribute('filter')) {
        svgCanvas.changeSelectedAttributeNoUndo('filter', `url(#${filter.id})`)
        svgCanvas.setFilterHidden(false)
      }

      const blurElem = getFeGaussianBlurElem(filter)
      if (!blurElem) {
        return
      }
      svgCanvas.changeSelectedAttributeNoUndo('stdDeviation', val, [blurElem])
      svgCanvas.setBlurOffsets(filter, val)
    }
  }

  /** Finishes the blur change command and adds it to history if not empty. */
  const finishChange = (): void => {
    const curCommand = svgCanvas.getCurCommand()
    if (!curCommand) {
      svgCanvas.setCurCommand(null)
      svgCanvas.setFilter(null)
      svgCanvas.setFilterHidden(false)
      return
    }
    const bCmd = svgCanvas.undoMgr.finishUndoableChange()
    if (!bCmd.isEmpty()) {
      curCommand.addSubCommand(bCmd)
    }
    if (!curCommand.isEmpty()) {
      svgCanvas.addCommandToHistory(curCommand)
    }
    svgCanvas.setCurCommand(null)
    svgCanvas.setFilter(null)
    svgCanvas.setFilterHidden(false)
  }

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
  * Adds/updates the blur filter to the selected element.
  * @param val - number with the new `stdDeviation` blur value
  * @param complete - Whether or not the action should be completed (to add to the undo manager)
  */
  const setBlur = (val: number, complete: boolean): void => {
    const {
      InsertElementCommand, ChangeElementCommand, BatchCommand
    } = svgCanvas.history

    const selectedElements = svgCanvas.getSelectedElements()
    if (svgCanvas.getCurCommand()) {
      finishChange()
      return
    }

    // Looks for associated blur, creates one if not found
    const elem = selectedElements[0]
    if (!elem) {
      return
    }
    val = Number(val) || 0

    // An element wearing the effect composer's filter keeps its effects: the composer takes the blur into that filter
    // (the editor's fx-filter.ts registers itself). Without it the blur is not applied rather than replace the effects.
    if (isComposed(svgCanvas.getRefElem(elem.getAttribute('filter')))) {
      svgCanvas.composedFilterBlur?.(elem, val)
      return
    }

    if (complete) {
      // One step, recorded as a whole: the drawing changes only inside the transaction, so nothing of it can be taken
      // into the state before it by a press or a 'change' event that lands while it is being made
      if (val === 0 && !elem.getAttribute('filter')) return
      svgCanvas.transact('Change blur', () => applyBlur(elem, val))
      return
    }

    const elemId = elem.id
    let filter = svgCanvas.getElement(`${elemId}_blur`)
    svgCanvas.setFilter(filter ?? null)

    const batchCmd = new BatchCommand('Change blur')

    if (val === 0) {
      const oldFilter = elem.getAttribute('filter')
      if (!oldFilter) {
        return
      }
      const changes = { filter: oldFilter }
      elem.removeAttribute('filter')
      batchCmd.addSubCommand(new ChangeElementCommand(elem, changes))
      svgCanvas.addCommandToHistory(batchCmd)
      svgCanvas.setFilter(null)
      svgCanvas.setFilterHidden(true)
      return
    }

    // Ensure blur filter exists.
    if (!filter) {
      const newblur = svgCanvas.buildElementFromJson({
        element: 'feGaussianBlur',
        attr: {
          in: 'SourceGraphic',
          stdDeviation: val
        }
      })
      filter = svgCanvas.buildElementFromJson({
        element: 'filter',
        attr: {
          id: `${elemId}_blur`
        }
      })
      // See applyBlur's matching guard.
      if (!filter || !newblur) return
      filter.append(newblur)
      svgCanvas.findDefs().append(filter)
      svgCanvas.setFilter(filter)
      batchCmd.addSubCommand(new InsertElementCommand(filter))
    }

    const changes = { filter: elem.getAttribute('filter') }
    svgCanvas.changeSelectedAttributeNoUndo('filter', `url(#${filter.id})`)
    batchCmd.addSubCommand(new ChangeElementCommand(elem, changes))
    svgCanvas.setBlurOffsets(filter, val)
    svgCanvas.setCurCommand(batchCmd)

    const blurElem = getFeGaussianBlurElem(filter)
    svgCanvas.undoMgr.beginUndoableChange('stdDeviation', [blurElem as Element])
  }

  // Expose on the instance; svgcanvas.js relies on these attachments rather
  // than importing the functions by name.

  return {
    setBlurNoUndo,
    setBlurOffsets,
    setBlur
  }
}
