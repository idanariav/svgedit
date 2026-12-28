/**
 * Path offset / inset and stroke-to-path operations.
 *
 * Operates on the single selected element:
 *  - `offsetPath(delta)` grows (delta > 0) or shrinks (delta < 0) the shape outline, with polygon offsetting (clipper-lib,
 *    since paper.js has no offset) of the flattened curves.
 *  - `strokeToPath()` turns the element's stroke into a filled outline that paints what the stroke painted: its caps, joins,
 *    miter limit, dashes and arrowheads, drawn in the shape's own coordinates by the same kernel as width strokes and the live
 *    Outline Stroke (`width-outline.ts`). A filled shape stays, without its stroke, in a group with the outline.
 *
 * Undo/redo records one step.
 *
 * Stroke and fill kept apart, the object's transparency on the group around them, and holes read by the fill rule before an
 * offset follow VectorCraft (https://github.com/storytold/vectorcraft), `crates/engine/src/cmd/pathops.rs`
 * (`outline_strokes`, `offset_path`), MIT OR Apache-2.0.
 *
 * @module path-offset
 * @license MIT
 */

import ClipperLib from 'clipper-lib'
import type SvgCanvas from '../svgcanvas.ts'
import { anchorBBox, anchorsToD, isLineSegment, parseAnchors, polyline, CLOSE_TOL } from './anchor-path.ts'
import { ARROW_D_ATTR, ARROW_PTS_ATTR, ARROW_TRIM_ATTR, ARROW_ALIGN_ATTR } from './arrow-align.ts'
import { parseDashes } from './dash-fit.ts'
import { getRotationAngle } from './dom-utils.ts'
import { paintHandedDown } from './inherited-paint.ts'
import { attrView } from './live-stack.ts'
import { getMatrix } from './math.ts'
import { addDefinition, findById, pathOfId, withChildren } from './model/edit.ts'
import { element, setAttr } from './model/node.ts'
import type { ModelElement } from './model/node.ts'
import { readDom } from './model-render.ts'
import { simplifyWith } from './path-fit.ts'
import { getPathDFromElement } from './path-utils.ts'
import { getMatrixScale, getOwnTransformScale, getPaperScope, getStyleAttrs, keepFramedRefs, scaleStrokeWidth, svgToPaper } from './paper-utils.ts'
import { rotationFirst } from './rotation-first.ts'
import { blendModeOf, styleWith } from './transparency.ts'
import { outlineWithHeads, takeHeads, HEAD_POSITIONS } from './width-heads.ts'
import { outlineOptionsOf, widthOutline } from './width-outline.ts'
import { warn } from '../common/logger.ts'

// Clipper works on integers — scale coordinates up, then back down.
const SCALE = 1000
// Flattening tolerance (in user units) for converting curves to line segments.
const FLATTEN_TOLERANCE = 0.25
/** How far (user units) the refitted outline may stray from Clipper's polygon. */
const FIT_TOLERANCE = 0.3

