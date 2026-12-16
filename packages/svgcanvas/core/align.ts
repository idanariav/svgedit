/**
 * Align and distribute, as pure planning: boxes in, a shift for each out. The canvas measures the boxes (a painted or a
 * geometric box, a group's alignment box: `align-box.ts`) and moves the objects; nothing here touches the DOM, so the same
 * planner aligns objects and path nodes (a node is a box with no size) and is tested without a browser.
 *
 *  - **Align** lines every box's edge or centre up with the reference box's: the selection's, the largest's, the smallest's,
 *    the page's, or the key object's (which itself stays put).
 *  - **Distribute** spaces the boxes along an axis by one of four rules: equal gaps between them (`gaps`), or equal steps of
 *    their left / top edges (`start`), centres (`center`) or right / bottom edges (`end`). The first and last along the axis stay
 *    where they are (against the page, `gaps` spreads them from page edge to page edge). With a `spacing`, the gaps are that
 *    wide, counted from the key object (or the first box) which stays put.
 * VectorCraft's `object.align`, `object.distribute` and `object.distributeSpacing` are the model.
 * @module align
 * @license MIT
 */

import type { Box } from './snap-targets.ts'

export type AlignType = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
export type DistributeMode = 'gaps' | 'start' | 'center' | 'end'
export type RelativeTo = 'selected' | 'largest' | 'smallest' | 'page'
export type Axis = 'x' | 'y'

/** The shift of each box, by its index in the input. */
export interface Shifts { dx: number[], dy: number[] }

const ALIGN_NAMES: Record<string, AlignType> = {
  l: 'left',
  left: 'left',
  c: 'center',
  center: 'center',
  r: 'right',
  right: 'right',
  t: 'top',
  top: 'top',
  m: 'middle',
  middle: 'middle',
  b: 'bottom',
  bottom: 'bottom'
}

/** The align type a short or long name stands for, or null. */
export const alignType = (name: string): AlignType | null => ALIGN_NAMES[name] ?? null

/** The distribute axis a name stands for (`dh` / `distrib_horiz` is x), or null. */
export const distributeAxis = (name: string): Axis | null => (['dh', 'distrib_horiz'].includes(name) ? 'x' : ['dv', 'distrib_verti'].includes(name) ? 'y' : null)

const zeros = (n: number): number[] => new Array<number>(n).fill(0)

/** `[start, end]` of a box along an axis. */
const span = (b: Box, axis: Axis): [number, number] => (axis === 'x' ? [b.x, b.x + b.width] : [b.y, b.y + b.height])

/** The union of boxes. */
export const unionOf = (boxes: readonly Box[]): Box => {
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.width))
  const y1 = Math.max(...boxes.map((b) => b.y + b.height))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

/**
 * The box the others line up with. The key object's box when there is one (an align only); else the selection's own union,
 * the largest or the smallest box (by width), or the page.
 */
export const referenceBox = (boxes: readonly Box[], relativeTo: RelativeTo, page: { w: number, h: number }, key: number | null = null): Box => {
  if (relativeTo === 'page') return { x: 0, y: 0, width: page.w, height: page.h }
  if (relativeTo === 'selected' && key !== null && boxes[key]) return boxes[key]
  if (relativeTo === 'largest' || relativeTo === 'smallest') {
    const sorted = boxes.slice().sort((a, b) => a.width - b.width)
    return relativeTo === 'largest' ? sorted[sorted.length - 1] : sorted[0]
  }
  return unionOf(boxes)
}

/** The shifts that line each box up with `ref` along one edge or centre. */
export const planAlign = (boxes: readonly Box[], type: AlignType, ref: Box): Shifts => {
  const dx = zeros(boxes.length)
  const dy = zeros(boxes.length)
  boxes.forEach((b, i) => {
    switch (type) {
      case 'left': dx[i] = ref.x - b.x; break
      case 'center': dx[i] = ref.x + ref.width / 2 - (b.x + b.width / 2); break
      case 'right': dx[i] = ref.x + ref.width - (b.x + b.width); break
      case 'top': dy[i] = ref.y - b.y; break
      case 'middle': dy[i] = ref.y + ref.height / 2 - (b.y + b.height / 2); break
      case 'bottom': dy[i] = ref.y + ref.height - (b.y + b.height); break
    }
  })
  return { dx, dy }
}

