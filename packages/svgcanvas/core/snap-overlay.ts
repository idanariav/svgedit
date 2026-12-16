/**
 * The snap overlay: what every kind of snap shows, as one list of marks in content space. The engine and the distance
 * guides build marks; the editor draws them (`svgCanvas.showSnapOverlay(marks)`, implemented by `ext-smart-guides`), so a
 * new kind of snap never needs a new payload type or a new draw function. A mark has no colour or size: the renderer owns
 * how guides look (screen-pixel ticks, label offsets, theme). `null` or an empty list clears the overlay.
 * @module snap-overlay
 * @license MIT
 */

import type { Box, PointKind } from './snap-targets.ts'
import type { Measure } from './distance-guides.ts'

export type SnapMark =
  /** an alignment or construction line */
  | { t: 'line', x1: number, y1: number, x2: number, y2: number, dashed?: boolean }
  /** a ring around the exact target a point took hold of */
  | { t: 'ring', x: number, y: number }
  /** a measured gap: a dashed segment with an end tick at each end */
  | { t: 'gap', x1: number, y1: number, x2: number, y2: number }
  /** words beside a point; `dx` / `dy` are screen pixels from it */
  | { t: 'label', x: number, y: number, text: string, dx?: number, dy?: number, anchor?: 'start' | 'middle' | 'end' }
  /** the outline of a box (the object a measure runs to) */
  | { t: 'box', x: number, y: number, width: number, height: number }
  /** a right-angle corner at `(x, y)` with unit directions `a` and `b` along its legs */
  | { t: 'right', x: number, y: number, ax: number, ay: number, bx: number, by: number }

export interface SnapOverlayApi {
  /** Draw `marks` (nothing, or `null`, clears the overlay). */
  show (marks: readonly SnapMark[] | null): void
}

/** The word a snap shows beside a point target of this kind. */
export const kindLabel = (kind: PointKind | 'path' | 'perpendicular' | 'tangent' | 'start' | 'guide'): string => {
  switch (kind) {
    case 'anchor': return 'anchor'
    case 'corner': return 'corner'
    case 'midpoint': return 'midpoint'
    case 'center': return 'center'
    case 'page': return 'page'
    case 'path': return 'path'
    case 'perpendicular': return 'perpendicular'
    case 'tangent': return 'tangent'
    case 'start': return 'start'
    case 'guide': return 'guide'
  }
}

/** The marks of a measured gap segment. */
export const gapMark = (x1: number, y1: number, x2: number, y2: number): SnapMark => ({ t: 'gap', x1, y1, x2, y2 })

/** What `showPathNodeGuides` used to carry: a dragged node lined up with other nodes of its path. */
export interface NodeGuide { pos: number, target: { x: number, y: number, index: number } }

/** Marks for a path node drag: a line from each matched node to the dragged one, and a ring on each matched node. */
export const nodeGuideMarks = (x: NodeGuide | null, y: NodeGuide | null, from: { x: number, y: number }): SnapMark[] => {
  const marks: SnapMark[] = []
  const ringed = new Set<number>()
  for (const hit of [x, y]) {
    if (!hit) continue
    const t = hit.target
    marks.push({ t: 'line', x1: t.x, y1: t.y, x2: from.x, y2: from.y })
    if (!ringed.has(t.index)) {
      ringed.add(t.index)
      marks.push({ t: 'ring', x: t.x, y: t.y })
    }
  }
  return marks
}

/** Marks for distance guides: the box measured to, each measure as a gap, and its length beside it. */
export const distanceMarks = (measures: readonly Measure[], to: Box | null, labels: readonly string[]): SnapMark[] => {
  const marks: SnapMark[] = []
  if (to) marks.push({ t: 'box', x: to.x, y: to.y, width: to.width, height: to.height })
  measures.forEach((m, i) => {
    marks.push(gapMark(m.x1, m.y1, m.x2, m.y2))
    const vertical = Math.abs(m.x2 - m.x1) < Math.abs(m.y2 - m.y1)
    marks.push({
      t: 'label',
      x: (m.x1 + m.x2) / 2,
      y: (m.y1 + m.y2) / 2,
      text: labels[i] ?? String(m.value),
      dx: vertical ? 6 : 0,
      dy: vertical ? 4 : -6,
      anchor: vertical ? 'start' : 'middle'
    })
  })
  return marks
}
