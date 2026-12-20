/**
 * Shape builder — the document side of the interactive paint-to-merge tool (the mode and overlay are
 * ext-shape-builder; this module owns the arrangement and the document changes).
 *
 * A session builds the planar map of the selected shapes (`planar-map.ts`): its faces are the regions the extension
 * outlines. Closed shapes bound regions with their areas; open paths are cutting edges (a line across a shape splits
 * it; lines can enclose a region nothing fills); with gap detection the dangling end of an open path is bridged to the
 * nearest edge. The extension collects the faces the user clicks or drags across and calls `apply`:
 *
 *  - merge: each touching group of picked faces becomes one new `<path>` (looking like the topmost shape under it),
 *    carved out of every shape it overlapped.
 *  - delete (Alt): the picked faces are carved out of the shapes, no new shape.
 *
 * A shape whose geometry changes is replaced by a `<path>` (in place, with its look); untouched shapes and the cutting
 * lines are left alone. A gesture is one undo step. The map of an unchanged selection is reused (`signature`).
 *
 * @module shape-builder
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { getPaperScope, getStyleAttrs as getBaseStyleAttrs, scaleStrokeWidth, toAbsolutePathData } from './paper-utils.ts'
import { buildPlanarMap } from './planar-map.ts'
import type { PlanarMap } from './planar-map.ts'
import { MIN_PIECE_AREA } from './pathfinder.ts'
import { elementToShape, getBakedStyleScale, getStyleSourceElem, intoContentFrame, intoParentFrame, parentFrameOf, parentFrameScale } from './shape-input.ts'
import type { MapShape } from './planar-map.ts'
import type { PathfinderFailure } from './boolean-ops.ts'

/** What the session takes as regions (the tool's options). */
export interface BuilderOptions {
  /** a filled open path bounds a region as if an invisible edge closed it (off: it cuts the regions it crosses, as a line does) */
  openFilledAsClosed: boolean
  /** close the dangling end of an open path onto an edge within this distance (0: off) */
  gap: number
}

export const DEFAULT_BUILDER_OPTIONS: BuilderOptions = { openFilledAsClosed: true, gap: 0 }

/** One region of the arrangement for the overlay: `index` is what `hitTest` and `apply` use. */
export interface BuilderRegion { index: number, d: string }

export type BuilderBegin = { regions: BuilderRegion[] } | { failure: PathfinderFailure }

/** Interactive region-merge session over the given (or selected) elements (`svgCanvas.shapeBuilder`). */
export interface ShapeBuilder {
  begin(elems?: Element[], options?: BuilderOptions): BuilderBegin
  /** Index of the region under (x, y), or -1. */
  hitTest(x: number, y: number): number
  /** The regions a straight line from one point to the other crosses, in the order it meets them. */
  hitAlong(x0: number, y0: number, x1: number, y1: number): number[]
  apply(indices: number[], mode?: 'merge' | 'delete'): Element[] | null
  end(): void
}

interface Entry { elem: Element }
interface Session { entries: Entry[], map: PlanarMap }

/** What the map was built from: the shapes' markup and the options. */
const signature = (elems: Element[], options: BuilderOptions): string => {
  const ser = new XMLSerializer()
  return JSON.stringify([options, elems.map((el) => [ser.serializeToString(el), parentFrameOf(el).toString()])])
}

/** Samples along a hit-test line: one per unit, so no region wider than that slips between two. */
const LINE_STEP = 1
const MAX_LINE_SAMPLES = 5000

