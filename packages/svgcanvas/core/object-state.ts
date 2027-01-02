/**
 * Per-object state for the Layers panel's object rows: hidden (`display="none"`,
 * the same mechanism as a hidden layer), locked (`se:locked="true"`, the same
 * attribute a locked layer carries) and moving objects between parents.
 *
 * A locked object, or one inside a locked group, cannot be selected: not by a
 * click, a rubber band, select-all nor from its panel row (unlock it first).
 * The check lives in `addToSelection` and the hit-testing helpers of
 * `selection.js`, which import `isObjectLocked` from here.
 *
 * Hide / lock / move are each one undo step (`svgCanvas.transact`).
 *
 * Ported idea: VectorCraft's layer panel (`crates/ui-egui/src/panels/layers.rs`,
 * MIT OR Apache-2.0): rows per object, eye and lock per row, drag to re-parent.
 * @module object-state
 * @license MIT
 */

import { seNames } from './se-attrs.ts'
import type SvgCanvas from '../svgcanvas.ts'
import Layer from './layer.ts'
import { nestingIssue } from './group-depth.ts'
import { NS } from './namespaces.ts'
import {
  getMatrixToContent, getTransformList, isIdentity, matrixMultiply, transformListToTransform
} from './math.ts'
import { getRotationAngle } from './dom-utils.ts'
import { rotationFirst } from './rotation-first.ts'

const isLayer = (el: Element | null | undefined): boolean => Layer.isLayer(el)

/** Tags that are never user objects. */
const NON_OBJECT_TAGS = new Set(['title', 'defs', 'desc', 'metadata', 'style', 'script', 'linearGradient', 'radialGradient', 'pattern', 'filter', 'marker', 'clipPath', 'mask', 'symbol'])

/** Groups whose children are generated from a source: shown as one row, not expandable. */
const LEAF_GROUP_ATTRS = seNames((a) => a.leaf)

/**
 * Is `el` something the Layers panel lists as an object row? Excludes
 * non-rendering tags, `data-se-ephemeral` overlays, generated repeat copies and
 * the generated outline of a Draw Inside group.
 */
export const isPanelObject = (el: Element | null | undefined): boolean => {
  if (!el || el.nodeType !== 1) return false
  if (NON_OBJECT_TAGS.has(el.tagName)) return false
  if (el.hasAttribute('data-se-ephemeral') || el.hasAttribute('se:repeat-copy') || el.hasAttribute('se:draw-inside-stroke') || el.hasAttribute('se:layer')) return false
  return true
}

/**
 * Does the group list its children as rows? (A plain `<g>`/`<a>`; not a blend,
 * brushed path or repeat, whose children are generated.)
 */
/**
 * What an object is called: its name (`data-name`, the Layers panel's rename), else its `<title>` (the side panel's label,
 * and what other programs write). Empty when it has neither.
 */
export const objectName = (el: Element): string =>
  el.getAttribute('data-name') || Array.from(el.children).find((c) => c.tagName === 'title')?.textContent?.trim() || ''

export const isExpandableGroup = (el: Element): boolean =>
  (el.tagName === 'g' || el.tagName === 'a') && !isLayer(el) &&
  !LEAF_GROUP_ATTRS.some((a) => el.hasAttribute(a))

/**
 * Is the object itself marked locked? (Layers carry the same attribute; this
 * looks at the element only.)
 */
export const hasLockMark = (el: Element): boolean => el.getAttributeNS(NS.SE, 'locked') === 'true'

/** Is the layer a tracing template (`se:template`)? Its objects cannot be selected. */
const isTemplateLayer = (el: Element): boolean => el.getAttributeNS(NS.SE, 'template') === 'true'

/**
 * Is the object, or a group above it (up to the layer), locked? A locked
 * *layer* does not make its objects unselectable (a layer lock only redirects
 * newly drawn objects), but a tracing-template layer does.
 */
export const isObjectLocked = (el: Element | null | undefined): boolean => {
  let cur: Element | null | undefined = el
  while (cur && cur.nodeType === 1 && !isLayer(cur) && cur.tagName !== 'svg') {
    if (hasLockMark(cur)) return true
    cur = cur.parentNode instanceof Element ? cur.parentNode : null
  }
  return !!cur && isLayer(cur) && isTemplateLayer(cur)
}

