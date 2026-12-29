/**
 * Tools for selection.
 * @module selection
 * @license MIT
 * @copyright 2011 Jeff Schiller
 */

import { NS } from './namespaces.ts'
import { getBBox, requireBBox } from './bbox-utils.ts'
import {
  transformPoint,
  transformListToTransform,
  getTransformList,
  getMatrixToContent,
  transformBox,
  isIdentity,
  matrixMultiply
} from './math.ts'
import { leadingAngle, rotationFirst } from './rotation-first.ts'
import { getClosest } from '../common/util.ts'
import Layer from './layer.ts'
import { isObjectLocked, isObjectHidden } from './object-state.ts'
import { LoadReport, type RemovedContent } from './load-report.ts'
import { domProbe, takenByBox, takenByTrail, type Candidate, type FlatCache, type Mat, type Pt } from './hit.ts'
import { isExtensionHook } from './extension-hooks.ts'
import { sanitizeSvg } from './sanitize.ts'
import { warn, error as logError } from '../common/logger.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { ExtensionResult } from '../svgcanvas.ts'
import type { BBox } from '../svgcanvas.ts'
import type { BBoxObject } from './bbox-utils.ts'
import type { ElementAndBBox } from './canvas-state.ts'
import type { ExtensionHookPayloads } from './extension-hooks.ts'

type ExtensionHook = (vars: unknown) => unknown

/** The members `selection.ts` gives its canvas. */
export interface SelectionApi {
  /** The element a pointer event is on, as the selection logic sees it (the svg root for "nothing"). */
  getMouseTarget(evt: Event): Element
  getMouseTarget(evt: Event | null | undefined): Element | null
  getMouseTargetFromNode(node: Element): Element
  getMouseTargetFromNode(node: Element | null | undefined): Element | null
  clearSelection(noCall?: boolean): void
  /** Strip disallowed elements/attributes from `node` in place (per-instance). */
  addToSelection(elemsToAdd: ArrayLike<Element>, showGrips?: boolean): void
  /**
   * The elements the rubber band (or `rect`, in content units) takes. The band's own call is shape-accurate: a shape is
   * taken where its outline or fill meets the band, not wherever its box does (`core/hit.ts`); `enclosed` takes only the
   * shapes wholly inside. A call with a `rect` is a box test unless `shape` asks for more (stacking order uses boxes).
   */
  /**
   * Every object a click or a band could select in the editing scope, bottom first: the entered group's children, or the
   * current layer's (every visible layer's in All Layers mode); not hidden, not locked, with a box.
   */
  getSelectableElements(): Element[]
  /** The elements a freehand trail (points in content units) touches: it crosses their outline or runs inside their fill (`ignoreFill`: only their outline). Bottom first. */
  getTrailIntersectionList(trail: Array<{ x: number, y: number }>, opts?: { ignoreFill?: boolean }): Element[]
  getIntersectionList(rect?: BBox, opts?: { enclosed?: boolean, shape?: boolean }): Element[] | null
  runExtensions(action: keyof ExtensionHookPayloads, vars: unknown, returnArray: true): ExtensionResult[]
  runExtensions(action: keyof ExtensionHookPayloads, vars?: unknown, returnArray?: false): ExtensionResult | false
  groupSvgElem(elem: Element): void
  /** Sanitize a parsed file and normalise its paths; returns what was dropped from it. */
  prepareSvg(newDoc: XMLDocument): RemovedContent[]
  recalculateAllSelectedDimensions(): void
  setRotationAngle(val: number | string, preventUndo?: boolean): void
  updateGroupSelector(elem?: Element): void
}

