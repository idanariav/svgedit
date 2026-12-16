/**
 * Spacing guides: while a selection moves, it lands where its gap to a neighbour equals a gap that already exists in its
 * row (or column) between two other objects, or where it sits halfway between its two neighbours, and every gap that is now
 * equal is marked, not just the ones beside the moving box. Equal spacing is a claim about objects in a row, so only objects
 * that overlap the moving box across the axis count. VectorCraft's `even_spacing_by` (`guides/targets.rs`) is the model.
 * @module snap-spacing
 * @license MIT
 */

import { gapMark } from './snap-overlay.ts'
import type { SnapMark } from './snap-overlay.ts'
import type { Box } from './snap-targets.ts'

export interface SpacingHit {
  /** how far the moving box shifts along the axis to land there */
  delta: number
  /** the equal gap */
  gap: number
  marks: SnapMark[]
}

/** `[start, end]` of `b` along the x axis (`x`) or the y axis. */
const span = (b: Box, x: boolean): [number, number] => (x ? [b.x, b.x + b.width] : [b.y, b.y + b.height])

/**
 * The spacing snap of the box `r` (at its candidate position) along one axis.
 * @param boxes the other objects' boxes (the page is not one)
 * @param x the x axis (objects left and right of `r`), else the y axis
 * @param tol pull distance in content units
 */
export const snapSpacing = (boxes: readonly Box[], r: Box, x: boolean, tol: number): SpacingHit | null => {
  const [r0, r1] = span(r, x)
  const len = r1 - r0
  const [c0, c1] = span(r, !x)
  const eps = Math.max(0.01, tol * 0.1)

  // The objects beside it (before or after it along the axis) that overlap it across, by where they start.
  const row = boxes
    .map((b) => ({ b, s: span(b, x)[0], e: span(b, x)[1], c: span(b, !x) }))
    .filter((o) => o.c[0] < c1 && o.c[1] > c0 && (o.e <= r0 + tol || o.s >= r1 - tol))
    .sort((a, b) => a.s - b.s)
  if (row.length < 1) return null

  /** Where the two boxes overlap across: its middle (or the middle of the space between them). */
  const crossMid = (a: [number, number], b: [number, number]): number => (Math.max(a[0], b[0]) + Math.min(a[1], b[1])) / 2

  // Each object and the nearest one after it, unless the moving box sits between them.
  interface Pair { gap: number, from: number, to: number, mid: number }
  const pairs: Pair[] = []
  for (const p of row) {
    const q = row.find((o) => o.s >= p.e)
    if (!q || !(q.s > p.e + 1e-9)) continue
    const straddles = p.e <= r0 + tol && q.s >= r1 - tol
    if (straddles) continue
    pairs.push({ gap: q.s - p.e, from: p.e, to: q.s, mid: crossMid(p.c, q.c) })
  }

  const before = row.filter((o) => o.e <= r0 + tol).reduce<typeof row[number] | null>((a, o) => (!a || o.e > a.e ? o : a), null)
  const after = row.filter((o) => o.s >= r1 - tol).reduce<typeof row[number] | null>((a, o) => (!a || o.s < a.s ? o : a), null)

  // Where `r` could start, and the gap it repeats.
  const starts: Array<{ s: number, gap: number }> = []
  if (before && after && after.s - before.e > len) {
    const s = (before.e + after.s - len) / 2
    starts.push({ s, gap: s - before.e })
  }
  if (before) for (const p of pairs) starts.push({ s: before.e + p.gap, gap: p.gap })
  if (after) for (const p of pairs) starts.push({ s: after.s - p.gap - len, gap: p.gap })

  let best: { s: number, gap: number } | null = null
  for (const cand of starts) {
    if (!(cand.gap > 1e-9) || Math.abs(cand.s - r0) > tol) continue
    if (!best || Math.abs(cand.s - r0) < Math.abs(best.s - r0)) best = cand
  }
  if (!best) return null

  // Mark every gap of the row that is the same size, the moving box's own included.
  const at = (a: number, b: number, across: number): SnapMark => (x ? gapMark(a, across, b, across) : gapMark(across, a, across, b))
  const marks: SnapMark[] = pairs.filter((p) => Math.abs(p.gap - best.gap) <= eps).map((p) => at(p.from, p.to, p.mid))
  const placed: [number, number] = [best.s, best.s + len]
  if (before && Math.abs(placed[0] - before.e - best.gap) <= eps) marks.push(at(before.e, placed[0], crossMid(before.c, [c0, c1])))
  if (after && Math.abs(after.s - placed[1] - best.gap) <= eps) marks.push(at(placed[1], after.s, crossMid(after.c, [c0, c1])))
  return { delta: best.s - r0, gap: best.gap, marks }
}
