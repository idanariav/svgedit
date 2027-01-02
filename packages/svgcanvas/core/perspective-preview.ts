/**
 * What a box shape being drawn looks like on the active perspective plane: the projected outline in the tool overlay,
 * standing in for the flat preview, which is hidden until the next move or the release. Nothing of the drawing is
 * written.
 * @module perspective-preview
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { assignAttributes } from './dom-utils.ts'
import { NS } from './namespaces.ts'

export const createPlanePreview = (svgCanvas: SvgCanvas, show: (el: Element) => void) => {
  let shown: { path: Element, flat: SVGElement } | null = null

  const end = (): void => {
    if (!shown) return
    shown.path.remove()
    shown.flat.style.removeProperty('visibility')
    if (!shown.flat.getAttribute('style')) shown.flat.removeAttribute('style')
    shown = null
  }

  return {
    end,
    show (shape: Element | null | undefined): void {
      end()
      const flat = shape as SVGElement | null | undefined
      const d = flat && svgCanvas.perspective?.previewD(flat)
      if (!flat || !d) return
      const path = document.createElementNS(NS.SVG, 'path')
      assignAttributes(path, {
        d,
        fill: flat.getAttribute('fill') ?? 'none',
        stroke: flat.getAttribute('stroke') ?? 'none',
        'stroke-width': flat.getAttribute('stroke-width') ?? 1,
        opacity: flat.getAttribute('opacity') ?? 1,
        'pointer-events': 'none'
      })
      flat.style.visibility = 'hidden'
      show(path)
      shown = { path, flat }
    }
  }
}
