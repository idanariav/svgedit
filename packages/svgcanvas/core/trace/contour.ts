/**
 * Trace stage 2: follow the boundary of a pixel mask.
 *
 * After VectorCraft (https://github.com/storytold/vectorcraft), `crates/trace/src/contour.rs`, MIT OR
 * Apache-2.0. The boundary is made of the unit edges ("cracks") between a pixel inside the mask and one
 * outside it. They are linked into closed loops with the inside on the right of the direction of travel, and
 * right turns win at a saddle, so two inside pixels that only touch at a corner stay two regions (4-connected,
 * as `denoise` counts them). An outer loop therefore runs clockwise on the screen and a hole counter-clockwise,
 * and the paths made of them fill correctly with the non-zero rule.
 *
 * @module trace/contour
 * @license MIT
 */

import type { Pt } from '../anchor-path.ts'
import { gaussianSmooth, markCorners } from '../path-fit.ts'

/** Step of each direction: east, south, west, north. */
const DX = [1, 0, -1, 0]
const DY = [0, 1, 0, -1]

/**
 * The loops that bound a mask, each as the midpoints of its unit edges in travel order (so a staircase is
 * centred on the true edge, not outside or inside it), closed by repeating the first point at the end.
 * @param mask 1 inside, 0 outside; outside the picture is outside
 * @param minArea loops that enclose fewer pixels than this (a hole or a region this small) are dropped
 */
export const traceMask = (mask: Uint8Array, w: number, h: number, minArea = 0): Pt[][] => {
  const W = w + 1
  // out[v] has bit d set when an edge leaves vertex v in direction d
  const out = new Uint8Array(W * (h + 1))
  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue
      if (!inside(x, y - 1)) out[y * W + x] |= 1 // top, going east
      if (!inside(x + 1, y)) out[y * W + x + 1] |= 2 // right, going south
      if (!inside(x, y + 1)) out[(y + 1) * W + x + 1] |= 4 // bottom, going west
      if (!inside(x - 1, y)) out[(y + 1) * W + x] |= 8 // left, going north
    }
  }
  const loops: Pt[][] = []
  for (let v0 = 0; v0 < out.length; v0++) {
    while (out[v0]) {
      let d0 = 0
      while (!(out[v0] & (1 << d0))) d0++
      const pts: Pt[] = []
      const dirs: number[] = []
      let v = v0
      let d = d0
      let area2 = 0
      for (let first = true; ; first = false) {
        // the first edge stays set until the loop is closed, so the walk can recognise coming back to it
        if (!first) out[v] &= ~(1 << d)
        const vx = v % W
        const vy = (v - vx) / W
        pts.push({ x: vx + DX[d] / 2, y: vy + DY[d] / 2 })
        dirs.push(d)
        // shoelace on the vertices
        area2 += vx * (vy + DY[d]) - (vx + DX[d]) * vy
        v = (vy + DY[d]) * W + vx + DX[d]
        // right turn, straight, left turn
        const next = [(d + 1) % 4, d, (d + 3) % 4].find((k) => out[v] & (1 << k))
        if (next === undefined || (v === v0 && next === d0)) break
        d = next
      }
      out[v0] &= ~(1 << d0)
      if (pts.length >= 4 && Math.abs(area2) / 2 >= minArea) {
        const from = middleOfLongestRun(dirs)
        const turned = [...pts.slice(from), ...pts.slice(0, from)]
        turned.push({ x: turned[0].x, y: turned[0].y })
        loops.push(turned)
      }
    }
  }
  return loops
}

/**
 * Where a loop should start so that its seam is not at a corner: the middle of its longest run of edges in one
 * direction (a closed fit puts a smooth seam there, and a corner at the seam would be lost).
 */
const middleOfLongestRun = (dirs: number[]): number => {
  const n = dirs.length
  let first = 0
  while (first < n && dirs[first] === dirs[(first + n - 1) % n]) first++
  if (first === n) return 0 // all one direction: not a loop, nothing to choose
  let best = 0
  let at = 0
  for (let k = 0; k < n;) {
    const i = (first + k) % n
    let len = 1
    while (k + len < n && dirs[(first + k + len) % n] === dirs[i]) len++
    if (len > best) {
      best = len
      at = i
    }
    k += len
  }
  return (at + Math.floor(best / 2)) % n
}

/**
 * Smooth a closed loop (first point repeated at the end) with a Gaussian of `sigma` pixels of arc length, so the
 * staircase of a pixel outline stops steering the fit. The corners are found first (as `fitFreehand` will find them:
 * a turn of more than `cornerAngleDeg` over `reach`) and stay where they are, each run between two is smoothed with
 * its ends held, so a corner is not rounded off before the fit gets to see it.
 */
export const smoothLoop = (loop: Pt[], sigma: number, reach: number, cornerAngleDeg: number): Pt[] => {
  const n = loop.length
  if (n < 8 || !(sigma > 0.01)) return loop
  const flags = markCorners(loop, reach, Math.cos(cornerAngleDeg * Math.PI / 180))
  const cuts = [0]
  flags.forEach((f, i) => { if (f) cuts.push(i) })
  cuts.push(n - 1)
  const out: Pt[] = []
  for (let k = 0; k + 1 < cuts.length; k++) {
    const run = gaussianSmooth(loop.slice(cuts[k], cuts[k + 1] + 1), sigma)
    out.push(...(k === 0 ? run : run.slice(1)))
  }
  return out
}
