/**
 * The shared frame of a live effect that spans a group (Free / Perspective Distort, 3D Rotate): eight hidden params on each
 * member's entry (`FRAME_KEYS`) giving the affine map from the member's own coordinates to the group's box, so the members bend
 * as one piece whatever their transforms. All zero (the default) means no shared frame. A leaf module (`live-effects.ts` reads it
 * when a transform is baked into a member; `distort.ts` re-exports it).
 * @module fx-frame
 * @license MIT
 */

import { applyMatrix, invert, multiply } from './gradient-edit.ts'
import type { Matrix } from './gradient-edit.ts'

/**
 * The shared frame's params: `frameA`…`frameF` the affine map from the element's coordinates to the box's (`0,0` its top
 * left), `frameW` / `frameH` the box's size. All zero (the default) means no shared frame.
 */
export const FRAME_KEYS = ['frameA', 'frameB', 'frameC', 'frameD', 'frameE', 'frameF', 'frameW', 'frameH']

/** A box the effect is computed in: `m` takes the element's coordinates to the box's, which run from `0,0` to `w,h`. */
export interface Frame { m: Matrix, w: number, h: number }

/** The shared frame in `params`, or null when there is none (or it is degenerate). */
export const frameFromParams = (params: Record<string, unknown>): Frame | null => {
  const [a, b, c, d, e, f, w, h] = FRAME_KEYS.map((k) => Number(params[k] ?? 0))
  if (![a, b, c, d, e, f, w, h].every(Number.isFinite) || !(w > 1e-9) || !(h > 1e-9)) return null
  const m = { a, b, c, d, e, f }
  return invert(m) ? { m, w, h } : null
}

export const paramsFromFrame = (frame: Frame | null): Record<string, number> => {
  const { m, w, h } = frame ?? { m: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 }, w: 0, h: 0 }
  return { frameA: m.a, frameB: m.b, frameC: m.c, frameD: m.d, frameE: m.e, frameF: m.f, frameW: w, frameH: h }
}

/** The no-frame defaults (every frame param zero). */
export const NO_FRAME = paramsFromFrame(null)

/** The affine map `remap` is, or null when it is not one (sampled at four points). */
const affineOf = (remap: (x: number, y: number) => { x: number, y: number }): Matrix | null => {
  const o = remap(0, 0)
  const px = remap(1, 0)
  const py = remap(0, 1)
  const m = { a: px.x - o.x, b: px.y - o.y, c: py.x - o.x, d: py.y - o.y, e: o.x, f: o.y }
  if (!Object.values(m).every(Number.isFinite)) return null
  for (const [x, y] of [[1, 1], [7, -3]]) {
    const want = applyMatrix(m, { x, y })
    const got = remap(x, y)
    if (Math.hypot(want.x - got.x, want.y - got.y) > 1e-6 * (1 + Math.hypot(got.x, got.y))) return null
  }
  return m
}

/**
 * The frame params after the member's own coordinates were remapped (`remap`, a transform baked into its source): the member
 * keeps its place in the group's box, so the new map is the old one after the remap's inverse. Null when the params carry no
 * frame, or `remap` is not an invertible affine map (then the frame is left as it was).
 */
export const remapFrameParams = (params: Record<string, unknown>, remap: (x: number, y: number) => { x: number, y: number }): Record<string, number> | null => {
  const frame = frameFromParams(params)
  if (!frame) return null
  const r = affineOf(remap)
  const back = r && invert(r)
  if (!back) return null
  return paramsFromFrame({ m: multiply(frame.m, back), w: frame.w, h: frame.h })
}
