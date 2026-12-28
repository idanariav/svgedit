/**
 * Shared paper.js helpers for the boolean/geometry tools (boolean-ops,
 * cutter, path-offset, shape-builder, taper-stroke, path-simplify).
 *
 * @module paper-utils
 * @license MIT
 */

import paperCore from 'paper/dist/paper-core.js'
import type SvgCanvas from '../svgcanvas.ts'
import SvgPath from 'svgpath'
import { getPathDFromElement } from './path-utils.ts'
import { dropInnerIds } from './copy-elem.ts'
import { getRotationAngle } from './dom-utils.ts'
import { rotationFirst } from './rotation-first.ts'
import { parseAnchors, anchorBBox } from './anchor-path.ts'
import { getMatrix, getTransformList, transformListToTransform } from './math.ts'
import { strokeForBake } from './model-commands.ts'
import { blendModeOf } from './transparency.ts'

// Element types that cannot be converted to a path for paper.js operations.
const NON_PATH_TAGS = new Set(['text', 'tspan', 'image', 'use', 'symbol', 'g', 'defs'])

// Lazy-initialised paper.js scope, shared by every consumer. It's a
// stateless reusable compute scope — each operation clears the items it
// creates — so sharing it across editor instances (and across modules) is
// safe; no per-instance state lives here.
let paperScope: paper.PaperScope | null = null
export const getPaperScope = (): paper.PaperScope => {
  if (!paperScope) {
    paperScope = new (paperCore as typeof paper).PaperScope()
    paperScope.setup(document.createElement('canvas'))
  }
  return paperScope
}

// Style attributes inherited when a paper.js result is turned back into an
// SVG element.
export const BASE_STYLE_ATTRS = [
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'opacity', 'paint-order'
]

/**
 * Collect inheritable style attributes from an element, and its blend mode (as the `style` it is written in, see
 * core/transparency.ts), so a result looks as its source did.
 * @param extraAttrs - Additional attribute names to collect.
 */
export const getStyleAttrs = (elem: Element, extraAttrs: string[] = []): Record<string, string> => {
  const styleAttrs: Record<string, string> = {}
  for (const attr of [...BASE_STYLE_ATTRS, ...extraAttrs]) {
    const val = elem.getAttribute(attr)
    if (val !== null) styleAttrs[attr] = val
  }
  const mode = blendModeOf(elem)
  if (mode !== 'normal') styleAttrs.style = `mix-blend-mode: ${mode}`
  return styleAttrs
}

/**
 * Uniform-equivalent scale factor of an SVGMatrix, via its determinant
 * (`sqrt(|det|)`) — for a non-uniform scale this is a geometric-mean
 * approximation, matching the convention already used for radii elsewhere
 * (see `corner-radius.js`/`taper-stroke.js`).
 *
 * Every consumer of `svgToPaper` (boolean ops, cutter, path-offset,
 * shape-builder) bakes a source element's own `transform` into the rebuilt
 * paper.js geometry, but a style value like stroke-width isn't a coordinate
 * — it isn't affected by that bake, and each of those tools places its
 * result with no compensating transform for the source's own scale. Left
 * uncorrected, a source with e.g. `transform="scale(0.3)"` (a shrunk
 * arrowhead-tip, say) comes back full-size with its original, now hugely
 * disproportionate stroke-width. This helper (plus `getOwnTransformScale`/
 * `scaleStrokeWidth` below) is how each tool corrects for it.
 */
export const getMatrixScale = (m: SVGMatrix): number => Math.sqrt(Math.abs((m.a * m.d) - (m.b * m.c)))

/** `getMatrixScale` of `elem`'s own transform (excludes ancestors). */
export const getOwnTransformScale = (elem: Element): number => getMatrixScale(getMatrix(elem))

/**
 * Scale `styleAttrs['stroke-width']` (and the dash lengths) in place by `scale`. With `source` (the element the style was read from) the width it
 * paints with is scaled, its own attribute, an inherited one or the initial 1, and only when it paints a stroke; without, only a
 * stroke-width present in `styleAttrs`. No-op when the scale is ~1 (the common case).
 */
export const scaleStrokeWidth = (styleAttrs: Record<string, string>, scale: number, source?: Element): void => {
  if (scale > 0 && Math.abs(scale - 1) > 1e-9) {
    for (const name of ['stroke-dasharray', 'stroke-dashoffset']) {
      const value = styleAttrs[name]
      if (value) styleAttrs[name] = value.replace(/-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/gi, (n) => String(Number((Number(n) * scale).toFixed(6))))
    }
  }
  if (source) {
    Object.assign(styleAttrs, strokeForBake(source, { a: scale, d: scale, e: 0, f: 0 }))
    return
  }
  if (!styleAttrs['stroke-width'] || !(scale > 0) || scale === 1) return
  styleAttrs['stroke-width'] = String(parseFloat(styleAttrs['stroke-width']) * scale)
}

/** References to what is drawn in a shape's own coordinates (its parent's frame with its own transform applied). */
const FRAMED_REFS = ['clip-path', 'mask', 'filter']
const BAKED_STROKE_ATTRS = ['stroke-width', 'stroke-dasharray', 'stroke-dashoffset']