/**
 * Is `el` a place nothing may be put into: it, a group above it, or its layer is locked (or the layer is a tracing template)?
 * Where `isObjectLocked` answers "can this object be picked?" (a layer's lock does not stop that), this answers "may something
 * be moved in here?", for a move, a merge or a drop. (VectorCraft's `locked_within`, MIT OR Apache-2.0.)
 */
export const isLockedWithin = (el: Element | null | undefined): boolean => {
  for (let cur = el; cur && cur.nodeType === 1 && cur.tagName !== 'svg'; cur = cur.parentNode instanceof Element ? cur.parentNode : null) {
    if (hasLockMark(cur) || (isLayer(cur) && isTemplateLayer(cur))) return true
  }
  return false
}

/** Is the object itself hidden? */
export const isObjectHidden = (el: Element): boolean =>
  el.getAttribute('display') === 'none' || ['hidden', 'collapse'].includes(el.getAttribute('visibility') ?? '')

/**
 * Is `el` beyond the user's reach: locked (`isObjectLocked`), or hidden itself or inside a hidden group? What reaches for objects
 * the user did not pick (the Pen's path ends, the Blob Brush's merge, Tab, the entered group) leaves these alone. A hidden
 * *layer* is not counted. (VectorCraft's `Document::is_editable`, MIT OR Apache-2.0.)
 */
export const isOutOfReach = (el: Element): boolean => {
  if (isObjectLocked(el)) return true
  for (let cur: Element | null = el; cur && !isLayer(cur) && cur.tagName !== 'svg'; cur = cur.parentNode instanceof Element ? cur.parentNode : null) {
    if (isObjectHidden(cur)) return true
  }
  return false
}

/** Can `parent` receive moved objects? A layer, or a plain group. */
export const canHoldObjects = (parent: Element | null): boolean => !!parent && (isLayer(parent) || isExpandableGroup(parent))

/**
 * Restate `el`'s transform for a new frame, so that it is drawn where it was: `toM⁻¹ · fromM · own`, where `fromM` and `toM` are
 * the matrices of the parent it left and the one it entered (to the content root). The turn stays a leading `rotate()` (the
 * editor's reading of an object's rotation, see `rotation-first.ts`); a matrix is written only for what is left.
 */
export const carryFrame = (el: Element, fromM: SVGMatrix, toM: SVGMatrix): void => {
  if (isIdentity(fromM) && isIdentity(toM)) return
  const own = transformListToTransform(getTransformList(el)).matrix
  const m = matrixMultiply(toM.inverse(), fromM, own)
  let value = ''
  if (!isIdentity(m)) {
    let box: DOMRect | null = null
    try { box = (el as SVGGraphicsElement).getBBox() } catch { /* not rendered: no box */ }
    value = box && Number.isFinite(box.x) && Number.isFinite(box.y)
      ? rotationFirst(m, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, getRotationAngle(el))
      : `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`
  }
  if (value) el.setAttribute('transform', value)
  else el.removeAttribute('transform')
}

/**
 * Reparent objects with `move` and keep each where it was drawn: every `el` of `pairs` goes into its `to` (a layer or group)
 * and its transform takes up the difference between the two parents' frames. The frames are read before `move` runs, because
 * the old parent may be gone after (a merged layer). Call it inside the transaction that holds the move, so it is one step.
 */
export const keepingPlace = (pairs: ReadonlyArray<{ el: Element, to: Element }>, move: () => void): void => {
  const frames = pairs.map(({ el, to }) => ({ el, from: getMatrixToContent(el.parentNode as Element), to: getMatrixToContent(to) }))
  move()
  for (const { el, from, to } of frames) carryFrame(el, from, to)
}

/**
 * The one way a model edit reparents objects: `edit` (the `snapshotHistory.edit` callback that holds `appendIdsTo`, `mergeInto`,
 * `wrapIds` …) runs inside `keepingPlace`, so each of `pairs` is drawn where it was. The model edits are pure tree rewrites with no
 * notion of a frame, so a writer that calls them directly displaces its objects; `scripts/check-reparenting.mjs` fails one that
 * does. Pass no pairs for an edit that moves nothing between frames (a reorder).
 */
export const reparentEdit = (
  svgCanvas: SvgCanvas, label: string, pairs: ReadonlyArray<{ el: Element, to: Element }>,
  edit: Parameters<SvgCanvas['snapshotHistory']['edit']>[1]
): void => keepingPlace(pairs, () => svgCanvas.snapshotHistory.edit(label, edit))

/**
 * Where Show All and Unlock All look: the `document` (every layer), the `group` (inside the groups that hold the selected
 * objects, a selected group holding its own members; with nothing selected, the group being edited), or `auto`: inside the group
 * being edited when one is entered (an isolated group is a world of its own), else the document.
 */
