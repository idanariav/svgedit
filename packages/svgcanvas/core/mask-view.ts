/**
 * The mask view: only one object's mask on the canvas, as greyscale (white = shown), so what a mask does can be seen without
 * releasing it. Black over the whole canvas, then a white box the size of the object, drawn through the object's own mask in
 * the object's own space. It is an overlay `<svg>` beside `#svgcontent` (as `object-highlight.ts` draws its outline) that
 * takes no presses and is never saved; the drawing is not touched. `svgCanvas.clipMask.viewMask` / `refreshView` drive it.
 * @module mask-view
 * @license MIT
 */

import { NS } from './namespaces.ts'
import type SvgCanvas from '../svgcanvas.ts'

export interface MaskView {
  /** Show `elem`'s mask (null, or an element with no mask, ends the view). */
  show(elem: Element | null): void
  /** The element whose mask is shown, or null. */
  current(): Element | null
  /** Draw it again: the zoom, the canvas box or the object changed. */
  refresh(): void
}

export const createMaskView = (canvas: Pick<SvgCanvas, 'frames' | 'getSvgRoot' | 'getSvgContent'>, maskOf: (el: Element) => Element | null): MaskView => {
  let viewed: Element | null = null
  let overlay: SVGSVGElement | null = null

  const refresh = (): void => {
    const el = viewed
    const mask = el?.isConnected ? maskOf(el) : null
    const m = el && mask ? canvas.frames.localToDoc(el) : null
    let box: DOMRect | null = null
    try { box = el && m ? (el as SVGGraphicsElement).getBBox() : null } catch { box = null }
    if (!el || !mask || !m || !box) {
      overlay?.remove()
      overlay = null
      viewed = null
      return
    }
    if (!overlay) {
      overlay = canvas.getSvgRoot().ownerDocument.createElementNS(NS.SVG, 'svg') as SVGSVGElement
      overlay.setAttribute('class', 'se-mask-view')
      overlay.setAttribute('overflow', 'visible')
      overlay.setAttribute('style', 'pointer-events: none;')
      overlay.setAttribute('data-se-ephemeral', '')
    }
    // the same box and viewBox as #svgcontent, so its children are in document units
    const content = canvas.getSvgContent()
    for (const attr of ['x', 'y', 'width', 'height', 'viewBox']) {
      const v = content.getAttribute(attr)
      if (v) overlay.setAttribute(attr, v) // (a load empties them for a moment)
    }
    overlay.innerHTML = '<rect x="-100000" y="-100000" width="200000" height="200000" fill="#000"/>' +
      `<g transform="matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})"><rect x="${box.x}" y="${box.y}" width="${box.width}" ` +
      `height="${box.height}" fill="#fff" mask="url(#${mask.id})"/></g>`
    // right above the drawing: under a mask edit's outlines and the selection grips
    if (overlay.previousSibling !== content) content.after(overlay)
  }

  return {
    show: (elem) => {
      viewed = elem
      refresh()
    },
    current: () => viewed,
    refresh
  }
}
