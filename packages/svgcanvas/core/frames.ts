/**
 * The coordinate frames of the canvas, in one place (roadmap R12): screen (client px), document units (`#svgcontent`'s user
 * space, where layers and the tool overlay live), the space a press draws in (the entered group's, else the current
 * layer's) and an element's own space (its `transform` and every group above it). Each conversion reads the matrices now:
 * a cached one goes stale on the next scroll or zoom.
 *
 * Document units are reached through the first layer's screen matrix (less the layer's own `transform`), never
 * `#svgcontent`'s own: an inner `<svg>`'s `getScreenCTM` differs across browsers (its `x` / `y` and `viewBox`), its
 * child's does not. The layer is a **direct** child: `<defs>` holds groups too, each with a matrix of its own.
 * @module frames
 * @license MIT
 */

import { borrowedSpaceAbove, getTransformList, transformListToTransform } from './math.ts'

/** What the frames read of the canvas. */
export interface FramesHost {
  getSvgContent(): Element | null | undefined
  getCurrentGroup(): Element | null
  getCurrentDrawing(): { getCurrentLayer(): Element | null } | null | undefined
}

export interface Frames {
  /** document units → screen, or null before anything is rendered */
  docToScreen(): DOMMatrix | null
  /** screen → document units */
  screenToDoc(): DOMMatrix | null
  /** a screen point in document units, or null before anything is rendered */
  docPoint(clientX: number, clientY: number): { x: number, y: number } | null
  /** `el`'s own space (its transform and every group above it included) → document units; null when it is not rendered */
  localToDoc(el: Element): DOMMatrix | null
  /** document units → `el`'s own space */
  docToLocal(el: Element): DOMMatrix | null
  /** `from`'s own space → `to`'s own space */
  between(from: Element, to: Element): DOMMatrix | null
  /** the space a press draws in: the entered group, else the current layer (null before a drawing has one) */
  drawingSpace(): Element | null
  /** a screen point in the space a press draws in */
  drawingPoint(clientX: number, clientY: number): { x: number, y: number } | null
}

const ctm = (el: Element | null | undefined): DOMMatrix | null => (el as SVGGraphicsElement | null)?.getScreenCTM?.() ?? null
const invertible = (m: DOMMatrix | null): DOMMatrix | null => {
  if (!m) return null
  const det = m.a * m.d - m.b * m.c
  return Number.isFinite(det) && det !== 0 ? m : null
}
const at = (m: DOMMatrix | null, x: number, y: number): { x: number, y: number } | null =>
  m ? { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f } : null

const toDOMMatrix = (m: DOMMatrixReadOnly | SVGMatrix): DOMMatrix => new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f])

/**
 * `el`'s own space → screen: its `getScreenCTM`, except inside a mask being edited, where the browser's ignores the masked
 * element whose space the mask borrows (math.ts `lendSpace`). Read this, never `getScreenCTM`, for anything a tool can
 * reach while a mask is edited.
 */
export const screenMatrix = (el: Element): DOMMatrix | null => {
  const lent = borrowedSpaceAbove(el)
  if (!lent) return ctm(el)
  const host = screenMatrix(lent.host)
  let within = new DOMMatrix()
  for (let n: Element | null = el; n && n !== lent.container; n = n.parentElement) {
    within = toDOMMatrix(transformListToTransform(getTransformList(n)).matrix).multiply(within)
  }
  return host ? toDOMMatrix(host).multiply(within) : null
}

export const createFrames = (canvas: FramesHost): Frames => {
  const docToScreen = (): DOMMatrix | null => {
    const layer = canvas.getSvgContent()?.querySelector(':scope > g')
    const m = invertible(ctm(layer))
    if (!layer || !m) return null
    // an imported drawing's layer can carry a transform, which is no part of the document's own frame
    if (!layer.hasAttribute('transform')) return m
    // (getScreenCTM and a transform list both give SVGMatrix, which multiplies only its own kind)
    const own = transformListToTransform(getTransformList(layer)).matrix
    return invertible(m.multiply(own.inverse() as DOMMatrix))
  }
  const screenToDoc = (): DOMMatrix | null => docToScreen()?.inverse() ?? null
  const localToDoc = (el: Element): DOMMatrix | null => {
    const root = docToScreen()
    const own = invertible(screenMatrix(el))
    if (!root || !own) return null
    // (a lent space answers with a DOMMatrix, which an SVGMatrix cannot multiply)
    return borrowedSpaceAbove(el) ? toDOMMatrix(root.inverse()).multiply(own) : root.inverse().multiply(own)
  }
  const between = (from: Element, to: Element): DOMMatrix | null => {
    const a = invertible(localToDoc(from))
    const b = invertible(localToDoc(to))
    return a && b ? b.inverse().multiply(a) : null
  }
  const drawingSpace = (): Element | null => canvas.getCurrentGroup() ?? canvas.getCurrentDrawing()?.getCurrentLayer() ?? null
  return {
    docToScreen,
    screenToDoc,
    docPoint: (x, y) => at(screenToDoc(), x, y),
    localToDoc,
    docToLocal: (el) => localToDoc(el)?.inverse() ?? null,
    between,
    drawingSpace,
    drawingPoint: (x, y) => {
      const space = drawingSpace()
      return at((space && invertible(screenMatrix(space))?.inverse()) ?? null, x, y)
    }
  }
}
