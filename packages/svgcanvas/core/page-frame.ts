/**
 * The page a file describes: where its viewBox starts and how large it is shown. A load moves the content to the
 * editor's 0,0 page and remembers the output size as a scale, so a save shows the drawing as the file did.
 * @module page-frame
 * @license MIT
 */

import { getTransformList, transformListToTransform } from './math.ts'

/** The root attribute holding the output px per user unit, `"sx sy"`. Never written out: `width`/`height` say it. */
export const PAGE_SCALE_ATTR = 'data-se-page-scale'

/** Root children that draw nothing where they stand. */
const NOT_PLACED = new Set([
  'defs', 'title', 'desc', 'metadata', 'style', 'script', 'linearGradient', 'radialGradient', 'pattern', 'clipPath',
  'mask', 'filter', 'marker', 'symbol'
])

export interface PageScale { x: number, y: number }

/**
 * The area of the drawing a frame (`[data-frame]`) covers, as an export crops to it: the frame's box through its own
 * transform and every group above it, so a turned frame or one inside a moved group is taken from where it stands.
 */
export const frameRegion = (frame: Element, content: Element): { x: number, y: number, w: number, h: number } => {
  const num = (name: string): number => Number(frame.getAttribute(name))
  let box = { x: num('x'), y: num('y'), width: num('width'), height: num('height') }
  // a size given with a unit, or not at all, is what the browser makes of it
  if (!box.width || !box.height || Number.isNaN(box.x + box.y)) box = (frame as SVGGraphicsElement).getBBox()
  let corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => [box.x + i! * box.width, box.y + j! * box.height] as const)
  for (let el: Element | null = frame; el && el !== content; el = el.parentElement) {
    if (!el.hasAttribute('transform')) continue
    const { a, b, c, d, e, f } = transformListToTransform(getTransformList(el)).matrix
    corners = corners.map(([x, y]) => [a * x + c * y + e, b * x + d * y + f] as const)
  }
  const xs = corners.map(([x]) => x)
  const ys = corners.map(([, y]) => y)
  // without the noise of the turn's sine and cosine
  const tidy = (n: number): number => Number(n.toFixed(4))
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x: tidy(x), y: tidy(y), w: tidy(Math.max(...xs) - x), h: tidy(Math.max(...ys) - y) }
}

/** The output px per user unit of the drawing: 1 for a drawing made here. */
export const getPageScale = (content: Element): PageScale => {
  const [x, y] = (content.getAttribute(PAGE_SCALE_ATTR) ?? '').split(' ').map(Number)
  return x && x > 0 && y && y > 0 ? { x, y } : { x: 1, y: 1 }
}

/** A size in user units as the file's output size, without the noise of the division that made the scale. */
export const outputLength = (length: number, scale: number): number => Number((length * scale).toFixed(4))

/**
 * Record the output size a file gives for a page of `width` x `height` user units. A side the file leaves out (or gives
 * as a percentage) follows the other one; a file that gives neither is shown at its own size.
 */
export const setPageScale = (content: Element, width: number, height: number, outW: number | undefined, outH: number | undefined): void => {
  const ratio = (out: number | undefined, size: number): number | undefined =>
    out !== undefined && Number.isFinite(out) && out > 0 ? out / size : undefined
  const sx = ratio(outW, width)
  const sy = ratio(outH, height)
  const x = sx ?? sy ?? 1
  const y = sy ?? sx ?? 1
  if (Math.abs(x - 1) < 1e-6 && Math.abs(y - 1) < 1e-6) content.removeAttribute(PAGE_SCALE_ATTR)
  else content.setAttribute(PAGE_SCALE_ATTR, `${x} ${y}`)
}

const LEADING_ROTATE = /^\s*rotate\(\s*([^\s,)]+)(?:[\s,]+([^\s,)]+)[\s,]+([^\s,)]+))?\s*\)/

/** `transform` moved by (dx, dy) in the parent's units. A leading rotate() stays first, its centre moved along. */
export const translatedTransform = (transform: string, dx: number, dy: number): string => {
  const turn = LEADING_ROTATE.exec(transform)
  if (!turn) return `translate(${dx} ${dy}) ${transform}`.trim()
  const [all, angle, cx = '0', cy = '0'] = turn
  // T(d) R(a, c) = R(a, c + d) T(d)
  return `rotate(${angle} ${Number(cx) + dx} ${Number(cy) + dy}) translate(${dx} ${dy}) ${transform.slice(all.length).trim()}`.trim()
}

const translate = (elem: Element, dx: number, dy: number): void => {
  // a frame's x/y are what an export crops to, so they carry the move themselves
  if (elem.hasAttribute('data-frame') && !elem.hasAttribute('transform')) {
    elem.setAttribute('x', String(Number(elem.getAttribute('x')) + dx))
    elem.setAttribute('y', String(Number(elem.getAttribute('y')) + dy))
    return
  }
  elem.setAttribute('transform', translatedTransform(elem.getAttribute('transform') ?? '', dx, dy))
}

/**
 * Move everything on the page by (dx, dy): each object of each layer, or a layer itself where it already has a
 * transform. A transform on the object carries its gradients, clip path, mask and filter along.
 */
export const shiftPage = (content: Element, layers: Element[], dx: number, dy: number): void => {
  const placed = (parent: Element): Element[] => Array.from(parent.children).filter(el => !NOT_PLACED.has(el.localName))
  for (const child of placed(content)) {
    const isLayer = layers.includes(child)
    for (const el of isLayer && !child.hasAttribute('transform') ? placed(child) : [child]) {
      translate(el, dx, dy)
    }
  }
}
