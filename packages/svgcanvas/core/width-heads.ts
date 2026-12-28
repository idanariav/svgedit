/**
 * Arrowheads on a width stroke. A tapered or profiled stroke is a filled outline, so an SVG `marker-*` on it would sit
 * on the outline's vertices. Its heads are therefore drawn as shapes of their own, merged into the outline: the element
 * names the same `<marker>` elements in `se:head-start` / `-mid` / `-end` (and keeps the head alignment in
 * `se:head-align`), and the outline is made from the centerline and those markers, placed where SVG would place them on
 * the stroked line. Taking the width away puts the `marker-*` back.
 *
 * Heads drawn apart from the line follow VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/doc/src/arrow.rs` (`stroke_pieces`), MIT OR Apache-2.0.
 *
 * @module width-heads
 * @license MIT
 */

import { parseAnchors, anchorsToD, segCubic, segmentCount, CLOSE_TOL } from './anchor-path.ts'
import type { SubPath, Pt } from './anchor-path.ts'
import { headPlacement, trimSubpath, ARROW_ALIGN_ATTR, ARROW_D_ATTR, ARROW_TRIM_ATTR, HEAD_ALIGN_ATTR } from './arrow-align.ts'
import { getPaperScope } from './paper-utils.ts'
import { getPathDFromElement } from './path-utils.ts'
import { widthOutline } from './width-outline.ts'

export const HEAD_POSITIONS = ['start', 'mid', 'end'] as const
export type HeadPosition = typeof HEAD_POSITIONS[number]

export const headAttr = (pos: HeadPosition): string => `se:head-${pos}`

/** An element, or a view of it as it would be after a change (`attrView`), which keeps the element it is of. */
interface Readable { getAttribute: (name: string) => string | null, element?: Element }

/** The `<marker>` `id` in the drawing `el` is in (not another editor's in the same page). */
const markerById = (el: Element, id: string): Element | null => {
  let root = el
  for (let n = el.parentElement; n && n.namespaceURI === el.namespaceURI; n = n.parentElement) root = n
  return root.querySelector(`[id="${id}"]`)
}

/** The attribute changes that move an element's markers off the stroke (`toHeads`) or back onto it. */
export const headMoves = (el: Readable, toHeads: boolean): Record<string, string | null> => {
  const out: Record<string, string | null> = {}
  for (const pos of HEAD_POSITIONS) {
    const [from, to] = toHeads ? [`marker-${pos}`, headAttr(pos)] : [headAttr(pos), `marker-${pos}`]
    const value = el.getAttribute(from)
    if (value === null) continue
    out[from] = null
    out[to] = value
  }
  return out
}

/** The attributes that hand a stroke's markers to its outline: `se:head-*` for `marker-*`, and the head alignment. */
export const takeHeads = (elem: Readable): Record<string, string | null> => {
  const align = elem.getAttribute(ARROW_ALIGN_ATTR)
  return {
    ...headMoves(elem, true),
    ...(align ? { [ARROW_ALIGN_ATTR]: null, [ARROW_D_ATTR]: null, [ARROW_TRIM_ATTR]: null, [HEAD_ALIGN_ATTR]: align } : {})
  }
}

