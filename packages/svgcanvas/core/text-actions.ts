/**
 * Text edit session: the caret, the selection and the hidden textarea behind them (`verticalMove` / `lineEdge` for area text).
 * @module text-actions
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */

import { NS } from './namespaces.ts'
import { transformPoint, matrixMultiply, getTransformList, transformListToTransform } from './math.ts'
import {
  assignAttributes,
  getTextWithNewlines,
  TEXT_LINE_HEIGHT
} from './dom-utils.ts'
import { TEXT_ASCENT, rowSizeOf } from './text-rows.ts'
import { wordRangeAt, paragraphRangeAt } from './text-select.ts'
import { getBBox as utilsGetBBox } from './bbox-utils.ts'
import { supportsGoodTextCharPos } from '../common/browser.ts'
import { isAreaText, hasEditorRows, rowsOf, softCount } from './text-rows.ts'

import type SvgCanvas from '../svgcanvas.ts'

interface CharBox { x: number, y: number, height: number }
interface Point { x: number, y: number }

/** The text-edit session (`core/text-actions.ts`): the caret, the selection and the hidden textarea behind them. */
export interface TextActionsApi {
  select(target: SVGTextElement, x: number, y: number): void
  start(elem: SVGTextElement): void
  /** The step on top has just placed the text being edited: left empty, the text goes with that step, without a trace. */
  placed(): void
  mouseDown(evt: MouseEvent, mouseTarget: Element, startX: number, startY: number): void
  mouseMove(mouseX: number, mouseY: number): void
  mouseUp(evt: MouseEvent, mouseX: number, mouseY: number): void
  /** Whether the key was handled (only area text is). */
  verticalMove(dir: -1 | 1, extend?: boolean): boolean
  lineEdge(edge: 'start' | 'end', extend?: boolean): boolean
  setCursor(index?: number): void
  /** The characters selected in the edit buffer (a collapsed caret has `start === end`), or null outside text editing. */
  getSelectionRange(): { elem: SVGTextElement, start: number, end: number } | null
  toEditMode(x?: number, y?: number): void
  toSelectMode(selectElem?: boolean | Element): void
  /** Run a change of the edited text's content; all of one editing session's changes are one undo step. */
  recordTyping(change: () => void): void
  /**
   * The drawing is about to move through its history: end the editing session, whose buffer would be stale after it.
   * @returns whether that took the newest step back (a placement left empty), which is what an undo was about to do
   */
  endForHistory(): boolean
  /** The selection changed: an edit whose text is no longer the selection ends (once the change is complete). */
  selectionChanged(): void
  setInputElem(elem: HTMLTextAreaElement): void
  clear(): void
  init(inputElem?: Element): void
}

