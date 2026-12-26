/**
 * Drawn elements as the shapes of a planar map (`planar-map.ts`), shared by the Pathfinder operations (`boolean-ops.ts`)
 * and the Shape Builder (`shape-builder.ts`): a path-convertible element, or a `<g>`/`<a>` whose (recursive) leaves
 * together make one shape, each leaf positioned in the group's frame with the group's own transform applied last, and
 * filled by its own `fill-rule`. Hidden members take no part; a group holding something that is not a shape (text, an
 * image) is no shape at all, since replacing it would lose that. Also the style rules both tools share: the look a result
 * takes from a shape, and the stroke correction for the transforms baked into the geometry.
 *
 * @module shape-input
 * @license MIT
 */

import { BASE_STYLE_ATTRS, getMatrixScale, getOwnTransformScale, getStyleAttrs, scaleStrokeWidth, svgToPaper } from './paper-utils.ts'
import { blendModeOf } from './transparency.ts'
import { UNPAINTED } from './inherited-paint.ts'
import { getTransformList, transformListToTransform, matrixMultiply, isIdentity } from './math.ts'
import SvgPath from 'svgpath'
import type { FillRule, MapShape } from './planar-map.ts'

// The elements that are outlines; anything else a group paints (text, an image, a <use>) cannot be combined.
const SHAPE_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])

// Container tags whose children are merged into one shape instead of being a leaf shape (groups and, per svgedit
// convention, hyperlink wrappers).
const CONTAINER_TAGS = new Set(['g', 'a'])

/** What `elem` itself says a presentation property is (its attribute, else its inline style), or null when it leaves it to its parent. */
const own = (elem: Element, name: string): string | null => {
  const value = (elem.getAttribute(name) ?? (elem as SVGElement).style?.getPropertyValue?.(name))?.trim()
  return value && value !== 'inherit' ? value : null
}

/** A presentation property of `elem`: its own, else that of the nearest ancestor that sets it. */
const inherited = (elem: Element, name: string): string | null => {
  for (let el: Element | null = elem; el && el.tagName !== 'svg'; el = el.parentElement) {
    const value = own(el, name)
    if (value !== null) return value
  }
  return null
}

/** Everything a container shows, recursively: hidden members (and titles, defs, …) are left out. */
const shownLeaves = (container: Element): Element[] => {
  const leaves: Element[] = []
  for (const child of container.children) {
    if (UNPAINTED.has(child.tagName) || own(child, 'display') === 'none') continue
    if (CONTAINER_TAGS.has(child.tagName)) {
      leaves.push(...shownLeaves(child))
    } else if (!['hidden', 'collapse'].includes(inherited(child, 'visibility') ?? '')) {
      leaves.push(child)
    }
  }
  return leaves
}

/**
 * Recursively collect the leaf shapes a `<g>`/`<a>` container shows.
 * Returns `[elem]` unchanged if it isn't a container.
 */
export const collectLeaves = (elem: Element): Element[] =>
  CONTAINER_TAGS.has(elem.tagName) ? shownLeaves(elem).filter((leaf) => SHAPE_TAGS.has(leaf.tagName)) : [elem]

/**
 * Compose the transform of every `<g>`/`<a>` ancestor of `elem`, stopping (exclusive) at `stopElem`. Mirrors
 * `getMatrixToContent` in math.js, but stops at a node reference rather than an id — the group being merged here
 * (`stopElem`) isn't necessarily the content root.
 */
export const getAncestorMatrix = (elem: Element | null, stopElem: Element | null): SVGMatrix => {
  let m = matrixMultiply()
  let el: Element | null = elem
  while (el && el !== stopElem && el.tagName !== 'svg') {
    if ((el.tagName === 'g' || el.tagName === 'a') && (el as SVGGraphicsElement).transform?.baseVal?.numberOfItems) {
      m = matrixMultiply(transformListToTransform(getTransformList(el)).matrix, m)
    }
    el = el.parentNode as Element | null
  }
  return m
}

/** The frame `elem` sits in: the matrix from its parent's space to the content root's (identity when every group above it is plain). */
export const parentFrameOf = (elem: Element): SVGMatrix => getAncestorMatrix(elem.parentNode as Element | null, null)

/**
 * Put a shape (made by `elementToShape`, in the frame of `elem`'s parent) into the content root's frame, so shapes whose
 * parents differ (two layers, a layer and a transformed group) meet in one space. A no-op when the parents are plain.
 */
export const intoContentFrame = (shape: MapShape, elem: Element, scope: paper.PaperScope): void => {
  const m = parentFrameOf(elem)
  if (isIdentity(m)) return
  for (const { item } of shape.parts) item.transform(new scope.Matrix(m.a, m.b, m.c, m.d, m.e, m.f))
}

/**
 * Path data in the content root's frame, as it is written into `elem`'s parent: through the inverse of that parent's frame.
 * Unchanged when the frame is plain (or cannot be inverted, a parent scaled to nothing).
 */
export const intoParentFrame = (d: string, elem: Element): string => {
  const m = parentFrameOf(elem)
  if (isIdentity(m)) return d
  const det = m.a * m.d - m.b * m.c
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return d
  const inv = [m.d / det, -m.b / det, -m.c / det, m.a / det, (m.c * m.f - m.d * m.e) / det, (m.b * m.e - m.a * m.f) / det]
  return new SvgPath(d).matrix(inv).toString()
}

