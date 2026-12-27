/**
 * Commands that edit the drawing through the document model (R1 step c): stacking order and deletion.
 *
 * Each one decides what to do by looking at the drawing (the selection, where things are), then states the change as a
 * function of the model (`model/edit.ts`) and hands it to `snapshotHistory.edit`, which makes the DOM show it and records
 * the step. Nothing in this file writes to the DOM: an ESLint rule (`eslint.config.mjs`) rejects `append`, `remove`,
 * `insertBefore`, `setAttribute` and the like here, so a command cannot drift back to editing the live tree. Elements keep
 * their identity (the renderer matches by id), so the selection stays valid across an edit.
 * @module model-commands
 * @license MIT
 */
import { parseAffine, affineEdit, strokeForBake, translationEdit, composeAffine as compose, IDENTITY_AFFINE as IDENTITY, planPlacement, scaleElement, turnMatrix, moveElement, snapEdit } from './placement.ts'
import type { Affine, DragEntry, GridSnap } from './placement.ts'
import { hidesRotation, rotationFirst } from './rotation-first.ts'
import { bakeInScratch } from './scratch-bake.ts'
import { readDom } from './model-render.ts'
import { findById, withChildren, moveToEnd, moveToStart, moveNextTo, swapSiblings, removeIds, setAttrsById } from './model/edit.ts'
import { attributeValue, getRotationAngle, normalTransform } from './dom-utils.ts'
import { getMatrixToContent, getTransformList, isIdentity, transformBox, transformListToTransform } from './math.ts'
import { BBOX_AFFECTING_ATTRS } from './history.js'
import { LAYOUT_ATTRS, isAreaText } from './text-rows.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { SVGElementJSON } from '../svgcanvas.ts'
import { parseMatrix, multiply } from './model/matrix.ts'
import type { Matrix6 } from './model/matrix.ts'
import type { ModelElement } from './model/node.ts'
import { setAttr, getAttr } from './model/node.ts'
import { geometricBounds } from './model/bounds.ts'

