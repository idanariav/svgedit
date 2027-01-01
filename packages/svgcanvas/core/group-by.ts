/**
 * Group by Row, Group by Column and Group Overlapping Objects: sort the selected objects into clusters by where they sit and make
 * one group of each cluster of two or more, at the stacking place of its front-most member, all as one undo step. Objects are
 * clustered within their own parent (a layer or group); one alone in its row, column or pile stays as it is. Rows and columns are
 * the page's (a turned parent's members are measured on the page, not in its frame) and end at a frame's edge; a frame itself is
 * the edge of a page, never an object to sort.
 *
 *  - rows: objects whose boxes overlap when looked at from the side (their vertical spans meet) are one row;
 *  - columns: the same with the horizontal spans;
 *  - overlapping: objects whose boxes overlap or touch, chains included (A touches B, B touches C: one pile).
 *
 * The clustering is pure (`clusterBoxes`: a sort and a sweep, so thousands of loose pieces group quickly); the group itself is
 * `groupElements` (`group-ops.ts`). Ported from VectorCraft's Arrange Tools add-on (Group by Row / Column / Overlapping Objects,
 * MIT OR Apache-2.0).
 * @module group-by
 * @license MIT
 */
import type SvgCanvas from '../svgcanvas.ts'
import { isObjectLocked, isObjectHidden } from './object-state.ts'
import { paintedBoxUnder } from './align-box.ts'
import { frameRegion } from './page-frame.ts'
import { getMatrixToContent } from './math.ts'

export type GroupByMode = 'rows' | 'columns' | 'overlap'
export const GROUP_BY_MODES: readonly GroupByMode[] = Object.freeze(['rows', 'columns', 'overlap'])

/** The most objects one command sorts (a sweep along an axis keeps it fast, but a limit keeps a stray select-all from freezing). */
export const MAX_GROUP_BY = 20000

export interface Box { x: number, y: number, width: number, height: number }

/**
 * Sort boxes into clusters, each a list of indexes into `boxes` in ascending order; the clusters come in the order of their first
 * member. Every box is in exactly one cluster; a lone box is a cluster of one.
 */
export const clusterBoxes = (boxes: readonly Box[], mode: GroupByMode): number[][] => {
  const parent = boxes.map((_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i] }
    return i
  }
  const join = (a: number, b: number): void => { parent[find(a)] = find(b) }

  // The spans along the axis the sweep runs on (x for columns and overlap, y for rows) and, for overlap, across it
  const along = mode === 'rows' ? 'y' : 'x'
  const lengthAlong = mode === 'rows' ? 'height' : 'width'
  const across = mode === 'rows' ? 'x' : 'y'
  const lengthAcross = mode === 'rows' ? 'width' : 'height'
  const start = (i: number): number => boxes[i][along]
  const end = (i: number): number => boxes[i][along] + boxes[i][lengthAlong]
  // by start, then end: a span with no length at another's start comes first, whatever the stacking order
  const order = boxes.map((_, i) => i).sort((a, b) => start(a) - start(b) || end(a) - end(b) || a - b)

  if (mode === 'overlap') {
    let active: number[] = []
    for (const i of order) {
      active = active.filter((j) => end(j) >= start(i)) // touching counts
      for (const j of active) {
        // the spans along the sweep meet (the active list keeps only those); now across it
        if (boxes[j][across] <= boxes[i][across] + boxes[i][lengthAcross] && boxes[i][across] <= boxes[j][across] + boxes[j][lengthAcross]) join(i, j)
      }
      active.push(i)
    }
  } else {
    // one dimension: a run of spans that meet is one cluster; a span only touching the next one's edge does not meet it
    let reach = -Infinity
    let last = -1
    for (const i of order) {
      if (last >= 0 && (start(i) < reach || (start(i) === reach && end(i) === start(i)))) join(i, last)
      else reach = -Infinity
      reach = Math.max(reach, end(i))
      last = i
    }
  }

  const clusters = new Map<number, number[]>()
  boxes.forEach((_, i) => {
    const root = find(i)
    clusters.set(root, [...(clusters.get(root) ?? []), i])
  })
  return [...clusters.values()].sort((a, b) => a[0] - b[0])
}

/** The frame `box` is on: the one holding its centre, else the one it overlaps most; -1 for none. */
export const frameOf = (box: Box, frames: ReadonlyArray<{ x: number, y: number, w: number, h: number }>): number => {
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const holding = frames.findIndex((f) => cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h)
  if (holding >= 0) return holding
  let best = -1
  let most = 0
  frames.forEach((f, i) => {
    const w = Math.min(box.x + box.width, f.x + f.w) - Math.max(box.x, f.x)
    const h = Math.min(box.y + box.height, f.y + f.h) - Math.max(box.y, f.y)
    if (w > 0 && h > 0 && w * h > most) { best = i; most = w * h }
  })
  return best
}

export interface GroupByApi {
  /** The clusters of two or more the selection would be grouped in: lists of elements, bottom first, per parent. */
  plan(mode: GroupByMode): Element[][]
  /** Group the selection by `mode`, as one undo step; the new groups and the objects left alone are selected after. @returns how many groups were made */
  run(mode: GroupByMode): number
}

const LABELS: Record<GroupByMode, string> = { rows: 'Group by Row', columns: 'Group by Column', overlap: 'Group Overlapping Objects' }

export const createGroupBy = (canvas: SvgCanvas): GroupByApi => {
  const selected = (): Element[] => canvas.getSelectedElements().filter((el): el is Element => Boolean(el) && Boolean(el.id) && !isObjectLocked(el) && !isObjectHidden(el))
  const sortable = (): Element[] => selected().filter((el) => !el.hasAttribute('data-frame'))

  const plan = (mode: GroupByMode): Element[][] => {
    const els = sortable()
    if (els.length < 2 || els.length > MAX_GROUP_BY) return []
    // within a parent, in document order (so a cluster is bottom first and its front-most member is its last)
    const byParent = new Map<Node | null, Element[]>()
    for (const el of els) byParent.set(el.parentNode, [...(byParent.get(el.parentNode) ?? []), el])
    const out: Element[][] = []
    const content = canvas.getSvgContent()
    const frames = mode === 'overlap' ? [] : [...content.querySelectorAll('[data-frame]')].map((f) => frameRegion(f, content))
    for (const siblings of byParent.values()) {
      siblings.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      // boxes on the page: in the parent's own space, a turned group's rows would be the page's columns
      const toPage = getMatrixToContent(siblings[0].parentNode as Element)
      const byFrame = new Map<number, Array<{ el: Element, box: Box }>>()
      for (const el of siblings) {
        const box = paintedBoxUnder(canvas, el, 'visual', toPage)
        if (!box) continue
        const frame = frameOf(box, frames)
        byFrame.set(frame, [...(byFrame.get(frame) ?? []), { el, box }])
      }
      for (const measured of byFrame.values()) {
        for (const cluster of clusterBoxes(measured.map((m) => m.box), mode)) {
          if (cluster.length > 1) out.push(cluster.map((i) => measured[i].el))
        }
      }
    }
    return out
  }

  return {
    plan,
    run (mode) {
      const clusters = plan(mode)
      if (!clusters.length) return 0
      const before = selected()
      const made: Element[] = []
      canvas.transact(LABELS[mode], () => {
        for (const cluster of clusters) {
          const g = canvas.groupElements(cluster, { label: LABELS[mode] })
          if (g) made.push(g)
        }
      })
      if (!made.length) return 0
      const grouped = new Set(clusters.flat())
      canvas.selectOnly([...before.filter((el) => !grouped.has(el)), ...made], true)
      return made.length
    }
  }
}