export const createShapeBuilder = (canvas: SvgCanvas): ShapeBuilder => {
  let session: Session | null = null
  let cache: { sig: string, source: Element[], entries: Entry[], map: PlanarMap } | null = null

  const getStyleAttrs = (elem: Element): Record<string, string> => {
    const source = getStyleSourceElem(elem)
    const attrs = getBaseStyleAttrs(source, ['stroke-linejoin', 'stroke-linecap'])
    // the transforms baked into the geometry carry over to stroke-width (see getMatrixScale in paper-utils)
    scaleStrokeWidth(attrs, getBakedStyleScale(source, elem) * parentFrameScale(elem), source)
    return attrs
  }

  const begin = (elems?: Element[], options: BuilderOptions = DEFAULT_BUILDER_OPTIONS): BuilderBegin => {
    session = null
    const source = (elems || canvas.getSelectedElements()).filter((el): el is Element => Boolean(el))
      .filter((el) => !el.hasAttribute('data-frame'))
    if (source.length < 2) return { failure: 'select' }

    const sig = signature(source, options)
    // the same markup is not the same nodes: undo can put back elements that read alike
    if (cache?.sig === sig && cache.source.length === source.length && cache.source.every((el, i) => el === source[i])) {
      session = { entries: cache.entries, map: cache.map }
    } else {
      const scope = getPaperScope()
      const shapes: MapShape[] = []
      const entries: Entry[] = []
      for (const elem of source) {
        const shape = elementToShape(elem, scope, options.openFilledAsClosed ? 'filled' : 'none')
        if (!shape) continue
        intoContentFrame(shape, elem, scope)
        shapes.push(shape)
        entries.push({ elem })
      }
      if (entries.length < 2) return { failure: 'unsupported' }
      const built = buildPlanarMap(shapes, scope, { gap: options.gap })
      if ('error' in built) return { failure: built.error }
      cache = { sig, source, entries, map: built.map }
      session = { entries, map: built.map }
    }
    const regions = session.map.faces.filter((f) => f.area >= MIN_PIECE_AREA).map((f) => ({ index: f.id, d: f.d }))
    return regions.length ? { regions } : { failure: 'empty' }
  }

  const hitTest = (x: number, y: number): number => session?.map.faceAt(x, y) ?? -1

  const hitAlong = (x0: number, y0: number, x1: number, y1: number): number[] => {
    if (!session) return []
    const len = Math.hypot(x1 - x0, y1 - y0)
    const steps = Math.min(MAX_LINE_SAMPLES, Math.max(1, Math.ceil(len / LINE_STEP)))
    const seen = new Set<number>()
    const hits: number[] = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const id = session.map.faceAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
      if (id >= 0 && !seen.has(id)) { seen.add(id); hits.push(id) }
    }
    return hits
  }

  /**
   * Apply a gesture: merge (or delete) the picked regions, as one undo step.
   * @returns The elements now making up the arrangement (input for the next `begin`), or null when nothing changed.
   */
  const apply = (indices: number[], mode: 'merge' | 'delete' = 'merge'): Element[] | null => {
    if (!session) return null
    const { map, entries } = session
    const picked = new Set(indices.filter((i) => map.faces[i]))
    if (!picked.size) return null
    const pickedFaces = [...picked].map((i) => map.faces[i])

    // `dest` is the element the path will sit beside: the geometry (in the content root's frame) and stroke go into its parent's
    const makePath = (d: string, attrs: Record<string, string> | null, dest: Element): Element => {
      const own = attrs ? { ...attrs } : null
      if (own) scaleStrokeWidth(own, 1 / parentFrameScale(dest))
      const abs = toAbsolutePathData(intoParentFrame(d, dest), canvas)
      return canvas.addSVGElementsFromJson(own
        ? { element: 'path', attr: { id: canvas.getNextId(), d: abs, ...own } }
        : { element: 'path', curStyles: true, attr: { id: canvas.getNextId(), d: abs } })
    }

    let result: Element[] = []
    canvas.transact(mode === 'merge' ? 'Merge regions' : 'Delete regions', () => {
      const touched = entries.map((_, s) => pickedFaces.some((f) => f.sources.includes(s)))
      // the merged shapes go above the topmost shape they came from
      let anchor: Element | null = null
      entries.forEach((e, s) => {
        if (touched[s] && (!anchor || (anchor.compareDocumentPosition(e.elem) & Node.DOCUMENT_POSITION_FOLLOWING))) anchor = e.elem
      })

      const merged: Element[] = []
      if (mode === 'merge') {
        let cursor: Element | null = anchor ?? entries[entries.length - 1].elem
        for (const group of map.components([...picked])) {
          const faces = group.map((id) => map.faces[id])
          const top = Math.max(-1, ...faces.map((f) => f.sources[f.sources.length - 1] ?? -1))
          const path = makePath(map.outline(group), top >= 0 ? getStyleAttrs(entries[top].elem) : null, cursor!)
          cursor!.after(path)
          cursor = path
          merged.push(path)
        }
      }

      const kept: Element[] = []
      entries.forEach((e, s) => {
        if (!touched[s]) { kept.push(e.elem); return }
        const rest = map.faces.filter((f) => f.sources.includes(s) && !picked.has(f.id)).map((f) => f.id)
        const d = rest.length ? map.outline(rest) : ''
        if (d) {
          const replacement = makePath(d, getStyleAttrs(e.elem), e.elem)
          e.elem.before(replacement)
          kept.push(replacement)
        }
        e.elem.remove()
      })
      result = [...kept, ...merged]
      canvas.clearSelection()
    })
    return result
  }

  const end = (): void => { session = null }

  return { begin, hitTest, hitAlong, apply, end }
}