export type ObjectScope = 'auto' | 'document' | 'group'
export const OBJECT_SCOPES: readonly ObjectScope[] = Object.freeze(['auto', 'document', 'group'])

/** The members `object-state.ts` gives its canvas. */
export interface ObjectStateApi {
  /** Every element (current group, else visible layers) sharing the criterion with `ref`, `ref` included; selects nothing. */
  /** Replace the selected shape with a group of rows × cols rects over its bounding box (one undo step); null when nothing was done. */
  /** Whether `elem` is a plain shape that Split Into Grid can take. */
  /** Scale / move / rotate / reflect every selected object about its own reference point (one undo step); returns the transformed elements. */
  /** Hide (`display="none"`) or show objects as one undo step; hidden objects leave the selection. False when nothing changed. */
  setObjectsHidden(elems: Element[], hidden: boolean): boolean
  /** Lock (`se:locked`) or unlock objects as one undo step; locked objects (and what is inside a locked group) cannot be selected. False when nothing changed. */
  setObjectsLocked(elems: Element[], locked: boolean): boolean
  /** Is any object locked, in `scope` (default `auto`)? */
  hasLockedObjects(scope?: ObjectScope): boolean
  /** Is any object hidden, in `scope` (default `auto`)? */
  hasHiddenObjects(scope?: ObjectScope): boolean
  /** Unlock every locked object in `scope` as one undo step. False when nothing was locked. */
  unlockAllObjects(scope?: ObjectScope): boolean
  /** Show every hidden object in `scope` as one undo step. False when nothing was hidden. */
  showAllObjects(scope?: ObjectScope): boolean
  /** Set or clear an object's `data-name` as one undo step. */
  setObjectName(el: Element, name: string): boolean
  /** Why the objects cannot be moved into `parent` (a layer or plain group) in front of `before`, or null. */
  objectMoveIssue(elems: Element[], parent: Element, before?: Node | null): string | null
  /** Move objects into `parent` in front of `before` (the end when null) as one undo step, keeping their place on the page. False when refused or nothing moved. */
  moveObjects(elems: Element[], parent: Element, before?: Node | null): boolean
}

