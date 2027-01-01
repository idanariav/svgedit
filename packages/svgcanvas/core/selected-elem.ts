/**
 * Tools for SVG selected element operation.
 * @module selected-elem
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */

import { assignAttributes, consolidateTransformList, getRotationAngle, remapReferences } from './dom-utils.ts'
import { matrixMultiply, transformListToTransform, getTransformList, getMatrixToContent } from './math.ts'
import { rotationFirst } from './rotation-first.ts'
import { planPlacement, moveEdit, moveElement } from './placement.ts'
import { isOutOfReach } from './object-state.ts'
import { withRails } from './text-path-follow.ts'
import { getGroupDetachTarget, applyGroupDetachTransform, applyGroupLook, standAlone } from './group-detach.ts'
import { createGroupOps } from './group-ops.ts'
import { getAlignBox } from './align-box.ts'
import { toCurrentGroupLocalDelta } from './event-group-context.ts'
import { alignType, distributeAxis, planAlign, planDistribute, referenceBox } from './align.ts'
import type { AlignOptions, Shifts } from './align.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBoxObject } from './bbox-utils.ts'

type Box = BBoxObject

/** The members `selected-elem.ts` gives its canvas. */
export interface SelectedElemApi {
  copySelectedElements(): void
  // Element manipulation
  moveSelectedElements(dx: number | number[], dy: number | number[], undoable?: boolean): boolean
  nudgeSelectedElements(dx: number, dy: number): boolean
  cloneSelectedElements(x: number, y: number): void
  transformAgain(): void
  matchStrokes(): void
  alignSelectedElements(type: string, relativeTo: string, options?: AlignOptions): void
  updateCanvas(w: number, h: number): { x: number, y: number, old_x: number, old_y: number, d_x: number, d_y: number }
  /** Select the next (true) or previous (false) element in the current layer. */
  cycleElement(next: boolean): void
  flipSelectedElements(scaleX: number, scaleY: number): void
}

