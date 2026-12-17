/**
 * Text that flows inside a shape: the outline is kept on the text as a polygon (`se:wrap-poly`, points relative to the
 * box's top-left corner so a move needs no rewrite) and each row takes the room the polygon leaves at its height.
 * Pure geometry; flattening a path into the polygon needs the DOM and lives in `text-actions` / the Type tool.
 * @module text-shape
 * @license MIT
 */

export interface Pt { x: number, y: number }

/** Polygon points as written in `se:wrap-poly`: `x,y x,y …`. */
export const parsePoly = (raw: string | null | undefined): Pt[] => {
  const pts: Pt[] = []
  for (const pair of (raw ?? '').trim().split(/\s+/)) {
    const [x, y] = pair.split(',').map(Number)
    if (Number.isFinite(x) && Number.isFinite(y)) pts.push({ x, y })
  }
  return pts.length >= 3 ? pts : []
}

const round = (n: number): number => Math.round(n * 100) / 100

export const formatPoly = (pts: Pt[]): string => pts.map((p) => `${round(p.x)},${round(p.y)}`).join(' ')

/** The polygon scaled about its origin (a resize of the box). */
export const scalePoly = (pts: Pt[], sx: number, sy: number): Pt[] => pts.map((p) => ({ x: p.x * sx, y: p.y * sy }))

/** The intervals of the line `y` inside the polygon (even-odd), left to right. */
const spansAt = (pts: Pt[], y: number): Array<[number, number]> => {
  const xs: number[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + (y - a.y) / (b.y - a.y) * (b.x - a.x))
  }
  xs.sort((p, q) => p - q)
  const out: Array<[number, number]> = []
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] > xs[i]) out.push([xs[i], xs[i + 1]])
  return out
}

/**
 * The room a row of the band `[top, bottom]` has: the widest interval the polygon leaves free along the whole band
 * (sampled at its top, middle and bottom), or `null` when the band does not fit inside the shape.
 */
export const polySpan = (pts: Pt[], top: number, bottom: number): { left: number, right: number } | null => {
  const eps = Math.max(0.01, (bottom - top) * 0.02)
  const samples = [top + eps, (top + bottom) / 2, bottom - eps]
  let best: { left: number, right: number } | null = null
  for (const [l, r] of spansAt(pts, samples[1])) {
    let left = l
    let right = r
    for (const y of [samples[0], samples[2]]) {
      const hit = spansAt(pts, y).find(([a, b]) => b > left && a < right)
      if (!hit) { left = right; break }
      left = Math.max(left, hit[0])
      right = Math.min(right, hit[1])
    }
    if (right - left > 0 && (!best || right - left > best.right - best.left)) best = { left, right }
  }
  return best
}
