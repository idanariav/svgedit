/**
 * DOM element selection box tools.
 * @module select
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria, 2010 Jeff Schiller
 */

import { isWebkit } from '../common/browser.ts'
import { getRotationAngle } from './dom-utils.ts'
import { getBBox } from './bbox-utils.ts'
import { alignBoxChild, getAlignBox } from './align-box.ts'
import { isAreaOverflowing } from './text-rows.ts'
import { updateTextPathHandle } from './text-path-handle.ts'
import { transformListToTransform, transformBox, transformPoint, matrixMultiply, getTransformList, getMatrixToContent } from './math.ts'
import { NS } from './namespaces'
import { warn } from '../common/logger.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBoxObject } from './bbox-utils.ts'

/** One element's selection box: the dashed outline and the position the grips take around it. */
export interface SelectorApi {
  id: number
  /** The element being boxed; `null` while the selector is free (released). */
  selectedElement: Element
  locked: boolean
  hasGrips?: boolean
  selectorGroup: Element
  selectorRect: Element
  gripCoords: Record<string, number[]>
  reset: (e: Element, bbox?: BBoxObject | null) => void
  showGrips: (show: boolean) => void
  resize: (bbox?: BBoxObject | null) => void
}

/** The selection boxes, the 8 resize grips and the rotate grip they share, and the rubber band. */
export interface SelectorManagerApi {
  selectorParentGroup: Element
  rubberBandBox: Element | null
  selectors: SelectorApi[]
  selectorMap: Record<string, SelectorApi>
  selectorGrips: Record<string, SVGElement>
  selectorGripsGroup: Element
  rotateGripConnector: Element
  rotateGrip: Element
  groupSelectorRect: Element | null
  initGroup: () => void
  requestSelector: (elem: Element | null | undefined, bbox?: BBoxObject | null) => SelectorApi
  resizeSelectors: (elems: readonly Element[]) => void
  releaseSelector: (elem: Element) => void
  getRubberBandBox: () => SVGRectElement
  showGroupSelector: (contentBBox: BBoxObject | null, angle?: number) => void
  hideGroupSelector: () => void
}

/** The per-canvas `Selector` class (static `updateGripCursors` included). */
export interface SelectorClassApi {
  new (id: number, elem: Element, bbox?: BBoxObject | null): SelectorApi
  updateGripCursors: (angle: number) => void
}

// change radius if touch screen
// Bigger handles whenever the primary pointer is a finger (not only where `ontouchstart` exists).
export const gripRadius = (window.ontouchstart || window.matchMedia?.('(pointer: coarse)').matches) ? 10 : 4

/** The members `select.ts` gives its canvas. */
export interface SelectApi {
  /** Per-canvas selector box manager (core/select.js). */
  selectorManager: SelectorManagerApi
  getSelectorManager(): SelectorManagerApi
  SelectorClass: SelectorClassApi
  SelectorManagerClass: new () => SelectorManagerApi
}

/**
 * Reentrant init: the Selector/SelectorManager classes are defined per
 * SvgCanvas instance (closed over `svgCanvas` and the per-instance
 * `selectorManager` created at the end of init), so several editors can coexist
 * in one realm. The manager + Selector class are attached to the canvas.
 */