export const createSelectedElem = (canvas: SvgCanvas): SelectedElemApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it
  Object.assign(canvas, createGroupOps(canvas))
  /**
 * Moves selected elements on the X/Y axis.
 * @param dx - number with the distance to move on the x-axis (or one distance per selected element)
 * @param dy - number with the distance to move on the y-axis (or one distance per selected element)
 * @param undoable - Boolean indicating whether or not the action should be undoable
 * @returns whether anything moved; with `undoable` the step is recorded, without it the caller records its own
 */

  const moveSelectedElements = (dx: number | number[], dy: number | number[], undoable = true): boolean =>
    // one move is one undo step, whichever way each shape is written (the model edit below, or the DOM fallback for what the
    // policy cannot place, text for one): a selection of both used to push two steps, and one Undo left half of it moved
    undoable && !svgCanvas.inTransaction()
      ? svgCanvas.transact('position', () => moveElements(dx, dy, true))
      : moveElements(dx, dy, undoable)

  /**
   * The arrow keys' move: (dx, dy) across the page, as `moveSelectedElements` takes it otherwise (screen units), which
   * measures it in the selection's parent. Inside an entered group that is turned or scaled the two differ.
   */
  const nudgeSelectedElements = (dx: number, dy: number): boolean => {
    const local = toCurrentGroupLocalDelta(svgCanvas, dx, dy)
    const moved = moveSelectedElements(local.dx, local.dy)
    // transformAgain repeats it on a copy taken out of the groups: the page's delta, as a drag records it
    const zoom = svgCanvas.getZoom()
    if (moved) svgCanvas.lastMoveDelta = { dx: dx / zoom, dy: dy / zoom }
    return moved
  }

  const moveElements = (dx: number | number[], dy: number | number[], undoable: boolean): boolean => {
    const selectedElements = svgCanvas.getSelectedElements()
    const zoom = svgCanvas.getZoom()
    // if undoable is not sent, default to true
    // if single values, scale them to the zoom
    if (!Array.isArray(dx)) {
      dx = (dx as number) / zoom
      dy = (dy as number) / zoom
      // Remember the delta (content units) so transformAgain can repeat it.
      if (undoable && (dx || dy)) svgCanvas.lastMoveDelta = { dx, dy }
    }

    let domMoved = false
    // The move is written as the placement policy says (placement.ts, roadmap R12), as a drag writes it: baked into a
    // shape's coordinates, a rotation turned about the moved centre, or a matrix in front of the rest; stated on the
    // model, one step. Only what the policy cannot place goes through the DOM below.
    const shifts: Array<{ id: string, entry: NonNullable<ReturnType<typeof planPlacement>>, mx: number, my: number }> = []
    const bySelf = new Set<Element>()
    // a text whose rail is moving too follows it: moved as well, it would go twice as far (text-path-follow.ts)
    for (const el of selectedElements) {
      if (el && withRails([el]).some((other) => other !== el && selectedElements.includes(other))) bySelf.add(el)
    }
    if (undoable || svgCanvas.inTransaction()) {
      selectedElements.forEach((selected, i) => {
        if (!selected?.id || bySelf.has(selected)) return
        // (callers that pass undoable=false are mid-way through something that placed a transform on purpose: clone, paste)
        if (!undoable && selected.hasAttribute('transform')) return
        const mx = Array.isArray(dx) ? dx[i] : dx
        const my = Array.isArray(dy) ? (dy as number[])[i] : dy as number
        // a turn behind another term, or one that stops the element being planned, is restated first, as a drag does
        if ((mx || my) && (getRotationAngle(selected) || !planPlacement(selected, true, true))) svgCanvas.restateTurnFirst(selected)
        const entry = planPlacement(selected, true, true)
        // a shape with feature data is baked on a copy at the end of a drag; a nudge leaves it to the DOM path.
        // A text's move is written over its rows too, which `moveEdit` alone does not say.
        if (!entry || entry.scratch || !(selected.localName === 'text' || moveEdit(selected, entry, mx, my))) return
        shifts.push({ id: selected.id, entry, mx, my })
        bySelf.add(selected)
      })
    }
    if (shifts.length) {
      svgCanvas.snapshotHistory.edit('position', (root) => {
        let out = root
        for (const { id, entry, mx, my } of shifts) out = moveElement(out, id, entry, mx, my) ?? out
        return out
      })
      svgCanvas.selectorManager.resizeSelectors([...bySelf])
    }
    selectedElements.forEach((selected, i) => {
      // an element this move leaves where it is (align: the one already on the line) gets nothing, not a translate(0 0)
      // that a group keeps (checkDrawing's `identity-transform`)
      const still = Array.isArray(dx) ? !dx[i] && !(dy as number[])[i] : !dx && !dy
      if (selected && !bySelf.has(selected) && !still) {
      // a turn hidden in the transform is restated first, as a drag does, or the bake below reads it as a scale
        if (undoable || svgCanvas.inTransaction()) svgCanvas.restateTurnFirst(selected)
        // Store the existing transform before modifying
        const existingTransform = selected.getAttribute('transform') || ''

        const xform = svgCanvas.getSvgRoot().createSVGTransform()
        const tlist = getTransformList(selected) as SVGTransformList

        // dx and dy could be arrays
        if (Array.isArray(dx)) {
          xform.setTranslate(dx[i], (dy as number[])[i])
        } else {
          xform.setTranslate(dx, dy as number)
        }

        if (tlist.numberOfItems) {
          tlist.insertItemBefore(xform, 0)
        } else {
          tlist.appendItem(xform)
        }

        const baked = svgCanvas.recalculateDimensions(selected)
        if (baked) {
          domMoved = true
        } else {
        // recalculateDimensions() declines to bake a group's transform (it
        // would push it down onto the children) or a clip-path/mask-carrying
        // element's transform (the silhouette in <defs> is static, so baking
        // would desync it — see recalculateDimensions()'s own comments) —
        // it just returns false and leaves the transform list untouched. The
        // `xform` inserted above is therefore never merged back in: every
        // nudge on such an element (e.g. holding an arrow key) permanently
        // appends one more raw translate item, forever, with nothing else to
        // ever consolidate them. event-select.js's mouseUp handler already
        // guards the equivalent mouse-drag path this way; do the same here
        // so a long nudging session doesn't leave a huge transform-list
        // chain that both svgedit's own per-frame transform math and the
        // renderer have to multiply through on every later interaction.
          consolidateTransformList(selected, { groups: true })
          if ((selected.getAttribute('transform') || '') !== existingTransform) domMoved = true
        }

        svgCanvas
          .selectorManager
          .requestSelector(selected)
          .resize()
      }
    })
    if (domMoved && undoable) svgCanvas.undoMgr.record('position')
    return domMoved || shifts.length > 0
  }

  /**
 * Create deep DOM copies (clones) of all selected elements and move them slightly
 * from their originals.
 * @param x number with the distance to move on the x-axis
 * @param y number with the distance to move on the y-axis
 */
  const cloneSelectedElements = (x: number, y: number): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    let i: number
    let elem: Element
    // find all the elements selected (stop at first null)
    const len = selectedElements.length

    const index = (el: Element | null): number => {
      if (!el) return -1
      let i = 0
      let current: Element | null = el
      do {
        i++
        current = current.previousElementSibling
      } while (current)
      return i
    }

    /** Sorts an array numerically and ascending. */
    const sortfunction = (a: Element, b: Element): number => {
      return index(b) - index(a)
    }
    selectedElements.sort(sortfunction)
    for (i = 0; i < len; ++i) {
      elem = selectedElements[i]
      if (!elem) {
        break
      }
    }
    // use slice to quickly get the subset of elements we need; a text on a path is copied with its path
    const copiedElements = withRails(selectedElements.slice(0, i)).sort(sortfunction)
    const railsAlong = new Set(copiedElements.filter((el) => !selectedElements.includes(el)))
    svgCanvas.clearSelection(true)
    // note that we loop in the reverse way because of the way elements are added
    // to the selectedElements array (top-first)
    const drawing = svgCanvas.getDrawing()

    // old id → new id of everything copied here (the elements, then the defs below)
    const idMap: Record<string, string> = {}

    const clones: Array<{ parent: Element, el: Element }> = []
    const detach = new Map<string, ReturnType<typeof getGroupDetachTarget>['matrix']>()
    i = copiedElements.length
    while (i--) {
    // Clone each element and replace it within copiedElements, appending the
    // clone back into its own original parent (layer or group) rather than a
    // single shared target — required once a selection can span layers (All
    // Layers mode), and equivalent to the old currentGroup/currentLayer
    // target in every case where a selection can only live in one place.
    //
    // Unlike the original, a duplicate should never inherit group
    // membership: if the original sits inside one or more nested groups,
    // detach the clone all the way out to the layer, baking in the groups'
    // combined transform, paint and opacity so it looks the same.
      const original = copiedElements[i]
      elem = copiedElements[i] = drawing.copyElem(original, idMap)
      const { targetParent, matrix, groups } = getGroupDetachTarget(original.parentNode as Element)
      clones.push({ parent: targetParent, el: elem })
      if (targetParent !== original.parentNode) {
        detach.set(elem.id, matrix)
        applyGroupLook(elem, groups)
      }
    }

    // Referenced <defs> elements (filters, gradients, markers, …) must not be
    // shared between the original and its duplicate — copyElem() above clones
    // only the selected element's own subtree, so a shape's filter="url(#…)"
    // would otherwise still point at the original's <filter>. That's most
    // visible with the shadow effect: since its filter region is a snapshot of
    // the referencing element's bbox (fx-filter's setRegion), a duplicate that
    // shares the original's filter renders clipped to the ORIGINAL's position
    // until something touches the original again. Clone the referenced defs
    // once and remap each duplicate's references onto its own copy,
    // mirroring what copySelectedElements/pasteElements already do for the
    // clipboard path. Read from the clones: they also name the paint a group gave.
    const originalDefs = svgCanvas.getReferencedDefElements(copiedElements)
    let defEntries: Array<{ parent: Element, el: Element }> = []
    if (originalDefs.length) {
      const clonedDefs = originalDefs.map((def) => def.cloneNode(true) as Element)
      Object.assign(idMap, svgCanvas.remapElementIdsAndRefs(clonedDefs, () => svgCanvas.getNextId()))
      const defs = svgCanvas.findDefs()
      defEntries = clonedDefs.map((def) => ({ parent: defs, el: def }))
    }

    // once all are copied: a connector, mirror twin or textPath copied with what it points at follows the copy
    remapReferences([...defEntries.map((d) => d.el), ...copiedElements as Element[]], idMap)

    if (clones.length) {
      svgCanvas.transact('Clone Elements', () => {
        // The clones are built detached; the model gets them (and the defs they point at), the renderer shows them
        svgCanvas.insertLooseElements([...defEntries, ...clones])
        const live = copiedElements.map((el) => svgCanvas.getElement(el.id) as Element)
        // baking in the groups' transform needs the element in the drawing
        for (const el of live) { const m = detach.get(el.id); if (m) applyGroupDetachTransform(el, m) }
        svgCanvas.leaveContextIfOutside(live)
        svgCanvas.addToSelection(live.reverse(), true) // Need to reverse for correct selection-adding; show grips so the clone is ready to resize
        moveSelectedElements(x, y, false)
        // the paths that came along stay unselected, as they were
        const extra = [...railsAlong].map((el) => svgCanvas.getElement(idMap[el.id]) as Element)
        if (extra.length) svgCanvas.removeFromSelection(extra)
      })
    }
  }

  /**
 * Repeat the last duplicate+transform (Illustrator's "Transform Again"):
 * clone the selection and offset it by the most recently committed move
 * delta (drag or nudge, recorded in `svgCanvas.lastMoveDelta` in content
 * units). Because the clones become the selection, pressing it repeatedly
 * builds a chain of evenly spaced copies.
 */
  const transformAgain = (): void => {
    const selected = svgCanvas.getSelectedElements().filter(Boolean)
    if (!selected.length) return
    const d = svgCanvas.lastMoveDelta || { dx: 10, dy: 10 }
    // cloneSelectedElements feeds moveSelectedElements, which divides by zoom —
    // pre-multiply so the recorded content-unit delta is applied exactly.
    const zoom = svgCanvas.getZoom()
    cloneSelectedElements(d.dx * zoom, d.dy * zoom)
  }

  /**
 * One-click stroke cleanup across the selection (groups included): every
 * stroked element gets the primary element's stroke-width plus round
 * joins/caps — uniform confident linework in one undo step.
 */
  const matchStrokes = (): void => {
    const selected = svgCanvas.getSelectedElements().filter(Boolean)
    if (!selected.length) return
    const skip = new Set(['title', 'desc', 'defs', 'metadata', 'image', 'use'])
    const targets: Element[] = []
    const collect = (el: Element): void => {
      if (skip.has(el.tagName)) return
      if (el.tagName === 'g' || el.tagName === 'a') {
        for (const c of el.children) collect(c)
        return
      }
      if ((el.getAttribute('stroke') || 'none') !== 'none') targets.push(el)
    }
    selected.forEach(collect)
    if (!targets.length) return

    const width = targets[0].getAttribute('stroke-width') || '1'
    let changed = false
    const changeAttr = (el: Element, attr: string, val: string): void => {
      const old = el.getAttribute(attr)
      if (old === val) return
      // a width-profiled stroke (with a border) takes the caps and joins in its outline too
      if (!svgCanvas.reshapeWidthStroke(el, attr, val)) el.setAttribute(attr, val)
      changed = true
    }
    for (const el of targets) {
      changeAttr(el, 'stroke-width', width)
      changeAttr(el, 'stroke-linejoin', 'round')
      changeAttr(el, 'stroke-linecap', 'round')
    }
    if (changed) svgCanvas.undoMgr.record('Match strokes')
  }
  /**
   * Aligns or distributes the selection (core/align.ts plans it; this measures the boxes and moves the objects).
   * @param type an align (`l c r t m b` or the long names) or a distribute (`dh` / `dv`: along x / y)
   * @param relativeTo what an align lines up with (the selection, its largest or smallest object, the page); a distribute
   *   against the page spreads the objects from page edge to page edge
   * @param options how a distribute spaces the objects (equal gaps, or equal steps of their edges / centres, or a fixed gap)
   */
  const alignSelectedElements = (type: string, relativeTo: 'selected' | 'largest' | 'smallest' | 'page', options: AlignOptions = {}): void => {
    const selected = svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el))
    if (!selected.length) return
    // Boxes are measured on the page (what "left" and "page" mean), not in an entered group's own space, which may be
    // moved, flipped or turned. A group with an alignment box is measured by that child (core/align-box.ts); the bounds
    // setting picks painted or geometric.
    const bounds = svgCanvas.snap.settings().bounds
    const spaces = selected.map((el) => getMatrixToContent(el.parentNode as Element))
    const boxes = selected.map((el, i) => getAlignBox(svgCanvas, el, bounds, spaces[i]) as Box)
    const keyEl = svgCanvas.keyObject.get()
    const key = keyEl && selected.includes(keyEl) ? selected.indexOf(keyEl) : null
    const axis = distributeAxis(type)
    let shifts: Shifts
    if (axis) {
      // largest / smallest mean nothing to a distribute: it spaces the selection, or spreads it over the page
      shifts = planDistribute(boxes, axis, {
        mode: options.mode,
        spacing: options.spacing,
        key,
        page: relativeTo === 'page' && !options.spacing ? { w: svgCanvas.getContentW(), h: svgCanvas.getContentH() } : null
      })
    } else {
      const kind = alignType(type)
      if (!kind) return
      const ref = referenceBox(boxes, relativeTo, { w: svgCanvas.getContentW(), h: svgCanvas.getContentH() }, key)
      shifts = planAlign(boxes, kind, ref)
    }
    // each shift back into its object's parent space, where a move is written (a vector: the linear part only)
    const local = spaces.map((space, i) => {
      const m = space.inverse()
      const tidy = (v: number): number => Math.abs(v) < 1e-9 ? 0 : v
      return { dx: tidy(m.a * shifts.dx[i] + m.c * shifts.dy[i]), dy: tidy(m.b * shifts.dx[i] + m.d * shifts.dy[i]) }
    })
    moveSelectedElements(local.map((v) => v.dx), local.map((v) => v.dy))
  }

  /**
 * Flips selected elements horizontally or vertically by transforming actual coordinates.
 * @param scaleX - Scale factor for X axis (-1 for horizontal flip, 1 for no flip)
 * @param scaleY - Scale factor for Y axis (1 for no flip, -1 for vertical flip)
 */
  const flipSelectedElements = (scaleX: number, scaleY: number): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    const svgRoot = svgCanvas.getSvgRoot()
    const flips: Array<{ el: Element, attrs: Record<string, string | null> }> = []

    ;(selectedElements as Array<SVGGraphicsElement | null>).forEach((selected) => {
      if (!selected) return

      const localBBox = selected.getBBox()
      if (!localBBox) return

      const tlist = getTransformList(selected) as SVGTransformList
      const elemMatrix = transformListToTransform(tlist).matrix

      // Pivot the flip around the element's *true* axis-aligned bbox centre in
      // parent space. getStrokedBBoxDefaultVisible reports the bbox in the
      // element's un-rotated frame, so using it as the pivot would shift rotated
      // or skewed elements. Transform the geometry corners by the element's own
      // matrix and take the axis-aligned centre instead.
      const corners = [
        [localBBox.x, localBBox.y],
        [localBBox.x + localBBox.width, localBBox.y],
        [localBBox.x, localBBox.y + localBBox.height],
        [localBBox.x + localBBox.width, localBBox.y + localBBox.height]
      ].map(([x, y]) => {
        const pt = svgRoot.createSVGPoint()
        pt.x = x
        pt.y = y
        return pt.matrixTransform(elemMatrix)
      })
      const xs = corners.map(p => p.x)
      const ys = corners.map(p => p.y)
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2

      const flipMatrix = svgRoot
        .createSVGMatrix()
        .translate(cx, cy)
        .scaleNonUniform(scaleX, scaleY)
        .translate(-cx, -cy)

      // Apply the flip *after* (on top of) the existing transform so the mirror
      // happens in the element's visible coordinate space — flipMatrix · existing.
      // This keeps the element's bbox centre exactly where it was. We collapse the
      // whole list into a single matrix rather than going through
      // recalculateDimensions, which decomposes rotation/scale and would relocate
      // rotated or non-uniformly scaled elements.
      const combinedMatrix = matrixMultiply(flipMatrix, elemMatrix)

      // Written rotation-first: a mirror negates the turn, which stays the element's readable rotate() (a bare matrix
      // would hide it, and the selection box and the next turn would read the shape as unturned)
      const angle = getRotationAngle(selected)
      const centre = { x: localBBox.x + localBBox.width / 2, y: localBBox.y + localBBox.height / 2 }
      const transform = rotationFirst(combinedMatrix, centre, scaleX * scaleY < 0 ? -angle : angle)
      flips.push({ el: selected, attrs: { transform: transform || null } })
    })

    // The flips are stated on the model: one step, the renderer writes the transforms (the model addresses elements by id)
    for (const { el } of flips) el.id ||= svgCanvas.getNextId()
    if (svgCanvas.setElementsAttributes('Flip Elements', flips)) {
      for (const { el } of flips) svgCanvas.selectorManager.requestSelector(el).resize()
    }
  }

  /**
 * Remembers the current selected elements on the clipboard.
 */
  const documentOrder = (a: Element, b: Element): number => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1

  const copySelectedElements = (): void => {
    const selectedElements = svgCanvas.getSelectedElements().filter(Boolean)
    // each as it looks in the drawing: one inside a group takes the group's place, paint and opacity with it
    const copied = withRails(selectedElements).sort(documentOrder).map(standAlone)
    const elemsJson = copied.map(({ el, frame }) => {
      const json = svgCanvas.getJsonFromSvgElements(el)
      if (json && frame) json._frame = frame
      return json
    })
    // Carry the referenced paint servers (gradients, filters, markers, …) on the
    // clipboard, tagged `_defs`, so a paste into another drawing recreates them
    // instead of leaving dangling url(#…) references and a corrupted <defs>.
    const defsJson = svgCanvas.getReferencedDefElements(copied.map((c) => c.el))
      .map((d) => {
        const json = svgCanvas.getJsonFromSvgElements(d)
        if (json) json._defs = true
        return json
      })
      .filter(Boolean)
    const data = JSON.stringify([...defsJson, ...elemsJson])
    // Use sessionStorage for the clipboard data.
    sessionStorage.setItem(svgCanvas.getClipboardID(), data)
    svgCanvas.flashStorage()

    // Also mirror onto the system clipboard so the native paste handler can tell
    // an internal copy apart from external content (e.g. an SVG copied from
    // another app). Write may reject (permissions / no user gesture) — ignore.
    try {
      navigator.clipboard?.writeText(data)?.catch(() => {})
    } catch { /* clipboard unavailable */ }

    // Other same-window editor instances share the sessionStorage clipboard
    // but have their own Paste controls, so they need telling to re-check it
    // (see the 'svgedit:clipboardchange' listener in EditorStartup.js).
    document.dispatchEvent(new CustomEvent('svgedit:clipboardchange'))
  }

  /**
 * Updates the editor canvas width/height/position after a zoom has occurred.
 * @param w - number with the new width
 * @param h - number with the new height
 */
  const updateCanvas = (w: number, h: number): { x: number, y: number, old_x: number, old_y: number, d_x: number, d_y: number } => {
    svgCanvas.getSvgRoot().setAttribute('width', String(w))
    svgCanvas.getSvgRoot().setAttribute('height', String(h))
    const zoom = svgCanvas.getZoom()
    const bg = svgCanvas.$id('canvasBackground') as Element
    const oldX = Number(svgCanvas.getSvgContent().getAttribute('x'))
    const oldY = Number(svgCanvas.getSvgContent().getAttribute('y'))
    const x = (w - svgCanvas.contentW * zoom) / 2
    const y = (h - svgCanvas.contentH * zoom) / 2

    assignAttributes(svgCanvas.getSvgContent(), {
      width: svgCanvas.contentW * zoom,
      height: svgCanvas.contentH * zoom,
      x,
      y,
      viewBox: `0 0 ${svgCanvas.contentW} ${svgCanvas.contentH}`
    })

    assignAttributes(bg, {
      width: svgCanvas.getSvgContent().getAttribute('width') ?? '',
      height: svgCanvas.getSvgContent().getAttribute('height') ?? '',
      x,
      y
    })

    const bgImg = svgCanvas.getElement('background_image')
    if (bgImg) {
      assignAttributes(bgImg, {
        width: '100%',
        height: '100%'
      })
    }

    svgCanvas.selectorManager.selectorParentGroup.setAttribute(
      'transform',
    `translate(${x},${y})`
    )

    // Invoked upon updates to the canvas.
    svgCanvas.call('canvasUpdated',
      {
        new_x: x,
        new_y: y,
        old_x: oldX,
        old_y: oldY,
        d_x: x - oldX,
        d_y: y - oldY
      }
    )
    // the tool overlay and the mask view's follow #svgcontent's box
    svgCanvas.refreshToolOverlay?.()
    svgCanvas.clipMask?.refreshView()
    svgCanvas.imageCrop?.refresh()
    return { x, y, old_x: oldX, old_y: oldY, d_x: x - oldX, d_y: y - oldY }
  }
  /**
 * Select the next/previous element within the current layer.
 * @param next - true = next and false = previous element
 */
  const cycleElement = (next: boolean): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    const currentGroup = svgCanvas.getCurrentGroup()
    let num: number
    const curElem = selectedElements[0]
    let elem: Element | undefined
    // a locked object takes no selection (Tab would stop there) and a hidden one would be selected unseen
    const allElems = svgCanvas.getVisibleElements(
      currentGroup || svgCanvas.getCurrentDrawing().getCurrentLayer() as Element
    ).filter((el) => !isOutOfReach(el))
    if (!allElems.length) {
      return
    }
    // nothing to go on from: the selection is empty, or not among these (on another layer, or a copy just pasted out of
    // the entered group)
    if (!curElem || !allElems.includes(curElem)) {
      num = next ? allElems.length - 1 : 0
      elem = allElems[num]
    } else {
      let i = allElems.length
      while (i--) {
        if (allElems[i] === curElem) {
          num = next ? i - 1 : i + 1
          if (num >= allElems.length) {
            num = 0
          } else if (num < 0) {
            num = allElems.length - 1
          }
          elem = allElems[num]
          break
        }
      }
    }
    svgCanvas.selectOnly([elem as Element], true)
    svgCanvas.call('selected', selectedElements)
  }

  return {
    copySelectedElements,
    moveSelectedElements, // Moves selected elements on the X/Y axis.
    nudgeSelectedElements, // The arrow keys' move, across the page
    cloneSelectedElements, // Create deep DOM copies (clones) of all selected elements and move them slightly
    transformAgain, // Repeat the last duplicate+transform (clone offset by the last committed move delta)
    matchStrokes, // Uniform stroke-width + round joins/caps across the selection
    alignSelectedElements, // Aligns selected elements.
    updateCanvas, // Updates the editor canvas width/height/position after a zoom has occurred.
    cycleElement, // Select the next/previous element within the current layer.
    flipSelectedElements // Flips selected elements horizontally or vertically
  }
}