export const createObjectState = (canvas: SvgCanvas): ObjectStateApi => {
  const svgCanvas = canvas

  /** Drop `elems` (and anything inside them) from the selection. */
  const unselect = (elems: Element[]): void => {
    const selected = svgCanvas.getSelectedElements().filter(Boolean)
    if (!selected.some((s) => elems.some((e) => e === s || e.contains(s)))) return
    svgCanvas.selectOnly(selected.filter((s) => !elems.some((e) => e === s || e.contains(s))))
  }

  /**
   * Hide or show objects as one undo step. Hidden objects leave the selection.
   * @returns false when nothing changed
   */

  /**
   * Lock or unlock objects as one undo step. Locked objects leave the selection.
   * @returns false when nothing changed
   */

  /**
   * The objects the Layers panel lists, at any depth (layers themselves excluded; a generated group is one object),
   * that satisfy `test`.
   * @param firstOnly stop at the first match
   */
  const collectObjects = (test: (el: Element) => boolean, firstOnly = false, scope: ObjectScope = 'auto'): Element[] => {
    const found: Element[] = []
    /** @returns true to stop */
    const walk = (parent: Element): boolean => {
      for (const el of parent.children) {
        if (!isPanelObject(el)) continue
        if (test(el)) {
          found.push(el)
          if (firstOnly) return true
        }
        if (isExpandableGroup(el) && walk(el)) return true
      }
      return false
    }
    for (const root of scopeRoots(scope)) {
      if (walk(root)) break
    }
    return found
  }

  /** The layers and groups an object scan covers (see `ObjectScope`). */
  const scopeRoots = (scope: ObjectScope): Element[] => {
    const entered = svgCanvas.getCurrentGroup()
    if (scope === 'auto') scope = entered ? 'group' : 'document'
    if (scope === 'document') return Array.from(svgCanvas.getSvgContent().children).filter(isLayer)
    const holders = new Set<Element>()
    if (entered && !svgCanvas.getSelectedElements().some(Boolean)) holders.add(entered)
    else {
      for (const el of svgCanvas.getSelectedElements()) {
        const holder = el && (isExpandableGroup(el) ? el : el.parentElement)
        if (holder) holders.add(holder)
      }
    }
    // a holder inside another is scanned with it
    return [...holders].filter((h) => ![...holders].some((o) => o !== h && o.contains(h)))
  }

  /**
   * Is any object locked? (Cheap: stops at the first.)
   */

  /**
   * Is any object hidden? (Cheap: stops at the first.)
   */

  /**
   * Unlock every locked object as one undo step.
   * @returns false when nothing was locked
   */

  /**
   * Show every hidden object as one undo step.
   * @returns false when nothing was hidden
   */

  /**
   * Give an object a name (`data-name`, what group names already use) as one undo step.
   * An empty name removes it.
   * @returns false when nothing changed
   */

  /**
   * Why `elems` cannot be moved into `parent` (before `before`), or null when
   * they can. A target must be a layer or plain group that is not one of the
   * moved objects or inside one.
   */

  /**
   * Move objects into `parent`, in front of `before` (the end when null), as one
   * undo step, keeping their place on the page (the parents' transforms are
   * folded into each object's own). The order among `elems` is the document order.
   * @param parent a layer or plain group
   * @returns false when refused or nothing moved
   */

  return {
    setObjectsHidden: (elems, hidden) => {
      const todo = elems.filter((e) => isPanelObject(e) && isObjectHidden(e) !== hidden)
      if (!todo.length) return false
      if (hidden) unselect(todo)
      svgCanvas.transact(hidden ? 'Hide' : 'Show', () => {
        for (const el of todo) {
          if (hidden) {
            el.setAttribute('display', 'none')
          } else {
            el.removeAttribute('display')
            // a file from another app may hide it this way instead
            el.removeAttribute('visibility')
          }
        }
      })
      return true
    },
    setObjectsLocked: (elems, locked) => {
      const todo = elems.filter((e) => isPanelObject(e) && hasLockMark(e) !== locked)
      if (!todo.length) return false
      if (locked) unselect(todo)
      svgCanvas.transact(locked ? 'Lock' : 'Unlock', () => {
        for (const el of todo) {
          if (locked) el.setAttributeNS(NS.SE, 'se:locked', 'true')
          else el.removeAttributeNS(NS.SE, 'locked')
        }
      })
      return true
    },
    hasLockedObjects: (scope) => collectObjects(hasLockMark, true, scope).length > 0,
    hasHiddenObjects: (scope) => collectObjects(isObjectHidden, true, scope).length > 0,
    unlockAllObjects: (scope) => svgCanvas.setObjectsLocked(collectObjects(hasLockMark, false, scope), false),
    showAllObjects: (scope) => svgCanvas.setObjectsHidden(collectObjects(isObjectHidden, false, scope), false),
    setObjectName: (el, name) => {
      const clean = String(name ?? '').trim()
      if (objectName(el) === clean) return false
      svgCanvas.transact('Rename', () => {
        // one name: a `<title>` (a frame's label, the side panel's) says the same, or goes with it
        if (Array.from(el.children).some((c) => c.tagName === 'title')) svgCanvas.setGroupTitle(clean, el)
        if (clean) el.setAttribute('data-name', clean)
        else el.removeAttribute('data-name')
      })
      return true
    },
    objectMoveIssue: (elems, parent, before = null) => {
      if (!elems.length) return 'nothing to move'
      if (!canHoldObjects(parent)) return 'target cannot hold objects'
      if (isLockedWithin(parent)) return 'target is locked'
      if (elems.some((e) => e === parent || e.contains(parent))) return 'cannot move a group into itself'
      const deep = nestingIssue(parent, elems)
      if (deep) return deep
      if (before && before.parentNode !== parent) return 'bad insertion point'
      return null
    },
    moveObjects: (elems, parent, before = null) => {
      if (svgCanvas.objectMoveIssue(elems, parent, before)) return false
      const ordered = [...elems].sort((a, b) =>
        (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1)
      // Moving a node in front of itself is a no-op insertion point.
      let anchor = before
      while (anchor && ordered.includes(anchor as Element)) anchor = anchor.nextSibling
      const unchanged = ordered.every((e, i) => e.parentNode === parent &&
        e.nextSibling === (ordered[i + 1] ?? anchor))
      if (unchanged) return false
      svgCanvas.transact('Move', () => {
        const crossing = ordered.filter((el) => el.parentNode !== parent).map((el) => ({ el, to: parent }))
        keepingPlace(crossing, () => {
          for (const el of ordered) parent.insertBefore(el, anchor)
        })
      })
      return true
    }
  }
}