/**
 * The attributes of a `<path>` that takes `source`'s place as its sibling, with `source`'s clip, mask and filter kept.
 * Those references are stated in `source`'s own coordinates, so a result that had the transform baked into its geometry
 * is restated in them: `source`'s transform again, its stroke as it was. A filter is copied per result (a blur is found
 * by its `{id}_blur` name). Without such a reference `attrs` is returned as it is.
 *
 * As VectorCraft (https://github.com/storytold/vectorcraft), `crates/engine/src/cmd/draw2/common.rs`
 * (`replace_with_pieces`), where the pieces of a cut stay under the clip group of their source, MIT OR Apache-2.0.
 *
 * @param attrs - the new path's attributes: `d`, `id`, and `transform` if its geometry is stated with one
 * @param matrix - that transform, as a matrix
 */
export const keepFramedRefs = (
  source: Element, attrs: Record<string, string>, canvas: Pick<SvgCanvas, 'getNextId' | 'getRefElem' | 'findDefs'>,
  matrix?: SVGMatrix | null
): Record<string, string> => {
  const refs = FRAMED_REFS.flatMap((name): Array<[string, string]> => {
    const value = source.getAttribute(name) || (source as SVGElement).style?.getPropertyValue(name)
    return value && value !== 'none' ? [[name, value]] : []
  })
  if (!refs.length) return attrs

  const out: Record<string, string> = { ...attrs, ...Object.fromEntries(refs) }
  const own = getMatrix(source)
  // a shape scaled to nothing shows nothing: there is no frame to go back to
  if (!(getMatrixScale(own) > 0)) return out

  const n = matrix ? own.inverse().multiply(matrix) : own.inverse()
  const d = new SvgPath(attrs.d).abs().matrix([n.a, n.b, n.c, n.d, n.e, n.f]).round(6).toString()
  out.d = d
  delete out.transform
  if (source.hasAttribute('transform')) {
    const box = anchorBBox(parseAnchors(d))
    out.transform = rotationFirst(own, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, getRotationAngle(source))
  }
  if (out.stroke !== 'none') {
    for (const name of BAKED_STROKE_ATTRS) {
      const value = source.getAttribute(name)
      if (value === null) delete out[name]
      else out[name] = value
    }
  }

  const filter = out.filter ? canvas.getRefElem(out.filter) : null
  if (filter) out.filter = `url(#${copyFilterFor(filter, source.id, attrs.id, canvas).id})`
  return out
}

/**
 * A copy of `filter`, in the drawing's `<defs>`, for one of the elements that take `sourceId`'s place. A filter is one
 * element's: an effect's region is sized to it (what a shared one leaves out is not drawn) and a blur is found by its
 * `{id}_blur` name. `name` is the copy's id, for a caller that keeps one under a known name.
 */
export const copyFilterFor = (
  filter: Element, sourceId: string, newId: string, canvas: Pick<SvgCanvas, 'getNextId' | 'findDefs'>, name?: string
): Element => {
  const copy = filter.cloneNode(true) as Element
  dropInnerIds(copy)
  copy.id = name ?? (filter.id === `${sourceId}_blur` ? `${newId}_blur` : canvas.getNextId())
  canvas.findDefs().append(copy)
  return copy
}

// Scratch element reused to run path data through pathActions.convertPath
// (never inserted into the document).
let normalizeScratch: SVGPathElement | null = null

/**
 * paper.js's `pathData` getter emits relative/shorthand SVG commands, but
 * svgedit's node-edit machinery (the absolute-only `segData` map in
 * path.js) can only represent absolute M/L/C/Z segments — opening a path
 * built straight from `pathData` for node editing throws. Normalize to
 * absolute commands, via the same `pathSegList`-based conversion the
 * editor's own path tooling already relies on (`pathActions.convertPath`),
 * before it reaches the DOM.
 */
export const toAbsolutePathData = (d: string, svgCanvas: Pick<SvgCanvas, 'pathActions'>): string => {
  if (!normalizeScratch) normalizeScratch = document.createElementNS('http://www.w3.org/2000/svg', 'path') as SVGPathElement
  normalizeScratch.setAttribute('d', d)
  return svgCanvas.pathActions.convertPath(normalizeScratch, false)
}

/**
 * Convert an SVG element to a paper.js item (Path or CompoundPath) with its
 * own transform applied. Returns null if the element cannot be converted.
 * @param opts.asCompoundPath - Use `CompoundPath` instead of `Path`
 *  (needed for shapes with holes / multiple subpaths, e.g. offset/region ops).
 * @param opts.detached - Keep the item out of the scope's project (nothing to `remove()` when done).
 * @param opts.flatten - When set, flatten curves to line segments
 *  at this tolerance (user units) after building the item.
 */
export const svgToPaper = (
  elem: Element, scope: paper.PaperScope, opts: { asCompoundPath?: boolean, flatten?: number, detached?: boolean } = {}
): paper.Path | paper.CompoundPath | null => {
  if (NON_PATH_TAGS.has(elem.tagName)) return null

  const d = getPathDFromElement(elem)
  if (!d) return null

  // detached: not inserted in the scope's project, so there is nothing to remove afterwards
  const item = opts.asCompoundPath
    ? (opts.detached ? new scope.CompoundPath({ pathData: d, insert: false }) : new scope.CompoundPath(d))
    : (opts.detached ? new scope.Path({ pathData: d, insert: false }) : new scope.Path(d))

  const tlist = getTransformList(elem)
  if (tlist && tlist.numberOfItems > 0) {
    const matrix = transformListToTransform(tlist).matrix
    item.transform(new scope.Matrix(
      matrix.a, matrix.b,
      matrix.c, matrix.d,
      matrix.e, matrix.f
    ))
  }

  if (opts.flatten) item.flatten(opts.flatten)

  return item
}
