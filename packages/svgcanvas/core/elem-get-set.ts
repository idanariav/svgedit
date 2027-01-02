// elem-get-set.js — `changeSelectedAttribute()` and attribute I/O
/**
 * @module elem-get-set get and set methods.
 * @license MIT
 * @copyright 2011 Jeff Schiller
 */

import { translateGrid } from './perspective-grid.ts'
import SvgPath from 'svgpath'
import Paint from './paint.ts'
import { paintTargets, paintLeavesOf } from './paint-preview.ts'
import { objectName } from './object-state.ts'
import { hasRunOverride, clearRunOverrides } from './text-rows.ts'
import { readPattern, findPattern } from './pattern-paint.ts'
import { NS } from './namespaces.ts'
import { createTextAttrs } from './text-attrs.ts'
import {
  getHref, setHref
} from './dom-utils.ts'
import { getUnits } from './units.ts'
import { getParents } from '../common/util.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBoxObject } from './bbox-utils.ts'
import type { Resolution } from '../svgcanvas.ts'
import type { BBox } from '../svgcanvas.ts'
import { dropInnerIds } from './copy-elem.ts'
import { activeStages, planStack, isStackCurrent } from './live-stack.ts'
import { OUTLINE_ATTRS } from './width-outline.ts'
import { parseAnchors, anchorsToD, sameInk } from './anchor-path.ts'

/** A bounding box to zoom to, optionally with the zoom/factor to use when the box is empty. */
type ZoomBox = BBoxObject & { zoom?: number, factor?: number }
type ZoomTarget = 'selection' | 'canvas' | 'content' | 'layer' | ZoomBox
interface ZoomAndBBox { zoom: number, bbox: ZoomBox }

/** The members `elem-get-set.ts` gives its canvas. */
export interface ElemGetSetApi {
  /** Point `target` (the first selected element when not given) at another picture. */
  setImageURL(val: string, target?: Element): void
  setLinkURL(val: string): void
  setRectRadius(val: number | string): void
  makeHyperlink(url: string): void
  removeHyperlink(): void
  setSegType(newType: number): void
  setStrokeWidth(val: number): void
  /** Move every selected shape's stroke width by `delta` from its own value (not below 0), one undo step; false when nothing changed. */
  stepStrokeWidth(delta: number): boolean
  getResolution(): Resolution
  // Attributes / metadata
  getTitle(elem?: Element): string | undefined
  /** Name `elem` (the first selected element when not given) with a `<title>` child; an empty name takes it away. */
  setGroupTitle(val: string, elem?: Element): void
  setStrokeAttr(attr: string, val: string | number): void
  setBackground(color: string, url?: string, gradientElem?: Element): void
  setDocumentTitle(newTitle: string): void
  getEditorNS(add?: boolean): string
  setResolution(width: number | string, height: number | string): boolean
  setBBoxZoom(val: 'selection' | 'canvas' | 'content' | 'layer' | object, editorW: number, editorH: number): { zoom: number, bbox: BBox } | void
  setCurrentZoom(zoomLevel: number): void
  setColor(type: 'fill' | 'stroke' | string, val: string, preventUndo?: boolean): void
  setGradient(type: 'fill' | 'stroke'): void
  /** Paint the selection's fill or stroke with a tiling pattern (the defs keep one `<pattern>` per set of settings). */
  setPattern(type: 'fill' | 'stroke', pattern: SVGPatternElement): void
  setPaint(type: 'fill' | 'stroke' | string, paint: unknown): void
  /** Whether `elem` is a path that still is the arc its `data-arc` parameters describe. */
  isArcShape(elem: Element): boolean
  setCircleArc(arcDegrees: number): void
  setCircleArcAttr(attr: string, val: number): void
}

