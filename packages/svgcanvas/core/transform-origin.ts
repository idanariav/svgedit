/**
 * CSS transforms on loaded content, restated as the `transform` attribute: a `transform-origin` is folded into it and a
 * flat CSS `transform` is rewritten in its syntax. The editor's matrix math reads only the attribute, so anything left
 * beside it would draw the object in one place and edit it in another.
 * @module transform-origin
 * @license MIT
 */
import { consolidateRotationFirst, normalTransform } from './dom-utils.ts'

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

/** Radians per unit of a CSS angle. */
const ANGLE_UNITS: Record<string, number> = { deg: Math.PI / 180, rad: 1, grad: Math.PI / 200, turn: 2 * Math.PI }
const CSS_NUMBER = /^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)([a-z%]*)$/

/** A CSS argument as a plain number, or null when it has a unit the attribute cannot say (`%`, `em`, `calc()`). */
const cssArgument = (arg: string, kind: 'number' | 'length' | 'angle'): number | null => {
  const [, digits, unit = ''] = CSS_NUMBER.exec(arg) ?? []
  if (digits === undefined) return null
  const n = Number(digits)
  if (unit === '') return kind === 'angle' && n !== 0 ? null : n
  if (kind === 'length') return unit === 'px' ? n : null
  const radians = kind === 'angle' ? ANGLE_UNITS[unit] : undefined
  return radians === undefined ? null : unit === 'deg' ? n : n * radians * 180 / Math.PI
}

/** One CSS transform function in the attribute's syntax, or null when it has none. */
const svgFunction = (name: string, args: string[]): string | null => {
  const read = (kind: 'number' | 'length' | 'angle', min: number, max = min): number[] | null => {
    if (args.length < min || args.length > max) return null
    const values = args.map((arg) => cssArgument(arg, kind))
    return values.includes(null) ? null : values as number[]
  }
  const write = (fn: string, values: number[] | null): string | null => values && `${fn}(${values.join(' ')})`
  const tan = (degrees: number): number => Math.tan(degrees * Math.PI / 180)
  switch (name) {
    case 'matrix': return write('matrix', read('number', 6))
    case 'translate': return write('translate', read('length', 1, 2))
    case 'translatex': return write('translate', read('length', 1))
    case 'translatey': { const v = read('length', 1); return v && write('translate', [0, ...v]) }
    case 'scale': return write('scale', read('number', 1, 2))
    case 'scalex': { const v = read('number', 1); return v && write('scale', [...v, 1]) }
    case 'scaley': { const v = read('number', 1); return v && write('scale', [1, ...v]) }
    case 'rotate': return write('rotate', read('angle', 1))
    case 'skewx': return write('skewX', read('angle', 1))
    case 'skewy': return write('skewY', read('angle', 1))
    case 'skew': { const v = read('angle', 1, 2); return v && write('matrix', [1, tan(v[1] ?? 0), tan(v[0] as number), 1, 0, 0]) }
    default: return null
  }
}

/**
 * The value of a CSS `transform` property as a `transform` attribute (`''` for `none`), or null when the attribute cannot
 * say it (a 3D function, a relative unit): the declaration then has to stay CSS, where it overrides the attribute.
 */
export const cssTransformToAttr = (value: string): string | null => {
  const css = value.trim().toLowerCase()
  if (css === 'none') return ''
  const out: (string | null)[] = []
  const rest = css.replace(/([a-z0-9]+)\(([^()]*)\)/g, (_, name: string, args: string) => {
    out.push(svgFunction(name, args.split(',').map((arg) => arg.trim())))
    return ''
  })
  return rest.trim() || !out.length || out.includes(null) ? null : out.join(' ')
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

const isOwnBox = (el: Element): boolean =>
  ['fill-box', 'content-box', 'stroke-box', 'border-box'].includes(el.getAttribute('transform-box') ?? '')

/** The box `transform-box` measures on: the element's own, or (by default) the viewport's. */
const referenceBox = (el: Element): Box => {
  if (isOwnBox(el)) {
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
    // an SVG element's origin is `0 0`: of its own box, when that is what `transform-box` names
    const origin = el.getAttribute('transform-origin') ?? (isOwnBox(el) ? '0 0' : null)
    const transform = el.getAttribute('transform')
    if (origin !== null && transform) {
      const { x, y } = originPoint(origin, referenceBox(el))
      if (x || y) {
        el.setAttribute('transform', transformAbout(transform, x, y))
        consolidateRotationFirst(el) // the list's translate()s must not stack up
        const normal = normalTransform(el)
        if (normal !== null) el.setAttribute('transform', normal)
      }
    }
    el.removeAttribute('transform-origin')
    el.removeAttribute('transform-box')
  }
}