/** The shapes with an outline to stroke or offset. */
const SHAPE_TAGS = new Set(['circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect'])
/** What belongs to the object as a whole, and is stated in its own coordinates or over all of its paint. */
const OBJECT_ATTRS = ['opacity', 'filter', 'clip-path', 'mask']
const STROKE_ATTRS = ['stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'se:dash-fit', 'se:dash-fit-offset']
/** What a shape keeps of an arrowhead aligned on the end of its line (`arrow-align.ts`). */
const ARROW_ATTRS = [ARROW_ALIGN_ATTR, ARROW_D_ATTR, ARROW_PTS_ATTR, ARROW_TRIM_ATTR]

const attributes = (attrs: Record<string, string>) => Object.entries(attrs).map(([name, value]) => Object.freeze({ name, value }))
/** An object's own name and description, which stay with it. */
const namesOf = (el: ModelElement): ModelElement[] => el.children.filter((c): c is ModelElement => c.kind === 'element' && (c.name === 'title' || c.name === 'desc'))

/** What `elem` paints with: each property its own, else the one an ancestor hands down. */
const paintOf = (elem: Element): Record<string, string> => {
  const from: Element[] = []
  for (let el: Element | null = elem; el && el.id !== 'svgcontent'; el = el.parentElement) from.push(el)
  return paintHandedDown(...from)
}

/**
 * Whether `elem` is a shape whose stroke paints something: a non-'none' paint, a positive width (the SVG initial value of
 * 1 applies when nothing states one) and neither stroke-opacity nor element opacity fully zeroed. An inherited stroke counts.
 */
export const hasVisibleStroke = (elem: Element): boolean => {
  if (!SHAPE_TAGS.has(elem.tagName)) return false
  const paint = paintOf(elem)
  if (!paint.stroke || paint.stroke === 'none') return false
  if (!(parseFloat(paint['stroke-width'] ?? '1') > 0)) return false
  return [paint['stroke-opacity'], elem.getAttribute('opacity')].every(v => v === undefined || v === null || parseFloat(v) !== 0)
}

/** The centerline `elem` strokes: an aligned arrowhead's line runs on to its untrimmed end. */
const centerlineD = (elem: Element): string | null | undefined => {
  const pts = elem.getAttribute(ARROW_PTS_ATTR)
  return elem.getAttribute(ARROW_D_ATTR) ?? (pts ? `M${pts}` : getPathDFromElement(elem))
}

/** Whether filling `d` covers any area (a single straight segment covers none). */
const enclosesArea = (d: string): boolean => parseAnchors(d, CLOSE_TOL).some(({ anchors }) =>
  anchors.length > 2 || (anchors.length === 2 && !(isLineSegment(anchors[0], anchors[1]) && isLineSegment(anchors[1], anchors[0]))))

/**
 * Clipper's polygons (scaled-up integers) as a `d` of few cubics. Each loop is a
 * handle-less polyline of hundreds of points; `simplifyWith` refits the runs between
 * its corners (turns over 30°: mitred joins, butt and square caps) with cubics, so a
 * round cap or a curved side is a handful of nodes a person can edit.
 * @param solution - Clipper polygons, coordinates multiplied by `SCALE`.
 */
export const outlineToD = (solution: Array<Array<{ X: number, Y: number }>>): string => {
  const loops = solution
    .filter(poly => poly.length >= 3)
    .map(poly => polyline(poly.map(p => ({ x: p.X / SCALE, y: p.Y / SCALE })), true))
  return anchorsToD(simplifyWith(loops, { tolerance: FIT_TOLERANCE, cornerAngleDeg: 30 }))
}

// Reentrant init: the offset operations are created per SvgCanvas instance
// (closed over `svgCanvas` below) so several editors can coexist in one
// realm. Stateless helpers above stay shared.
/** The members `path-offset.ts` gives its canvas. */
export interface PathOffsetApi {
  /** Grow (delta > 0) or shrink (delta < 0) the selected shape's outline. */
  offsetPath(delta: number): void
  strokeToPath(): void
  hasVisibleStroke(elem: Element): boolean
}

export const createPathOffset = (canvas: SvgCanvas): PathOffsetApi => {
  const svgCanvas = canvas

  /**
   * Build a paper.js CompoundPath for an element, with its transform applied and
   * curves flattened to line segments.
   */
  const getElemAsFlatItem = (elem: Element, scope: paper.PaperScope): paper.Path | paper.CompoundPath | null =>
    svgToPaper(elem, scope, { asCompoundPath: true, flatten: FLATTEN_TOLERANCE })

  /** Convert a flattened paper item to Clipper polygons (scaled-up integer points). */
  const itemToPolys = (item: paper.Path | paper.CompoundPath): Array<{ poly: Array<{ X: number, Y: number }>, closed: boolean }> => {
    const children = (item.children?.length ? item.children : [item]) as paper.Path[]
    return children
      .filter(child => child.segments?.length)
      .map(child => ({
        closed: child.closed,
        poly: child.segments.map(seg => ({
          X: Math.round(seg.point.x * SCALE),
          Y: Math.round(seg.point.y * SCALE)
        }))
      }))
  }

  /**
   * Put what `make` builds from `elem`'s model where `elem` stands, as one step, and select it. `id` is the id of the
   * result.
   */
  const replace = (elem: Element, id: string, make: (source: ModelElement) => ModelElement): void => {
    const sourceId = elem.id
    svgCanvas.clearSelection()
    svgCanvas.transact('Path offset', () => {
      svgCanvas.snapshotHistory.edit('Path offset', root => {
        const path = pathOfId(root, sourceId)
        const source = findById(root, sourceId)
        if (!path || !source) return root
        const made = make(source)
        return withChildren(root, path.slice(0, -1), kids => kids.map(k => k === source ? made : k))
      })
    })
    const result = svgCanvas.getElement(id)
    if (result) svgCanvas.selectOnly([result], true)
  }

  /**
   * Grow (delta > 0) or shrink (delta < 0) the selected shape's outline.
   * @param delta - Offset distance in user units.
   */
  const offsetPath = (delta: number): void => {
    if (!delta) return
    const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    if (!elem) {
      warn('Path offset requires a selected shape', null, 'path-offset')
      return
    }

    const scope = getPaperScope()
    const item = getElemAsFlatItem(elem, scope)
    if (!item) {
      warn('Path offset is not supported for this element type', null, 'path-offset')
      return
    }

    const polys = itemToPolys(item)
    if (!polys.length) return

    // An open path has no inside to grow or shrink: it is outlined on both sides, |delta| away (VectorCraft and
    // Illustrator). One whose ends meet is the closed shape.
    const apart = (poly: Array<{ X: number, Y: number }>): boolean => {
      const [a, b] = [poly[0], poly[poly.length - 1]]
      return Math.hypot(a.X - b.X, a.Y - b.Y) > CLOSE_TOL * SCALE
    }
    const open = polys.every(p => !p.closed && apart(p.poly))

    // Clipper takes the holes of a compound path from the winding of its loops, so restate them by the fill rule first.
    const loops = polys.length > 1 && polys.every(p => p.closed)
      ? ClipperLib.Clipper.SimplifyPolygons(
        polys.map(p => p.poly),
        paintOf(elem)['fill-rule'] === 'evenodd' ? ClipperLib.PolyFillType.pftEvenOdd : ClipperLib.PolyFillType.pftNonZero
      )
      : polys.map(p => p.poly)
    const co = new ClipperLib.ClipperOffset(2, FLATTEN_TOLERANCE * SCALE)
    for (const poly of loops) co.AddPath(poly, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon)

    const solution = new ClipperLib.Paths()
    if (!open) co.Execute(solution, delta * SCALE)
    const round = outlineOptionsOf(name => name === 'stroke-linecap' || name === 'stroke-linejoin' ? 'round' : null, null)
    const band = open ? widthOutline(item.pathData, Math.abs(delta) * 2, [[0, 1, 1], [1, 1, 1]], { ...round, tol: 0.1 }) : null
    const d = band
      ? anchorsToD(simplifyWith(parseAnchors(band), { tolerance: FIT_TOLERANCE, cornerAngleDeg: 30 }))
      : solution.length ? outlineToD(solution) : ''
    if (!d) {
      warn('Offset produced an empty result (inset too large?)', null, 'path-offset')
      return
    }

    // elem's own transform is baked into `item`'s geometry above with no
    // compensating transform on the result, so stroke-width needs the same
    // correction (see getMatrixScale's doc comment in paper-utils.js).
    const styleAttrs = getStyleAttrs(elem)
    scaleStrokeWidth(styleAttrs, getOwnTransformScale(elem), elem)
    svgCanvas.transact('Path offset', () => {
      // (keepFramedRefs adds the filter copy a kept filter needs, part of the same step)
      const attrs = keepFramedRefs(elem, { id: svgCanvas.getNextId(), d, ...styleAttrs }, svgCanvas)
      replace(elem, attrs.id, source => element('path', attributes(attrs), namesOf(source)))
    })
  }

  /** `elem`'s transform, restated around the centre of the geometry `ds` (the rotation normal form). */
  const transformFor = (elem: Element, ds: string[]): string => {
    const box = anchorBBox(parseAnchors(ds.join(' ')))
    return rotationFirst(getMatrix(elem), { x: box.x + box.width / 2, y: box.y + box.height / 2 }, getRotationAngle(elem))
  }

  /** The object-wide attributes `elem` has, by attribute or style, for what takes its place. */
  const objectAttrs = (elem: Element): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const name of OBJECT_ATTRS) {
      const value = elem.getAttribute(name) || (elem as SVGElement).style.getPropertyValue(name)
      if (value) out[name] = value
    }
    const mode = blendModeOf(elem)
    if (mode !== 'normal') out.style = `mix-blend-mode: ${mode}`
    return out
  }

  /** The filter `elem`'s effects give back when they are removed, for what takes its place. */
  const fxBase = (elem: Element): Record<string, string> => {
    const base = elem.getAttribute('se:fx-base')
    return base ? { 'se:fx-base': base } : {}
  }

  /**
   * Turn `elem`, which paints no area, into its stroke's outline: the same object (id, name) as a filled path.
   */
  const outlineAlone = (elem: Element, d: string, attrs: Record<string, string>): void => {
    const own = { ...objectAttrs(elem), ...fxBase(elem) }
    if (elem.hasAttribute('transform')) own.transform = transformFor(elem, [d])
    replace(elem, elem.id, source => element('path', attributes({ id: elem.id, d, ...attrs, ...own }), namesOf(source)))
  }

  /** `source` as the fill beside its stroke's outline: without the stroke, and without what now covers both. */
  const fillOnly = (elem: Element, source: ModelElement): ModelElement => {
    // arrowheads drawn into the outline leave the fill; so does what aligned them on the line
    const drawn = HEAD_POSITIONS.filter(pos => svgCanvas.getRefElem(elem.getAttribute(`marker-${pos}`) ?? '')?.getAttribute('se_type'))
    // a marker that stays (not one of the editor's arrowheads) is sized by the stroke width
    const sized = HEAD_POSITIONS.some(pos => !drawn.includes(pos) && elem.hasAttribute(`marker-${pos}`))
    const gone = ['transform', 'se:fx-base', 'se:stroke-swatch', ...OBJECT_ATTRS, ...STROKE_ATTRS.filter(name => !(sized && name === 'stroke-width')), ...ARROW_ATTRS, ...drawn.map(pos => `marker-${pos}`)]
    const set: Record<string, string | null> = Object.fromEntries(gone.map(name => [name, null]))
    set.stroke = 'none'
    set.style = [...gone, 'stroke', 'mix-blend-mode'].reduce((style, name) => styleWith(style, name, null), elem.getAttribute('style'))
    if (elem.hasAttribute(ARROW_D_ATTR)) set.d = elem.getAttribute(ARROW_D_ATTR)
    if (elem.hasAttribute(ARROW_PTS_ATTR)) set.points = elem.getAttribute(ARROW_PTS_ATTR)
    const bare = Object.entries(set).reduce((el, [name, value]) => setAttr(el, name, value), source)
    const names = namesOf(source)
    return element(bare.name, bare.attrs, bare.children.filter(c => !names.includes(c as ModelElement)))
  }

  /**
   * Keep `elem` as the fill, without its stroke, and put it in a group with the stroke's outline. What belongs to the
   * object as a whole goes to the group, in the same coordinates, so it covers both as it covered the one.
   */
  const outlineBesideFill = (elem: Element, d: string, attrs: Record<string, string>, strokeFirst: boolean): void => {
    const id = svgCanvas.getNextId()
    const own = { ...objectAttrs(elem), ...fxBase(elem) }
    if (elem.hasAttribute('transform')) own.transform = transformFor(elem, [d, centerlineD(elem) as string])
    svgCanvas.transact('Path offset', () => {
      // a plain blur is found by its owner's name
      if (own.filter === `url(#${elem.id}_blur)`) {
        const filter = svgCanvas.getRefElem(own.filter)
        if (filter) {
          const copy = filter.cloneNode(true) as Element
          copy.id = `${id}_blur`
          own.filter = `url(#${copy.id})`
          svgCanvas.snapshotHistory.edit('Path offset', root => addDefinition(root, readDom(copy) as ModelElement))
        }
      }
      const outline = element('path', attributes({ id: svgCanvas.getNextId(), d, ...attrs }))
      replace(elem, id, source => {
        const fill = fillOnly(elem, source)
        return element('g', attributes({ id, ...own }), [...namesOf(source), ...(strokeFirst ? [outline, fill] : [fill, outline])])
      })
    })
  }

  /** Convert the selected element's stroke into a filled outline that paints the same. */
  const strokeToPath = (): void => {
    const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    if (!elem) {
      warn('Stroke to path requires a selected shape', null, 'path-offset')
      return
    }

    if (!hasVisibleStroke(elem)) {
      warn('Stroke to path requires a visible stroke', null, 'path-offset')
      return
    }
    const paint = paintOf(elem)
    const source = centerlineD(elem)
    if (!source) return
    const width = parseFloat(paint['stroke-width'] ?? '1')
    const length = (value: string | undefined): string => (value ?? '').replace(/px/g, '')
    const dashArray = parseDashes(length(paint['stroke-dasharray']))
    // drawn in the shape's own coordinates, so a transform deforms the outline as it deformed the stroke
    const scale = getMatrixScale(getMatrix(elem)) || 1
    const options = {
      ...outlineOptionsOf(name => paint[name] ?? null, dashArray ? { array: dashArray, offset: parseFloat(length(paint['stroke-dashoffset'])) || 0 } : null),
      tol: 0.1 / scale
    }
    const outline = outlineWithHeads(attrView(elem, takeHeads(elem)), source, width,
      line => widthOutline(line, width, [[0, 1, 1], [1, 1, 1]], options))
    // fewer nodes to edit: the outline's smooth runs are merged, its corners kept
    const d = outline && anchorsToD(simplifyWith(parseAnchors(outline), { tolerance: FIT_TOLERANCE / scale, cornerAngleDeg: 30 }))
    if (!d) {
      warn('Stroke to path produced an empty result', null, 'path-offset')
      return
    }

    // The outline is a filled region painted as the stroke was. It is filled non-zero.
    const attrs: Record<string, string> = { fill: paint.stroke, stroke: 'none' }
    const swatch = elem.getAttribute('se:stroke-swatch')
    if (swatch) attrs['se:fill-swatch'] = swatch
    const opacity = paint['stroke-opacity'] ?? (paint['fill-opacity'] !== undefined ? '1' : undefined)
    if (opacity !== undefined) attrs['fill-opacity'] = opacity
    if (paint['fill-rule'] === 'evenodd') attrs['fill-rule'] = 'nonzero'

    const hasFill = elem.tagName !== 'line' && paint.fill !== 'none' && parseFloat(paint['fill-opacity'] ?? '1') !== 0 && enclosesArea(source)
    if (hasFill) outlineBesideFill(elem, d, attrs, (paint['paint-order'] ?? '').startsWith('stroke'))
    else outlineAlone(elem, d, attrs)
  }

  return {
    offsetPath,
    strokeToPath,
    hasVisibleStroke
  }
}
