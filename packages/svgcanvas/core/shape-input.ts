/**
 * Drawn elements as the shapes of a planar map (`planar-map.ts`), shared by the Pathfinder operations (`boolean-ops.ts`)
 * and the Shape Builder (`shape-builder.ts`): a path-convertible element, or a `<g>`/`<a>` whose (recursive) leaves
 * together make one shape, each leaf positioned in the group's frame with the group's own transform applied last, and
 * filled by its own `fill-rule`. Also the style rules both tools share: where a result takes its look from, and the
 * stroke-width correction for the transforms baked into the geometry.
 *
 * @module shape-input
 * @license MIT
 */

import { getMatrixScale, getOwnTransformScale, svgToPaper } from './paper-utils.ts'
import { getTransformList, transformListToTransform, matrixMultiply, isIdentity } from './math.ts'
import SvgPath from 'svgpath'
import { warn } from '../common/logger.ts'
import type { FillRule, MapShape } from './planar-map.ts'

// Element types that cannot be converted to a path (mirrors the check in svgToPaper) — used when walking into a group
// to find its leaf shapes.
const NON_PATH_TAGS = new Set(['text', 'tspan', 'image', 'use', 'symbol', 'defs'])

// Container tags whose children are merged into one shape instead of being a leaf shape (groups and, per svgedit
// convention, hyperlink wrappers).
const CONTAINER_TAGS = new Set(['g', 'a'])

/**
 * Recursively collect the leaf (path-convertible) shapes inside a `<g>`/`<a>` container.
 * Returns `[elem]` unchanged if it isn't a container.
 */
export const collectLeaves = (elem: Element): Element[] => {
  if (!CONTAINER_TAGS.has(elem.tagName)) return [elem]
  const leaves: Element[] = []
  for (const child of elem.children) {
    if (child.tagName === 'title') continue
    if (CONTAINER_TAGS.has(child.tagName)) {
      leaves.push(...collectLeaves(child))
    } else if (NON_PATH_TAGS.has(child.tagName)) {
      warn(`Cannot convert <${child.tagName}> to path — skipped`, null, 'shape-input')
    } else {
      leaves.push(child)
    }
  }
  return leaves
}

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

/** A presentation property of `elem`: its attribute, else its inline style, else the nearest ancestor that sets it. */
const inherited = (elem: Element, name: string): string | null => {
  for (let el: Element | null = elem; el && el.tagName !== 'svg'; el = el.parentElement) {
    const attr = el.getAttribute(name)
    if (attr !== null) return attr.trim()
    const inline = (el as SVGElement).style?.getPropertyValue?.(name)
    if (inline) return inline.trim()
  }
  return null
}

/** `evenodd` when the element (or what it inherits from) says so; `nonzero` otherwise. */
export const fillRuleOf = (elem: Element): FillRule => (inherited(elem, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero')

/** Does the element paint an area: not `fill="none"`, and not a `<line>` (which has none). */
export const paintsArea = (elem: Element): boolean => elem.tagName !== 'line' && inherited(elem, 'fill') !== 'none'

/** Which open subpaths count as closed (filled): all of them, those of an element that paints an area, or none. */
export type CloseOpen = 'all' | 'filled' | 'none'

/**
 * The map shape of `elem`, in the frame of its parent (its own transform applied), or null when nothing in it converts
 * to a path (text, images, an empty group). The paper items are detached: nothing to clean up.
 */
export const elementToShape = (elem: Element, scope: paper.PaperScope, closeOpen: CloseOpen): MapShape | null => {
  const container = CONTAINER_TAGS.has(elem.tagName)
  const items: Array<paper.Path | paper.CompoundPath> = []
  const parts: MapShape['parts'] = []
  for (const leaf of collectLeaves(elem)) {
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