const markerOf = (el: Readable, pos: HeadPosition): Element | null => {
  const m = /\(#(.+)\)/.exec(el.getAttribute(headAttr(pos)) ?? '')
  const element = el.element ?? el as unknown as Element
  const marker = m ? markerById(element, m[1]) : null
  return marker?.getAttribute('se_type') ? marker : null
}

const DEGREES = 180 / Math.PI
/** The direction from `a` towards `b` (degrees). */
const heading = (a: Pt, b: Pt): number => Math.atan2(b.y - a.y, b.x - a.x) * DEGREES
const apart = (a: Pt, b: Pt): boolean => Math.hypot(a.x - b.x, a.y - b.y) > 1e-6

/** The directions a subpath leaves its first point and arrives at its last (handles first, then the next anchors). */
const endHeadings = (sp: SubPath): { start: number, end: number } => {
  const first = segCubic(sp, 0)
  const last = segCubic(sp, segmentCount(sp) - 1)
  const out = [first.p1, first.p2, first.p3].find((p) => apart(p, first.p0)) ?? first.p3
  const back = [last.p2, last.p1, last.p0].find((p) => apart(p, last.p3)) ?? last.p0
  return { start: heading(first.p0, out), end: heading(back, last.p3) }
}

/** The outline of one marker's shape at `at`, turned to `angle`, `unit` user units to a box unit. */
const headOutline = (marker: Element, at: Pt, angle: number, refX: number, unit: number): string[] => {
  const shape = marker.firstElementChild
  const d = shape ? getPathDFromElement(shape) : null
  if (!shape || !d) return []
  const sc = getPaperScope()
  const origin = new sc.Point(0, 0)
  const path = new sc.CompoundPath(d)
  path.translate(new sc.Point(-refX, -(Number(marker.getAttribute('refY')) || 50)))
  path.scale(unit, origin)
  path.rotate(angle, origin)
  path.translate(new sc.Point(at.x, at.y))
  const placed = path.pathData
  path.remove()
  const parts: string[] = []
  if (shape.getAttribute('fill') !== 'none') parts.push(placed)
  const stroke = (parseFloat(shape.getAttribute('stroke-width') ?? '') || 0) * unit
  if (shape.getAttribute('stroke') !== 'none' && stroke > 0) {
    const ring = widthOutline(placed, stroke, [[0, 1, 1], [1, 1, 1]], { cap: 'butt', join: 'miter', miterLimit: 4, dashes: null, curves: true })
    if (ring) parts.push(ring)
  }
  return parts
}

/** The union of path data pieces, so that no overlap turns into a hole under either fill rule. */
const union = (pieces: string[]): string => {
  const sc = getPaperScope()
  const paths = pieces.map((d) => new sc.CompoundPath(d))
  let all: paper.PathItem = paths[0]
  for (const next of paths.slice(1)) {
    const joined = all.unite(next, { insert: false })
    all.remove()
    next.remove()
    all = joined
  }
  const out = (all as paper.CompoundPath).pathData
  all.remove()
  return out
}

/**
 * The outline of a width stroke with its arrowheads, or `outline(centerline)` alone when `el` has none.
 * @param el the element (or a view of it) with its `se:head-*`
 * @param centerline the stroke's own path data, untrimmed
 * @param width the full stroke width, which sizes the heads as it would on a stroked line
 * @param outline draws the stroke along a centerline
 */
export const outlineWithHeads = (
  el: Readable, centerline: string, width: number, outline: (d: string) => string | null
): string | null => {
  const heads = HEAD_POSITIONS.map((pos) => ({ pos, marker: markerOf(el, pos) })).filter((h) => h.marker)
  const subpaths = heads.length ? parseAnchors(centerline, CLOSE_TOL).filter((sp) => sp.anchors.length >= 2) : []
  if (!subpaths.length) return outline(centerline)
  const align = el.getAttribute(HEAD_ALIGN_ATTR)
  const mode = align === 'tip' || align === 'extend' ? align : null
  const unit = (marker: Element) => width * (parseFloat(marker.getAttribute('markerWidth') ?? '') || 5) / 100

  // Heads sit on the ends of an open path; a tip-on-end head shortens the line as it does a plain stroke.
  const last = subpaths.length - 1
  const inset = (pos: 'start' | 'end') => {
    const marker = heads.find((h) => h.pos === pos)?.marker
    return marker && mode === 'tip' ? headPlacement(marker.getAttribute('se_type') as string, pos, mode).inset * unit(marker) : 0
  }
  const trimmed = subpaths.map((sp, i) => sp.closed
    ? sp
    : trimSubpath(sp, i === 0 ? inset('start') : 0, i === last ? inset('end') : 0))
  const line = outline(anchorsToD(trimmed))
  if (!line) return null

  const pieces = [line]
  const firstSp = trimmed[0]
  const lastSp = trimmed[last]
  for (const { pos, marker } of heads) {
    const m = marker as Element
    const refX = headPlacement(m.getAttribute('se_type') as string, pos === 'start' ? 'start' : 'end', pos === 'mid' ? null : mode).refX
    const places: Array<[Pt, number]> = []
    if (pos === 'start') places.push([firstSp.anchors[0].p, endHeadings(firstSp).start])
    else if (pos === 'end') {
      const at = lastSp.closed ? lastSp.anchors[0] : lastSp.anchors[lastSp.anchors.length - 1]
      places.push([at.p, endHeadings(lastSp).end])
    } else {
      for (const sp of trimmed) {
        for (let i = 1; i < sp.anchors.length - 1; i++) {
          places.push([sp.anchors[i].p, heading(sp.anchors[i - 1].p, sp.anchors[i + 1].p)])
        }
      }
    }
    for (const [at, angle] of places) pieces.push(...headOutline(m, at, angle, refX, unit(m)))
  }
  return pieces.length > 1 ? union(pieces) : line
}