export const createSelection = (canvas: SvgCanvas): SelectionApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it

  /**
 * Shows or hides the multi-selection group box + resize grips depending on how
 * many elements are currently selected. With 2+ elements selected it draws one
 * union bounding box (uniform group-scale); otherwise it hides it so the normal
 * single-element selector takes over.
 */
  const updateGroupSelectorMethod = (): void => {
    svgCanvas.keyObject?.sync() // a selection change may end the key object
    const elems = svgCanvas.getSelectedElements().filter(Boolean)
    if (elems.length > 1) {
      svgCanvas.selectorManager.showGroupSelector(svgCanvas.getStrokedBBoxDefaultVisible(elems))
    } else {
      svgCanvas.selectorManager.hideGroupSelector()
    }
  }

  /**
 * Clears the selection. The 'selected' handler is then optionally called.
 * This should really be an intersection applying to all types rather than a union.
 */
  const clearSelectionMethod = (noCall?: boolean): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    selectedElements.forEach((elem) => {
      if (!elem) {
        return
      }

      svgCanvas.selectorManager.releaseSelector(elem)
    })
    svgCanvas?.setEmptySelectedElements()
    svgCanvas.updateGroupSelector()

    if (!noCall) {
      svgCanvas.call('selected', svgCanvas.getSelectedElements())
    }
    svgCanvas.textActions?.selectionChanged?.()
  }

  /**
 * Adds a list of elements to the selection. The 'selected' handler is then called.
 */
  const addToSelectionMethod = (elemsToAdd: ArrayLike<Element>, showGrips?: boolean): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    if (!elemsToAdd.length) {
      return
    }
    // find the first null in our selectedElements array

    let firstNull = 0
    while (firstNull < selectedElements.length) {
      if (selectedElements[firstNull] === null) {
        break
      }
      ++firstNull
    }

    // every new box is read before the first selector is drawn (see `resizeSelectors`)
    const boxes = new Map(Array.from(elemsToAdd, (el) => [el, elemsToAdd.length > 1 && (el as Partial<SVGGraphicsElement>)?.getBBox ? getBBox(el) : null]))

    // now add each element consecutively
    let i = elemsToAdd.length
    while (i--) {
      let elem = elemsToAdd[i] as Element & Partial<SVGGraphicsElement>
      if (!elem || !elem.getBBox) {
        continue
      }

      if (elem.tagName === 'a' && elem.childNodes.length === 1) {
      // Make "a" element's child be the selected element
        elem = elem.firstChild as Element & Partial<SVGGraphicsElement>
      }

      // Locked objects (and everything in a locked group) cannot be selected
      if (isObjectLocked(elem)) {
        continue
      }

      // if it's not already there, add it
      if (!selectedElements.includes(elem)) {
        selectedElements[firstNull] = elem

        // only the first selectedBBoxes element is ever used in the codebase these days
        // if (j === 0) selectedBBoxes[0] = utilsGetBBox(elem);
        firstNull++
        const sel = svgCanvas.selectorManager.requestSelector(elem, boxes.get(elem))

        if (selectedElements.length > 1) {
          sel.showGrips(false)
        }
      }
    }
    if (!selectedElements.length) {
      return
    }
    svgCanvas.call('selected', selectedElements)
    svgCanvas.textActions?.selectionChanged?.()

    if (selectedElements.length === 1) {
      svgCanvas.selectorManager
        .requestSelector(selectedElements[0])
        .showGrips(Boolean(showGrips))
    }

    // make sure the elements are in the correct order
    // See: https://www.w3.org/TR/DOM-Level-3-Core/core.html#Node3-compareDocumentPosition

    selectedElements.sort((a, b) => {
      if (a && b && typeof a.compareDocumentPosition === 'function') {
        return 3 - (b.compareDocumentPosition(a) & 6)
      }
      if (!a) {
        return 1
      }
      return 0
    })

    // Make sure first elements are not null
    while (!selectedElements[0]) {
      selectedElements.shift()
    }

    // draw/refresh the group box when 2+ elements are selected
    svgCanvas.updateGroupSelector()
  }
  /**
 */
  const getMouseTargetMethod = (evt: Event | null | undefined): Element | null => {
    if (!evt) {
      return null
    }
    return getMouseTargetFromNode(evt.target as Element)
  }
  /**
 * Resolve a raw DOM node (e.g. the literal element under the cursor) to the
 * selectable element it represents, honoring the current group-isolation
 * context. Shared by `getMouseTarget` (which passes `evt.target`) and the
 * proximity hit-testing in `event.js` (which passes nodes from
 * `elementsFromPoint`).
 */
  const getMouseTargetFromNode = (node: Element | null | undefined): Element | null => {
    if (!node) {
      return null
    }
    // (walks up the tree: a step past the top is null, which the checks below catch)
    type Target = Element & { correspondingUseElement?: Element }
    // a hit proxy of a mask being edited stands for its shape in the mask (core/mask-edit.ts)
    let mouseTarget = (svgCanvas.clipMask?.sourceOf(node) ?? node) as Target

    // if it was a <use>, Opera and WebKit return the SVGElementInstance
    if (mouseTarget.correspondingUseElement) {
      mouseTarget = mouseTarget.correspondingUseElement
    }

    // for foreign content, go up until we find the foreignObject
    // WebKit browsers set the mouse target to the svgcanvas div
    if (
      ([NS.MATH, NS.HTML] as string[]).includes(mouseTarget.namespaceURI as string) &&
    mouseTarget.id !== 'svgcanvas'
    ) {
      while (mouseTarget.nodeName !== 'foreignObject') {
        mouseTarget = mouseTarget.parentNode as Target
        if (!mouseTarget) {
          return svgCanvas.getSvgRoot()
        }
      }
    }

    // Get the desired mouseTarget with jQuery selector-fu
    // If it's root-like, select the root
    const currentLayer = svgCanvas.getCurrentDrawing().getCurrentLayer()
    const currentGroup = svgCanvas.getCurrentGroup()
    const svgRoot = svgCanvas.getSvgRoot()
    const container = svgCanvas.getDOMContainer()
    const content = svgCanvas.getSvgContent()
    // In All Layers mode (and not isolated inside a group), any layer is a
    // valid selection boundary, not just the current one.
    const anyLayer = svgCanvas.getAllLayersMode() && !currentGroup
    if (
      ([svgRoot, container, content, currentLayer] as Element[]).includes(mouseTarget) ||
    (anyLayer && Layer.isLayer(mouseTarget))
    ) {
      return svgCanvas.getSvgRoot()
    }

    // If it's a selection grip, return the grip parent
    if (getClosest(mouseTarget.parentNode as Element, '#selectorParentGroup')) {
    // While we could instead have just returned mouseTarget,
    // this makes it easier to indentify as being a selector grip
      return svgCanvas.selectorManager.selectorParentGroup
    }

    // anyLayer is a deliberately loop-invariant guard; mouseTarget (the other
    // operand) is what actually advances the loop each iteration.
    /* eslint-disable-next-line no-unmodified-loop-condition */
    while (
      !mouseTarget?.parentNode?.isSameNode(currentGroup || currentLayer) &&
    /* eslint-disable-next-line no-unmodified-loop-condition */
    !(anyLayer && Layer.isLayer(mouseTarget?.parentNode as Element))
    ) {
      mouseTarget = mouseTarget.parentNode as Target
      // The node isn't inside the drawing at all (interactive overlays like
      // the ruler guides, editor chrome) — treat it like empty canvas instead
      // of walking off the top of the document.
      if (!mouseTarget) return svgCanvas.getSvgRoot()
    }

    // A locked object is not a target: the press falls through to the canvas
    if (isObjectLocked(mouseTarget)) return svgCanvas.getSvgRoot()

    return mouseTarget
  }
  /**
 * Run a hook on every extension that has it.
 * @todo Consider: Should this return an array by default, so extension results aren't overwritten?
 * @param action - A registered hook name (see core/extension-hooks.ts)
 * @param vars - The hook's payload, typed by `ExtensionHookPayloads` (or a function of the extension name returning it)
 * @returns each extension's result (an array with `returnArray`, else the last one; `false` when none ran)
 */
  const runExtensionsMethod = ((
    action: keyof ExtensionHookPayloads,
    vars?: unknown,
    returnArray?: boolean
  ): unknown => {
    if (!isExtensionHook(action)) {
      warn(`runExtensions: unknown hook "${action}"; add it to extension-hooks.ts`, undefined, 'extensions')
    }
    let result: unknown = false
    const results: unknown[] = []
    for (const [name, ext] of Object.entries(svgCanvas.getExtensions())) {
      if (typeof vars === 'function') {
        vars = (vars as (name: string) => unknown)(name) // ext, action
      }
      if (ext.eventBased) {
        const event = new CustomEvent('svgedit', {
          detail: {
            action,
            vars
          }
        })
        document.dispatchEvent(event)
      } else if (ext[action]) {
        try {
          if (returnArray) {
            results.push((ext[action] as ExtensionHook)(vars))
          } else {
            result = (ext[action] as ExtensionHook)(vars)
          }
        } catch (err) {
          logError(`Extension "${name}" threw during "${action}":`, err, 'selection')
        }
      }
    }
    return returnArray ? results : result
  }) as SvgCanvas['runExtensions']

  const plain = (m: SVGMatrix): Mat => ({ a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f })

  /**
 * Get all elements that have a BBox (excludes `<defs>`, `<title>`, etc).
 * Note that 0-opacity, off-screen etc elements are still considered "visible"
 * for this function.
 * @param parent - The parent DOM element to search within
 */
  const getVisibleElementsAndBBoxes = (parent: Element): ElementAndBBox[] => {
    if (!parent) {
      const svgContent = svgCanvas.getSvgContent()
      parent = svgContent
    }
    const contentElems: ElementAndBBox[] = []
    const elements = parent.children
    // When the parent is a transformed container (e.g. rubber-band selecting
    // while editing inside a group), child bboxes are returned in the parent's
    // local space. Map them to content space so intersection testing matches the
    // rubber band, which is tracked in content coords. No-op for an untransformed
    // parent such as a layer.
    const toContent = parent.nodeType === 1 ? getMatrixToContent(parent) : null
    const mapBox = (bb: BBoxObject | null): BBoxObject | null => {
      if (!bb || !toContent || isIdentity(toContent)) { return bb }
      return transformBox(bb.x, bb.y, bb.width, bb.height, toContent).aabox
    }
    Array.from(elements).forEach((elem) => {
      if ((elem as SVGGraphicsElement).getBBox && !elem.hasAttribute('data-se-ephemeral') && !isObjectLocked(elem) && !isObjectHidden(elem)) {
        contentElems.push({ elem, bbox: mapBox(svgCanvas.getStrokedBBoxDefaultVisible([elem])), toContent: toContent ? plain(toContent) : undefined })
      }
    })
    return contentElems.reverse()
  }

  /**
 * This method sends back an array or a NodeList full of elements that
 * intersect the multi-select rubber-band-box on the currentLayer only.
 *
 * We brute-force `getIntersectionList` for browsers that do not support it (Firefox).
 *
 * Reference:
 * Firefox does not implement `getIntersectionList()`, see {@link https://bugzilla.mozilla.org/show_bug.cgi?id=501421}.
 * @returns Bbox elements
 */
  /** The shapes flattened for the marquee in progress, kept with the candidate list they belong to (a new list is a new marquee). */
  const flatCaches = new WeakMap<object, FlatCache>()
  const probe = domProbe((el) => plain(transformListToTransform(getTransformList(el)).matrix), getBBox)

  /** The parents whose children a click, a band or a trail may take: the entered group, or the layer (every visible one in All Layers mode). */
  const selectionParents = (): Element[] => {
    const group = svgCanvas.getCurrentGroup()
    const drawing = svgCanvas.getCurrentDrawing()
    if (svgCanvas.getAllLayersMode() && !group) {
      return drawing.all_layers.map((l) => l.getGroup()).filter((g) => drawing.getLayerVisibility(g))
    }
    const parent = group || drawing.getCurrentLayer()
    return parent ? [parent] : []
  }

  const getSelectableElementsMethod = (): Element[] =>
    selectionParents().flatMap((parent) => getVisibleElementsAndBBoxes(parent).map(({ elem }) => elem).reverse())

  /** The objects a band or a trail may take with their boxes, kept on the canvas while the gesture lasts (`setCurBBoxes([])` ends it). */
  const loadCandidates = (): Candidate[] => {
    if (svgCanvas.getCurBBoxes().length === 0) {
      svgCanvas.setCurBBoxes(selectionParents().flatMap(getVisibleElementsAndBBoxes))
    }
    return svgCanvas.getCurBBoxes() as Candidate[]
  }

  const flatCacheOf = (candidates: Candidate[]): FlatCache => {
    let cache = flatCaches.get(candidates)
    if (!cache) { cache = new Map(); flatCaches.set(candidates, cache) }
    return cache
  }

  /**
 * The elements the rubber band (or `rect`) takes: the objects of the editing scope whose box meets it and, for the band
 * itself, whose outline or fill does too (`core/hit.ts`); `enclosed` takes only those wholly inside.
 *
 * We brute-force this for browsers that do not support `getIntersectionList` (Firefox, see
 * {@link https://bugzilla.mozilla.org/show_bug.cgi?id=501421}), and for shapes: the native list is by box.
 * @returns the elements, bottom first
 */
  const getIntersectionListMethod = (rect?: BBox, opts: { enclosed?: boolean, shape?: boolean } = {}): Element[] | null => {
    const zoom = svgCanvas.getZoom()
    if (!svgCanvas.getRubberBox()) {
      return null
    }

    // the rubber band in content units (from the rubber-band element's own box, or the caller's)
    let rubberBBox: BBox
    if (!rect) {
      const box = requireBBox(svgCanvas.requireRubberBox())
      rubberBBox = { x: box.x / zoom, y: box.y / zoom, width: box.width / zoom, height: box.height / zoom }
    } else {
      rubberBBox = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }

    // only the band's own look is kept for its next move: a command asking about a rectangle looks afresh
    const candidates = rect ? selectionParents().flatMap(getVisibleElementsAndBBoxes) : loadCandidates()
    if (!rubberBBox.width) return []
    const shape = opts.shape ?? !rect
    // in document order (bottom first), as the list has always been
    return takenByBox(candidates, rubberBBox, { enclosed: Boolean(opts.enclosed), probe: shape ? probe : null, cache: flatCacheOf(candidates) }).reverse()
  }

  /** The elements a freehand trail (points in content units) touches: its stroke crosses their outline, or runs inside their fill. */
  const getTrailIntersectionListMethod = (trail: Pt[], opts: { ignoreFill?: boolean } = {}): Element[] => {
    const candidates = loadCandidates()
    return takenByTrail(candidates, trail, { probe, cache: flatCacheOf(candidates), ignoreFill: opts.ignoreFill }).reverse()
  }

  /**
 * Wrap an SVG element into a group element, mark the group as 'gsvg'.
 * @param elem - SVG element to wrap
 */
  const groupSvgElem = (elem: Element): void => {
    const dataStorage = svgCanvas.getDataStorage()
    const g = document.createElementNS(NS.SVG, 'g')
    elem.replaceWith(g)
    g.appendChild(elem)
    dataStorage.put(g, 'gsvg', elem)
    g.id = svgCanvas.getNextId('g')
  }

  /**
 * Runs the SVG Document through the sanitizer and then updates its paths.
 * @param newDoc - The SVG DOM document
 */
  const prepareSvg = (newDoc: XMLDocument): RemovedContent[] => {
    const report = new LoadReport()
    sanitizeSvg(newDoc.documentElement, report)

    // convert paths into absolute commands
    const paths = [...newDoc.getElementsByTagNameNS(NS.SVG, 'path')]
    paths.forEach((path) => {
      const convertedPath = svgCanvas.pathActions.convertPath(path as SVGPathElement, false)
      path.setAttribute('d', convertedPath)
      svgCanvas.pathActions.fixEnd(path)
    })
    return report.list()
  }

  /**
 * Turns the first selected element to `angle`: the content turns about the point its centre is drawn at, by the difference to
 * the angle it shows, and the transform is written in the editor's normal form (`rotate(angle cx cy)` then the rest,
 * core/rotation-first.ts). Whatever form the list was in (a rotate() saved off the content's centre, a turn inside a matrix),
 * nothing moves: the old way replaced the leading rotate() and re-centred it, which moved everything behind it.
 * @param angle - The new rotation angle in degrees
 * @param preventUndo - Indicates whether the action should be undoable or not
 */
  const setRotationAngle = (angle: string | number, preventUndo: boolean): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    // ensure val is the proper type
    const val = Number.parseFloat(String(angle))
    if (!Number.isFinite(val)) return
    const elem = selectedElements[0]
    const bbox = requireBBox(elem)
    const centre = { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 }
    const whole = transformListToTransform(getTransformList(elem) as SVGTransformList).matrix
    const at = transformPoint(centre.x, centre.y, whole)
    const turn = svgCanvas.getSvgRoot().createSVGTransform()
    turn.setRotate(val - leadingAngle(whole, svgCanvas.getRotationAngle(elem)), at.x, at.y)
    const value = rotationFirst(matrixMultiply(turn.matrix, whole), centre, val)

    if (preventUndo) {
      if (value) elem.setAttribute('transform', value)
      else elem.removeAttribute('transform')
    } else {
      svgCanvas.changeSelectedAttribute('transform', value, selectedElements)
    }
    // const pointGripContainer = svgCanvas.getElement('pathpointgrip_container');
    // if (elem.nodeName === 'path' && pointGripContainer) {
    //   pathActions.setPointContainerTransform(elem.getAttribute('transform'));
    // }
    const selector = svgCanvas.selectorManager.requestSelector(
      selectedElements[0]
    )
    selector.resize()
    svgCanvas.getSelector().updateGripCursors(val)
  }

  /**
 * Runs `recalculateDimensions` on the selected elements,
 * recording one step when any of them baked its transform.
 */
  const recalculateAllSelectedDimensions = (): void => {
    const text =
    svgCanvas.getCurrentResizeMode() === 'none' ? 'position' : 'size'
    let baked = false
    const selectedElements = svgCanvas.getSelectedElements()

    selectedElements.forEach((elem) => {
      if (svgCanvas.recalculateDimensions(elem)) baked = true
    })

    if (baked) svgCanvas.undoMgr.record(text)
  }

  return {
    // null only for a missing event / node; the declaration overloads that (members.d.ts)
    getMouseTarget: getMouseTargetMethod as SvgCanvas['getMouseTarget'],
    getMouseTargetFromNode: getMouseTargetFromNode as SvgCanvas['getMouseTargetFromNode'],
    clearSelection: clearSelectionMethod,
    addToSelection: addToSelectionMethod,
    getSelectableElements: getSelectableElementsMethod,
    getIntersectionList: getIntersectionListMethod,
    getTrailIntersectionList: getTrailIntersectionListMethod,
    runExtensions: runExtensionsMethod,
    groupSvgElem,
    prepareSvg,
    recalculateAllSelectedDimensions,
    setRotationAngle,
    updateGroupSelector: updateGroupSelectorMethod
  }
}
