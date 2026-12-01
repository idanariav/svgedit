/**
 * The object highlight: an outline of one object drawn above everything on the canvas, so an object can be found while
 * it is covered (the Layers panel outlines the object of the row under the pointer). It is a copy of the object's shape
 * in an overlay `<svg>` beside `#svgcontent` that takes no presses and is never saved; the drawing is not touched.
 *
 * `displayCopy` is the copy it outlines, also used for the Layers panel's row thumbnails: the object with its own
 * transform, placed by the matrix of the groups above it, and no ids (so nothing in the document is duplicated).
 * @module object-highlight
 * @license MIT
 */

import { NS } from './namespaces.ts'
import type SvgCanvas from '../svgcanvas.ts'

export interface ObjectHighlight {
  /** outline `el` (null, or an element no longer in the drawing, clears it) */
  show(el: Element | null): void
  /** the element outlined now */
  current(): Element | null
}

const CLASS = 'se-object-highlight'
const COLOR = '#22C' // the selection boxes' colour (core/select.ts)

// Every painted part of the copy becomes a stroke of the same screen width at any zoom, over a white halo so it reads on
// any colour; its fills, effects, clips and markers would hide or distort the outline.
const STYLE = `
.${CLASS} * { fill: none !important; stroke-dasharray: none !important; vector-effect: non-scaling-stroke !important;
  filter: none !important; clip-path: none !important; mask: none !important; marker: none !important; opacity: 1 !important; }
.${CLASS} .halo, .${CLASS} .halo * { stroke: #fff !important; stroke-width: 4px !important; stroke-opacity: 0.9 !important; }
.${CLASS} .line, .${CLASS} .line * { stroke: ${COLOR} !important; stroke-width: 1.5px !important; stroke-opacity: 1 !important; }
`

const matrixAttr = (m: DOMMatrix): string => `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`

/**
 * A copy of `el` for display: no ids, shown even if `el` is hidden, inside a `<g>` carrying the matrix from its parent's
 * space to document units.
 * @returns the `<g>`, or null when `el`'s parent is not rendered
 */
export const displayCopy = (canvas: Pick<SvgCanvas, 'frames'>, el: Element): SVGGElement | null => {
  const parent = el.parentNode as Element | null
  const m = parent ? canvas.frames.localToDoc(parent) : null
  if (!m) return null
  const copy = el.cloneNode(true) as Element
  copy.removeAttribute('id')
  copy.removeAttribute('display')
  copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'))
  const g = el.ownerDocument.createElementNS(NS.SVG, 'g') as SVGGElement
  g.setAttribute('transform', matrixAttr(m))
  g.append(copy)
  return g
}

/** An image or embedded HTML has no outline of its own: its box stands in for it. */
const boxImages = (copy: Element): void => {
  for (const node of Array.from(copy.querySelectorAll('image, foreignObject')).concat(copy.matches('image, foreignObject') ? [copy] : [])) {
    const rect = copy.ownerDocument.createElementNS(NS.SVG, 'rect')
    for (const a of ['x', 'y', 'width', 'height', 'transform']) {
      const v = node.getAttribute(a)
      if (v !== null) rect.setAttribute(a, v)
    }
    node.replaceWith(rect)
  }
}

export const createObjectHighlight = (canvas: SvgCanvas): ObjectHighlight => {
  let overlay: SVGSVGElement | null = null
  let shown: Element | null = null

  const ensureOverlay = (): SVGSVGElement => {
    const doc = canvas.getSvgRoot().ownerDocument
    if (!overlay) {
      overlay = doc.createElementNS(NS.SVG, 'svg') as SVGSVGElement
      overlay.setAttribute('class', CLASS)
      overlay.setAttribute('overflow', 'visible')
      overlay.setAttribute('style', 'pointer-events: none;')
      overlay.setAttribute('data-se-ephemeral', '')
    }
    // the same box and viewBox as #svgcontent, so its children are in document units
    const content = canvas.getSvgContent()
    for (const attr of ['x', 'y', 'width', 'height', 'viewBox']) {
      const v = content.getAttribute(attr)
      if (v !== null) overlay.setAttribute(attr, v)
    }
    // last in #svgroot: above the drawing and the selection grips
    if (overlay.parentNode !== canvas.getSvgRoot() || overlay.nextSibling) canvas.getSvgRoot().append(overlay)
    return overlay
  }

  const show = (el: Element | null): void => {
    const target = el?.isConnected && canvas.getSvgContent()?.contains(el) ? el : null
    if (target === shown && (target === null || overlay?.isConnected)) return
    shown = target
    if (!target) {
      overlay?.replaceChildren()
      return
    }
    const halo = displayCopy(canvas, target)
    const line = displayCopy(canvas, target)
    if (!halo || !line) {
      overlay?.replaceChildren()
      return
    }
    boxImages(halo)
    boxImages(line)
    halo.setAttribute('class', 'halo')
    line.setAttribute('class', 'line')
    const style = target.ownerDocument.createElementNS(NS.SVG, 'style')
    style.textContent = STYLE
    ensureOverlay().replaceChildren(style, halo, line)
  }

  return { show, current: () => shown }
}
