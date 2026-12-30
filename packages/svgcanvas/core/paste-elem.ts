// paste-elem.js — Paste handler
import { withoutActiveContent } from './sanitize.ts'
import { remapJsonReferences } from './id-refs.ts'
import { getGroupDetachTarget, enterPasted, fadeForGroups, pointInFrame } from './group-detach.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { SVGElementJSON } from '../svgcanvas.ts'

/** The members `paste-elem.ts` gives its canvas. */
export interface PasteElemApi {
  pasteElements(type?: string, x?: number, y?: number, data?: unknown[]): void
  /** Leave the entered groups that what comes from outside the drawing does not land in: as a paste, it goes to the layer (or the mask / Draw Inside space). */
  leaveGroupForPaste(): void
  /** Centre shapes just imported from outside the drawing, still selected, on a document point, as a paste lands. */
  placeImported(els: Element[], x: number, y: number): void
}

/**
* Reentrant init: `pasteElements` is created per-instance, closed over this
* canvas, so several editors can coexist in one realm.
*/
export const createPasteElem = (canvas: SvgCanvas): PasteElemApi => {
  const svgCanvas = canvas

  // Tracks consecutive pastes of the same clipboard content so repeated
  // Ctrl/Cmd+V presses cascade down-right like the Duplicate button instead
  // of stacking every copy on the exact same point. Reset whenever the
  // clipboard content changes (a fresh copy) or a "paste in place" occurs.
  let lastPasteSignature: string | null = null
  let pasteStreak = 0
  const PASTE_STREAK_STEP = 20

  /**
* @param type `'point'` pastes at (`x`, `y`); `'in_place'` where it was copied; `'in_front'` / `'in_back'` where it was copied and
*   stacked directly in front of / behind the selection, in the selection's own parent (as `'in_place'` with nothing selected);
*   omitted at the last click
* @param x Expected if type is "point"
* @param y Expected if type is "point"
* @param data Already-parsed clipboard contents (e.g. from a native `paste` event's `e.clipboardData`). When
*   omitted, falls back to the sessionStorage snapshot written by the last `copySelectedElements()` call
*   — used by paths with no `ClipboardEvent` in hand (context-menu Paste, favorite-action Paste).
*/
  /** Move the selected `els`, which share a parent, together so their box is centred on the drawing's point (`x`, `y`). */
  const centreSelected = (els: Element[], x: number, y: number): void => {
    const bbox = svgCanvas.getStrokedBBoxDefaultVisible(els)
    const parent = els[0]?.parentElement
    if (!bbox || !parent || !Number.isFinite(x) || !Number.isFinite(y)) return
    // the box and the move are in the parent's numbers: a moved Draw Inside group, or a turned object's mask, has its own
    const to = pointInFrame(parent, x, y)
    svgCanvas.moveSelectedElements(els.map(() => to.x - (bbox.x + bbox.width / 2)), els.map(() => to.y - (bbox.y + bbox.height / 2)), false)
  }

  /** Put what was just imported from outside the drawing (selected, in page numbers) where a paste goes: centred on (`x`, `y`). */
  const placeImported = (els: Element[], x: number, y: number): void => {
    for (const el of els) enterPasted(el, null) // the groups it landed in apply their transform to it: take that off first
    centreSelected(els, x, y)
  }

  const pasteElementsMethod = (type?: string, x?: number, y?: number, data?: unknown[]): void => {
    let clipb = data as SVGElementJSON[] | undefined
    if (!Array.isArray(clipb)) {
      const rawClipboard = sessionStorage.getItem(svgCanvas.getClipboardID())
      try {
        clipb = JSON.parse(rawClipboard as string)
      } catch {
        return
      }
    }
    if (!Array.isArray(clipb) || !clipb.length) return
    // built with createElement, so a handler or script in the text would run: whoever wrote the clipboard
    clipb = withoutActiveContent(clipb)
    if (!clipb.length) return

    const signature = JSON.stringify(clipb)
    const stacked = type === 'in_front' || type === 'in_back'
    if (type === 'in_place' || stacked) {
      pasteStreak = 0
    } else if (signature === lastPasteSignature) {
      pasteStreak++
    } else {
      pasteStreak = 0
    }
    lastPasteSignature = signature

    const pasted: Element[] = []
    // const drawing = getCurrentDrawing();
    /** Maps past ID (on attribute) to current ID. */
    const changedIDs: Record<string, string> = {}

    // Recursively replace IDs and record the changes
    const checkIDs = (elem: SVGElementJSON): void => {
      if (elem.attr?.id) {
      // Keep the copied element's own id prefix (e.g. `ellipse_1` → `ellipse_2`)
      // rather than forcing the default `svg_`; the trailing number is bumped to
      // the next free value so no duplicate id is ever produced.
        const prefix = String(elem.attr.id).replace(/\d+$/, '') || 'svg_'
        changedIDs[elem.attr.id] = svgCanvas.getNextIdWithPrefix(prefix)
        elem.attr.id = changedIDs[elem.attr.id]
      }
      if (elem.children) elem.children.forEach((child) => checkIDs(child))
    }
    clipb.forEach((elem) => checkIDs(elem))

    // Update any internal references in the clipboard to match the new IDs.
    clipb.forEach((elem) => remapJsonReferences(elem, changedIDs))

    // Referenced paint servers (gradients/filters/…) carried alongside the copy.
    // Recreate them in <defs> *first* so the pasted shapes' url(#…) references
    // resolve immediately.
    const defsEntries = clipb.filter((e) => e?._defs)
    const elemEntries = clipb.filter((e) => e && !e._defs)

    // Everything below is built detached and handed to the model: one step, and the renderer puts it in the DOM
    const tx = svgCanvas.beginTransaction('Paste elements')
    const withId = (elem: SVGElementJSON): SVGElementJSON => ({ ...elem, attr: { ...elem.attr, id: elem.attr?.id ?? svgCanvas.getNextId() } })
    const looseDefs = defsEntries.map((elem) => svgCanvas.buildElementFromJson(withId(elem))).filter((el): el is Element => Boolean(el))
    if (looseDefs.length) svgCanvas.insertLooseElements(looseDefs.map((el) => ({ parent: svgCanvas.findDefs(), el })), 'Paste elements')

    // If pasting while isolated inside a group, the copies go to the layer: a paste — unlike drawing — should always
    // produce independent top-level content (and the group is left, below). Where each goes is what the clipboard says
    // of its source (`_frame`), not the frame of the group being edited now.
    // Pasting in front of / behind the selection puts the copies in the selection's own parent, next to it
    const reference = stacked
      ? svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el?.parentNode))
        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      : []
    const stackAt = reference.length
      ? type === 'in_front'
        ? { parent: reference[reference.length - 1].parentNode as Element, before: reference[reference.length - 1].nextElementSibling }
        : { parent: reference[0].parentNode as Element, before: reference[0] as Element | null }
      : null
    const currentGroup = svgCanvas.getCurrentGroup()
    const detachTarget = currentGroup && !stackAt ? getGroupDetachTarget(currentGroup) : null

    // Move elements to lastClickPoint
    if (!elemEntries.length) { tx.cancel(); return }
    const container = stackAt ? stackAt.parent : detachTarget ? detachTarget.targetParent : (currentGroup || svgCanvas.getDrawing().getTargetLayerGroup())
    const frames = new Map(elemEntries.map((elem) => [String(elem.attr?.id), elem._frame]))
    const loose = [...elemEntries].reverse()
      .map((elem) => svgCanvas.buildElementFromJson(withId(elem)))
      .filter((el): el is Element => Boolean(el))
    if (stackAt) for (const el of loose) fadeForGroups(el, stackAt.parent)
    const inserted = svgCanvas.insertLooseElements(loose.map((el) => ({ parent: container as Element, el, before: stackAt?.before })), 'Paste elements')
    for (const copy of inserted) {
      enterPasted(copy, frames.get(copy.id)) // measuring needs the element in the drawing
      pasted.push(copy)
    }

    if (!pasted.length) { tx.cancel(); return }
    svgCanvas.leaveContextIfOutside(pasted)
    svgCanvas.selectOnly(pasted, true) // show grips so the pasted element is ready to resize

    if (type !== 'in_place' && !stacked) {
      let ctrX: number | undefined
      let ctrY: number | undefined

      if (!type) {
        ctrX = svgCanvas.getLastClickPoint('x')
        ctrY = svgCanvas.getLastClickPoint('y')
      } else if (type === 'point') {
        ctrX = x
        ctrY = y
      }

      const streakOffset = pasteStreak * PASTE_STREAK_STEP
      if (typeof ctrX === 'number' && typeof ctrY === 'number') centreSelected(pasted, ctrX + streakOffset, ctrY + streakOffset)
    }

    tx.commit()
    svgCanvas.call('changed', pasted)
  }

  const leaveGroupForPaste = (): void => {
    const group = svgCanvas.getCurrentGroup()
    if (!group) return
    const { targetParent } = getGroupDetachTarget(group)
    if (targetParent === group) return
    // a layer is no context to enter; anything else it stops at is an editing space the user stays in
    if ((targetParent.parentElement as Element | null) === svgCanvas.getSvgContent()) svgCanvas.leaveContext()
    else svgCanvas.setContext(targetParent)
  }

  return {
    pasteElements: pasteElementsMethod,
    leaveGroupForPaste,
    placeImported
  }
}
