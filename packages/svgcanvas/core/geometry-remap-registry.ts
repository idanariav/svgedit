/**
 * Registry for attribute-driven derived-geometry remap hooks.
 *
 * `coords.js`'s `remapElement` is the single function every move/scale/rotate
 * transform-bake runs through. Features that cache their own source geometry
 * in an `se:`-prefixed attribute (corner-radius's `se:orig-d`, taper-stroke's
 * `se:taper-d`, …) must keep that cache in sync with the baked transform or
 * it silently desyncs on the next edit. Rather than `coords.js` hardcoding a
 * branch per feature, each feature module registers itself here from its own
 * `init`, and `remapElement` runs whatever is registered.
 * @module geometry-remap-registry
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { rebuildAfterRemap } from './live-stack.ts'

/** `coords.js`'s point map, and the scalers for a width and a height. */
export type RemapPoint = (x: number, y: number) => { x: number, y: number }
export type RemapScale = (n: number) => number

/** The hook signature: the element, `coords.js`'s remap helpers and the canvas. */
export type GeometryRemapFn = (elem: Element, remap: RemapPoint, scalew: RemapScale, scaleh: RemapScale, svgCanvas: SvgCanvas) => void

const registry = new Map<string, GeometryRemapFn>()
/** The source attributes that can only follow a move and a positive scale (see `registerGeometryRemap`). */
const uprightOnly = new Set<string>()

/**
 * The determinant of the affine map behind `remap`: negative for a mirror, and its square root (of the absolute value) is
 * what a size with no direction (a stroke width, a radius) scales by. `scalew` / `scaleh` are only the matrix's diagonal,
 * which a turn takes to zero: never size a width or a radius from them.
 */
export const remapDeterminant = (remap: RemapPoint): number => {
  const o = remap(0, 0)
  const x = remap(1, 0)
  const y = remap(0, 1)
  return (x.x - o.x) * (y.y - o.y) - (y.x - o.x) * (x.y - o.y)
}

/**
 * Register a remap hook for elements carrying `attrName`.
 * @function module:geometry-remap-registry.registerGeometryRemap
 * @param attrName - Attribute that marks an element as owned by this hook, e.g. `se:orig-d`.
 * @param options - `upright`: the feature computes its result in the source's own axes (a distortion, a warp), so a
 *   mirrored, turned or skewed source would give another shape, not that transform of this one.
 */
export const registerGeometryRemap = (attrName: string, remapFn: GeometryRemapFn, { upright = false } = {}): void => {
  registry.set(attrName, remapFn)
  if (upright) uprightOnly.add(attrName)
}

/**
 * Whether baking `m` into `elem`'s sources draws what `m` as a transform draws; where it does not, the map has to stay the
 * element's transform. A move and a positive scale always do. A turn or a mirror does unless a source is `upright`. A
 * skew (a turned shape scaled along the page) does for no source: rounded corners or a stroke outline drawn again on
 * skewed geometry are another shape.
 * @function module:geometry-remap-registry.sourcesFollow
 */
export const sourcesFollow = (elem: Element, m: { a: number, b: number, c: number, d: number }): boolean => {
  if (m.a > 0 && m.d > 0 && Math.abs(m.b) < 1e-9 && Math.abs(m.c) < 1e-9) return true
  const sources = [...registry.keys()].filter((attr) => elem.hasAttribute(attr))
  if (!sources.length) return true
  const skews = Math.abs(m.a * m.c + m.b * m.d) > 1e-6 * Math.hypot(m.a, m.b) * Math.hypot(m.c, m.d)
  return !skews && !sources.some((attr) => uprightOnly.has(attr))
}

/**
 * Run every registered remap hook whose attribute is present on `elem`.
 * @function module:geometry-remap-registry.runGeometryRemaps
 */
export const runGeometryRemaps = (elem: Element, remap: RemapPoint, scalew: RemapScale, scaleh: RemapScale, svgCanvas: SvgCanvas): void => {
  registry.forEach((remapFn, attrName) => {
    if (elem.hasAttribute(attrName)) {
      remapFn(elem, remap, scalew, scaleh, svgCanvas)
    }
  })
  // A stacked element (live-stack.js): the hooks mapped every source and scaled every stage's size parameters;
  // now the mirrors and `d` are regenerated from the root.
  rebuildAfterRemap(elem, svgCanvas)
}

/**
 * The attributes that have a remap hook, i.e. the cached source geometry that a transform bake rewrites.
 * Anything that records the old values of a bake for undo must include these.
 * @function module:geometry-remap-registry.remapSourceAttrs
 */
export const remapSourceAttrs = (): string[] => [...registry.keys()]
