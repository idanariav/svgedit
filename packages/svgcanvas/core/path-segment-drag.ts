/**
 * Dragging a segment of the path whose nodes are edited: a curve bends so the grabbed point follows the pointer, a straight
 * segment moves with its two nodes. A smooth node at either end stays smooth while control points are linked.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/tools/src/direct.rs` (which segment does what) and craft-libs `crates/geom/src/path.rs` (`bend_segment`),
 * MIT OR Apache-2.0.
 * @module path-segment-drag
 * @license MIT
 */
import { HIT_PX } from './pointer-intent.ts'
import type { PathObject, PathSegment } from './path-types.ts'

interface Pt { x: number, y: number }

/** A press on the outline: the segment it grabbed and where along it. */
export interface SegmentDrag {
  /** the segment's index in the path; its item ends the segment */
  end: number
  /** the node the segment starts on */
  start: number
  curved: boolean
  t: number
  /** the handle across each end node turns with the bend (the node was smooth when pressed) */
  smoothStart: boolean
  smoothEnd: boolean
  /** the first movement has happened */
  begun: boolean
}

const cubic = (a: number, b: number, c: number, d: number, t: number): number =>
  (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d

/** Two handles of one node, both out and in one line on opposite sides (`curvature-spline.ts` `isSmooth`). */
const opposite = (node: Pt, p: Pt, q: Pt): boolean => {
  const [ax, ay, bx, by] = [p.x - node.x, p.y - node.y, q.x - node.x, q.y - node.y]
  const size = Math.hypot(ax, ay) * Math.hypot(bx, by)
  return size > 1e-9 && ax * bx + ay * by < 0 && Math.abs(ax * by - ay * bx) / size < 0.02
}

const outHandle = (seg: PathSegment): Pt => ({ x: seg.item.x1, y: seg.item.y1 })
const inHandle = (seg: PathSegment): Pt => ({ x: seg.item.x2, y: seg.item.y2 })

const SAMPLES = 100

/**
 * The segment under the press, or null when the press is not on the outline (inside the fill, say).
 * @param at the press in screen pixels of the drawing (document units times the zoom)
 * @param halfStroke half the stroke's painted width in the same pixels: the whole stroke is the outline
 */
export const hitSegment = (path: PathObject, at: Pt, zoom: number, halfStroke: number): SegmentDrag | null => {
  const m = path.matrix
  let best: { index: number, t: number, distance: number } | null = null
  for (let i = 1; i < path.segs.length; i++) {
    const seg = path.segs[i]
    if ((seg.type !== 4 && seg.type !== 6) || !seg.prev) continue
    const a = path.segs[i - 1].item
    const b = seg.item
    for (let n = 0; n <= SAMPLES; n++) {
      const t = n / SAMPLES
      const x = seg.type === 6 ? cubic(a.x, b.x1, b.x2, b.x, t) : a.x + (b.x - a.x) * t
      const y = seg.type === 6 ? cubic(a.y, b.y1, b.y2, b.y, t) : a.y + (b.y - a.y) * t
      const sx = (m ? m.a * x + m.c * y + m.e : x) * zoom
      const sy = (m ? m.b * x + m.d * y + m.f : y) * zoom
      const distance = Math.hypot(sx - at.x, sy - at.y)
      if (!best || distance < best.distance) best = { index: i, t, distance }
    }
  }
  if (!best || best.distance > Math.max(HIT_PX, halfStroke)) return null

  const seg = path.segs[best.index]
  const prev = seg.prev as PathSegment
  const a = path.segs[best.index - 1].item
  const b = seg.item
  // a cubic whose handles sit on its nodes is a straight line
  const curved = seg.type === 6 && (b.x1 !== a.x || b.y1 !== a.y || b.x2 !== b.x || b.y2 !== b.y)
  const next = seg.next
  return {
    end: best.index,
    start: prev.index,
    curved,
    t: Math.min(0.95, Math.max(0.05, best.t)),
    smoothStart: curved && prev.type === 6 && opposite(a, outHandle(seg), inHandle(prev)),
    smoothEnd: curved && next?.type === 6 && opposite(b, inHandle(seg), outHandle(next)),
    begun: false
  }
}

/** Turn `partner`'s handle `num` to face `handle` across `node`, keeping its length. */
const face = (partner: PathSegment, num: 1 | 2, node: Pt, handle: Pt): void => {
  const now = num === 1 ? outHandle(partner) : inHandle(partner)
  const length = Math.hypot(now.x - node.x, now.y - node.y)
  const from = Math.hypot(handle.x - node.x, handle.y - node.y)
  if (from < 1e-9) return
  const to = { x: node.x - (handle.x - node.x) / from * length, y: node.y - (handle.y - node.y) / from * length }
  partner.moveCtrl(num, to.x - now.x, to.y - now.y)
}

/**
 * Move the grabbed point by (`dx`, `dy`), in the path's own units.
 * @param linked control points are linked: a smooth node stays smooth
 */
export const dragSegment = (path: PathObject, drag: SegmentDrag, dx: number, dy: number, linked: boolean): void => {
  if (!drag.begun) {
    drag.begun = true
    path.clearSelection()
    path.addPtsToSelection([drag.start, drag.end])
  }
  if (!drag.curved) {
    path.movePts(dx, dy)
    return
  }
  path.materialize()
  const seg = path.segs[drag.end]
  // the point at t moves by 3t(1-t) times what both handles move
  const by = 3 * drag.t * (1 - drag.t)
  seg.moveCtrl(1, dx / by, dy / by)
  seg.moveCtrl(2, dx / by, dy / by)
  if (!linked) return
  if (drag.smoothStart) face(seg.prev as PathSegment, 2, path.segs[drag.end - 1].item, outHandle(seg))
  if (drag.smoothEnd) face(seg.next as PathSegment, 1, seg.item, inHandle(seg))
}
