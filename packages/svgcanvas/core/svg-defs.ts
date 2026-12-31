/**
 * Defs / reference maintenance for the document: id uniquification, `<use>`
 * wiring, unused-def cleanup, and the load-time gradient and drop-shadow-filter
 * conversions. Split out of svg-exec.js; each function is still exposed on the
 * canvas under its original name.
 * @module svg-defs
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getHref, getUrlFromAttr } from './dom-utils.ts'
import { getBBox as utilsGetBBox } from './bbox-utils.ts'
import { effectRegion } from './fx-region.ts'
import {
  transformPoint,
  transformListToTransform,
  getTransformList
} from './math.ts'
import { isWebkit } from '../common/browser.ts'
import { NS } from './namespaces.ts'
import { urlRefs } from './id-refs.ts'
import { PATTERN_ATTR } from './pattern-paint.ts'

/** The members `svg-defs.ts` gives its canvas. */
export interface SvgDefsApi {
  uniquifyElems(g: Element): void
  setUseData(parent: Element): void
  restoreNodeData(el: Element): void
  convertGradients(elem: Element): void
  convertDropShadowFilters(elem: Element): void
}

/** The root attribute listing the defs a file held that nothing used: its author's, so a save keeps them. */
export const KEPT_DEFS_ATTR = 'data-se-kept-defs'

const DEF_KINDS = 'linearGradient, radialGradient, filter, marker, svg, symbol, pattern'
/** A `<pattern>` the colour dialog made (`pattern-paint.ts`): the editor's own, unlike any other pattern. */
const isOwnPattern = (el: Element): boolean => el.hasAttribute(PATTERN_ATTR)
const REF_ATTRS = ['fill', 'stroke', 'filter', 'marker-start', 'marker-mid', 'marker-end', 'se:head-start', 'se:head-mid', 'se:head-end', 'se:fx-base']

/** The definitions under `root` that nothing under it refers to. */
export const unusedDefs = (root: Element): Element[] => {
  const used = new Set<string>()
  for (const el of root.getElementsByTagNameNS(NS.SVG, '*')) {
    for (const attr of REF_ATTRS) {
      const ref = getUrlFromAttr(el.getAttribute(attr) ?? '')
      if (ref) used.add(ref.slice(1))
    }
    // gradients can refer to other gradients
    const href = getHref(el)
    if (href?.startsWith('#')) used.add(href.slice(1))
    // a style sheet's rules paint with them too (another program's `.st0 { fill: url(#id) }`)
    if (el.localName === 'style') urlRefs(el.textContent ?? '').forEach((id) => used.add(id))
  }
  const defs = Array.from(root.getElementsByTagNameNS(NS.SVG, 'defs'))
  return defs.flatMap(def => Array.from(def.querySelectorAll(DEF_KINDS)))
    // another program's pattern may be painted with in a way not read here (a stylesheet): only our own are dropped
    .filter(el => !used.has(el.id) && (el.localName !== 'pattern' || isOwnPattern(el)))
}

/**
 * Drop the definitions the editor left behind (a replaced gradient, a removed arrowhead) from `root`, a copy about to be
 * written out. What the loaded file already held unused stays (`KEPT_DEFS_ATTR`), except a pattern the colour dialog
 * made: nothing offers it for reuse, so it is only what an earlier choice left behind.
 */