/** The members `model-commands.ts` gives its canvas. */
export interface ModelCommandsApi {
  moveToTopSelectedElement(): void
  moveToBottomSelectedElement(): void
  moveUpDownSelected(dir: 'Up' | 'Down'): void
  switchSelectedZorder(): void
  deleteSelectedElements(): void
  /**
   * Set one attribute on these elements through the model, as one step. Returns false, having done nothing, for the attributes
   * and situations that still go through the DOM (`undo.ts`): ids, text, hrefs, x / y of a group or path, node editing, a
   * rotated element's box, an area text's layout.
   */
  changeSelectedAttributeByModel(attr: string, val: string | number, elems: Element[]): boolean
  /**
   * Create the element `data` describes (styled with the current paint when it asks for `curStyles`) as the last child of the
   * current group or layer, through the model, as one step. The element it returns is the one the renderer put in the DOM.
   */
  insertElementFromJson(data: SVGElementJSON): Element | null
  /**
   * Add these detached elements as the last child of the parent each names, through the model, as one step (inside a
   * transaction it joins that). Returns the elements the renderer put in the DOM, in the order given.
   */
  /**
   * Set (a string) or remove (`null`) attributes on one element through the model, as one step; the element keeps its node.
   * Returns false, having done nothing, for an element without an id (the model addresses by id).
   */
  /** Fold the pure translation this element carries into its coordinates through the model; false when it carries more than that. */
  bakeTranslation(el: Element): boolean
  /**
   * A drag or resize of plain shapes ended: put each back to the transform it had before the drag (`before`) and state the move on
   * the model instead, as one step. Returns false, having touched nothing, unless every one of them can take it that way.
   * `dragPlan` is the gesture's model plan (`dragPlan`): its entries with feature data are baked on a copy.
   */
  bakeDrag(before: Map<Element, string>, undoPreview: (el: Element, was: string) => void, dragPlan: Map<Element, DragEntry> | null): boolean
  /** `setElementAttributes` for several elements at once: one step. False, touching nothing, if one has no id. */
  /**
   * A gesture that left a new `transform` on each of these elements (a rotation) ended: put each back to the transform it had
   * (`before`, undone with `undoPreview`) and state the transforms on the model instead, as one step. False, touching nothing,
   * when one has no id.
   */
  commitTransforms(label: string, before: Map<Element, string>, undoPreview: (el: Element, was: string) => void): boolean
  /**
   * End the undoable change `undoMgr.beginUndoableChange` started and record it: the attributes it changed are put back and
   * stated on the model instead (one step), so the model is what changes them. A change the model cannot state (an element
   * without an id, a pseudo attribute such as `#text`) is recorded as the command history does. Nothing changed: nothing recorded.
   */
  commitUndoableChange(restore: (el: Element, name: string, was: string | null) => void): void
  /** Remove these elements (and what is inside them) through the model, as one step. False, touching nothing, if one has no id. */
  removeElements(label: string, els: Element[]): boolean
  /**
   * Whether a drag of these elements can be shown through the model (each has an id and only a translation or scale for a transform,
   * and can take it in its own coordinates); the map is what each one's transform amounts to before the drag, or null.
   */
  dragPlan(elems: Element[], allowRotated?: boolean, moving?: boolean): Map<Element, DragEntry> | null
  /**
   * Restate a transform that hides its turn (a `rotate()` behind other items, a turn inside a matrix) as
   * `rotate(angle cx cy)` then the rest, in the current step: the form a move is baked in. What every move the policy
   * cannot place does first, drag or nudge. Anything else is left as it is.
   */
  restateTurnFirst(el: Element): void
  /** Show the elements moved by (dx, dy) from where `plan` has them: the renderer writes the DOM, nothing is recorded yet. */
  previewDrag(plan: Map<Element, DragEntry>, dx: number, dy: number): void
  /** Show the elements scaled by `scale` (about the origin the caller put in it) after the transform each has in `plan`. */
  previewScale(plan: Map<Element, DragEntry>, scale: Affine): void
  /**
   * `previewScale` for an element turned by `rotate()`: `scale` is in the element's own (unturned) frame. The geometry is scaled
   * there, and the rotation keeps turning about the middle of the new geometry, which sits where the turned one's middle lands.
   */
  previewTurnedScale(plan: Map<Element, DragEntry>, scale: Affine): void
  /** Show every element in `plan` mapped by `map` after the transform it has in `plan` (a selection scaled or moved as one). */
  previewAfter(plan: Map<Element, Affine>, map: Affine): void
  /**
   * Where a rotation of this element can be shown through the model: its id and the point it turns about (the middle of its box,
   * or the point its `rotate()` already turns about); null when it carries another transform.
   */
  rotationPlan(el: Element): { id: string, cx: number, cy: number } | null
  /** Show the element turned to `angle` (degrees) about the plan's point; the renderer writes the transform. */
  previewRotation(plan: { id: string, cx: number, cy: number }, angle: number): void
  /** Starting transforms of these elements when a rotation of the whole selection can be shown through the model (each has an id and a plain transform); else null. */
  rotationGroupPlan(elems: Element[]): Map<Element, Affine> | null
  /** Show the selection turned by `angle` degrees about (cx, cy): each element's transform becomes that rotation after its own. */
  previewGroupRotation(plan: Map<Element, Affine>, angle: number, cx: number, cy: number): void
  setElementsAttributes(label: string, entries: Array<{ el: Element, attrs: Record<string, string | null> }>): boolean
  setElementAttributes(label: string, el: Element, attrs: Record<string, string | null>): boolean
  insertLooseElements(entries: Array<{ parent: Element, el: Element, before?: Element | null }>, label?: string): Element[]
}

export { parseMatrix }
export type { Matrix6 }
// the placement policy lives in placement.ts (roadmap R12); re-exported for the modules that import it from here
export { parseAffine, affineEdit, strokeForBake, translationEdit, composeAffine, IDENTITY_AFFINE } from './placement.ts'
export type { Affine, DragEntry } from './placement.ts'

