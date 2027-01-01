/**
 * The filter region of a plain blur (the Blur field's filter: one `feGaussianBlur`), sized from what wears it. The default
 * region (10% around the geometry box) clips the blur of a small or thin shape, and is empty for a flat one (a horizontal
 * line), which is then not drawn at all. The region here holds what the element paints (stroke, miter tips, arrowheads)
 * and the 3σ the blur reaches past it, as VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/svg/src/export/paint.rs` (`open_filters`), sizes an effect's region from the object, MIT OR Apache-2.0.
 *
 * It stays in box units (percentages), which follow the shape while it is dragged; only a flat shape, which has no box
 * to take a percentage of, gets an absolute (`userSpaceOnUse`) region. `blur-event.ts` re-derives it after every change.
 * @module blur-region
 * @license MIT
 */
import SvgPath from 'svgpath'
import type { RegionBox } from './fx-region.ts'

/** On a blur filter the editor made: its region is derived, never authored. */
export const BLUR_ATTR = 'data-blur'

/** A box thinner than this has no usable percentage. */
const FLAT = 1

/** The `feGaussianBlur` of a filter that does nothing but blur what wears it, else null. */
export const plainBlurPrimitive = (filter: Element | null | undefined): Element | null => {
  if (filter?.localName !== 'filter') return null
  const [only, ...rest] = Array.from(filter.children).filter((c) => c.localName !== 'title' && c.localName !== 'desc')
  if (!only || rest.length || only.localName !== 'feGaussianBlur') return null
  return (only.getAttribute('in') ?? 'SourceGraphic') === 'SourceGraphic' ? only : null
}

/**
 * Is `filter` a plain blur whose region is the editor's to write? One stamped {@link BLUR_ATTR}, or one saved before the
 * stamp: named `{id}_blur` with no region of its own beyond the one the editor wrote then.
 */
export const ownsBlurRegion = (filter: Element): boolean => {
  if (!plainBlurPrimitive(filter)) return false
  if (filter.hasAttribute(BLUR_ATTR)) return true
  if (!/_blur$/.test(filter.getAttribute('id') ?? '') || filter.hasAttribute('filterUnits') || filter.hasAttribute('primitiveUnits')) return false
  const region = ['x', 'y', 'width', 'height'].map((name) => filter.getAttribute(name) ?? '').join(' ')
  return region === '   ' || region === '-50% -50% 200% 200%'
}

/** How far the blur paints past what it blurs. */
export const blurReach = (filter: Element): number =>
  3 * Math.max(0, ...(plainBlurPrimitive(filter)?.getAttribute('stdDeviation') ?? '').split(/[\s,]+/).map((v) => Number(v) || 0))

const isFlat = (box: RegionBox): boolean => box.width < FLAT || box.height < FLAT

/**
 * The region attributes (null: removed) of a blur worn by shapes of these geometry boxes, each with how far it paints
 * past its box (`pad`, the blur's reach included). One filter several wear gets a region that holds every one of them.
 */
export const blurRegion = (wearers: Array<{ box: RegionBox, pad: number }>): Record<string, string | null> => {
  if (wearers.some(({ box }) => isFlat(box))) {
    const x = Math.min(...wearers.map(({ box, pad }) => box.x - pad))
    const y = Math.min(...wearers.map(({ box, pad }) => box.y - pad))
    const right = Math.max(...wearers.map(({ box, pad }) => box.x + box.width + pad))
    const bottom = Math.max(...wearers.map(({ box, pad }) => box.y + box.height + pad))
    return { filterUnits: 'userSpaceOnUse', x: String(x), y: String(y), width: String(right - x), height: String(bottom - y) }
  }
  // whole percents, rounded up
  const fx = Math.ceil(100 * Math.max(...wearers.map(({ box, pad }) => pad / box.width)))
  const fy = Math.ceil(100 * Math.max(...wearers.map(({ box, pad }) => pad / box.height)))
  return { filterUnits: null, x: `-${fx}%`, y: `-${fy}%`, width: `${100 + 2 * fx}%`, height: `${100 + 2 * fy}%` }
}

/** The points a shape's geometry is stated with (a curve's control points included), or null for one not read here. */
const statedPoints = (tag: string, attr: (name: string) => string | null): Array<[number, number]> | null => {
  const num = (name: string): number => Number(attr(name) ?? 0)
  if (tag === 'line') return [[num('x1'), num('y1')], [num('x2'), num('y2')]]
  if (tag === 'polyline' || tag === 'polygon') {
    const values = (attr('points') ?? '').split(/[\s,]+/).filter(Boolean).map(Number)
    return Array.from({ length: Math.floor(values.length / 2) }, (_, i) => [values[i * 2], values[i * 2 + 1]])
  }
  if (tag !== 'path') return null
  const points: Array<[number, number]> = []
  let at: [number, number] = [0, 0]
  let { segments } = new SvgPath(attr('d') ?? '').abs() as unknown as { segments: Array<[string, ...number[]]> }
  segments = segments.filter(([name]) => name !== 'Z')
  for (const [name, ...v] of segments) {
    if (name === 'A') return null
    if (name === 'H') at = [v[0], at[1]]
    else if (name === 'V') at = [at[0], v[0]]
    else {
      for (let i = 0; i + 1 < v.length; i += 2) points.push(at = [v[i], v[i + 1]])
      continue
    }
    points.push(at)
  }
  return points
}

/**
 * The geometry box of a shape, or of a group of untransformed shapes, read from its attributes alone (no layout: the
 * repair script and `checkDrawing` use it), or null when it cannot be told that way.
 */
export const statedBox = (elem: Element): RegionBox | null => {
  const shapes = elem.localName === 'g'
    ? Array.from(elem.querySelectorAll('*')).filter((c) => !['g', 'title', 'desc'].includes(c.localName))
    : [elem]
  if (elem.localName === 'g' && Array.from(elem.querySelectorAll('*')).some((c) => c.hasAttribute('transform'))) return null
  const points: Array<[number, number]> = []
  for (const shape of shapes) {
    const own = statedPoints(shape.localName, (name) => shape.getAttribute(name))
    if (!own) return null
    points.push(...own)
  }
  if (!points.length || points.some((p) => p.some((v) => !Number.isFinite(v)))) return null
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

/** Is `elem` flat in one direction (an axis-aligned line), so a region in box units would be empty and hide it? */
export const collapsesBoxRegion = (elem: Element): boolean => {
  const box = statedBox(elem)
  return !!box && (box.width === 0) !== (box.height === 0)
}