export const createTextActions = (canvas: SvgCanvas): TextActionsApi => {
  const svgCanvas = canvas // per-instance; the TextActions class below closes over it

  /**
 * Group: Text edit functions
 * Functions relating to editing text elements.
 * @class TextActions
 * @memberof module:svgcanvas.SvgCanvas#
 */
  class TextActions {
    #curtext: SVGTextElement | null = null
    #textinput: HTMLTextAreaElement | null = null
    #cursor: SVGLineElement | null = null
    #selblock: SVGPathElement | null = null
    #blinker: ReturnType<typeof setInterval> | null = null
    #chardata: CharBox[] = [] // per textarea-caret-position: { x, y(row top), height }
    #textbb: { x: number, y: number, width: number, height: number } | null = null // , transbb;
    #matrix: SVGMatrix | null = null
    #lastX: number | null = null
    #lastY: number | null = null
    #clicks = 0 // presses in a row on the text (a double press selects a word, a triple one the paragraph)
    #lastDownAt = 0
    #dragLocked = false // a multi-press chose the selection: the drag and release that follow must not undo it
    #typingStep: number | null = null // the serial of the undo step holding this editing session's typing
    #placedStep: number | null = null // the serial of the undo step that placed the text being edited
    #settling = false // a check of the session against the selection is queued

    constructor () {
      // The text being edited shows a text cursor: a mark on the interaction sheet (roadmap R11), never an inline style on
      // the <text>, which would be saved with the drawing.
      svgCanvas.interactionStyle.mark('text-editing',
        () => svgCanvas.getCurrentMode() === 'textedit' && this.#curtext?.isConnected ? [this.#curtext] : [], 'cursor: text')
    }

    /**
   * Get the accumulated transformation matrix from the element up to the SVG content element.
   * This includes transforms from all parent groups, fixing the issue where text cursor
   * appears in the wrong position when editing text inside a transformed group.
   * @param elem - The element to get the accumulated matrix for
   * @returns The accumulated transformation matrix, or null if none
   */
    #getAccumulatedMatrix = (elem: Element): SVGMatrix | null => {
      const svgContent = svgCanvas.getSvgContent()
      const matrices: SVGMatrix[] = []

      let current: Element | null = elem
      while (current && current !== svgContent && current.nodeType === 1) {
        const tlist = getTransformList(current)
        if (tlist && tlist.numberOfItems > 0) {
          const matrix = transformListToTransform(tlist).matrix
          matrices.unshift(matrix) // Add to beginning to maintain correct order
        }
        current = current.parentNode as Element | null
      }

      if (matrices.length === 0) {
        return null
      }

      if (matrices.length === 1) {
        return matrices[0]
      }

      // Multiply all matrices together
      return matrixMultiply(...matrices)
    }

    #setCursor = (index: number | undefined = undefined): void => {
      const input = this.#textinput
      if (!input) return
      const empty = input.value === ''
      input.focus()

      if (index === undefined) {
        if (empty) {
          index = 0
        } else {
          if (input.selectionEnd !== input.selectionStart) {
            return
          }
          index = input.selectionEnd
        }
      }

      const charbb = this.#chardata[index] ?? this.#chardata[this.#chardata.length - 1]
      if (!empty) {
        input.setSelectionRange(index, index)
      }
      let cursor = svgCanvas.getElement('text_cursor') as SVGLineElement | null | undefined
      if (!cursor) {
        cursor = document.createElementNS(NS.SVG, 'line')
        assignAttributes(cursor, {
          id: 'text_cursor',
          stroke: '#333',
          'stroke-width': 1,
          // the caret is drawn where the press was: taking the release, it would read as a click off the text and end the edit
          style: 'pointer-events:none'
        })
        const parentGroup = svgCanvas.getElement('selectorParentGroup') as Element
        parentGroup.append(cursor)
      }
      this.#cursor = cursor

      if (!this.#blinker) {
        this.#blinker = setInterval(() => {
          const line = this.#cursor
          if (!line) return
          const show = line.getAttribute('display') === 'none'
          line.setAttribute('display', show ? 'inline' : 'none')
        }, 600)
      }

      const startPt = this.#ptToScreen(charbb.x, charbb.y)
      const endPt = this.#ptToScreen(charbb.x, charbb.y + charbb.height)

      assignAttributes(cursor, {
        x1: startPt.x,
        y1: startPt.y,
        x2: endPt.x,
        y2: endPt.y,
        visibility: 'visible',
        display: 'inline'
      })

      if (this.#selblock) {
        this.#selblock.setAttribute('d', '')
      }
    }

    #setSelection = (start: number, end: number, skipInput?: boolean): void => {
      if (start === end) {
        this.#setCursor(end)
        return
      }

      if (!skipInput) {
        this.#textinput?.setSelectionRange(start, end)
      }

      let selblock = svgCanvas.getElement('text_selectblock') as SVGPathElement | null | undefined
      if (!selblock) {
        selblock = document.createElementNS(NS.SVG, 'path')
        assignAttributes(selblock, {
          id: 'text_selectblock',
          fill: 'green',
          opacity: 0.5,
          style: 'pointer-events:none'
        })
        const parentGroup = svgCanvas.getElement('selectorParentGroup') as Element
        parentGroup.append(selblock)
      }
      this.#selblock = selblock

      this.#cursor?.setAttribute('visibility', 'hidden')

      // Highlight the selection as one quad per row it spans. Consecutive caret
      // positions on the same row share a `y`; a change in `y` marks a row break.
      const cd = this.#chardata
      const quad = (e0: CharBox, e1: CharBox): string => {
        const tl = this.#ptToScreen(e0.x, e0.y)
        const tr = this.#ptToScreen(e1.x, e1.y)
        const bl = this.#ptToScreen(e0.x, e0.y + e0.height)
        const br = this.#ptToScreen(e1.x, e1.y + e1.height)
        return `M${tl.x},${tl.y} L${tr.x},${tr.y} ${br.x},${br.y} ${bl.x},${bl.y}z `
      }
      let dstr = ''
      let runStart = start
      for (let k = start + 1; k <= end; k++) {
        const rowBreak = (k === end) || (cd[k].y !== cd[k - 1].y)
        if (rowBreak) {
          const runEnd = (k === end) ? end : (k - 1)
          dstr += quad(cd[runStart], cd[runEnd])
          runStart = k
        }
      }

      assignAttributes(selblock, {
        d: dstr,
        display: 'inline'
      })
    }

    #getIndexFromPoint = (mouseX: number, mouseY: number): number => {
      const cd = this.#chardata
      // No content, so return 0
      if (!cd || cd.length <= 1) {
        return 0
      }
      // Pick the caret position nearest the point. Vertical (row) distance is
      // weighted strongly over horizontal so a click lands on the clicked row
      // first, then the closest caret within it. This is row-aware, so multiline
      // text resolves clicks to the correct line.
      let best = 0
      let bestScore = Infinity
      for (let k = 0; k < cd.length; k++) {
        const e = cd[k]
        let vdist = 0
        if (mouseY < e.y) { vdist = e.y - mouseY } else if (mouseY > e.y + e.height) { vdist = mouseY - (e.y + e.height) }
        const score = vdist * 1000 + Math.abs(e.x - mouseX)
        if (score < bestScore) {
          bestScore = score
          best = k
        }
      }
      return best
    }

    #setCursorFromPoint = (mouseX: number, mouseY: number): void => {
      this.#setCursor(this.#getIndexFromPoint(mouseX, mouseY))
    }

    #setEndSelectionFromPoint = (x: number, y: number, apply?: boolean): void => {
      const i1 = this.#textinput?.selectionStart ?? 0
      const i2 = this.#getIndexFromPoint(x, y)

      const start = Math.min(i1, i2)
      const end = Math.max(i1, i2)
      this.#setSelection(start, end, !apply)
    }

    #screenToPt = (xIn: number, yIn: number): Point => {
      const out = {
        x: xIn,
        y: yIn
      }
      const zoom = svgCanvas.getZoom()
      out.x /= zoom
      out.y /= zoom

      if (this.#matrix) {
        const pt = transformPoint(out.x, out.y, this.#matrix.inverse())
        out.x = pt.x
        out.y = pt.y
      }

      return out
    }

    #ptToScreen = (xIn: number, yIn: number): Point => {
      const out = {
        x: xIn,
        y: yIn
      }

      if (this.#matrix) {
        const pt = transformPoint(out.x, out.y, this.#matrix)
        out.x = pt.x
        out.y = pt.y
      }
      const zoom = svgCanvas.getZoom()
      out.x *= zoom
      out.y *= zoom

      return out
    }

    /** Select by the press count: a word, then the paragraph, then everything. */
    #selectByClicks = (index: number, count: number): void => {
      const input = this.#textinput
      if (!input) return
      const value = input.value
      const [a, b] = count === 2 ? wordRangeAt(value, index) : count === 3 ? paragraphRangeAt(value, index) : [0, value.length]
      this.#setSelection(a, b)
    }

    select (target: SVGTextElement, x: number, y: number): void {
      this.#curtext = target
      svgCanvas.textActions.toEditMode(x, y)
    }

    start (elem: SVGTextElement): void {
      this.#curtext = elem
      svgCanvas.textActions.toEditMode()
    }

    mouseDown (_evt: MouseEvent, _mouseTarget: Element, startX: number, startY: number): void {
      const pt = this.#screenToPt(startX, startY)

      this.#textinput?.focus()
      this.#setCursorFromPoint(pt.x, pt.y)
      const now = Date.now()
      const near = this.#lastX !== null && Math.abs(startX - this.#lastX) < 5 && Math.abs(startY - (this.#lastY ?? 0)) < 5
      this.#clicks = now - this.#lastDownAt < 400 && near ? Math.min(this.#clicks + 1, 4) : 1
      this.#lastDownAt = now
      this.#dragLocked = this.#clicks >= 2
      if (this.#dragLocked) this.#selectByClicks(this.#getIndexFromPoint(pt.x, pt.y), this.#clicks)
      this.#lastX = startX
      this.#lastY = startY

    // TODO: Find way to block native selection
    }

    mouseMove (mouseX: number, mouseY: number): void {
      if (this.#dragLocked) return
      const pt = this.#screenToPt(mouseX, mouseY)
      this.#setEndSelectionFromPoint(pt.x, pt.y)
    }

    mouseUp (evt: MouseEvent, mouseX: number, mouseY: number): void {
      if (this.#dragLocked) {
        this.#dragLocked = false
        return
      }
      const pt = this.#screenToPt(mouseX, mouseY)

      this.#setEndSelectionFromPoint(pt.x, pt.y, true)

      // TODO: Find a way to make this work: Use transformed BBox instead of evt.target
      // if (lastX === mouseX && lastY === mouseY
      //   && !rectsIntersect(transbb, {x: pt.x, y: pt.y, width: 0, height: 0})) {
      //   svgCanvas.textActions.toSelectMode(true);
      // }

      // A release on one of the text's own rows (a multi-line text is hit on a <tspan>) is a click on the text, not off it.
      const onText = evt.target === this.#curtext || (evt.target instanceof Node && Boolean(this.#curtext?.contains(evt.target)))
      if (
        !onText &&
      mouseX < (this.#lastX ?? 0) + 2 &&
      mouseX > (this.#lastX ?? 0) - 2 &&
      mouseY < (this.#lastY ?? 0) + 2 &&
      mouseY > (this.#lastY ?? 0) - 2
      ) {
        svgCanvas.textActions.toSelectMode(true)
      }
    }

    /**
   * Move the caret one drawn row up (-1) or down (1). The edit buffer has no idea where an area text wraps, so
   * the textarea's own ArrowUp / ArrowDown would jump a whole paragraph; this picks the caret position nearest
   * the same x in the neighbouring row instead (past the first / last row it goes to the start / end).
   * @param extend Shift: grow the selection from its anchor
   * @returns Whether the key was handled (only area text is)
   */
    verticalMove (dir: -1 | 1, extend = false): boolean {
      const text = this.#curtext
      const input = this.#textinput
      if (!text || !input || !isAreaText(text) || !this.#chardata.length) { return false }
      const cd = this.#chardata
      const backward = input.selectionDirection === 'backward'
      const head = Math.min(backward ? input.selectionStart : input.selectionEnd, cd.length - 1)
      const anchor = backward ? input.selectionEnd : input.selectionStart
      const ys = [...new Set(cd.map((c) => c.y))]
      const row = ys.indexOf(cd[head].y) + dir
      let target: number
      if (row < 0) {
        target = 0
      } else if (row >= ys.length) {
        target = cd.length - 1
      } else {
        target = cd.findIndex((c) => c.y === ys[row])
        for (let i = target; i < cd.length && cd[i].y === ys[row]; i++) {
          if (Math.abs(cd[i].x - cd[head].x) < Math.abs(cd[target].x - cd[head].x)) { target = i }
        }
      }
      this.#moveCaret(target, anchor, extend)
      return true
    }

    /**
   * Home / End by drawn row: the textarea's own would go to the start / end of the whole paragraph. A row's caret
   * positions are the consecutive ones that share its y (the end of a soft row includes the spaces the break swallowed).
   * @param extend Shift: grow the selection from its anchor
   * @returns Whether the key was handled (only area text is)
   */
    lineEdge (edge: 'start' | 'end', extend = false): boolean {
      const text = this.#curtext
      const input = this.#textinput
      if (!text || !input || !isAreaText(text) || !this.#chardata.length) { return false }
      const cd = this.#chardata
      const backward = input.selectionDirection === 'backward'
      const head = Math.min(backward ? input.selectionStart : input.selectionEnd, cd.length - 1)
      const anchor = backward ? input.selectionEnd : input.selectionStart
      let target = head
      if (edge === 'start') {
        while (target > 0 && cd[target - 1].y === cd[head].y) { target-- }
      } else {
        while (target < cd.length - 1 && cd[target + 1].y === cd[head].y) { target++ }
      }
      this.#moveCaret(target, anchor, extend)
      return true
    }

    /**
   * @param target caret position to move to
   * @param anchor the selection's fixed end
   * @param extend keep the anchor (a selection) instead of collapsing onto `target`
   */
    #moveCaret (target: number, anchor: number, extend: boolean): void {
      const from = extend ? anchor : target
      this.#textinput?.setSelectionRange(Math.min(from, target), Math.max(from, target), target < from ? 'backward' : 'forward')
      this.init()
    }

    selectionChanged (): void {
      if (this.#settling || svgCanvas.getCurrentMode() !== 'textedit') return
      this.#settling = true
      // later, not now: entering the group a text is in empties the selection and selects the text again
      queueMicrotask(() => {
        this.#settling = false
        if (svgCanvas.getCurrentMode() !== 'textedit') return
        const [first, ...more] = svgCanvas.getSelectedElements().filter(Boolean)
        // (Gecko swaps a turned text for a clone, which keeps the id)
        const same = first && (first === this.#curtext || (!this.#curtext?.isConnected && first.id === this.#curtext?.id))
        if (!same || more.length) this.toSelectMode()
      })
    }

    setCursor (index?: number): void {
      // (the text setters ask after any change: outside an edit the buffer must not take the keyboard)
      if (svgCanvas.getCurrentMode() !== 'textedit') return
      this.#setCursor(index)
    }

    getSelectionRange (): { elem: SVGTextElement, start: number, end: number } | null {
      const elem = this.#curtext
      const input = this.#textinput
      if (!elem || !input) return null
      return { elem, start: input.selectionStart, end: input.selectionEnd }
    }

    toEditMode (x?: number, y?: number): void {
      this.#clicks = 1 // the press that entered editing counts: a quick second press selects a word
      this.#lastDownAt = Date.now()
      this.#lastX = x ?? null
      this.#lastY = y ?? null
      svgCanvas.setCurrentMode('textedit')
      this.#typingStep = null
      this.#placedStep = null
      svgCanvas.selectorManager.requestSelector(this.#curtext).showGrips(false)
      // Make selector group accept clicks
      /* const selector = */ svgCanvas.selectorManager.requestSelector(this.#curtext) // Do we need this? Has side effect of setting lock, so keeping for now, but next line wasn't being used
      // const sel = selector.selectorRect;

      svgCanvas.textActions.init()

      svgCanvas.interactionStyle.refresh()

      // if (supportsEditableText()) {
      //   curtext.setAttribute('editable', 'simple');
      //   return;
      // }

      if (arguments.length === 0) {
        this.#setCursor()
      } else {
        const pt = this.#screenToPt(x as number, y as number)
        this.#setCursorFromPoint(pt.x, pt.y)
      }
    }

    /** The serial of the newest applied step. */
    #topStep (): number | undefined {
      return svgCanvas.undoMgr.getHistory().steps[svgCanvas.undoMgr.getUndoStackSize() - 1]?.serial
    }

    placed (): void {
      this.#placedStep = this.#topStep() ?? null
    }

    recordTyping (change: () => void): void {
      const before = this.#topStep()
      change()
      if (svgCanvas.getCurrentMode() !== 'textedit' || this.#topStep() === before) return
      this.#foldIntoTypingStep()
      this.#typingStep = this.#topStep() ?? null
    }

    /** The step on top joins this session's typing step, when that is the one right below it. */
    #foldIntoTypingStep (): void {
      if (this.#typingStep === null) return
      const { undoMgr } = svgCanvas
      if (undoMgr.getHistory().steps[undoMgr.getUndoStackSize() - 2]?.serial === this.#typingStep) undoMgr.mergeTop()
    }

    endForHistory (): boolean {
      if (svgCanvas.getCurrentMode() !== 'textedit') return false
      const before = this.#topStep()
      const placing = this.#placedStep !== null && before === this.#placedStep
      // a text just placed and still empty goes only with its placement: deleting it here would be a step, and the one the
      // undo takes back
      this.toSelectMode(undefined, svgCanvas.getTextFreshCreate() && !placing)
      return placing && this.#topStep() !== before
    }

    /**
   * @fires module:svgcanvas.SvgCanvas#event:selected
   */
    toSelectMode (selectElem?: boolean | Element, keepEmpty = false): void {
    // Lock mode: a freshly-placed text re-arms the text tool instead of
    // dropping back to select, so the user can place several texts in a row.
    // Use setCurrentMode (not setMode) to avoid re-entering textActions.clear().
      const relock = svgCanvas.getToolLocked() && svgCanvas.getTextFreshCreate()
      const text = this.#curtext
      // what was selected in the edited text's place (a command moved the selection while it was being edited)
      const others = () => svgCanvas.getSelectedElements().filter((el) => el && el !== text && el.isConnected)
      const movedOn = !selectElem && others().length > 0
      svgCanvas.setCurrentMode(relock ? 'text' : 'select')

      // Text-editing a text element inside a group is entered implicitly (the
      // double-click that reaches the text also drills into the group), so the
      // user does not think of themselves as "inside" that group once done
      // editing (the editor ends this edit before it changes level,
      // contextBreadcrumb.ts). Left alone, currentGroup (and the siblings dimmed/disabled by setContext())
      // stays stuck that way, and the next new shape drawn silently lands
      // inside that stale group instead of the current layer. Mirrors the
      // identical fix in path-actions.js's toSelectMode(). Drawing inside a shape and editing a mask are contexts the user
      // entered on purpose, and they stay (core/draw-inside.ts, core/mask-edit.ts).
      // (leaving would drop a selection that has moved on)
      if (!relock && !movedOn && svgCanvas.getCurrentGroup() && !svgCanvas.drawInside?.active() && !svgCanvas.clipMask?.editedMask()) {
        svgCanvas.leaveContext()
      }

      clearInterval(this.#blinker ?? undefined)
      this.#blinker = null
      if (this.#selblock) {
        this.#selblock.setAttribute('display', 'none')
      }
      if (this.#cursor) {
        this.#cursor.setAttribute('visibility', 'hidden')
      }
      svgCanvas.interactionStyle.refresh()

      if (selectElem && !relock) {
        svgCanvas.clearSelection()

        const curtext = this.#curtext as Element
        svgCanvas.call('selected', [curtext])
        svgCanvas.addToSelection([curtext], true)
      }
      if (text?.isConnected && !keepEmpty && !getTextWithNewlines(text).length) {
      // No content (not even blank rows), so delete the text: it, whatever is selected by now
        const keep = others()
        // placed and left empty, with nothing done since: the placement is taken back, so no step keeps an invisible text for
        // an undo to bring back (VectorCraft's `text.discardEmpty`)
        const placing = this.#placedStep !== null && this.#topStep() === this.#placedStep
        if (placing && !svgCanvas.inTransaction()) {
          svgCanvas.undoMgr.undo()
          svgCanvas.undoMgr.discardRedo()
          svgCanvas.clearSelection()
        } else {
          const selected = svgCanvas.getSelectedElements().filter(Boolean)
          if (selected.length !== 1 || selected[0] !== text) svgCanvas.selectOnly([text])
          svgCanvas.deleteSelectedElements()
          // erasing a text's content and so the text is one step: an undo brings both back
          this.#foldIntoTypingStep()
        }
        if (keep.length) svgCanvas.addToSelection(keep, true)
      }
      this.#typingStep = null
      this.#placedStep = null

      this.#textinput?.blur()

      this.#curtext = null
      svgCanvas.setTextFreshCreate(false)

    // if (supportsEditableText()) {
    //   curtext.removeAttribute('editable');
    // }
    }

    setInputElem (elem: HTMLTextAreaElement): void {
      this.#textinput = elem
    }

    clear (): void {
      if (svgCanvas.getCurrentMode() === 'textedit') {
        svgCanvas.textActions.toSelectMode()
      }
    }

    /**
   * @param _inputElem Not in use
   */
    init (_inputElem?: Element): void {
      let text = this.#curtext
      const input = this.#textinput
      if (!text || !input) {
        return
      }

      if (!text.parentNode) {
      // Result of the ffClone, need to get correct element
        const selectedElements = svgCanvas.getSelectedElements()
        text = selectedElements[0] as SVGTextElement
        this.#curtext = text
        svgCanvas.selectorManager.requestSelector(text).showGrips(false)
      }

      // The edit buffer (a <textarea>) is the source of truth for line breaks —
      // its value carries the `\n`s that the rendered SVG (one <tspan> per row)
      // does not. `chardata` is therefore indexed by *textarea caret position*.
      const value = input.value
      const len = value.length

      const textbb = this.#textbb = utilsGetBBox(text)

      // Calculate accumulated transform matrix including all parent groups
      // This fixes the issue where text cursor appears in wrong position
      // when editing text inside a group with transforms
      this.#matrix = this.#getAccumulatedMatrix(text)

      input.focus()

      // Row geometry. tspans are positioned at absolute `y = textY + row*lineH`
      // (see utilities.setMultilineText) so per-row baselines are exactly
      // computable — no need to read each rendered glyph's y.
      const fontSize = parseFloat(window.getComputedStyle(text).fontSize) ||
      parseFloat(text.getAttribute('font-size') ?? '') || 16
      const lineHeight = fontSize * TEXT_LINE_HEIGHT
      const ascent = fontSize * 0.8
      const cursorHeight = fontSize
      let row0Baseline = parseFloat(text.getAttribute('y') ?? '')
      if (isNaN(row0Baseline)) {
        row0Baseline = (textbb?.y ?? 0) + ascent
      }
      const rowTop = (row: number) => row0Baseline + row * lineHeight - ascent

      // Anchor x for blank rows / empty text — the row's reference point, which
      // is the (shared) tspan x = text x attribute.
      let anchorX = parseFloat(text.getAttribute('x') ?? '')
      if (isNaN(anchorX)) {
        anchorX = (textbb?.x ?? 0) + (textbb?.width ?? 0) / 2
      }

      // Phase 1: gather rendered glyph x-extents (no newlines in this index space).
      const renderedLen = text.getNumberOfChars
        ? text.getNumberOfChars()
        : (text.textContent ?? '').length
      const goodPos = supportsGoodTextCharPos()
      const zoom = svgCanvas.getZoom()
      const glyph: Array<{ x0: number, x1: number }> = new Array(renderedLen)
      for (let s = 0; s < renderedLen; s++) {
        const start = text.getStartPositionOfChar(s)
        const end = text.getEndPositionOfChar(s)
        let x0 = start.x
        let x1 = end.x
        if (!goodPos) {
          const offset = svgCanvas.contentW * zoom
          x0 = (x0 - offset) / zoom
          x1 = (x1 - offset) / zoom
        }
        glyph[s] = { x0, x1 }
      }

      const rows = isAreaText(text) || hasEditorRows(text) ? rowsOf(text) : []
      if (rows.length) {
        // Rows: each is a tspan with its own baseline and size; a soft break stands for the spaces it swallowed, a hard one
        // for the newline.
        const chardata: CharBox[] = new Array(len + 1)
        let k = 0
        let s = 0
        let lastX = anchorX
        rows.forEach((tspan, r) => {
          const text = tspan.textContent ?? ''
          const rowSize = rowSizeOf(tspan, fontSize)
          const top = (parseFloat(tspan.getAttribute('y') ?? '') || row0Baseline) - TEXT_ASCENT * rowSize
          const rowX = parseFloat(tspan.getAttribute('x') ?? '')
          const box = (x: number): CharBox => ({ x, y: top, height: rowSize })
          for (let j = 0; j < text.length; j++) {
            lastX = glyph[s + j] ? glyph[s + j].x0 : lastX
            chardata[k + j] = box(lastX)
          }
          const endX = text.length && glyph[s + text.length - 1]
            ? glyph[s + text.length - 1].x1
            : (isNaN(rowX) ? anchorX : rowX)
          chardata[k + text.length] = box(endX)
          lastX = endX
          const next = rows[r + 1]
          if (next) {
            const swallowed = softCount(next) ?? 1 // a hard break swallows the newline
            for (let j = 1; j < swallowed; j++) chardata[k + text.length + j] = box(endX)
            k += text.length + swallowed
          }
          s += text.length
        })
        if (!rows.length) chardata[0] = { x: anchorX, y: rowTop(0), height: cursorHeight }
        for (let i = 0; i <= len; i++) {
          if (!chardata[i]) chardata[i] = chardata[i - 1] ?? { x: anchorX, y: rowTop(0), height: cursorHeight }
        }
        this.#chardata = chardata
        this.#setSelection(input.selectionStart, input.selectionEnd, true)
        return
      }

      // Phase 2: walk the textarea value, producing a caret box per position.
      const chardata: CharBox[] = new Array(len + 1)
      let s = 0 // rendered char index
      let row = 0
      let rowStartS = 0 // value of `s` at the start of the current row
      for (let k = 0; k <= len; k++) {
        const ch = k < len ? value[k] : undefined
        let x: number
        if (ch !== undefined && ch !== '\n') {
        // caret sits at the left edge of a rendered char
          x = glyph[s] ? glyph[s].x0 : anchorX
        } else if (s > rowStartS && glyph[s - 1]) {
        // caret at the end of a non-empty row (before a `\n` or end of text)
          x = glyph[s - 1].x1
        } else {
        // empty row
          x = anchorX
        }
        chardata[k] = { x, y: rowTop(row), height: cursorHeight }

        if (ch !== undefined && ch !== '\n') {
          s++
        } else if (ch === '\n') {
          row++
          rowStartS = s
        }
      }
      this.#chardata = chardata

      this.#setSelection(input.selectionStart, input.selectionEnd, true)
    }
  }

  return new TextActions()
}