export const createElemGetSet = (canvas: SvgCanvas): ElemGetSetApi => {
  const svgCanvas = canvas // per-instance; methods below are closed over it
  const { convertToNum } = getUnits(canvas)
  Object.assign(canvas, createTextAttrs(canvas))
  // The method attachments are at the end of init (after the function
  // declarations) so each instance binds its own closures.

  // Monotonic counter for the canvas-background gradient id (see
  // setBackgroundMethod) — a fresh id per application forces the rect's fill
  // paint server to re-resolve.
  let bgGradientSeq = 0

  /**
* @returns The current dimensions and zoom level in an object
*/
  const getResolutionMethod = (): { w: number, h: number, zoom: number } => {
    const zoom = svgCanvas.getZoom()
    const w = Number(svgCanvas.getSvgContent().getAttribute('width')) / zoom
    const h = Number(svgCanvas.getSvgContent().getAttribute('height')) / zoom

    return {
      w,
      h,
      zoom
    }
  }

  /**
* @returns the current group/SVG's title contents or
* `undefined` if no element is passed nd there are no selected elements.
*/
  const getTitleMethod = (elem?: Element): string | undefined => {
    const selectedElements = svgCanvas.getSelectedElements()
    const dataStorage = svgCanvas.getDataStorage()
    elem = elem || selectedElements[0]
    if (!elem) { return undefined }
    if (dataStorage.has(elem, 'gsvg')) {
      elem = dataStorage.get(elem, 'gsvg')
    } else if (dataStorage.has(elem, 'symbol')) {
      elem = dataStorage.get(elem, 'symbol')
    }
    const named = (elem as Element).getAttribute('data-name')
    if (named) return named
    const childs = (elem as Element).childNodes
    for (const child of childs) {
      if (child.nodeName === 'title') {
        return child.textContent as string
      }
    }
    return ''
  }

  /**
* Sets the group/SVG's title content.
* @todo Combine this with `setDocumentTitle`
*/
  const setGroupTitleMethod = (val: string, target?: Element): void => {
    const dataStorage = svgCanvas.getDataStorage()
    let elem = target ?? svgCanvas.getSelectedElements()[0]
    if (!elem) { return }
    if (dataStorage.has(elem, 'gsvg')) {
      elem = dataStorage.get(elem, 'gsvg')
    } else if (dataStorage.has(elem, 'symbol')) {
      elem = dataStorage.get(elem, 'symbol')
    }
    if (!elem) { return }

    // one name: a Layers panel rename follows the label
    if (elem.hasAttribute('data-name') && val !== objectName(elem)) {
      svgCanvas.transact('Set Label', () => {
        const named = elem as Element
        named.removeAttribute('data-name')
        setGroupTitleMethod(val, named)
        if (val) named.setAttribute('data-name', val)
      })
      return
    }

    let title: Element | null = null
    for (const child of elem.childNodes as NodeListOf<Element>) {
      if (child.nodeName === 'title') {
        title = child
        break
      }
    }

    if (val.length === 0) {
      if (!title) { return }
      // Remove title element
      title.remove()
    } else if (title) {
    // Change title contents
      const oldText = title.textContent
      if (oldText === val) { return }
      title.textContent = val
    } else {
    // Add title element
      title = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'title')
      title.textContent = val
      elem.insertBefore(title, elem.firstChild)
    }

    svgCanvas.undoMgr.record('Set Label')
  }

  /**
* Adds/updates a title element for the document with the given name.
* This is an undoable action.
* @param newTitle - String with the new title
*/
  const setDocumentTitleMethod = (newTitle: string): void => {
    const svgContent = svgCanvas.getSvgContent()

    let docTitle: Element | null = null
    for (const child of [...svgContent.childNodes] as Element[]) {
      if (child.nodeName === 'title') {
        docTitle = child
        break
      }
    }

    if (!docTitle) {
      if (!newTitle.length) { return }
      docTitle = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'title') as Element
      docTitle.textContent = newTitle
      svgContent.insertBefore(docTitle, svgContent.firstChild)
    } else if (newTitle.length) {
      const oldTitle = docTitle.textContent
      if (oldTitle === newTitle) { return }
      docTitle.textContent = newTitle
    } else {
    // No title given, so element is not necessary
      docTitle.remove()
    }

    svgCanvas.undoMgr.record('Change Image Title')
  }

  /**
   * Size the page to the art of every shown layer (not comment layers, which are not exported) and bring the drawing, its
   * hidden content and ruler guides included, to the page's corner: one undo step (VectorCraft's `artboard.fitToArt`).
   */
  const fitToContent = (): boolean => {
    const layers = Array.from(svgCanvas.getSvgContent().children).filter((c) => c.tagName === 'g')
    const shown = layers.filter((l) => l.getAttribute('display') !== 'none' && !l.hasAttributeNS(NS.SE, 'comment') && !l.hasAttribute('se:comment'))
    const art = shown.flatMap((l) => svgCanvas.getVisibleElements(l))
    const bbox = art.length ? svgCanvas.getStrokedBBoxDefaultVisible(art) : null
    if (!bbox) return false
    svgCanvas.leaveContext()
    svgCanvas.transact('Fit Canvas to Content', () => {
      const all = layers.flatMap((l) => Array.from(l.children).filter((c) => c.tagName !== 'title'))
      svgCanvas.clearSelection()
      svgCanvas.addToSelection(all)
      // content units, one each
      svgCanvas.moveSelectedElements(all.map(() => -bbox.x), all.map(() => -bbox.y), false)
      svgCanvas.clearSelection()
      const { v, h } = svgCanvas.getGuides()
      svgCanvas.setGuides({ v: v.map((n) => n - bbox.x), h: h.map((n) => n - bbox.y) })
      const grid = svgCanvas.perspective.getGrid()
      if (grid) svgCanvas.perspective.setGrid(translateGrid(grid, -bbox.x, -bbox.y))
      setResolutionMethod(Math.max(1, Math.ceil(bbox.width)), Math.max(1, Math.ceil(bbox.height)))
    })
    return true
  }

  /**
* Changes the document's dimensions to the given size.
* @param x - Number with the width of the new dimensions in user units.
* Can also be the string "fit" to indicate "fit to content".
* @param y - Number with the height of the new dimensions in user units.
* @returns Indicates if resolution change was successful.
* It will fail on "fit to content" option with no content to fit to.
*/
  const setResolutionMethod = (x: number | string, y: number | string): boolean => {
    if (x === 'fit') return fitToContent()
    const res = svgCanvas.getResolution()
    const { w, h } = res

    const newW = convertToNum('width', x)
    const newH = convertToNum('height', y)
    if (newW !== w || newH !== h) {
      const svgContent = svgCanvas.getSvgContent()
      svgContent.setAttribute('width', String(newW))
      svgContent.setAttribute('height', String(newH))

      svgCanvas.contentW = newW
      svgCanvas.contentH = newH
      svgContent.setAttribute('viewBox', [0, 0, newW, newH].join(' '))
      svgCanvas.undoMgr.record('Change Image Dimensions')
      svgCanvas.call('changed', [svgContent])
    }
    return true
  }

  /**
* Returns the editor's namespace URL, optionally adding it to the root element.
* @param add - Indicates whether or not to add the namespace value
* @returns The editor's namespace URL
*/
  const getEditorNSMethod = (add?: boolean): string => {
    if (add) {
      svgCanvas.getSvgContent().setAttributeNS(NS.XMLNS, 'xmlns:se', NS.SE)
    }
    return NS.SE
  }

  /**
* Sets the zoom level on the canvas-side based on the given value.
* @param val - Bounding box object to zoom to or string indicating zoom option. Note: the object value type is defined in `svg-editor.js`
* @param editorW - The editor's workarea box's width
* @param editorH - The editor's workarea box's height
*/
  const setBBoxZoomMethod = (val: ZoomTarget, editorW: number, editorH: number): ZoomAndBBox | void => {
    const zoom = svgCanvas.getZoom()
    const selectedElements = svgCanvas.getSelectedElements()
    let spacer = 0.85
    let bb: ZoomBox | null | undefined
    const calcZoom = (bb: ZoomBox | null | undefined): ZoomAndBBox | undefined => {
      if (!bb) { return undefined }
      if (!Number.isFinite(editorW) || !Number.isFinite(editorH) || editorW <= 0 || editorH <= 0) {
        return undefined
      }
      if (!Number.isFinite(bb.width) || !Number.isFinite(bb.height) || bb.width <= 0 || bb.height <= 0) {
        return undefined
      }
      const wZoom = Math.round((editorW / bb.width) * 100 * spacer) / 100
      const hZoom = Math.round((editorH / bb.height) * 100 * spacer) / 100
      const zoom = Math.min(wZoom, hZoom)
      if (!Number.isFinite(zoom) || zoom <= 0) {
        return undefined
      }
      svgCanvas.setZoom(zoom)
      return { zoom, bbox: bb }
    }

    if (val && typeof val === 'object') {
      bb = val
      if (bb.width === 0 || bb.height === 0) {
        let newzoom = zoom
        if (Number.isFinite(bb.zoom) && (bb.zoom as number) > 0) {
          newzoom = bb.zoom as number
        } else if (Number.isFinite(bb.factor) && (bb.factor as number) > 0) {
          newzoom = zoom * (bb.factor as number)
        }
        if (Number.isFinite(newzoom) && newzoom > 0) {
          svgCanvas.setZoom(newzoom)
        }
        return { zoom: newzoom, bbox: bb }
      }
      return calcZoom(bb)
    }

    switch (val) {
      case 'selection': {
        if (!selectedElements[0]) { return undefined }
        const selectedElems = selectedElements.filter(Boolean)
        bb = svgCanvas.getStrokedBBoxDefaultVisible(selectedElems)
        break
      } case 'canvas': {
        const res = svgCanvas.getResolution()
        spacer = 0.95
        bb = { width: res.w, height: res.h, x: 0, y: 0 }
        break
      } case 'content':
        bb = svgCanvas.getStrokedBBoxDefaultVisible()
        break
      case 'layer':
        bb = svgCanvas.getStrokedBBoxDefaultVisible(svgCanvas.getVisibleElements(svgCanvas.getCurrentDrawing().getCurrentLayer() as Element))
        break
      default:
        return undefined
    }
    return calcZoom(bb)
  }

  /**
* Sets the zoom to the given level.
* @param zoomLevel - number indicating the zoom level to change to
*/
  const setZoomMethod = (zoomLevel: number): void => {
    if (!Number.isFinite(zoomLevel) || zoomLevel <= 0) {
      return
    }
    const selectedElements = svgCanvas.getSelectedElements()
    const res = svgCanvas.getResolution()
    const w = res.w / zoomLevel
    const h = res.h / zoomLevel
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      return
    }
    svgCanvas.getSvgContent().setAttribute('viewBox', `0 0 ${w} ${h}`)
    svgCanvas.setZoom(zoomLevel)
    selectedElements.forEach((elem) => {
      if (!elem) { return }
      const selector = svgCanvas.selectorManager.requestSelector(elem)
      selector && selector.resize()
    })
    svgCanvas.pathActions.zoomChange()
    svgCanvas.call('zoomChanged', zoomLevel)
  }

  /**
   * Run `write`, which paints the selected elements with `prop`. A selected text is painted all through: its characters
   * that say `prop` for themselves give it up, in the same undo step.
   */
  const withRuns = (prop: string, label: string, write: () => void): void => {
    const texts = svgCanvas.getSelectedElements().filter((el): el is Element => el?.tagName === 'text' && hasRunOverride(el, prop))
    if (!texts.length) {
      write()
      return
    }
    svgCanvas.transact(label, () => {
      write()
      texts.forEach((el) => clearRunOverrides(el, [prop]))
    })
    svgCanvas.call('changed', texts)
  }

  /**
* Change the current stroke/fill color/gradient value.
* @param type - String indicating fill or stroke
* @param val - The value to set the stroke attribute to
* @param preventUndo - Boolean indicating whether or not svgCanvas should be an undoable option
*/
  const setColorMethod = (type: 'fill' | 'stroke', val: string, preventUndo?: boolean): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    svgCanvas.setCurShape(type, val)
    svgCanvas.setCurProperties(`${type}_paint`, { type: 'solidColor' })
    const elems = paintTargets(selectedElements, type)
    if (elems.length === 0) {
      // only the paint of the next shape changed: nothing else announces it
      svgCanvas.call('currentPaintChanged')
      return
    }
    if (preventUndo) {
      svgCanvas.changeSelectedAttributeNoUndo(type, val, elems)
    } else {
      // characters selected in a text being edited take the paint alone
      if (elems.some((el) => el.tagName === 'text') && svgCanvas.setTextRangeStyle({ [type]: val }, `Change ${type}`)) return
      withRuns(type, `Change ${type}`, () => svgCanvas.changeSelectedAttribute(type, val, elems))
    }
  }

  /**
* Apply the current gradient to selected element's fill or stroke.
* @param type - String indicating "fill" or "stroke" to apply to an element
*/
  const setGradientMethod = (type: 'fill' | 'stroke'): void => {
    const curPaint = svgCanvas.getCurProperties(`${type}_paint`)
    if (!curPaint || curPaint.type === 'solidColor') { return }
    const canvas = svgCanvas
    let grad = (canvas as unknown as Record<string, SVGGradientElement | undefined>)[type + 'Grad']
    if (!grad) { return }
    // find out if there is a duplicate gradient already in the defs
    const duplicateGrad = findDuplicateGradient(grad)
    const defs = svgCanvas.findDefs()
    // no duplicate found, so import gradient into defs
    if (!duplicateGrad) {
    // const origGrad = grad;
      grad = svgCanvas.getDOMDocument().importNode(grad, true)
      // the dialog resolves a loaded gradient's stops with their ids; the original keeps those
      dropInnerIds(grad)
      defs.append(grad)
      // get next id and set it on the grad
      grad.id = svgCanvas.getNextId()
    } else { // use existing gradient
      grad = duplicateGrad
    }
    svgCanvas.setColor(type, `url(#${grad.id})`)
  }

  /** Paint the selection with `pattern`: the defs' `<pattern>` made from the same settings, or `pattern` imported into them. */
  const setPatternMethod = (type: 'fill' | 'stroke', pattern: SVGPatternElement): void => {
    const params = readPattern(pattern)
    const defs = svgCanvas.findDefs()
    // a pattern with no settings is another program's: the drawing's own element, when this is a copy of it
    const own = !params && pattern.id ? svgCanvas.getElement(pattern.id) : null
    let target = params ? findPattern(defs, params) : own?.isEqualNode(pattern) ? own as SVGPatternElement : null
    if (!target) {
      target = svgCanvas.getDOMDocument().importNode(pattern, true) as SVGPatternElement
      defs.append(target)
      target.id = svgCanvas.getNextId()
    }
    svgCanvas.setColor(type, `url(#${target.id})`)
  }

  /**
* Read a stop's effective color/opacity, whether stored as presentation
* attributes (`stop-color`/`stop-opacity`) or inline in the `style` attribute.
*/
  const readStop = (stop: SVGStopElement): { color: string | null, opacity: string | null } => {
    const style = stop.getAttribute('style') || ''
    const colorMatch = style.match(/stop-color\s*:\s*([^;]+)/i)
    const opacityMatch = style.match(/stop-opacity\s*:\s*([^;]+)/i)
    const color = (colorMatch ? colorMatch[1] : stop.getAttribute('stop-color'))?.trim().toLowerCase() ?? null
    const opacity = (opacityMatch ? opacityMatch[1] : stop.getAttribute('stop-opacity'))?.trim() ?? null
    return { color, opacity }
  }

  /** The attributes holding numbers, which are spelled in more than one way (`0.5` in a saved file, `0.5000` from the colour dialog). */
  const GRADIENT_COORDS = ['x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'fx', 'fy']
  /** An attribute holding its SVG default draws the same as a missing one. */
  const GRADIENT_DEFAULTS: Record<string, string> = { spreadMethod: 'pad', gradientUnits: 'objectBoundingBox' }

  const spelled = (value: string | null): number | string | null =>
    value !== null && value.trim() !== '' && !Number.isNaN(Number(value)) ? Number(value) : value

  /**
* Everything a gradient is, its id aside: two gradients with one key draw the same and open the same in the colour dialog.
* Every attribute counts, so one that is not listed here keeps gradients apart instead of being ignored.
*
* Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/svg/src/export/paint.rs` (`gradient_def`: a def
* is shared only under a key of its whole serialization), MIT OR Apache-2.0.
*/
  const gradientKey = (grad: Element): string => {
    const attrs = Array.from(grad.attributes)
      .filter(({ name, value }) => name !== 'id' && GRADIENT_DEFAULTS[name] !== value)
      .map(({ name, value }) => `${name}=${GRADIENT_COORDS.includes(name) ? spelled(value) : value}`)
      .sort()
    const stops = Array.from(grad.getElementsByTagNameNS(NS.SVG, 'stop'), (stop) => {
      const { color, opacity } = readStop(stop as SVGStopElement)
      return [spelled(stop.getAttribute('offset')), color, spelled(opacity)]
    })
    return JSON.stringify([grad.tagName, attrs, stops])
  }

  /**
* Check if exact gradient already exists.
* @param grad - The gradient DOM element to compare to others
* @returns The existing gradient if found, `null` if not
*/
  const findDuplicateGradient = (grad: SVGGradientElement): SVGGradientElement | null => {
    if (!['linearGradient', 'radialGradient'].includes(grad.tagName)) {
      return null
    }
    const key = gradientKey(grad)
    const existing = Array.from(svgCanvas.findDefs().querySelectorAll<SVGGradientElement>('linearGradient, radialGradient'))
    return existing.find((og) => gradientKey(og) === key) ?? null
  }

  /**
* Set a color/gradient to a fill/stroke.
* @param type - String with "fill" or "stroke"
* @param paint - The paint object to apply
*/
  const setPaintMethod = (type: 'fill' | 'stroke', paint: ConstructorParameters<typeof Paint>[0]): void => {
  // make a copy
    const p = new Paint(paint)
    // Colour and opacity are one undo step (an opacity-only change is one too).
    svgCanvas.transact(`Change ${type}`, () => {
      svgCanvas.setPaintOpacity(type, p.alpha / 100, false)

      // now set the current paint object
      svgCanvas.setCurProperties(`${type}_paint`, p)
      switch (p.type) {
        case 'solidColor':
          svgCanvas.setColor(type, p.solidColor !== 'none' ? `#${p.solidColor}` : 'none')
          break
        case 'linearGradient':
        case 'radialGradient':
          svgCanvas.setCanvas(type + 'Grad', p[p.type])
          svgCanvas.setGradient(type)
          break
        case 'pattern':
          if (p.pattern) svgCanvas.setPattern(type, p.pattern)
          break
      }
    })
  }

  /**
* Sets the stroke width for the current selected elements.
* When attempting to set a line's width to 0, this changes it to 1 instead.
* @param val - A number indicating the new stroke width value
*/
  /** The shapes a stroke change reaches: the selected elements, a group by its `paintLeavesOf`. */
  const strokeTargets = (): Element[] => {
    const selectedElements = svgCanvas.getSelectedElements()
    const elems: Element[] = []
    let i = selectedElements.length
    while (i--) {
      const elem = selectedElements[i]
      if (elem) elems.push(...(elem.tagName === 'g' ? paintLeavesOf(elem) : [elem]))
    }
    return elems
  }

  /**
   * Run `write`, which sets `stroke-width`. A width stroke (profile, taper, brush) is an outline its width is a factor of,
   * so with one among `elems` each is drawn again at its new width, in the same undo step.
   */
  const withWidthStrokes = (elems: Element[], widths: Array<[Element, number]>, write: () => void): void => {
    if (!elems.some((el) => el.hasAttribute('se:taper-d'))) {
      write()
      return
    }
    svgCanvas.transact('Change stroke-width', () => {
      write()
      for (const [el, width] of widths) svgCanvas.resizeWidthStroke(el, width)
    })
  }

  const setStrokeWidthMethod = (val: number): void => {
    if (val === 0 && ['line', 'path'].includes(svgCanvas.getMode())) {
      svgCanvas.setStrokeWidth(1)
      return
    }
    svgCanvas.setCurProperties('stroke_width', val)
    const elems = strokeTargets()
    if (elems.some((el) => el.tagName === 'text') && svgCanvas.setTextRangeStyle({ 'stroke-width': String(val) }, 'Change stroke-width')) return

    if (elems.length > 0) {
      withRuns('stroke-width', 'Change stroke-width', () => {
        withWidthStrokes(elems, Number.isFinite(Number(val)) ? elems.map((el) => [el, Number(val)]) : [], () => {
          svgCanvas.changeSelectedAttribute('stroke-width', val, elems)
          // Paint the stroke beneath the fill so it grows outward rather than
          // shrinking the visible fill (matters most for outlined text).
          svgCanvas.changeSelectedAttribute('paint-order', 'stroke', elems)
        })
      })
    }
  }

  // A selection of mixed widths has no one value to step from: each shape moves from its own, so a step never flattens
  // them all to the step itself (the panel's blank field read as 0 and set every width to 1).
  const stepStrokeWidthMethod = (delta: number): boolean => {
    const entries = strokeTargets().flatMap((el) => {
      // a missing stroke-width is the SVG initial value, 1
      const own = Number(el.getAttribute('stroke-width') ?? '1')
      if (!Number.isFinite(own)) return []
      const next = Math.max(0, Math.round((own + delta) * 1000) / 1000)
      if (next === own) return []
      return [{ el, attrs: { 'stroke-width': String(next), 'paint-order': 'stroke' } as Record<string, string | null> }]
    })
    let changed = false
    const write = (): void => {
      withWidthStrokes(entries.map(({ el }) => el), entries.map(({ el, attrs }) => [el, Number(attrs['stroke-width'])]), () => {
        changed = svgCanvas.setElementsAttributes('Change stroke-width', entries)
      })
    }
    if (entries.length) withRuns('stroke-width', 'Change stroke-width', write)
    else write()
    return changed
  }

  /**
* Set the given stroke-related attribute the given value for selected elements.
* @param attr - String with the attribute name
* @param val - String or number with the attribute value
*/
  const setStrokeAttrMethod = (attr: string, val: string | number): void => {
    svgCanvas.setCurShape(attr.replace('-', '_') as 'stroke_width', val as number)
    const elems = strokeTargets()
    if (!elems.length) return
    // A fitted or width-profiled stroke's dashes are not a plain attribute: `dash-fit.ts` writes them.
    if (attr === 'stroke-dasharray' && svgCanvas.setDashPattern(String(val), elems)) return
    // A width-profiled stroke's caps and joins are drawn into its outline, which is redrawn in the same undo step.
    if (OUTLINE_ATTRS.includes(attr) && elems.some((el) => el.hasAttribute('se:width-profile'))) {
      svgCanvas.transact(`Change ${attr}`, () => {
        for (const el of elems) svgCanvas.reshapeWidthStroke(el, attr, String(val))
        svgCanvas.changeSelectedAttribute(attr, val, elems)
      })
      svgCanvas.selectorManager.resizeSelectors(svgCanvas.getSelectedElements().filter(Boolean))
      return
    }
    svgCanvas.changeSelectedAttribute(attr, val, elems)
  }

  /**
* Sets the new image URL for the selected image element. Updates its size if
* a new URL is given.
* @param val - String with the image URL/path
*/
  const setImageURLMethod = (val: string, target?: Element): void => {
    const elem = target ?? svgCanvas.getSelectedElements()[0]
    if (!elem) { return }

    const attrs = {
      width: elem.getAttribute('width'),
      height: elem.getAttribute('height')
    }
    const setsize = (!attrs.width || !attrs.height)

    const curHref = getHref(elem)
    const hrefChanged = curHref !== val

    // Do nothing if no URL change or size change
    if (!hrefChanged && !setsize) {
      return
    }

    let changed = hrefChanged

    if (hrefChanged) setHref(elem, val)

    let finalized = false
    const finalize = () => {
      if (finalized) { return }
      finalized = true
      if (!changed) { return }
      svgCanvas.undoMgr.record('Change Image URL')
    }

    const img = new Image()
    img.onload = () => {
      elem.setAttribute('width', String(img.width))
      elem.setAttribute('height', String(img.height))

      // a box is drawn only round what is selected
      if (svgCanvas.getSelectedElements().includes(elem)) svgCanvas.selectorManager.requestSelector(elem)?.resize()

      changed = true
      finalize()
    }
    img.onerror = () => {
      finalize()
    }
    img.src = val
  }

  /**
* Sets the new link URL for the selected anchor element.
* @param val - String with the link URL/path
*/
  const setLinkURLMethod = (val: string): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    let elem = selectedElements[0]
    if (!elem) { return }
    if (elem.tagName !== 'a') {
    // See if parent is an anchor
      const parentsA = getParents(elem.parentNode as Node, 'a')
      if (parentsA?.length) {
        elem = parentsA[0]
      } else {
        return
      }
    }

    const curHref = getHref(elem)

    if (curHref === val) { return }

    setHref(elem, val)
    svgCanvas.undoMgr.record('Change Link URL')
  }

  /**
* Sets the `rx` and `ry` values to the selected `rect` element
* to change its corner radius.
* @param val - The new radius
*/
  const setRectRadiusMethod = (val: string | number): void => {
    const selectedElements = svgCanvas.getSelectedElements()
    const selected = selectedElements[0]
    if (selected?.tagName !== 'rect') { return }

    const radius = Number(val)
    if (!Number.isFinite(radius) || radius < 0) {
      return
    }

    const oldRx = selected.getAttribute('rx')
    const oldRy = selected.getAttribute('ry')
    const currentRx = Number(oldRx)
    const currentRy = Number(oldRy)
    const hasCurrentRx = oldRx !== null && Number.isFinite(currentRx)
    const hasCurrentRy = oldRy !== null && Number.isFinite(currentRy)
    const already = (radius === 0 && oldRx === null && oldRy === null) ||
    (hasCurrentRx && hasCurrentRy && currentRx === radius && currentRy === radius)
    if (already) { return }

    if (!svgCanvas.setElementAttributes('Radius', selected, { rx: String(radius), ry: String(radius) })) {
      selected.setAttribute('rx', String(radius))
      selected.setAttribute('ry', String(radius))
      svgCanvas.undoMgr.record('Radius')
    }
  }

  /**
* Wraps the selected element(s) in an anchor element or converts group to one.
*/
  const makeHyperlinkMethod = (url: string): void => {
    svgCanvas.groupSelectedElements('a', url)
  }

  /**
*/
  const removeHyperlinkMethod = (): void => {
    svgCanvas.ungroupSelectedElement()
  }

  /**
* Group: Element manipulation.
*/

  /**
* Sets the new segment type to the selected segment(s).
* @param newType - New segment type. See {@link https://www.w3.org/TR/SVG/paths.html#InterfaceSVGPathSeg} for list
*/
  const setSegTypeMethod = (newType: number): void => {
    svgCanvas.pathActions.setSegType(newType)
  }

  /**
* Set the background of the editor (NOT the actual document).
* @param color - String with fill color to apply
* @param url - URL or path to image to use
*/
  const setBackgroundMethod = (color: string, url?: string, gradientElem?: Element, _recordUndo?: boolean): void => {
    const bg = svgCanvas.getElement('canvasBackground')
    if (!bg) { return }
    const border = bg.querySelector('rect')
    if (!border) { return }
    let bgImg = svgCanvas.getElement('background_image')
    let bgPattern = svgCanvas.getElement('background_pattern')

    // Handle gradient fill
    let bgDefs = bg.querySelector('defs')
    if (gradientElem) {
    // Replace the <defs> NODE on every application rather than swapping its
    // children. Some engines (Electron/Obsidian) cache a rect's paint-server
    // resolution against the <defs> node identity: if the gradient reference is
    // ever evaluated while unresolved (e.g. restored during load before the
    // canvas paints), reusing the same <defs> node — even with a fresh child id
    // and a changed `fill` string — won't re-resolve it, so the background
    // stays white. This is exactly why a solid→gradient toggle recovers (the
    // solid branch removes the <defs> node) but gradient→gradient does not.
    // Recreating the node forces the re-resolution.
      if (bgDefs) { bgDefs.remove() }
      bgDefs = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'defs')
      bg.insertBefore(bgDefs, border)
      const grad = gradientElem.cloneNode(true)
      // A fresh id per application keeps the `fill` reference string unique
      // (see the <defs>-identity comment above). getNonceId additionally
      // namespaces it by the drawing's nonce so multiple editors mounted into
      // one host document — where SVG `url(#id)` paint refs resolve
      // document-wide — can't have a second canvas's background rect bind to
      // the first's gradient.
      const gradId = svgCanvas.getNonceId(`background_gradient_${++bgGradientSeq}`)
      ;(grad as Element).id = gradId
      bgDefs.appendChild(grad)
      border.setAttribute('fill', `url(#${gradId})`)
    } else {
      if (bgDefs) { bgDefs.remove() }
      // 'gradient' without a gradientElem (e.g. missing saved data) → fall back to white
      const fillColor = (color === 'chessboard' || color === 'gradient') ? '#fff' : color
      border.setAttribute('fill', fillColor)
    }

    if (color === 'chessboard') {
      if (!bgPattern) {
        bgPattern = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'foreignObject')
        svgCanvas.assignAttributes(bgPattern, {
          id: 'background_pattern',
          width: '100%',
          height: '100%',
          preserveAspectRatio: 'xMinYMin',
          style: 'pointer-events:none'
        })
        const div = document.createElement('div')
        svgCanvas.assignAttributes(div, {
          style: 'pointer-events:none;width:100%;height:100%;' +
          'background-image:url(data:image/gif;base64,' +
          'R0lGODlhEAAQAIAAAP///9bW1iH5BAAAAAAALAAAAAAQABAAAAIfjG+' +
          'gq4jM3IFLJgpswNly/XkcBpIiVaInlLJr9FZWAQA7);'
        })
        bgPattern.append(div)
        bg.append(bgPattern)
      }
    } else if (bgPattern) {
      bgPattern.remove()
    }
    if (url) {
      if (!bgImg) {
        bgImg = svgCanvas.getDOMDocument().createElementNS(NS.SVG, 'image')
        svgCanvas.assignAttributes(bgImg, {
          id: 'background_image',
          width: '100%',
          height: '100%',
          preserveAspectRatio: 'xMinYMin',
          style: 'pointer-events:none'
        })
      }
      setHref(bgImg, url)
      bg.append(bgImg)
    } else if (bgImg) {
      bgImg.remove()
    }
  }

  // ---------------------------------------------------------------------------
  // Circle arc (pie-sector) support
  // ---------------------------------------------------------------------------

  /**
 * Compute the SVG path `d` string for a symmetric pie-sector (pacman) arc.
 * Works for both circles (rx === ry) and ellipses (rx !== ry) — SVG's
 * elliptical-arc command takes independent radii.
 * The "mouth" is centred at 3-o'clock (angle 0, rightward).
 * A single SVG arc cannot represent a full ellipse (coincident start/end point),
 * so 360 is drawn as two halves (an arc path keeps that form only while effects hold it, see `writeArc`).
 * @param arcDeg - arc span in degrees (1–360)
 */
  const computeArcPathD = (cx: number, cy: number, rx: number, ry: number, arcDeg: number): string => {
    if (arcDeg >= 360) return `M ${cx + rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx - rx} ${cy} A ${rx} ${ry} 0 1 1 ${cx + rx} ${cy} Z`
    const halfGap = ((360 - arcDeg) / 2) * (Math.PI / 180)
    const startX = cx + rx * Math.cos(halfGap)
    const startY = cy + ry * Math.sin(halfGap)
    const endX = cx + rx * Math.cos(-halfGap)
    const endY = cy + ry * Math.sin(-halfGap)
    const large = arcDeg > 180 ? 1 : 0
    return `M ${cx} ${cy} L ${startX} ${startY} A ${rx} ${ry} 0 ${large} 1 ${endX} ${endY} Z`
  }

  /**
 * Read the centre and radii of a circle, ellipse, or arc path as
 * `{ cx, cy, rx, ry }`. Arc paths store geometry in `data-*` attributes;
 * legacy arc paths used a single `data-r`, read as a fallback for both radii.
 */
  const readArcGeom = (elem: Element): { cx: number, cy: number, rx: number, ry: number } => {
    // a loaded shape may state its geometry with a unit or as a percentage
    const num = (a: string): number => convertToNum(a, elem.getAttribute(a) ?? 0) || 0
    if (elem.tagName === 'circle') {
      const r = num('r')
      return { cx: num('cx'), cy: num('cy'), rx: r, ry: r }
    }
    if (elem.tagName === 'ellipse') {
      return { cx: num('cx'), cy: num('cy'), rx: num('rx'), ry: num('ry') }
    }
    // arc path
    const rFallback = num('data-r')
    return {
      cx: num('data-cx'),
      cy: num('data-cy'),
      rx: elem.hasAttribute('data-rx') ? Number(elem.getAttribute('data-rx')) : rFallback,
      ry: elem.hasAttribute('data-ry') ? Number(elem.getAttribute('data-ry')) : rFallback
    }
  }

  /**
 * Path data as the commands to compare an arc by: absolute, `H` / `V` as lines, and without the line back to the start
 * that saving writes before `Z`.
 */
  const arcCommands = (d: string): Array<[string, ...number[]]> => {
    const out: Array<[string, ...number[]]> = []
    new SvgPath(d).abs().iterate(([cmd, ...n], _i, x, y) => {
      if (cmd === 'H') out.push(['L', n[0] as number, y])
      else if (cmd === 'V') out.push(['L', x, n[0] as number])
      else out.push([cmd, ...n as number[]])
    })
    const [, mx, my] = out[0] ?? []
    return out.filter(([cmd, x, y], i) =>
      !(cmd === 'L' && out[i + 1]?.[0] === 'Z' && Math.abs(x - mx) < 0.05 && Math.abs(y - my) < 0.05))
  }

  // The parameters say what the arc was drawn from. Node editing and the other path tools rewrite `d` and leave them
  // behind, and drawing from them again would throw that work away: such a path is a plain path from then on.
  const isArcShape = (elem: Element): boolean => {
    if (elem.tagName !== 'path' || !elem.hasAttribute('data-arc')) return false
    const { cx, cy, rx, ry } = readArcGeom(elem)
    const drawn = computeArcPathD(cx, cy, rx, ry, Number(elem.getAttribute('data-arc')) || 360)
    const root = activeStages(elem)[0]
    if (root) {
      // under effects or rounded corners the arc is their source (held as curves), and `d` has to be what they make of it.
      // Saving rounds the parameters, which moves the ends of a half arc by up to about this much
      const tol = 0.1 + Math.sqrt(0.03 * Math.max(rx, ry))
      return isStackCurrent(elem, svgCanvas) &&
        sameInk(parseAnchors(elem.getAttribute(root.srcAttr) ?? ''), parseAnchors(drawn), tol)
    }
    const own = arcCommands(elem.getAttribute('d') ?? '')
    const expected = arcCommands(drawn)
    return own.length === expected.length && own.every(([cmd, ...n], i) =>
      cmd === expected[i][0] && n.every((v, j) => Math.abs(v - (expected[i][j + 1] as number)) < 0.05))
  }

  /** What says where a circle, an ellipse or an arc path is; everything else on it is the object's own. */
  const SHAPE_GEOMETRY = new Set(['cx', 'cy', 'r', 'rx', 'ry', 'd', 'data-cx', 'data-cy', 'data-r', 'data-rx', 'data-ry', 'data-arc'])

  /**
 * The same object as a `tag` element: its place in the tree, its attributes (id, transform, paint, clip, filter,
 * `se:` data…) and its children (`<title>`…), with `geometry` in place of the old form's.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/pie.rs` (a pie angle is a
 * parameter of the object's live shape: `object.setLiveShape` never makes a new object), MIT OR Apache-2.0.
 */
  const swapShape = (elem: Element, tag: string, geometry: Record<string, string | number>): Element => {
    const next = elem.ownerDocument.createElementNS(NS.SVG, tag)
    for (const a of elem.attributes) {
      // the node itself is copied: an `se:` attribute written without its namespace has a prefix `setAttributeNS` rejects
      if (!SHAPE_GEOMETRY.has(a.name)) next.setAttributeNodeNS(a.cloneNode() as Attr)
    }
    for (const [name, value] of Object.entries(geometry)) next.setAttribute(name, String(value))
    next.append(...elem.childNodes)
    svgCanvas.clearSelection()
    elem.replaceWith(next)
    svgCanvas.addToSelection([next], true)
    return next
  }

  /**
 * Give an arc path new parameters as one undo step. Under live effects or rounded corners `d` is their output, so the
 * arc is their source and they are run over it again (`core/live-stack.ts`); when they cannot be, nothing changes.
 */
  const writeArc = (elem: Element, label: string, data: Record<string, string>, arcD: string): void => {
    const root = activeStages(elem)[0]
    let attrs: Record<string, string | null> = { ...data, d: arcD }
    if (root) {
      const plan = planStack(elem, { ...data, [root.srcAttr]: anchorsToD(parseAnchors(arcD)) }, svgCanvas)
      if (!plan?.d) return
      attrs = { ...plan.attrs, d: plan.d }
    }
    if (!svgCanvas.setElementAttributes(label, elem, attrs)) {
      for (const [name, value] of Object.entries(attrs)) {
        if (value !== null) elem.setAttribute(name, value)
      }
      svgCanvas.undoMgr.record(label)
    }
  }

  /**
 * Convert the selected circle/ellipse to a pie-sector arc path (or vice-versa)
 * based on the given arc angle in degrees.
 * - arcDegrees === 360 converts an arc path back to a <circle> (when rx === ry)
 *   or an <ellipse>.
 * - arcDegrees < 360 converts a <circle>/<ellipse> to a <path data-arc> (or
 *   updates an existing arc path in place).
 * One undo step.
 */
  const setCircleArcMethod = (arcDegrees: number): void => {
    const selected = svgCanvas.getSelectedElements()[0]
    if (!selected) return
    const { tagName } = selected
    const isArcPath = isArcShape(selected)
    if (tagName !== 'circle' && tagName !== 'ellipse' && !isArcPath) return

    const arc = Math.max(1, Math.min(360, Math.round(Number(arcDegrees))))
    if (!Number.isFinite(arc)) return

    const { cx, cy, rx, ry } = readArcGeom(selected)
    const currentArc = isArcPath ? Number(selected.getAttribute('data-arc')) : 360
    if (arc === currentArc) return

    // Swap `selected` for its other form, as one undo step.
    const replaceSelected = (tag: string, geometry: Record<string, string | number>, label: string): void => {
      const replacement = swapShape(selected, tag, geometry)
      svgCanvas.undoMgr.record(label)
      svgCanvas.call('changed', [replacement])
    }

    // Effects and rounded corners are held by a path only, so a full arc that has them stays one
    if (arc === 360 && !activeStages(selected).length) {
    // arc path → full circle (rx === ry) or ellipse
      const isCircle = rx === ry
      if (isCircle) replaceSelected('circle', { cx, cy, r: rx }, 'Restore Circle')
      else replaceSelected('ellipse', { cx, cy, rx, ry }, 'Restore Ellipse')
    } else if (tagName === 'circle' || tagName === 'ellipse') {
    // full circle/ellipse → arc path
      const d = computeArcPathD(cx, cy, rx, ry, arc)
      replaceSelected('path', { d, 'data-cx': cx, 'data-cy': cy, 'data-rx': rx, 'data-ry': ry, 'data-arc': arc }, 'Create Arc')
    } else {
    // arc path → update arc in place
      writeArc(selected, 'Arc', { 'data-arc': String(arc) }, computeArcPathD(cx, cy, rx, ry, arc))
    }
  }

  /**
 * Update the geometry (cx, cy, r, rx, or ry) of an arc path element, recomputing
 * the path `d` attribute accordingly. Used when the user edits the cx/cy/r
 * (circular arc) or cx/cy/rx/ry (elliptical arc) fields in the panel while an
 * arc path is selected. An `r` edit sets both radii (keeps the arc circular).
 */
  const setCircleArcAttrMethod = (attr: 'cx' | 'cy' | 'r' | 'rx' | 'ry', val: number): void => {
    const selected = svgCanvas.getSelectedElements()[0]
    if (!selected || !isArcShape(selected)) return

    const geom = readArcGeom(selected)
    // The data-* attributes this edit will write.
    const changedAttrs = attr === 'r' ? ['data-rx', 'data-ry'] : [`data-${attr}`]

    if (attr === 'cx') {
      geom.cx = val
    } else if (attr === 'cy') {
      geom.cy = val
    } else if (attr === 'r') {
      geom.rx = val
      geom.ry = val
    } else if (attr === 'rx') {
      geom.rx = val
    } else if (attr === 'ry') {
      geom.ry = val
    }

    const arc = Number(selected.getAttribute('data-arc')) || 360
    const newD = computeArcPathD(geom.cx, geom.cy, geom.rx, geom.ry, arc)
    const values = Object.fromEntries(changedAttrs.map(a => [a, String(attr === 'r' ? val : geom[attr])]))
    writeArc(selected, attr, values, newD)
  }

  return {
    setImageURL: setImageURLMethod, // Sets the new image URL for the selected image element
    setLinkURL: setLinkURLMethod, // Sets the new link URL for the selected anchor element.
    setRectRadius: setRectRadiusMethod, // Sets the `rx` and `ry` values to the selected `rect` element
    makeHyperlink: makeHyperlinkMethod, // Wraps the selected element(s) in an anchor element or converts group to one.
    removeHyperlink: removeHyperlinkMethod,
    setSegType: setSegTypeMethod, // Sets the new segment type to the selected segment(s).
    setStrokeWidth: setStrokeWidthMethod, // Sets the stroke width for the current selected elements.
    stepStrokeWidth: stepStrokeWidthMethod,
    getResolution: getResolutionMethod, // The current dimensions and zoom level in an object
    getTitle: getTitleMethod, // the current group/SVG's title contents or `undefined` if no element
    setGroupTitle: setGroupTitleMethod, // Sets the group/SVG's title content.
    setStrokeAttr: setStrokeAttrMethod, // Set the given stroke-related attribute the given value for selected elements.
    setBackground: setBackgroundMethod, // Set the background of the editor (NOT the actual document).
    setDocumentTitle: setDocumentTitleMethod, // Adds/updates a title element for the document with the given name.
    getEditorNS: getEditorNSMethod, // Returns the editor's namespace URL, optionally adding it to the root element.
    setResolution: setResolutionMethod, // Changes the document's dimensions to the given size.
    setBBoxZoom: setBBoxZoomMethod, // Sets the zoom level on the canvas-side based on the given value.
    setCurrentZoom: setZoomMethod, // Sets the zoom to the given level.
    setColor: setColorMethod, // Change the current stroke/fill color/gradien
    setGradient: setGradientMethod, // Apply the current gradient to selected element's fill or stroke.
    setPattern: setPatternMethod, // Paint the selection with a tiling pattern.
    setPaint: setPaintMethod, // Set a color/gradient to a fill/stroke.
    isArcShape,
    setCircleArc: setCircleArcMethod, // Convert a circle/ellipse to a pie-sector arc path (or back) with the given arc angle.
    setCircleArcAttr: setCircleArcAttrMethod // Update cx/cy/r/rx/ry on an arc path element.
  }
}
