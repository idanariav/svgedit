/**
 * Scissors: cut a path open at a point, or take one segment out of it. Unlike the Cutter (which slices closed
 * shapes into filled pieces), this works on the path's own nodes: a closed outline becomes one open path whose ends
 * meet at the cut, an open path becomes two, and *Remove segment* leaves the path without the stretch between two
 * nodes (an opening in an outline, a line shortened from its middle).
 *
 * The geometry (`nearestOnPath`, `cutSubpath`) is pure on the anchor model (`anchor-path.ts`); the rest is the DOM
 * side: the hit test on a real `<path>`, the second element a split makes, one undo step.
 *
 * Idea from VectorCraft's Scissors tool (https://github.com/storytold/vectorcraft),
 * `crates/tools/src/draw2/anchor.rs`, MIT OR Apache-2.0; the code is written for svgedit's anchor model.
 *
 * @module path-cut
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { parseAnchors, anchorsToD, segCubic, segmentCount, evalCubic, CLOSE_TOL } from './anchor-path.ts'
import type { Anchor, Pt, SubPath } from './anchor-path.ts'
import { insertAnchor } from './path-edit.ts'
import { removeIds } from './model/edit.ts'
import { LIVE_ATTRS } from './path-join.ts'
import { remapReferences } from './dom-utils.ts'
import { ARROW_D_ATTR, ARROW_TRIM_ATTR } from './arrow-align.ts'

/** A parameter this close to a node's end of a segment is the node itself. */
const NODE_EPS = 1e-3
/** Samples per segment when looking for the nearest point (then refined). */
const SAMPLES = 24

/** A spot on a path: segment `seg` of subpath `sub` at parameter `t`, `dist` away from the point asked about. */
export interface CutSpot { sub: number, seg: number, t: number, dist: number, point: Pt }

const copyPt = (p: Pt): Pt => ({ x: p.x, y: p.y })
const copyAnchor = (a: Anchor): Anchor => ({ p: copyPt(a.p), hIn: copyPt(a.hIn), hOut: copyPt(a.hOut) })
const dist2 = (a: Pt, b: Pt): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

/** The anchor with no handles pointing out of it (a path end), as a copy. */
const asStart = (a: Anchor): Anchor => ({ p: copyPt(a.p), hIn: copyPt(a.p), hOut: copyPt(a.hOut) })
const asEnd = (a: Anchor): Anchor => ({ p: copyPt(a.p), hIn: copyPt(a.hIn), hOut: copyPt(a.p) })

/**
 * The point of the path nearest to `pt`, within `tolerance`.
 * @returns null when nothing is that close.
 */
export const nearestOnPath = (subpaths: SubPath[], pt: Pt, tolerance: number): CutSpot | null => {
  let best: CutSpot | null = null
  subpaths.forEach((sp, sub) => {
    for (let seg = 0; seg < segmentCount(sp); seg++) {
      const c = segCubic(sp, seg)
      const at = (t: number): number => dist2(evalCubic(c, t), pt)
      let bt = 0
      let bd = Infinity
      for (let i = 0; i <= SAMPLES; i++) {
        const d = at(i / SAMPLES)
        if (d < bd) { bd = d; bt = i / SAMPLES }
      }
      // The nearest sample can be off by up to a sample's reach: a segment farther than that is no candidate.
      const reach = (Math.hypot(c.p1.x - c.p0.x, c.p1.y - c.p0.y) + Math.hypot(c.p2.x - c.p1.x, c.p2.y - c.p1.y) +
        Math.hypot(c.p3.x - c.p2.x, c.p3.y - c.p2.y)) / SAMPLES
      if (Math.sqrt(bd) > tolerance + reach) continue
      // Refine between the neighbouring samples.
      let lo = Math.max(0, bt - 1 / SAMPLES)
      let hi = Math.min(1, bt + 1 / SAMPLES)
      for (let i = 0; i < 48; i++) {
        const m1 = lo + (hi - lo) / 3
        const m2 = hi - (hi - lo) / 3
        if (at(m1) < at(m2)) hi = m2
        else lo = m1
      }
      bt = (lo + hi) / 2
      const d = Math.sqrt(at(bt))
      if (d <= tolerance && (!best || d < best.dist)) best = { sub, seg, t: bt, dist: d, point: evalCubic(c, bt) }
    }
  })
  return best
}

/**
 * Cut one subpath. Mutates a copy, never `sp`.
 *
 * - `remove` false: split at segment `seg`, parameter `t` (a spot at a node cuts at the node). An open path gives two
 *   pieces; a closed one gives one open piece starting and ending at the cut. A cut at an end of an open path changes
 *   nothing (`null`).
 * - `remove` true: the whole segment `seg` goes. A piece left with a single node is dropped.
 * @returns the pieces that replace the subpath (possibly none), or null when the cut changes nothing.
 */