/** Ascending document order (a before b in the DOM sorts first). */
const byDocumentOrder = (a: Element, b: Element): number => {
  const position = a.compareDocumentPosition(b)
  if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1
  if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1
  return 0
}

export const createModelCommands = (canvas: SvgCanvas): ModelCommandsApi => {
  const svgCanvas = canvas

  /** The selection, without the holes, with an id each (an element without one cannot be addressed in the model). */
  const selectedWithIds = (): Array<{ el: Element, id: string }> =>
    svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el) && Boolean(el?.id)).map((el) => ({ el, id: el.id }))

  /** Run a reorder of the selected elements as one step (announced as `documentChanged`, which names the parents that changed). */
  const reorder = (label: string, edit: (ids: string[]) => (root: import('./model/node.ts').ModelElement) => import('./model/node.ts').ModelElement): void => {
    const selected = selectedWithIds()
    if (!selected.length) return
    const ids = selected.sort((a, b) => byDocumentOrder(a.el, b.el)).map(({ id }) => id)
    svgCanvas.snapshotHistory.edit(label, edit(ids))
  }

  const moveToTopSelectedElement = (): void => reorder('Move to Top', (ids) => (root) => moveToEnd(root, ids))
  const moveToBottomSelectedElement = (): void => reorder('Move to Bottom', (ids) => (root) => moveToStart(root, ids))

  /**
   * Moves one selected element up or down the stack by a single step, past the nearest element it visibly overlaps that is not
   * itself part of the selection (a selected neighbour is stepped over with it, never past it, so a multi-selection keeps its
   * order and stacks up against the edge instead of swapping inside itself).
   * Looking (the intersection list) reads the drawing; the move is an edit of the model.
   */
  const moveOne = (selected: Element, dir: 'Up' | 'Down', moving: ReadonlySet<Element>): void => {
    // The candidates are boxed in document space; the selected box is in its parent's, so a transformed group (entered) needs mapping.
    const own = svgCanvas.getStrokedBBoxDefaultVisible([selected])
    if (!own) return
    const toContent = selected.parentNode?.nodeType === 1 ? getMatrixToContent(selected.parentNode as Element) : null
    const box = toContent && !isIdentity(toContent) ? transformBox(own.x, own.y, own.width, own.height, toContent).aabox : own
    const list = svgCanvas.getIntersectionList(box) as Element[]
    if (dir === 'Down') list.reverse()
    const here = list.indexOf(selected)
    const closest = here < 0 ? undefined : list.slice(here + 1).find((el) => !moving.has(el))
    if (!closest?.id || !selected.id) return
    svgCanvas.snapshotHistory.edit(`Move ${dir}`, (root) => moveNextTo(root, selected.id, closest.id, dir === 'Down' ? 'before' : 'after'))
  }

  const moveUpDownSelected = (dir: 'Up' | 'Down'): void => {
    const selected = selectedWithIds().map(({ el }) => el)
    if (!selected.length) return
    const moving = new Set(selected)
    // The topmost first when moving up and the bottommost first when moving down, so a multi-selection steps past the
    // elements that are not selected instead of blocking itself.
    const ascending = [...selected].sort(byDocumentOrder)
    const ordered = dir === 'Down' ? ascending : ascending.reverse()
    svgCanvas.transact(`Move ${dir}`, () => {
      for (const el of ordered) moveOne(el, dir, moving)
    })
  }

  const switchSelectedZorder = (): void => {
    const selected = selectedWithIds()
    if (selected.length !== 2) return
    const [a, b] = selected
    if (a.el.parentNode !== b.el.parentNode) return
    svgCanvas.snapshotHistory.edit('Switch Layers', (root) => swapSiblings(root, a.id, b.id))
  }

  const deleteSelectedElements = (): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    const gone: Element[] = [] // selectedElements is emptied below
    svgCanvas.transact('Delete Elements', () => {
      // Text that follows a path being deleted becomes plain text (needs the rail still in place)
      svgCanvas.releaseTextOnPath?.(selectedElements.filter(Boolean))
      const ids: string[] = []
      for (const selected of selectedElements) {
        if (!selected) continue
        // this will unselect the element and remove the selectedOutline
        svgCanvas.selectorManager.releaseSelector(selected)
        // Remove the path if present.
        svgCanvas.removePath_(selected.id)
        // A single-child anchor goes with its child
        const parent = selected.parentNode as Element | null
        const target = parent && parent.tagName === 'a' && parent.childNodes.length === 1 ? parent : selected
        gone.push(selected)
        if (target.id) ids.push(target.id)
      }
      svgCanvas.snapshotHistory.edit('Delete Elements', (root) => removeIds(root, ids))
    })
    svgCanvas.setEmptySelectedElements()
    svgCanvas.call('changed', gone)
    svgCanvas.clearSelection()
  }

  const changeSelectedAttributeByModel = (attr: string, val: string | number, elems: Element[]): boolean => {
    if (attr === 'id' || attr === '#text' || attr === '#href') return false
    if (svgCanvas.getCurrentMode() === 'pathedit' || svgCanvas.getCurrentMode() === 'textedit') return false
    const targets = elems.filter(Boolean)
    if (!targets.length || targets.some((el) => !el.id)) return false
    if ((attr === 'x' || attr === 'y') && targets.some((el) => ['g', 'polyline', 'path'].includes(el.tagName))) return false
    if (LAYOUT_ATTRS.has(attr) && targets.some(isAreaText)) return false
    if (attr !== 'transform' && BBOX_AFFECTING_ATTRS.has(attr) && targets.some((el) => getRotationAngle(el) !== 0)) return false
    const value = attributeValue(val)
    const changing = targets.filter((el) => (el.getAttribute(attr) ?? '') !== String(val))
    if (!changing.length) return true
    const set = Object.fromEntries(changing.map((el) => [el.id, value]))
    svgCanvas.snapshotHistory.edit(`Change ${attr}`, (root) => {
      let out = root
      for (const [id, v] of Object.entries(set)) out = setAttrsById(out, id, { [attr]: v })
      return out
    })
    // The selection boxes follow the new geometry (deferred, as the DOM path does)
    const selected = svgCanvas.getSelectedElements()
    for (const el of changing) {
      if (!selected.includes(el)) continue
      setTimeout(() => {
        if (el.parentNode && svgCanvas.getSelectedElements().includes(el)) svgCanvas.selectorManager.requestSelector(el).resize()
      }, 0)
    }
    return true
  }

  const insertElementFromJson = (data: SVGElementJSON): Element | null => {
    const attr = { ...data.attr } as Record<string, string | number>
    attr.id ??= svgCanvas.getNextId()
    const built = svgCanvas.buildElementFromJson({ ...data, attr })
    const container = svgCanvas.getCurrentGroup() || svgCanvas.getDrawing().getTargetLayerGroup()
    const at = container && svgCanvas.snapshotHistory.pathOf(container)
    if (!built || !at) return null
    const model = readDom(built) as ModelElement
    svgCanvas.snapshotHistory.edit(`Create ${data.element}`, (root) => withChildren(root, at, (kids) => [...kids, model]))
    return svgCanvas.getElement(String(attr.id)) ?? null
  }

  const insertLooseElements = (entries: Array<{ parent: Element, el: Element, before?: Element | null }>, label = 'Insert Elements'): Element[] => {
    const adds = entries.flatMap(({ parent, el, before }) => {
      const at = svgCanvas.snapshotHistory.pathOf(parent)
      return at ? [{ at, id: el.id, model: readDom(el) as ModelElement, beforeId: before?.id }] : []
    })
    if (!adds.length) return []
    svgCanvas.snapshotHistory.edit(label, (root) => {
      let out = root
      // Paths are indexes, and appending to a parent never moves another parent's children: later paths stay valid.
      for (const { at, model, beforeId } of adds) {
        out = withChildren(out, at, (kids) => {
          const i = beforeId ? kids.findIndex((k) => k.kind === 'element' && k.attrs.some((a) => a.name === 'id' && a.value === beforeId)) : -1
          return i < 0 ? [...kids, model] : [...kids.slice(0, i), model, ...kids.slice(i)]
        })
      }
      return out
    })
    return adds.map(({ id }) => (id ? svgCanvas.getElement(id) : null)).filter((el): el is Element => Boolean(el))
  }

  const setElementAttributes = (label: string, el: Element, attrs: Record<string, string | null>): boolean => {
    if (!el.id) return false
    svgCanvas.snapshotHistory.edit(label, (root) => setAttrsById(root, el.id, attrs))
    return true
  }

  const bakeTranslation = (el: Element): boolean => {
    const set = el.id ? translationEdit(el, 0, 0) : null
    if (!set || !el.hasAttribute('transform')) return false
    svgCanvas.snapshotHistory.edit('position', (root) => setAttrsById(root, el.id, set))
    return true
  }

  const bakeDrag = (before: Map<Element, string>, undoPreview: (el: Element, was: string) => void, dragPlan: Map<Element, DragEntry> | null): boolean => {
    // a drag shown through the model ends here: the preview is the step
    if (svgCanvas.snapshotHistory.previewing) {
      // Shapes with feature data are baked on a copy now that the move is final; the model takes what the bake changed
      const scratch = [...(dragPlan ?? [])].filter(([, entry]) => entry.scratch)
      const baked = scratch.map(([el, entry]) => {
        const changes = bakeInScratch(svgCanvas, el)
        // the bake folds the matrix the element had before the drag (entry.matrix) into its geometry: keep the stroke's look
        const m = entry.matrix
        const s = m ? Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) : 1
        return [el, changes && { ...changes, ...strokeForBake(el, { a: s, d: s, e: 0, f: 0 }) }] as const
      })
      const show = lastPreview
      if (show && baked.length && baked.every(([, changes]) => changes)) {
        svgCanvas.snapshotHistory.preview((root) => {
          let out = show(root)
          for (const [el, changes] of baked) out = setAttrsById(out, el.id, changes as Record<string, string | null>)
          return out
        })
      }
      svgCanvas.snapshotHistory.endPreview('position')
      return true
    }
    const plan: Array<{ el: Element, was: string, set: Record<string, string | null> }> = []
    for (const [el, was] of before) {
      const now = parseAffine(el.getAttribute('transform'))
      const set = el.id && now ? affineEdit(el, now) : null
      if (!set) return false
      // the scale the element had before the drag is baked too: its stroke keeps its look
      plan.push({ el, was, set: { ...set, ...strokeForBake(el, parseAffine(was) ?? IDENTITY) } })
    }
    if (!plan.length) return false
    // the preview is undone first, so the step starts from the drawing as it was before the gesture
    for (const { el, was } of plan) undoPreview(el, was)
    svgCanvas.snapshotHistory.edit('position', (root) => {
      let out = root
      for (const { el, set } of plan) out = setAttrsById(out, el.id, set)
      return out
    })
    return true
  }

  const setElementsAttributes = (label: string, entries: Array<{ el: Element, attrs: Record<string, string | null> }>): boolean => {
    if (!entries.length || entries.some(({ el }) => !el.id)) return false
    svgCanvas.snapshotHistory.edit(label, (root) => {
      let out = root
      for (const { el, attrs } of entries) out = setAttrsById(out, el.id, attrs)
      return out
    })
    return true
  }

  const restateTurnFirst = (el: Element): void => {
    const tlist = getTransformList(el)
    const box = (el as SVGGraphicsElement).getBBox?.()
    if (!tlist || !box || !hidesRotation([...Array(tlist.numberOfItems).keys()].map((i) => tlist.getItem(i)))) return
    const value = rotationFirst(transformListToTransform(tlist).matrix,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 }, getRotationAngle(el))
    setElementsAttributes('position', [{ el, attrs: { transform: value || null } }])
  }

  const commitTransforms = (label: string, before: Map<Element, string>, undoPreview: (el: Element, was: string) => void): boolean => {
    const entries = [...before.keys()].map((el) => ({ el, attrs: { transform: el.getAttribute('transform') || null } }))
    if (!entries.length || entries.some(({ el }) => !el.id)) return false
    for (const [el, was] of before) undoPreview(el, was)
    return setElementsAttributes(label, entries)
  }

  const commitUndoableChange = (restore: (el: Element, name: string, was: string | null) => void): void => {
    const { label, changes } = svgCanvas.undoMgr.finishUndoableChange()
    if (!changes.length) return
    const statable = changes.every(({ elem, oldValues }) => elem.id && Object.keys(oldValues).every((name) => !name.startsWith('#')))
    if (!statable) {
      svgCanvas.undoMgr.record(label)
      return
    }
    const entries = changes.map(({ elem, oldValues }) => ({
      elem,
      was: oldValues,
      attrs: Object.fromEntries(Object.keys(oldValues).map((name) => [name, elem.getAttribute(name)]))
    }))
    for (const { elem, was } of entries) for (const [name, value] of Object.entries(was)) restore(elem, name, value)
    setElementsAttributes(label, entries.map(({ elem, attrs }) => ({ el: elem, attrs })))
  }

  const removeElements = (label: string, els: Element[]): boolean => {
    if (!els.length || els.some((el) => !el.id)) return false
    const ids = els.map((el) => el.id)
    svgCanvas.snapshotHistory.edit(label, (root) => removeIds(root, ids))
    return true
  }

  // the policy (placement.ts) for every element of a drag, a resize or a rotation
  const dragPlan = (elems: Element[], allowRotated = false, moving = false): Map<Element, DragEntry> | null => {
    if (!elems.length) return null
    const plan = new Map<Element, DragEntry>()
    for (const el of elems) {
      const entry = planPlacement(el, allowRotated, moving)
      if (!entry) return null
      plan.set(el, entry)
    }
    return plan
  }

  // `anchored`: the scale in the parent's coordinates that a `<text>` or `<use>` takes (scaleElement)
  const previewWith = (plan: Map<Element, DragEntry>, total: (own: Affine) => Affine, anchored: (own: DragEntry) => Matrix6): void => {
    let shown: (root: ModelElement) => ModelElement
    svgCanvas.snapshotHistory.preview(shown = lastPreview = (root) => {
      let out = root
      for (const [el, own] of plan) {
        if (own.anchored) {
          out = scaleElement(out, el.id, own, anchored(own)) ?? out
          continue
        }
        if (own.matrix) {
          // a shape with feature data has no size to state: the scale goes in front of its matrix, baked at the release
          // (`bakeDrag`). Skipped here, it stayed at its old size while the rest of the selection scaled
          out = setAttrsById(out, el.id, { transform: `matrix(${multiply(toMatrix(total(own)), own.matrix).join(' ')})` })
          continue
        }
        const node = findById(root, el.id)
        const set = node && affineEdit(node, total(own))
        if (set) out = setAttrsById(out, el.id, { ...set, ...own.stroke })
      }
      return out
    })
    // A font's metrics do not grow exactly with its size, or with the scale it is drawn at: a turned text is turned about
    // the middle it has now, or the next turn would move it by the difference.
    const centres: Array<[string, string]> = []
    for (const [el, own] of plan) {
      if (el.localName !== 'text' || !own.anchored || !own.rot) continue
      // (a transform that carries the scale is restated whole; a text scaled in its own numbers only needs the centre)
      const b = (el as SVGGraphicsElement).getBBox()
      const value = own.matrix
        ? normalTransform(el, own.rot.angle)
        : `rotate(${own.rot.angle} ${Number((b.x + b.width / 2).toFixed(6))} ${Number((b.y + b.height / 2).toFixed(6))})`
      if (value !== null) centres.push([el.id, value])
    }
    if (centres.length) {
      svgCanvas.snapshotHistory.preview(lastPreview = (root) => centres.reduce((out, [id, transform]) => setAttrsById(out, id, { transform }), shown(root)))
    }
  }
  /** A moved element put on the grid. A text moves its anchor there and its rows go with it; a shape snaps what it writes. */
  const snapMoved = (before: ModelElement, moved: ModelElement, el: Element, entry: DragEntry, dx: number, dy: number, snap: GridSnap): ModelElement => {
    const written = findById(moved, el.id) as ModelElement
    if (el.localName === 'text') {
      const x = Number(getAttr(written, 'x'))
      const y = Number(getAttr(written, 'y'))
      if (!Number.isFinite(x) || !Number.isFinite(y) || (el.parentNode?.parentNode as Element | null)?.localName !== 'svg') return moved
      const p = snap.point(x, y)
      return moveElement(before, el.id, entry, dx + p.x - x, dy + p.y - y) ?? moved
    }
    const set = Object.fromEntries(written.attrs.map((a) => [a.name, a.value]))
    return setAttrsById(moved, el.id, snapEdit(el, set, snap))
  }
  let lastPreview: ((root: ModelElement) => ModelElement) | null = null
  /** The grid, when it is on: a move's written coordinates land on it (the drag's delta is snapped by the gesture). */
  const grid = (): GridSnap | null => svgCanvas.getGridSnapping?.()
    ? { point: (x, y) => svgCanvas.snapPointToGrid(x, y), value: (v) => svgCanvas.snapToGrid(v) }
    : null
  const previewDrag = (plan: Map<Element, DragEntry>, dx: number, dy: number): void => {
    const snap = grid()
    svgCanvas.snapshotHistory.preview(lastPreview = (root) => {
      let out = root
      for (const [el, entry] of plan) {
        // what the drag shows is what it writes: on the grid, before the release (a turned shape turns about a centre the
        // grid does not move, and a matrix-placed one keeps its geometry: the snapped drag moves those)
        const gridded = snap && !entry.matrix && !entry.rot ? snap : null
        const next = moveElement(out, el.id, entry, dx, dy)
        if (!next) continue
        out = gridded ? snapMoved(out, next, el, entry, dx, dy, gridded) : next
      }
      return out
    })
  }
  const toMatrix = ({ a, d, e, f }: Affine): Matrix6 => [a, 0, 0, d, e, f]
  // `scale` is in the element's own axes: under its rotate(), where its box is measured
  const previewScale = (plan: Map<Element, DragEntry>, scale: Affine): void => previewWith(plan, (own) => compose(own, scale), ({ rot }) =>
    rot ? multiply(multiply(turnMatrix(rot), toMatrix(scale)), turnMatrix({ ...rot, angle: -rot.angle })) : toMatrix(scale))
  /** The middle of the bounds of the coordinates an edit wrote (a point of the new geometry to keep the turn about). */
  /**
   * The middle of the box `node` has once `set` is applied: the point a turned shape's rotate() is centred on. The model's
   * exact bounds (core/model/bounds.ts, what getBBox gives): a box of a path's control points sits off a curve's middle, and
   * the next turn moved the shape by the difference.
   */
  const geometryMiddle = (node: ModelElement, set: Record<string, string | null>): [number, number] | null => {
    let next = node
    for (const [name, value] of Object.entries(set)) next = setAttr(next, name, value)
    const box = geometricBounds(next)
    return box ? [box.x + box.width / 2, box.y + box.height / 2] : null
  }

  const previewTurnedScale = (plan: Map<Element, DragEntry>, scale: Affine): void => {
    svgCanvas.snapshotHistory.preview((root) => {
      let out = root
      for (const [el, entry] of plan) {
        const rot = entry.rot
        const node = findById(root, el.id)
        const scaled = rot && node && affineEdit(node, scale)
        const was = scaled && node && geometryMiddle(node, scaled)
        if (!rot || !node || !scaled || !was) continue
        // The scaled geometry's middle lands where the turn takes it; the shape is then moved there and turned about it
        const rad = rot.angle * Math.PI / 180
        const ox = was[0] - rot.cx
        const oy = was[1] - rot.cy
        const c1x = rot.cx + Math.cos(rad) * ox - Math.sin(rad) * oy
        const c1y = rot.cy + Math.sin(rad) * ox + Math.cos(rad) * oy
        const set = affineEdit(node, compose({ a: 1, d: 1, e: c1x - was[0], f: c1y - was[1] }, scale))
        if (!set) continue
        const round = (v: number) => Number(v.toFixed(6))
        set.transform = `rotate(${rot.angle} ${round(c1x)} ${round(c1y)})`
        out = setAttrsById(out, el.id, set)
      }
      return out
    })
  }
  const previewAfter = (plan: Map<Element, DragEntry>, map: Affine): void => previewWith(plan, (own) => compose(map, own), () => toMatrix(map))

  const rotationPlan = (el: Element): { id: string, cx: number, cy: number } | null => {
    if (!el.id) return null
    const transform = (el.getAttribute('transform') ?? '').trim()
    const turned = /^rotate\(\s*(-?[\d.eE+-]+)[\s,]+(-?[\d.eE+-]+)[\s,]+(-?[\d.eE+-]+)\s*\)$/.exec(transform)
    if (turned) return { id: el.id, cx: Number(turned[2]), cy: Number(turned[3]) }
    if (transform) return null
    const box = (el as unknown as SVGGraphicsElement).getBBox?.()
    return box ? { id: el.id, cx: box.x + box.width / 2, cy: box.y + box.height / 2 } : null
  }

  const previewRotation = (plan: { id: string, cx: number, cy: number }, angle: number): void => {
    svgCanvas.snapshotHistory.preview((root) => setAttrsById(root, plan.id, {
      transform: angle ? `rotate(${Number(angle.toFixed(6))} ${plan.cx} ${plan.cy})` : null
    }))
  }

  const rotationGroupPlan = (elems: Element[]): Map<Element, Affine> | null => {
    if (!elems.length) return null
    const plan = new Map<Element, Affine>()
    for (const el of elems) {
      const own = el.id ? parseAffine(el.getAttribute('transform')) : null
      if (!own) return null
      plan.set(el, own)
    }
    return plan
  }

  const previewGroupRotation = (plan: Map<Element, Affine>, angle: number, cx: number, cy: number): void => {
    const rad = angle * Math.PI / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    // rotation about (cx, cy): x' = cos x - sin y + (cx - cos cx + sin cy), y' = sin x + cos y + (cy - sin cx - cos cy)
    const re = cx - cos * cx + sin * cy
    const rf = cy - sin * cx - cos * cy
    const n = (v: number) => Number(v.toFixed(6))
    svgCanvas.snapshotHistory.preview((root) => {
      let out = root
      for (const [el, { a, d, e, f }] of plan) {
        const m = [cos * a, sin * a, -sin * d, cos * d, cos * e - sin * f + re, sin * e + cos * f + rf].map(n)
        out = setAttrsById(out, el.id, { transform: `matrix(${m.join(' ')})` })
      }
      return out
    })
  }

  return {
    rotationGroupPlan,
    previewGroupRotation,
    rotationPlan,
    previewRotation,
    dragPlan,
    restateTurnFirst,
    previewDrag,
    previewScale,
    previewTurnedScale,
    previewAfter,
    removeElements,
    commitUndoableChange,
    commitTransforms,
    setElementsAttributes,
    bakeDrag,
    bakeTranslation,
    setElementAttributes,
    insertLooseElements,
    insertElementFromJson,
    changeSelectedAttributeByModel,
    moveToTopSelectedElement,
    moveToBottomSelectedElement,
    moveUpDownSelected,
    switchSelectedZorder,
    deleteSelectedElements
  }
}