/** How much a stroke of `elem`'s parent's frame grows in the content root's frame: `elem`'s parent's frame scale. */
export const parentFrameScale = (elem: Element): number => {
  const scale = getMatrixScale(parentFrameOf(elem))
  return Number.isFinite(scale) && scale > 0 ? scale : 1
}

/** The element whose style a result takes: for a group, its bottom-most (first) leaf shape — what's visually underneath. */
export const getStyleSourceElem = (elem: Element): Element => {
  if (!CONTAINER_TAGS.has(elem.tagName)) return elem
  const leaves = collectLeaves(elem)
  return leaves[0] || elem
}

/**
 * Scale factor to correct `styleElem`'s stroke-width by, matching every transform `svgToPaper` bakes into the result
 * geometry with no compensating transform on the output (see `getMatrixScale`'s doc comment): `styleElem`'s own
 * transform, plus — when `elem` is a group, so `styleElem` is one of its leaves — every transform between the two: the
 * intermediate ancestors and `elem`'s own transform.
 * @param styleElem - Element `getStyleAttrs` read stroke-width from.
 * @param elem - The (possibly a group) element given to `elementToShape`.
 */
export const getBakedStyleScale = (styleElem: Element, elem: Element): number => {
  let scale = getOwnTransformScale(styleElem)
  if (CONTAINER_TAGS.has(elem.tagName)) {
    scale *= getMatrixScale(getAncestorMatrix(styleElem, elem))
    scale *= getOwnTransformScale(elem)
  }
  return scale
}

/**
 * The look of `elem` as attributes for a `<path>` that replaces it, in the content root's frame. A group's look is that of
 * its bottom-most shape as the groups up to and including `elem` paint it: what the shape inherits from them, their
 * opacities multiplied into its own, and a blend mode of theirs.
 */
export const lookOfShape = (elem: Element): Record<string, string> => {
  const source = getStyleSourceElem(elem)
  const attrs = getStyleAttrs(source)
  for (const name of BASE_STYLE_ATTRS) if (attrs[name] === 'inherit') delete attrs[name]
  for (let group = source.parentElement; group && group !== elem.parentElement; group = group.parentElement) {
    for (const name of BASE_STYLE_ATTRS) {
      const value = own(group, name)
      if (value === null) continue
      if (name === 'opacity') attrs.opacity = String(Number((parseFloat(attrs.opacity ?? '1') * parseFloat(value)).toFixed(6)))
      else attrs[name] ??= value
    }
    const mode = blendModeOf(group)
    if (mode !== 'normal') attrs.style = `mix-blend-mode: ${mode}`
  }
  // the transforms baked into the geometry (its own, and its parents') carry over to the stroke
  scaleStrokeWidth(attrs, getBakedStyleScale(source, elem) * parentFrameScale(elem), source)
  return attrs
}

/** `evenodd` when the element (or what it inherits from) says so; `nonzero` otherwise. */
export const fillRuleOf = (elem: Element): FillRule => (inherited(elem, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero')

/** Does the element paint an area: not `fill="none"`, and not a `<line>` (which has none). */
export const paintsArea = (elem: Element): boolean => elem.tagName !== 'line' && inherited(elem, 'fill') !== 'none'

/** Which open subpaths count as closed (filled): all of them, those of an element that paints an area, or none. */
export type CloseOpen = 'all' | 'filled' | 'none'

/**
 * The map shape of `elem`, in the frame of its parent (its own transform applied), or null when nothing in it converts
 * to a path (text, images, an empty group), or when a group shows something that does not. The paper items are detached:
 * nothing to clean up.
 */
export const elementToShape = (elem: Element, scope: paper.PaperScope, closeOpen: CloseOpen): MapShape | null => {
  const container = CONTAINER_TAGS.has(elem.tagName)
  const items: Array<paper.Path | paper.CompoundPath> = []
  const parts: MapShape['parts'] = []
  const leaves = container ? shownLeaves(elem) : [elem]
  if (container && leaves.some((leaf) => !SHAPE_TAGS.has(leaf.tagName) || leaf.hasAttribute('data-frame'))) return null
  for (const leaf of leaves) {
    const item = svgToPaper(leaf, scope, { asCompoundPath: true, detached: true })
    if (!item) continue
    items.push(item)
    if (container) {
      const m = getAncestorMatrix(leaf, elem)
      if (!isIdentity(m)) item.transform(new scope.Matrix(m.a, m.b, m.c, m.d, m.e, m.f))
    }
    if (closeOpen === 'all' || (closeOpen === 'filled' && paintsArea(leaf))) {
      for (const child of ('children' in item && item.children ? item.children : [item]) as paper.Path[]) {
        if (!child.closed) child.closePath()
      }
    }
    parts.push({ item, rule: fillRuleOf(leaf) })
  }
  if (!parts.length) return null
  if (container) {
    const tlist = getTransformList(elem)
    if (tlist && tlist.numberOfItems > 0) {
      const m = transformListToTransform(tlist).matrix
      for (const item of items) item.transform(new scope.Matrix(m.a, m.b, m.c, m.d, m.e, m.f))
    }
  }
  return { parts }
}