export const createSelect = (canvas: SvgCanvas): SelectApi => {
  const svgCanvas = canvas

  /**
* Private class for DOM element selection boxes.
*/
  class Selector implements SelectorApi {
    id: number
    selectedElement: Element
    locked: boolean
    hasGrips?: boolean
    selectorGroup: Element
    selectorRect: Element
    /** the dashed box of a group's alignment box, made on first use */
    alignBoxRect?: Element
    /** the red mark at the corner of an area text whose rows run past its box, made on first use */
    overflowMark?: Element
    gripCoords: Record<string, number[]>

    /**
  * @param id - Internally identify the selector
  * @param elem - DOM element associated with this selector
  * @param bbox - Optional bbox to use for initialization (prevents duplicate `getBBox` call).
  */
    constructor (id: number, elem: Element, bbox?: BBoxObject | null) {
    // this is the selector's unique number
      this.id = id

      // this holds a reference to the element for which this selector is being used
      this.selectedElement = elem

      // this is a flag used internally to track whether the selector is being used or not
      this.locked = true

      // this holds a reference to the <g> element that holds all visual elements of the selector
      this.selectorGroup = svgCanvas.createSVGElement({
        element: 'g',
        attr: { id: `selectorGroup${this.id}` }
      })

      // this holds a reference to the path rect
      this.selectorRect = svgCanvas.createSVGElement({
        element: 'path',
        attr: {
          id: `selectedBox${this.id}`,
          fill: 'none',
          stroke: '#22C',
          'stroke-width': '1',
          'stroke-dasharray': '5,5',
          // need to specify this so that the rect is not selectable
          style: 'pointer-events:none'
        }
      })
      this.selectorGroup.append(this.selectorRect)

      // this holds a reference to the grip coordinates for this selector
      this.gripCoords = ({
        nw: null,
        n: null,
        ne: null,
        e: null,
        se: null,
        s: null,
        sw: null,
        w: null
      } as unknown) as Record<string, number[]>

      this.reset(this.selectedElement, bbox)
    }

    /**
  * Used to reset the id and element that the selector is attached to.
  * @param e - DOM element associated with this selector
  * @param bbox - Optional bbox to use for reset (prevents duplicate getBBox call).
  */
    reset (e: Element, bbox?: BBoxObject | null): void {
      this.locked = true
      this.selectedElement = e
      this.selectorRect.removeAttribute('data-key') // a recycled selector is not the key object's (core/key-object.ts)
      this.resize(bbox)
      this.selectorGroup.setAttribute('display', 'inline')
    }

    /**
  * Show the resize grips of this selector.
  * @param show - Indicates whether grips should be shown or not
  */
    showGrips (show: boolean): void {
      const bShow = show ? 'inline' : 'none'
      selectorManager.selectorGripsGroup.setAttribute('display', bShow)
      const elem = this.selectedElement
      this.hasGrips = show
      if (elem && show) {
        this.selectorGroup.append(selectorManager.selectorGripsGroup)
        Selector.updateGripCursors(getRotationAngle(elem))
      }
    }

    /**
  * Updates the selector to match the element's size.
  * @param bbox - BBox to use for resize (prevents duplicate getBBox call).
  */
    resize (bbox?: BBoxObject | null): void {
      const selectedBox = this.selectorRect
      const mgr = selectorManager
      const selectedGrips = mgr.selectorGrips
      const selected = this.selectedElement
      const zoom = svgCanvas.getZoom()
      let offset = 1 / zoom
      // A missing stroke-width means the SVG initial value of 1, not 0 —
      // cleanupElement strips the attribute at that value.
      const swAttr = selected.getAttribute('stroke-width')
      const sw = swAttr === null ? 1 : Number(swAttr)
      if (selected.getAttribute('stroke') !== 'none' && !isNaN(sw)) {
        offset += (sw / 2)
      }

      const { tagName } = selected
      if (tagName === 'text') {
        offset += 2 / zoom
      }

      // the transformations of the groups above the selected element (and, inside a mask being edited, of the masked
      // element whose space the mask's content is in: math.ts `lendSpace`)
      const parentTransformationMatrix = selected.parentElement
        ? getMatrixToContent(selected.parentElement)
        : document.createElementNS(NS.SVG, 'svg').createSVGMatrix()

      // loop and transform our bounding box until we reach our first rotation
      const tlist = getTransformList(selected)

      // combines the parent transformation with that of the selected element if necessary
      const m = parentTransformationMatrix ? matrixMultiply(parentTransformationMatrix, transformListToTransform(tlist).matrix) : transformListToTransform(tlist).matrix

      // This should probably be handled somewhere else, but for now
      // it keeps the selection box correctly positioned when zoomed
      m.e *= zoom
      m.f *= zoom

      if (!bbox) {
        bbox = getBBox(selected)
      }
      // A group is boxed by its geometry (the native getBBox), not by the strokes of its children.

      if (bbox) {
      // apply the transforms
        const l = bbox.x; const t = bbox.y; const w = bbox.width; const h = bbox.height
        // bbox = {x: l, y: t, width: w, height: h}; // Not in use

        // we need to handle temporary transforms too
        // if skewed, get its transformed box, then find its axis-aligned bbox

        // *
        offset *= zoom

        const nbox = transformBox(l * zoom, t * zoom, w * zoom, h * zoom, m)
        const { aabox } = nbox
        let nbax = aabox.x - offset
        let nbay = aabox.y - offset
        let nbaw = aabox.width + (offset * 2)
        let nbah = aabox.height + (offset * 2)

        // now if the shape is rotated, un-rotate it
        const cx = nbax + nbaw / 2
        const cy = nbay + nbah / 2

        const angle = getRotationAngle(selected)
        if (angle) {
          const rot = svgCanvas.getSvgRoot().createSVGTransform()
          rot.setRotate(-angle, cx, cy)
          const rotm = rot.matrix
          nbox.tl = transformPoint(nbox.tl.x, nbox.tl.y, rotm)
          nbox.tr = transformPoint(nbox.tr.x, nbox.tr.y, rotm)
          nbox.bl = transformPoint(nbox.bl.x, nbox.bl.y, rotm)
          nbox.br = transformPoint(nbox.br.x, nbox.br.y, rotm)

          // calculate the axis-aligned bbox
          const { tl } = nbox
          let minx = tl.x
          let miny = tl.y
          let maxx = tl.x
          let maxy = tl.y

          const { min, max } = Math

          minx = min(minx, min(nbox.tr.x, min(nbox.bl.x, nbox.br.x))) - offset
          miny = min(miny, min(nbox.tr.y, min(nbox.bl.y, nbox.br.y))) - offset
          maxx = max(maxx, max(nbox.tr.x, max(nbox.bl.x, nbox.br.x))) + offset
          maxy = max(maxy, max(nbox.tr.y, max(nbox.bl.y, nbox.br.y))) + offset

          nbax = minx
          nbay = miny
          nbaw = (maxx - minx)
          nbah = (maxy - miny)
        }

        const dstr = `M${nbax},${nbay} L${nbax + nbaw},${nbay} ${nbax + nbaw},${nbay + nbah} ${nbax},${nbay + nbah}z`

        const xform = angle ? 'rotate(' + [angle, cx, cy].join(',') + ')' : ''

        // TODO(codedread): Is this needed?
        //  if (selected === selectedElements[0]) {
        this.gripCoords = {
          nw: [nbax, nbay],
          ne: [nbax + nbaw, nbay],
          sw: [nbax, nbay + nbah],
          se: [nbax + nbaw, nbay + nbah],
          n: [nbax + (nbaw) / 2, nbay],
          w: [nbax, nbay + (nbah) / 2],
          e: [nbax + nbaw, nbay + (nbah) / 2],
          s: [nbax + (nbaw) / 2, nbay + nbah]
        }
        selectedBox.setAttribute('d', dstr)
        this.selectorGroup.setAttribute('transform', xform)
        this.drawAlignBox(m, zoom, angle, cx, cy)
        this.drawOverflowMark(nbax + nbaw, nbay + nbah)
        if (selected.tagName === 'text' && svgCanvas.getSelectedElements().length === 1) updateTextPathHandle(svgCanvas, selected)
        Object.entries(this.gripCoords).forEach(([dir, coords]) => {
          selectedGrips[dir].setAttribute('cx', String(coords[0]))
          selectedGrips[dir].setAttribute('cy', String(coords[1]))
        })

        // we want to go 20 pixels in the negative transformed y direction, ignoring scale
        mgr.rotateGripConnector.setAttribute('x1', String(nbax + (nbaw) / 2))
        mgr.rotateGripConnector.setAttribute('y1', String(nbay))
        mgr.rotateGripConnector.setAttribute('x2', String(nbax + (nbaw) / 2))
        mgr.rotateGripConnector.setAttribute('y2', String(nbay - (gripRadius * 5)))

        mgr.rotateGrip.setAttribute('cx', String(nbax + (nbaw) / 2))
        mgr.rotateGrip.setAttribute('cy', String(nbay - (gripRadius * 5)))
      }
    }

    /**
  * Mark the corner of an area text with a red square and a plus when its rows run past the bottom of its box (the text that
  * does not fit), or hide the mark.
  * @param right - Right edge of the selection box
  * @param bottom - Bottom edge of the selection box
  */
    drawOverflowMark (right: number, bottom: number): void {
      if (this.selectedElement.tagName !== 'text' || !isAreaOverflowing(this.selectedElement)) {
        this.overflowMark?.setAttribute('display', 'none')
        return
      }
      if (!this.overflowMark) {
        const mark = svgCanvas.createSVGElement({ element: 'g', attr: { id: `selectedOverflow${this.id}`, style: 'pointer-events:none' } })
        mark.append(
          svgCanvas.createSVGElement({ element: 'rect', attr: { width: 12, height: 12, rx: 2, fill: '#d33', stroke: '#fff', 'stroke-width': 1 } }),
          svgCanvas.createSVGElement({ element: 'path', attr: { d: 'M6,2.5 V9.5 M2.5,6 H9.5', fill: 'none', stroke: '#fff', 'stroke-width': 1.5 } })
        )
        this.selectorGroup.append(mark)
        this.overflowMark = mark
      }
      this.overflowMark.setAttribute('transform', `translate(${right - 14},${bottom + 3})`)
      this.overflowMark.removeAttribute('display')
    }

    /**
  * Show a group's alignment box (`core/align-box.ts`) as a fainter dashed box inside the selection box, or hide it.
  * @param m - The element's transform to the canvas, with the zoom applied to its translation (as in `resize`)
  * @param zoom - The current zoom
  * @param angle - The element's rotation; the box is turned back by it about (`cx`, `cy`), as the selector group turns it again
  * @param cx - Centre of the selection box
  * @param cy - Centre of the selection box
  */
    drawAlignBox (m: SVGMatrix, zoom: number, angle: number, cx: number, cy: number): void {
      const child = alignBoxChild(this.selectedElement)
      const bb = child && getAlignBox(svgCanvas, child)
      if (!bb) {
        this.alignBoxRect?.setAttribute('display', 'none')
        return
      }
      if (!this.alignBoxRect) {
        this.alignBoxRect = svgCanvas.createSVGElement({
          element: 'path',
          attr: {
            id: `selectedAlignBox${this.id}`,
            fill: 'none',
            stroke: '#22C',
            'stroke-opacity': '0.6',
            'stroke-width': '1',
            'stroke-dasharray': '2,3',
            style: 'pointer-events:none'
          }
        })
        this.selectorGroup.insertBefore(this.alignBoxRect, this.selectorRect.nextSibling)
      }
      const box = transformBox(bb.x * zoom, bb.y * zoom, bb.width * zoom, bb.height * zoom, m)
      let pts = [box.tl, box.tr, box.br, box.bl]
      if (angle) {
        const rot = svgCanvas.getSvgRoot().createSVGTransform()
        rot.setRotate(-angle, cx, cy)
        pts = pts.map((pt) => transformPoint(pt.x, pt.y, rot.matrix))
      }
      const xs = pts.map((pt) => pt.x)
      const ys = pts.map((pt) => pt.y)
      const [l, t, r, b] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
      this.alignBoxRect.setAttribute('d', `M${l},${t} L${r},${t} ${r},${b} ${l},${b}z`)
      this.alignBoxRect.setAttribute('display', 'inline')
    }

    // STATIC methods
    /**
  * Updates cursors for corner grips on rotation so arrows point the right way.
  * @param angle - Current rotation angle in degrees
  */
    static updateGripCursors (angle: number): void {
      const dirArr = Object.keys(selectorManager.selectorGrips)
      let steps = Math.round(angle / 45)
      if (steps < 0) { steps += 8 }
      while (steps > 0) {
        dirArr.push(dirArr.shift() as string)
        steps--
      }
      Object.values(selectorManager.selectorGrips).forEach((gripElement, i) => {
        gripElement.setAttribute('style', `cursor:${dirArr[i]}-resize`)
      })
    }
  }

  /**
* Manage all selector objects (selection boxes).
*/
  class SelectorManager implements SelectorManagerApi {
    selectorParentGroup: Element
    rubberBandBox: Element | null
    selectors: SelectorApi[]
    selectorMap: Record<string, SelectorApi>
    selectorGrips: Record<string, SVGElement>
    selectorGripsGroup: Element
    rotateGripConnector: Element
    rotateGrip: Element
    groupSelectorRect: Element | null

    /**
   * Sets up properties and calls `initGroup`.
   */
    constructor () {
    // this will hold the <g> element that contains all selector rects/grips
      this.selectorParentGroup = null as unknown as Element

      // this is a special rect that is used for multi-select
      this.rubberBandBox = null

      // this will hold objects of type Selector (see above)
      this.selectors = []

      // this holds a map of SVG elements to their Selector object
      this.selectorMap = {}

      // this holds a reference to the grip elements
      this.selectorGrips = ({
        nw: null,
        n: null,
        ne: null,
        e: null,
        se: null,
        s: null,
        sw: null,
        w: null
      } as unknown) as Record<string, SVGElement>

      // (created by `initGroup()` below, so typed as present)
      this.selectorGripsGroup = null as unknown as Element
      this.rotateGripConnector = null as unknown as Element
      this.rotateGrip = null as unknown as Element

      // dashed box drawn around a multi-element selection (uniform group scale)
      this.groupSelectorRect = null

      this.initGroup()
    }

    /**
  * Resets the parent selector group element.
  */
    initGroup (): void {
      const dataStorage = svgCanvas.getDataStorage()
      // remove old selector parent group if it existed
      if (this.selectorParentGroup?.parentNode) {
        this.selectorParentGroup.remove()
      }

      // create parent selector group and add it to svgroot
      this.selectorParentGroup = svgCanvas.createSVGElement({
        element: 'g',
        attr: { id: 'selectorParentGroup' }
      })
      this.selectorGripsGroup = svgCanvas.createSVGElement({
        element: 'g',
        attr: { display: 'none' }
      })
      this.selectorParentGroup.append(this.selectorGripsGroup)
      svgCanvas.getSvgRoot().append(this.selectorParentGroup)
      // The group lives in svgroot space, so it follows the content's x/y offset (set by `updateCanvas`, which only
      // runs on zoom / resize). A rebuild (`clear()`) must keep that offset or the selection overlay, the rubber
      // band and its hit-test sit left of / above the cursor by the canvas margin.
      const content = svgCanvas.getSvgContent?.()
      const x = Number(content?.getAttribute('x'))
      const y = Number(content?.getAttribute('y'))
      if (Number.isFinite(x) && Number.isFinite(y) && (x || y)) {
        this.selectorParentGroup.setAttribute('transform', `translate(${x},${y})`)
      }

      this.selectorMap = {}
      this.selectors = []
      this.rubberBandBox = null
      // the old group box was a child of the parent group we just removed
      this.groupSelectorRect = null

      // add the corner grips
      Object.keys(this.selectorGrips).forEach((dir) => {
        const grip = svgCanvas.createSVGElement({
          element: 'circle',
          attr: {
            id: `selectorGrip_resize_${dir}`,
            fill: '#22C',
            r: gripRadius,
            style: `cursor:${dir}-resize`,
            // This expands the mouse-able area of the grips making them
            // easier to grab with the mouse.
            // This works in Opera and WebKit, but does not work in Firefox
            // see https://bugzilla.mozilla.org/show_bug.cgi?id=500174
            'stroke-width': 2,
            'pointer-events': 'all'
          }
        })

        dataStorage.put(grip, 'dir', dir)
        dataStorage.put(grip, 'type', 'resize')
        this.selectorGrips[dir] = grip as SVGElement
        this.selectorGripsGroup.append(grip)
      })

      // add rotator elems
      this.rotateGripConnector =
      svgCanvas.createSVGElement({
        element: 'line',
        attr: {
          id: ('selectorGrip_rotateconnector'),
          stroke: '#22C',
          'stroke-width': '1',
          // drawn over the north grip's middle: a press there is the grip's (taking it, the line made it a move of the shape)
          'pointer-events': 'none'
        }
      })
      this.selectorGripsGroup.append(this.rotateGripConnector)

      this.rotateGrip =
      svgCanvas.createSVGElement({
        element: 'circle',
        attr: {
          id: 'selectorGrip_rotate',
          fill: 'lime',
          r: gripRadius,
          stroke: '#22C',
          'stroke-width': 2,
          // the host gives the artwork (the editor sets it on its work area, toolCursors.ts); no file is fetched
          style: 'cursor:var(--rotate-cursor, auto);'
        }
      })
      this.selectorGripsGroup.append(this.rotateGrip)
      dataStorage.put(this.rotateGrip, 'type', 'rotate')

      if (svgCanvas.$id('canvasBackground')) { return } // scoped: each editor gets its own

      const [width, height] = svgCanvas.curConfig.dimensions as [number, number]
      const canvasbg = svgCanvas.createSVGElement({
        element: 'svg',
        attr: {
          id: 'canvasBackground',
          width,
          height,
          x: 0,
          y: 0,
          overflow: (isWebkit() ? 'none' : 'visible'), // Chrome 7 has a problem with this when zooming out
          style: 'pointer-events:none'
        }
      })

      const rect = svgCanvas.createSVGElement({
        element: 'rect',
        attr: {
          width: '100%',
          height: '100%',
          x: 0,
          y: 0,
          'stroke-width': 0,
          stroke: 'none',
          fill: '#FFF',
          style: 'pointer-events:none'
        }
      })
      canvasbg.append(rect)
      svgCanvas.getSvgRoot().insertBefore(canvasbg, svgCanvas.getSvgContent())
    }

    /**
  *
  * @param elem - DOM element to get the selector for
  * @param bbox - Optional bbox to use for reset (prevents duplicate getBBox call).
  * @returns The selector based on the given element (null for no element)
  */
    requestSelector (elem: Element | null | undefined, bbox?: BBoxObject | null): SelectorApi {
      if (!elem) { return null as unknown as SelectorApi }

      const N = this.selectors.length
      // If we've already acquired one for this element, return it.
      if (typeof this.selectorMap[elem.id] === 'object') {
        this.selectorMap[elem.id].locked = true
        return this.selectorMap[elem.id]
      }
      for (let i = 0; i < N; ++i) {
        if (!this.selectors[i]?.locked) {
          this.selectors[i].locked = true
          this.selectors[i].reset(elem, bbox)
          this.selectorMap[elem.id] = this.selectors[i]
          return this.selectors[i]
        }
      }
      // if we reached here, no available selectors were found, we create one
      this.selectors[N] = new Selector(N, elem, bbox)
      this.selectorParentGroup.append(this.selectors[N].selectorGroup)
      this.selectorMap[elem.id] = this.selectors[N]
      return this.selectors[N]
    }

    /**
  * Redraw the selectors of many elements. Every box is read before any selector is written: a read after a write lays the
  * drawing out again, once per element, which is quadratic over a large selection.
  */
    resizeSelectors (elems: readonly Element[]): void {
      const boxes = elems.map((el) => getBBox(el))
      elems.forEach((el, i) => this.requestSelector(el, boxes[i]).resize(boxes[i]))
    }

    /**
  * Removes the selector of the given element (hides selection box).
  *
  * @param elem - DOM element to remove the selector for
  */
    releaseSelector (elem: Element): void {
      if (!elem) { return }
      const N = this.selectors.length
      let sel = this.selectorMap[elem.id]
      // selectorMap is keyed by the element's id, but an id can be reassigned
      // after the selector was requested for it (e.g. paste/import de-duplicating
      // colliding ids, or undo restoring a cloned node) -- the id-keyed lookup
      // then misses even though a selector is still locked onto this exact
      // element, and the release below would silently no-op: the selector stays
      // locked with its box stuck visible at its last position forever, since
      // nothing will ever look it up under its new id either. Fall back to the
      // live element reference, which doesn't change.
      if (sel?.selectedElement !== elem) {
        sel = this.selectors.find((s) => s?.selectedElement === elem) ?? sel
      }
      if (!sel?.locked) {
      // TODO(codedread): Ensure this exists in this module.
        warn('WARNING! selector was released but was already unlocked', null, 'select')
      }
      for (let i = 0; i < N; ++i) {
        if (this.selectors[i] && this.selectors[i] === sel) {
          for (const key of Object.keys(this.selectorMap)) {
            if (this.selectorMap[key] === sel) delete this.selectorMap[key]
          }
          sel.locked = false
          sel.selectedElement = null as unknown as Element
          sel.showGrips(false)

          // remove from DOM and store reference in JS but only if it exists in the DOM
          try {
            sel.selectorGroup.setAttribute('display', 'none')
          } catch (e) { /* empty fn */ }

          break
        }
      }
    }

    /**
  * @returns The rubberBandBox DOM element. This is the rectangle drawn by
  * the user for selecting/zooming
  */
    getRubberBandBox (): SVGRectElement {
      if (!this.rubberBandBox) {
        this.rubberBandBox =
        svgCanvas.createSVGElement({
          element: 'rect',
          attr: {
            id: 'selectorRubberBand',
            fill: '#22C',
            'fill-opacity': 0.15,
            stroke: '#22C',
            'stroke-width': 0.5,
            display: 'none',
            style: 'pointer-events:none'
          }
        })
        this.selectorParentGroup.append(this.rubberBandBox)
      }
      return this.rubberBandBox as SVGRectElement
    }

    /**
  * Shows a single dashed box, the 8 resize grips and the rotate grip around a
  * multi-element selection (uniform group-scale + group-rotate mode).
  * @param contentBBox - Union bbox of the selection in content/user coords
  * @param angle - Live group-rotation angle in degrees; rotates the box + grips rigidly about the union center
  */
    showGroupSelector (contentBBox: BBoxObject | null, angle = 0): void {
      if (!contentBBox) { return }
      const zoom = svgCanvas.getZoom()
      // The box is in the selection's parent space (an entered group's): each of its points goes through that group
      const parent = svgCanvas.getSelectedElements().find(Boolean)?.parentElement
      const frame = parent ? getMatrixToContent(parent) : null
      const turn = angle * Math.PI / 180
      const { x: bx, y: by, width: bw, height: bh } = contentBBox
      const cx = bx + bw / 2
      const cy = by + bh / 2
      /** (`fx`, `fy`) as fractions of the box, on screen */
      const at = (fx: number, fy: number): [number, number] => {
        const dx = (fx - 0.5) * bw
        const dy = (fy - 0.5) * bh
        const p = { x: cx + dx * Math.cos(turn) - dy * Math.sin(turn), y: cy + dx * Math.sin(turn) + dy * Math.cos(turn) }
        const q = frame ? transformPoint(p.x, p.y, frame) : p
        return [q.x * zoom, q.y * zoom]
      }

      // lazily create the dashed group box (same style as a normal selectorRect)
      if (!this.groupSelectorRect) {
        this.groupSelectorRect = svgCanvas.createSVGElement({
          element: 'path',
          attr: {
            id: 'groupSelectedBox',
            fill: 'none',
            stroke: '#22C',
            'stroke-width': '1',
            'stroke-dasharray': '5,5',
            style: 'pointer-events:none'
          }
        })
        this.selectorParentGroup.append(this.groupSelectorRect)
      }
      const corners = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
      this.groupSelectorRect.setAttribute('d', `M${corners[0]} L${corners[1]} ${corners[2]} ${corners[3]}z`)
      this.groupSelectorRect.setAttribute('display', 'inline')

      // position the shared grips at the union corners / edge midpoints
      const gripCoords = {
        nw: at(0, 0),
        ne: at(1, 0),
        sw: at(0, 1),
        se: at(1, 1),
        n: at(0.5, 0),
        w: at(0, 0.5),
        e: at(1, 0.5),
        s: at(0.5, 1)
      }
      Object.entries(gripCoords).forEach(([dir, coords]) => {
        this.selectorGrips[dir].setAttribute('cx', String(coords[0]))
        this.selectorGrips[dir].setAttribute('cy', String(coords[1]))
      })

      // the rotate grip stands out from the middle of the top edge (mirrors the single-element selector in resize())
      const top = at(0.5, 0)
      const middle = at(0.5, 0.5)
      const length = Math.hypot(top[0] - middle[0], top[1] - middle[1])
      const out = length > 0 ? [(top[0] - middle[0]) / length, (top[1] - middle[1]) / length] : [0, -1]
      const knob = [top[0] + out[0] * gripRadius * 5, top[1] + out[1] * gripRadius * 5]
      this.rotateGripConnector.setAttribute('x1', String(top[0]))
      this.rotateGripConnector.setAttribute('y1', String(top[1]))
      this.rotateGripConnector.setAttribute('x2', String(knob[0]))
      this.rotateGripConnector.setAttribute('y2', String(knob[1]))
      this.rotateGrip.setAttribute('cx', String(knob[0]))
      this.rotateGrip.setAttribute('cy', String(knob[1]))
      this.rotateGrip.setAttribute('display', 'inline')
      this.rotateGripConnector.setAttribute('display', 'inline')

      // re-parent the grips into the parent group and show them (they are placed where they are seen: no transform)
      this.groupSelectorRect.removeAttribute('transform')
      this.selectorGripsGroup.removeAttribute('transform')
      this.selectorParentGroup.append(this.selectorGripsGroup)
      this.selectorGripsGroup.setAttribute('display', 'inline')
      Selector.updateGripCursors(angle + (frame ? Math.atan2(frame.b, frame.a) * 180 / Math.PI : 0))
    }

    /**
  * Hides the multi-selection group box and restores the rotate grip so that
  * single-selection mode draws normally again.
  */
    hideGroupSelector (): void {
      if (this.groupSelectorRect) {
        this.groupSelectorRect.setAttribute('display', 'none')
        this.groupSelectorRect.setAttribute('transform', '')
      }
      // clear any group-rotation transform so it doesn't leak into the
      // single-element selector that shares the grips group
      this.selectorGripsGroup.setAttribute('transform', '')
      this.rotateGrip.setAttribute('display', 'inline')
      this.rotateGripConnector.setAttribute('display', 'inline')
    }
  }

  const selectorManager = new SelectorManager()

  return {
    selectorManager,
    getSelectorManager: () => selectorManager,
    SelectorClass: Selector,
    SelectorManagerClass: SelectorManager
  }
}