export const purgeUnusedDefs = (root: Element): void => {
  const kept = new Set((root.getAttribute(KEPT_DEFS_ATTR) ?? '').split(' '))
  let removed: Element[]
  do {
    // dropping one can leave the gradient it inherited from unused
    removed = unusedDefs(root).filter(el => el.id && (!kept.has(el.id) || isOwnPattern(el)))
    removed.forEach(el => el.remove())
  } while (removed.length)
}
export const createSvgDefs = (canvas: SvgCanvas): SvgDefsApi => {
  const svgCanvas = canvas // per-instance; functions below are closed over it

  /**
   * Ensure each element has a unique ID.
   * @param g - The parent element of the tree to give unique IDs
   */
  const uniquifyElemsMethod = (g: Element): void => {
    svgCanvas.remapElementIdsAndRefs([g], () => svgCanvas.getNextId())
  }

  /** Assigns reference data for each use element. */
  const setUseDataMethod = (parent: Element): void => {
    const elems: Element[] = parent.tagName === 'use' ? [parent] : Array.from(parent.querySelectorAll('use'))

    elems.forEach((el) => {
      const dataStorage = svgCanvas.getDataStorage()
      const href = svgCanvas.getHref(el)
      if (!href || !href.startsWith('#')) {
        return
      }
      const id = href.substr(1)
      const refElem = svgCanvas.getElement(id)
      if (!refElem) {
        return
      }
      dataStorage.put(el, 'ref', refElem)
      if (refElem.tagName === 'symbol' || refElem.tagName === 'svg') {
        dataStorage.put(el, 'symbol', refElem)
        dataStorage.put(el, 'ref', refElem)
      }
    })
  }

  /**
   * Give the nodes under (and including) `el` what the editor remembers about them beside the DOM: a `<use>` its target,
   * the wrapper of a nested `<svg>` its `<svg>`. The model renderer builds new nodes (a duplicate, a paste, an undo), which
   * start without it.
   */
  const restoreNodeDataMethod = (el: Element): void => {
    svgCanvas.setUseData(el)
    for (const svg of [el, ...Array.from(el.querySelectorAll('svg'))]) {
      const wrapper = svg.parentElement
      if (svg.localName === 'svg' && svg.id !== 'svgcontent' && wrapper?.localName === 'g' && wrapper.childNodes.length === 1 && !svg.closest('defs')) {
        svgCanvas.getDataStorage().put(wrapper, 'gsvg', svg)
      }
    }
  }

  /** Converts gradients from userSpaceOnUse to objectBoundingBox. */
  const convertGradientsMethod = (elem: Element): void => {
    let elems: Element[] = Array.from(elem.querySelectorAll('linearGradient, radialGradient'))
    if (!elems.length && isWebkit()) {
    // Bug in webkit prevents regular *Gradient selector search
      elems = Array.from(elem.querySelectorAll('*')).filter(curThis => {
        return curThis.tagName.includes('Gradient')
      })
    }
    elems.forEach(grad => {
      if (grad.getAttribute('gradientUnits') === 'userSpaceOnUse') {
        const svgContent = svgCanvas.getSvgContent()
        // TODO: Support more than one element with this ref by duplicating parent grad
        let fillStrokeElems = svgContent.querySelectorAll(
          '[fill="url(#' + grad.id + ')"],[stroke="url(#' + grad.id + ')"]'
        )
        if (!fillStrokeElems.length) {
          const tmpFillStrokeElems = svgContent.querySelectorAll(
            '[*|href="#' + grad.id + '"]'
          )
          if (!tmpFillStrokeElems.length) {
            return
          } else {
            if (
              (tmpFillStrokeElems[0].tagName === 'linearGradient' ||
              tmpFillStrokeElems[0].tagName === 'radialGradient') &&
            tmpFillStrokeElems[0].getAttribute('gradientUnits') ===
              'userSpaceOnUse'
            ) {
              fillStrokeElems = svgContent.querySelectorAll(
                '[fill="url(#' +
                tmpFillStrokeElems[0].id +
                ')"],[stroke="url(#' +
                tmpFillStrokeElems[0].id +
                ')"]'
              )
            } else {
              return
            }
          }
        }
        // A container's paint is inherited: each shape under it would read bounding-box units against its own box,
        // so only user space paints them as one
        if (Array.from(fillStrokeElems).some((el) => ['g', 'a', 'symbol', 'svg'].includes(el.localName))) return

        // get object's bounding box
        const bb = utilsGetBBox(fillStrokeElems[0])

        // This will occur if the element is inside a <defs> or a <symbol>,
        // in which we shouldn't need to convert anyway.
        if (!bb) {
          return
        }
        if (grad.tagName === 'linearGradient') {
          const gCoords = {
            x1: Number(grad.getAttribute('x1')),
            y1: Number(grad.getAttribute('y1')),
            x2: Number(grad.getAttribute('x2')),
            y2: Number(grad.getAttribute('y2'))
          }

          // If has transform, convert
          const tlist = getTransformList(grad)
          if (tlist && tlist.numberOfItems > 0) {
            const m = transformListToTransform(tlist).matrix
            const pt1 = transformPoint(gCoords.x1, gCoords.y1, m)
            const pt2 = transformPoint(gCoords.x2, gCoords.y2, m)

            gCoords.x1 = pt1.x
            gCoords.y1 = pt1.y
            gCoords.x2 = pt2.x
            gCoords.y2 = pt2.y
            grad.removeAttribute('gradientTransform')
          }
          grad.setAttribute('x1', String((gCoords.x1 - bb.x) / bb.width))
          grad.setAttribute('y1', String((gCoords.y1 - bb.y) / bb.height))
          grad.setAttribute('x2', String((gCoords.x2 - bb.x) / bb.width))
          grad.setAttribute('y2', String((gCoords.y2 - bb.y) / bb.height))
          grad.removeAttribute('gradientUnits')
        } else if (grad.tagName === 'radialGradient') {
          const getNum = (value: string | null, fallback: number): number => {
            const num = Number(value)
            return Number.isFinite(num) ? num : fallback
          }
          let cx = getNum(grad.getAttribute('cx'), 0.5)
          let cy = getNum(grad.getAttribute('cy'), 0.5)
          let r = getNum(grad.getAttribute('r'), 0.5)
          let fx = getNum(grad.getAttribute('fx'), cx)
          let fy = getNum(grad.getAttribute('fy'), cy)

          // If has transform, convert
          const tlist = getTransformList(grad)
          if (tlist && tlist.numberOfItems > 0) {
            const m = transformListToTransform(tlist).matrix
            const cpt = transformPoint(cx, cy, m)
            const fpt = transformPoint(fx, fy, m)
            const rpt = transformPoint(cx + r, cy, m)
            cx = cpt.x
            cy = cpt.y
            fx = fpt.x
            fy = fpt.y
            r = Math.hypot(rpt.x - cpt.x, rpt.y - cpt.y)
            grad.removeAttribute('gradientTransform')
          }

          if (!bb.width || !bb.height) {
            return
          }
          grad.setAttribute('cx', String((cx - bb.x) / bb.width))
          grad.setAttribute('cy', String((cy - bb.y) / bb.height))
          grad.setAttribute('fx', String((fx - bb.x) / bb.width))
          grad.setAttribute('fy', String((fy - bb.y) / bb.height))
          grad.setAttribute('r', String(r / Math.max(bb.width, bb.height)))
          grad.removeAttribute('gradientUnits')
        }
      }
    })
  }
  /**
 * Re-derive the region of every effect filter (built by the editor's fx-filter composer: outline, glows, drop shadow…)
 * from the referencing element's current bounding box, with the composer's own formula (`fx-region.ts`). Re-deriving on
 * load realigns a filter to wherever its element now sits and migrates any legacy `objectBoundingBox` shadow filter to
 * the absolute scheme.
 */
  const convertDropShadowFiltersMethod = (elem: Element): void => {
    const filters = elem.querySelectorAll('filter')
    filters.forEach(filter => {
      // an effect filter: the editor's (stamped `data-fx`), or a legacy shadow / outline saved before the stamp
      if (!filter.hasAttribute('data-fx') && !filter.querySelector('feDropShadow, feMorphology')) {
        return
      }
      // Locate the element wearing this filter so the region can be based on its bbox. A region is one element's: a filter
      // several wear (a file's own shared shadow) is left as authored, or all but the first would not be drawn.
      const [ref, ...others] = Array.from(elem.querySelectorAll(`[filter="url(#${filter.id})"]`)).filter((el) => !el.closest('clipPath'))
      if (!ref || others.length) { return }
      const bb = utilsGetBBox(ref)
      if (!bb) { return }
      for (const [name, value] of Object.entries(effectRegion(filter, ref, bb))) filter.setAttribute(name, value)
      // Stamp the ownership marker fx-filter's isOurFilter() looks for, so a
      // legacy filter saved before that marker existed is still recognized as
      // "ours" (and gets its region live-refreshed on move) without relying on
      // its id suffix, which a duplicate/paste may not preserve.
      filter.setAttribute('data-fx', '1')
    })
  }

  return {
    uniquifyElems: uniquifyElemsMethod,
    setUseData: setUseDataMethod,
    restoreNodeData: restoreNodeDataMethod,
    convertGradients: convertGradientsMethod,
    convertDropShadowFilters: convertDropShadowFiltersMethod
  }
}
