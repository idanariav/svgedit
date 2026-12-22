/**
 * CSS `transform-origin` on loaded content, folded into the `transform` attribute: the editor's matrix math reads only
 * the latter, so an origin left beside it would draw the object in one place and edit it in another.
 * @module transform-origin
 * @license MIT
 */
import { normalTransform } from './dom-utils.ts'

interface Box { x: number, y: number, width: number, height: number }

const KEYWORDS: Record<string, number> = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 }
const SINGLE_ROTATE = /^\s*rotate\(\s*([^\s,)]+)(?:[\s,]+([^\s,)]+)[\s,]+([^\s,)]+))?\s*\)\s*$/

/** The origin's point: keywords and percentages are measured on `box`, lengths from its corner. */
export const originPoint = (value: string, box: Box): { x: number, y: number } => {
  let [first = 'center', second = 'center'] = value.trim().toLowerCase().split(/\s+/)
  // `top left` and `top 10px` name the vertical first
  if (first === 'top' || first === 'bottom' || second === 'left' || second === 'right') [first, second] = [second, first]
  const resolve = (part: string, size: number): number => {
    const keyword = KEYWORDS[part]
    if (keyword !== undefined) return keyword * size
    const n = parseFloat(part) || 0
    return part.endsWith('%') ? n / 100 * size : n
  }
  return { x: box.x + resolve(first, box.width), y: box.y + resolve(second, box.height) }
}

/** `transform` applied about (x, y). A lone rotate() takes the point as its centre. */
export const transformAbout = (transform: string, x: number, y: number): string => {
  const turn = SINGLE_ROTATE.exec(transform)
  if (turn) {
    const [, angle, cx = '0', cy = '0'] = turn
    return `rotate(${angle} ${Number(cx) + x} ${Number(cy) + y})`
  }
  return `translate(${x} ${y}) ${transform} translate(${-x} ${-y})`
}

/** The box `transform-box` measures on: the element's own, or (by default) the viewport's. */
const referenceBox = (el: Element): Box => {
  const box = el.getAttribute('transform-box')
  if (box === 'fill-box' || box === 'content-box' || box === 'stroke-box') {
    const own = (el as SVGGraphicsElement).getBBox?.()
    if (own) return own
  }
  const viewport = el.parentElement?.closest('svg')
  const [, , vbW, vbH] = (viewport?.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  return {
    x: 0,
    y: 0,
    width: vbW || parseFloat(viewport?.getAttribute('width') ?? '') || 0,
    height: vbH || parseFloat(viewport?.getAttribute('height') ?? '') || 0
  }
}

/**
 * Fold every `transform-origin` under (and on) `root` into its element's transform. `root` must be in the document, for
 * the boxes to be measurable.
 */
export const foldTransformOrigins = (root: Element): void => {
  for (const el of [root, ...root.querySelectorAll('[transform-origin], [transform-box]')]) {
    const origin = el.getAttribute('transform-origin')
    const transform = el.getAttribute('transform')
    if (origin !== null && transform) {
      const { x, y } = originPoint(origin, referenceBox(el))
      if (x || y) {
        el.setAttribute('transform', transformAbout(transform, x, y))
        const normal = normalTransform(el)
        if (normal !== null) el.setAttribute('transform', normal)
      }
    }
    el.removeAttribute('transform-origin')
    el.removeAttribute('transform-box')
  }
}
