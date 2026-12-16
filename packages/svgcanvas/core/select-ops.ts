/**
 * Selection commands over the current editing scope (the entered group, or the layer, or every visible layer in All Layers
 * mode): invert the selection, step to the next object above or below the selection in the stacking order, and select every
 * object of a kind (open paths, text, groups, clipped objects, images, stray empty objects). They only change the selection;
 * nothing is recorded in the undo history. VectorCraft's Select menu (`select.inverse`, `select.nextAbove`,
 * `select.object.*`) is the model.
 * @module select-ops
 * @license MIT
 */
import { isObjectLocked } from './object-state.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** The kinds of object `byKind` can select. */
export type SelectKind = 'open-paths' | 'text' | 'groups' | 'masked' | 'images' | 'strays'
export const SELECT_KINDS: readonly SelectKind[] = Object.freeze(['open-paths', 'text', 'groups', 'masked', 'images', 'strays'])

const OPEN_LINE_TAGS = new Set(['line', 'polyline'])

/**
 * `el` is an open line or path: a `<line>` / `<polyline>` never encloses an area, and a `<path>` does only when closed (its
 * data ends in Z). Used to tell a line (whose box is mostly empty) from a closed shape.
 */
export const isOpenShape = (el: Element | null | undefined): boolean => {
  if (!el) return false
  if (OPEN_LINE_TAGS.has(el.tagName)) return true
  if (el.tagName !== 'path') return false
  const d = (el.getAttribute('d') || '').trim()
  return d !== '' && !/[Zz]\s*$/.test(d)
}

/** A path that is only a move (a point with nothing drawn), an empty group or an empty text: nothing to see or hit. */
const isStray = (el: Element): boolean => {
  switch (el.tagName) {
    // no drawing command after the opening move (or no data at all)
    case 'path': return !/[LlHhVvCcSsQqTtAa]/.test(el.getAttribute('d') ?? '')
    case 'g': return el.children.length === 0
    case 'text': return (el.textContent ?? '').trim() === ''
    default: return false
  }
}

const KIND_TESTS: Record<SelectKind, (el: Element) => boolean> = {
  'open-paths': isOpenShape,
  text: (el) => el.tagName === 'text',
  groups: (el) => el.tagName === 'g',
  masked: (el) => el.hasAttribute('clip-path') || el.hasAttribute('mask'),
  images: (el) => el.tagName === 'image',
  strays: isStray
}

/** Whether `el` is an object of `kind`. */
export const isOfKind = (el: Element, kind: SelectKind): boolean => KIND_TESTS[kind](el)

export interface SelectOps {
  /** Select what is not selected (in the editing scope) and deselect what is. @returns how many objects are selected after */
  inverse(): number
  /** Select the object just above (`above`) or below the selection in its parent's stacking order. @returns whether one was selected */
  next(direction: 'above' | 'below'): boolean
  /**
   * Select the object right behind the selection: the nearest one below the selection's lowest object, in the editing scope,
   * whose box meets the selection's. Repeating it digs down through a pile. @returns whether one was selected
   */
  behind(): boolean
  /** Select every object of `kind` in the editing scope. @returns how many were selected */
  byKind(kind: SelectKind): number
}

export const createSelectOps = (canvas: SvgCanvas): SelectOps => {
  const selected = (): Element[] => canvas.getSelectedElements().filter((el): el is Element => Boolean(el))
  /** Make `els` the selection; an empty list clears it (and says so, which `selectOnly` does not for nothing). */
  const put = (els: Element[]): void => {
    if (els.length) canvas.selectOnly(els, true)
    else canvas.clearSelection()
  }

  return {
    inverse () {
      const have = new Set(selected())
      const rest = canvas.getSelectableElements().filter((el) => !have.has(el) && !isObjectLocked(el))
      put(rest)
      return selected().length
    },

    next (direction) {
      const sel = selected()
      if (!sel.length) return false
      const all = canvas.getSelectableElements()
      // the selection's topmost object going up, its bottom one going down
      const order = sel.map((el) => all.indexOf(el)).filter((i) => i >= 0)
      if (!order.length) return false
      const from = all[direction === 'above' ? Math.max(...order) : Math.min(...order)]
      const siblings = all.filter((el) => el.parentNode === from.parentNode)
      const at = siblings.indexOf(from)
      const target = siblings[direction === 'above' ? at + 1 : at - 1]
      if (!target) return false
      put([target])
      return true
    },

    behind () {
      const sel = selected()
      if (!sel.length) return false
      const box = canvas.getStrokedBBoxDefaultVisible(sel)
      canvas.setCurBBoxes([])
      const list = box ? canvas.getIntersectionList(box) : null
      if (!list) return false
      const lowest = [...sel].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0]
      // bottom first: the last one that lies below the selection is the one right behind it
      const below = list.filter((el) => !sel.includes(el) && !el.contains(lowest) && !isObjectLocked(el) && Boolean(lowest.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING))
      const target = below[below.length - 1]
      if (!target) return false
      put([target])
      return true
    },

    byKind (kind) {
      const found = canvas.getSelectableElements().filter((el) => isOfKind(el, kind))
      put(found)
      return selected().length
    }
  }
}