export const cutSubpath = (sp: SubPath, seg: number, t: number, remove: boolean): SubPath[] | null => {
  const work: SubPath = { closed: sp.closed, anchors: sp.anchors.map(copyAnchor) }
  const n = work.anchors.length
  if (n < 2 || seg < 0 || seg >= segmentCount(work)) return null
  const pieceOf = (from: number, count: number): Anchor[] => {
    const out: Anchor[] = []
    for (let i = 0; i < count; i++) out.push(copyAnchor(work.anchors[(from + i) % n]))
    return out
  }
  const open = (anchors: Anchor[]): SubPath => {
    anchors[0] = asStart(anchors[0])
    anchors[anchors.length - 1] = asEnd(anchors[anchors.length - 1])
    return { closed: false, anchors }
  }

  if (remove) {
    if (work.closed) return [open(pieceOf(seg + 1, n))]
    return [pieceOf(0, seg + 1), pieceOf(seg + 1, n - seg - 1)].filter((a) => a.length >= 2).map(open)
  }

  let k: number
  if (t <= NODE_EPS) k = seg % n
  else if (t >= 1 - NODE_EPS) k = (seg + 1) % n
  else k = insertAnchor(work, seg, t) % work.anchors.length
  const m = work.anchors.length
  if (work.closed) {
    const around = Array.from({ length: m + 1 }, (_, i) => copyAnchor(work.anchors[(k + i) % m]))
    return [open(around)]
  }
  if (k === 0 || k === m - 1) return null
  const head = work.anchors.slice(0, k + 1).map(copyAnchor)
  const tail = work.anchors.slice(k).map(copyAnchor)
  return [open(head), open(tail)]
}

/** The path data a cut works on: the untrimmed centre line of a path with its head on the end, else its own `d`. */
const cutSource = (elem: Element): string => elem.getAttribute(ARROW_D_ATTR) || elem.getAttribute('d') || ''

/**
 * Whether the scissors can cut this element. Besides `isCuttable` paths: one whose only live source is its aligned
 * arrowheads' centre line, which is cut and trimmed again (VectorCraft's heads are stroke options, never geometry).
 */
export const canCutPath = (elem: Element | null | undefined): boolean =>
  !!elem && elem.tagName === 'path' && !LIVE_ATTRS.some((a) => a !== ARROW_D_ATTR && elem.hasAttribute(a))

/** Whether the path's `d` is its own (no live source behind it), so that it can be edited in place. */
export const isCuttable = (elem: Element | null | undefined): boolean =>
  !!elem && elem.tagName === 'path' && !LIVE_ATTRS.some((a) => elem.hasAttribute(a))

/** The members `path-cut.ts` gives its canvas. */
export interface PathCutApi {
  /** The spot of `elem` nearest to `point` (in the element's own coordinates) within `tolerance`, or null. */
  findCutSpot(elem: Element, point: Pt, tolerance: number): CutSpot | null
  /**
   * Cut `elem` at the spot nearest to `point` (the element's own coordinates).
   * @returns the paths the cut leaves (the element first), or null when nothing was cut.
   */
  cutPathAt(elem: Element, point: Pt, options: { tolerance: number, remove?: boolean }): Element[] | null
}

export const createPathCut = (canvas: SvgCanvas): PathCutApi => {
  const svgCanvas = canvas

  const findCutSpot = (elem: Element, point: Pt, tolerance: number): CutSpot | null =>
    canCutPath(elem) ? nearestOnPath(parseAnchors(cutSource(elem), CLOSE_TOL), point, tolerance) : null

  const cutPathAt = (elem: Element, point: Pt, { tolerance, remove = false }: { tolerance: number, remove?: boolean }): Element[] | null => {
    if (!canCutPath(elem)) return null
    const aligned = elem.hasAttribute(ARROW_D_ATTR)
    const subpaths = parseAnchors(cutSource(elem), CLOSE_TOL)
    const spot = nearestOnPath(subpaths, point, tolerance)
    if (!spot) return null
    const pieces = cutSubpath(subpaths[spot.sub], spot.seg, spot.t, remove)
    if (!pieces) return null

    // The model addresses an element by its id: a path without one is left alone.
    if (!elem.id) return null
    const result: Element[] = [elem]
    const label = remove ? 'Remove segment' : 'Cut path'
    svgCanvas.transact(label, () => {
      // A path that is one open line splits into two elements, so a piece can be selected and deleted on its own;
      // inside a compound path the pieces stay subpaths of it.
      const alone = subpaths.length === 1 && pieces.length === 2
      const keep = alone ? [pieces[0]] : pieces
      const next = subpaths.flatMap((sp, i) => (i === spot.sub ? keep : [sp]))
      if (!next.length) {
        svgCanvas.snapshotHistory.edit(label, (root) => removeIds(root, [elem.id]))
        result.length = 0
        return
      }
      svgCanvas.setElementAttributes(label, elem, { d: anchorsToD(next), ...(aligned ? { [ARROW_D_ATTR]: null, [ARROW_TRIM_ATTR]: null } : {}) })
      if (alone && elem.parentNode) {
        // The new piece gets arrowheads and effects of its own, as a clone does: shared, one piece's change is the other's.
        const own = svgCanvas.getReferencedDefElements([elem])
          .filter((def) => def.tagName === 'marker' || def.tagName === 'filter')
          .map((def) => def.cloneNode(true) as Element)
        const idMap = svgCanvas.remapElementIdsAndRefs(own, () => svgCanvas.getNextId())
        const attr: Record<string, string> = {}
        for (const name of elem.getAttributeNames()) attr[name] = elem.getAttribute(name) as string
        attr.id = svgCanvas.getNextId()
        attr.d = anchorsToD([pieces[1]])
        const twin = svgCanvas.buildElementFromJson({ element: 'path', attr })
        if (twin) remapReferences([twin], idMap)
        const defs = svgCanvas.findDefs()
        const [placed] = twin
          ? svgCanvas.insertLooseElements([{ parent: elem.parentNode as Element, el: twin, before: elem.nextSibling as Element | null }, ...own.map((el) => ({ parent: defs, el }))], label)
          : []
        if (placed) result.push(placed)
      }
      if (aligned) for (const piece of result) svgCanvas.syncArrowAlign(piece)
    })
    return result
  }

  return { findCutSpot, cutPathAt }
}