/** What a caller says about a distribute: the rule and, for equal gaps, an exact width. */
export interface AlignOptions {
  /** how the boxes are spaced */
  mode?: DistributeMode
  /** equal gaps of exactly this width, from the key object (or the first box), which stays put */
  spacing?: number | null
}

export interface DistributeOptions extends AlignOptions {  /** the index of the key object, if there is one */
  key?: number | null
  /** spread the gaps over the page (`gaps` only): the boxes' own extent is the page's */
  page?: { w: number, h: number } | null
}

/** The box indexes in order along `axis` (by the far edge, then the near one, as the sort was always made). */
const order = (boxes: readonly Box[], axis: Axis): number[] =>
  boxes.map((_, i) => i).sort((a, b) => {
    const [a0, a1] = span(boxes[a], axis)
    const [b0, b1] = span(boxes[b], axis)
    return a1 - b1 || a0 - b0
  })

const shifts = (axis: Axis, n: number, along: number[]): Shifts => (axis === 'x' ? { dx: along, dy: zeros(n) } : { dx: zeros(n), dy: along })

/**
 * The shifts that distribute `boxes` along `axis`. Fewer than two boxes (three for the edge and centre rules, whose first and
 * last stay put) change nothing.
 */
export const planDistribute = (boxes: readonly Box[], axis: Axis, opts: DistributeOptions = {}): Shifts => {
  const n = boxes.length
  const along = zeros(n)
  const mode = opts.mode ?? 'gaps'
  const idx = order(boxes, axis)

  if (opts.spacing !== null && opts.spacing !== undefined && Number.isFinite(opts.spacing) && n > 1) {
    // the key object (or the first along the axis) stays; the rest follow it in order, one gap apart
    const anchor = opts.key !== null && opts.key !== undefined && boxes[opts.key] ? idx.indexOf(opts.key) : 0
    for (let i = anchor + 1; i < n; i++) {
      const prev = boxes[idx[i - 1]]
      const [, prevEnd] = span(prev, axis)
      const [start] = span(boxes[idx[i]], axis)
      const shiftPrev = along[idx[i - 1]]
      along[idx[i]] = prevEnd + shiftPrev + opts.spacing - start
    }
    for (let i = anchor - 1; i >= 0; i--) {
      const next = boxes[idx[i + 1]]
      const [nextStart] = span(next, axis)
      const [, end] = span(boxes[idx[i]], axis)
      along[idx[i]] = nextStart + along[idx[i + 1]] - opts.spacing - end
    }
    return shifts(axis, n, along)
  }

  if (mode === 'gaps') {
    const page = opts.page ?? null
    if (n < 2 && !page) return shifts(axis, n, along)
    const first = page ? 0 : span(boxes[idx[0]], axis)[0]
    const last = page ? (axis === 'x' ? page.w : page.h) : Math.max(...boxes.map((b) => span(b, axis)[1]))
    // against the page the page's own edges are two boxes with no size, so the objects spread from edge to edge
    const items = idx.map((i) => ({ i, size: span(boxes[i], axis)[1] - span(boxes[i], axis)[0], start: span(boxes[i], axis)[0] }))
    const count = items.length + (page ? 2 : 0)
    const sizes = items.reduce((sum, it) => sum + it.size, 0)
    const gap = (last - first - sizes) / (count - 1)
    let cursor = first
    for (const it of items) {
      if (!page && it === items[0]) {
        cursor = it.start + it.size + gap
        continue
      }
      if (page && it === items[0]) cursor = first + gap
      along[it.i] = cursor - it.start
      cursor += it.size + gap
    }
    return shifts(axis, n, along)
  }

  if (n < 3) return shifts(axis, n, along)
  // equal steps of the chosen reference (left / top, centre, right / bottom): the first and last along the axis stay
  const ref = (b: Box): number => {
    const [s, e] = span(b, axis)
    return mode === 'start' ? s : mode === 'end' ? e : (s + e) / 2
  }
  const byRef = boxes.map((_, i) => i).sort((a, b) => ref(boxes[a]) - ref(boxes[b]))
  const lo = ref(boxes[byRef[0]])
  const hi = ref(boxes[byRef[n - 1]])
  byRef.forEach((i, k) => { along[i] = lo + ((hi - lo) * k) / (n - 1) - ref(boxes[i]) })
  return shifts(axis, n, along)
}
