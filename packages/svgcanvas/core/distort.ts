/**
 * Free Distort and Perspective Distort live effects: the four corners of the shape's box move to new places
 * and the geometry follows. `freeDistort` is a bilinear map of the box onto the quad (straight lines parallel
 * to the box's sides stay straight, the others bend); `perspective` is the projective map through the same four
 * corners (every straight line stays straight, as in a photograph of the flat shape).
 *
 * The corners are eight params in *unit box coordinates* (`0,0` is the top left of the source box, `1,1` the
 * bottom right), in the order top left, top right, bottom right, bottom left, so the effect survives a
 * resize of the source and the defaults are the identity. The on-canvas editor is `ext-distort-tool`.
 *
 * A *shared frame* (eight hidden params, `FRAME_KEYS`) lets one distortion span a group: every member carries the same
 * corners plus the affine map from its own coordinates to the group's box, so the members bend as one piece whatever
 * their transforms. Without it (all zero, the default) the box is the shape's own source box. `ext-rotate3d-tool`'s
 * `rotate3d` effect uses the same frame.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/effects/src/distort.rs`
 * (`free_distort`) and `crates/geom/src/projective.rs` (`Homography`), MIT OR Apache-2.0. Divergence: the
 * projective map is built from the corners with Heckbert's square-to-quad formula, and a flat box (a straight
 * horizontal or vertical line) borrows the other axis' size (as `warp.js` does) so its corners can be pulled apart.
 *
 * @module distort
 * @license MIT
 */

import { mapNonlinear } from './anchor-path.ts'
import type { Pt, SubPath } from './anchor-path.ts'
import { registerLiveEffect } from './live-effects.ts'
import { applyMatrix, invert } from './gradient-edit.ts'
import type { Matrix } from './gradient-edit.ts'
import { frameFromParams, FRAME_KEYS, NO_FRAME } from './fx-frame.ts'
import type { Frame } from './fx-frame.ts'

type Box = { x: number, y: number, width: number, height: number }
type UnitMap = (u: number, v: number) => Pt

/** Param names, corner by corner: top left, top right, bottom right, bottom left (each x then y). */
export const CORNER_KEYS = [
  'topLeftX', 'topLeftY', 'topRightX', 'topRightY',
  'bottomRightX', 'bottomRightY', 'bottomLeftX', 'bottomLeftY'
]

/** The identity corners (the box itself), in unit box coordinates. */
export const IDENTITY_CORNERS = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]

export const DISTORT_EFFECTS = ['freeDistort', 'perspective']

export { FRAME_KEYS, frameFromParams, paramsFromFrame, NO_FRAME } from './fx-frame.ts'
export type { Frame } from './fx-frame.ts'

/** The frame the effect is computed in: the shared one in `params`, else the source box (`distortFrame`). */
export const effectFrame = (bbox: Box, params: Record<string, unknown>): Frame => {
  const shared = frameFromParams(params)
  if (shared) return shared
  const { x, y, w, h } = distortFrame(bbox)
  return { m: { a: 1, b: 0, c: 0, d: 1, e: -x, f: -y }, w, h }
}

/**
 * Map anchor subpaths through `f`, a map of box coordinates (`0,0` to `w,h`) of the effect's frame. A point `f` sends to
 * infinity (or NaN) stays where it was.
 */
export const mapInFrame = (subpaths: SubPath[], bbox: Box, params: Record<string, unknown>, f: (p: Pt, w: number, h: number) => Pt): SubPath[] => {
  const { m, w, h } = effectFrame(bbox, params)
  const back = invert(m) as Matrix
  const g = (q: Pt): Pt => {
    const out = f(applyMatrix(m, q), w, h)
    return Number.isFinite(out.x) && Number.isFinite(out.y) ? applyMatrix(back, out) : q
  }
  return mapNonlinear(subpaths, Math.hypot(bbox.width, bbox.height) / 16, g)
}

/** @returns four corners */
export const cornersFromParams = (params: Record<string, number>): Pt[] =>
  IDENTITY_CORNERS.map((c, i) => ({ x: params[CORNER_KEYS[2 * i]] ?? c.x, y: params[CORNER_KEYS[2 * i + 1]] ?? c.y }))

export const paramsFromCorners = (corners: Pt[]): Record<string, number> => {
  const out: Record<string, number> = {}
  corners.forEach((c, i) => {
    out[CORNER_KEYS[2 * i]] = c.x
    out[CORNER_KEYS[2 * i + 1]] = c.y
  })
  return out
}

/**
 * The box the unit coordinates refer to. A box with no extent on one axis borrows the other axis' size,
 * centred, so the corners of a straight line can still be told apart.
 */
export const distortFrame = (bbox: Box): { x: number, y: number, w: number, h: number } => {
  let { width: w, height: h } = bbox
  let { x, y } = bbox
  if (w < 1e-6 && h < 1e-6) {
    w = 1
    h = 1
  }
  if (w < 1e-6) {
    x -= h / 2
    w = h
  } else if (h < 1e-6) {
    y -= w / 2
    h = w
  }
  return { x, y, w, h }
}

/**
 * Whether the quad is strictly convex (all turns the same way): a projective map of the box onto it has no
 * point at infinity inside the box exactly then.
 */
export const isConvexQuad = (q: Pt[]): boolean => {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = q[i]
    const b = q[(i + 1) % 4]
    const c = q[(i + 2) % 4]
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(cross) < 1e-12) return false
    const s = Math.sign(cross)
    if (sign && s !== sign) return false
    sign = s
  }
  return true
}

/** The bilinear map of the unit square onto the quad `c`. */
export const bilinearMap = (c: Pt[]): UnitMap => (u, v) => {
  const topX = c[0].x + (c[1].x - c[0].x) * u
  const topY = c[0].y + (c[1].y - c[0].y) * u
  const botX = c[3].x + (c[2].x - c[3].x) * u
  const botY = c[3].y + (c[2].y - c[3].y) * u
  return { x: topX + (botX - topX) * v, y: topY + (botY - topY) * v }
}

/**
 * The projective map of the unit square onto the quad `c` (Heckbert, "Fundamentals of Texture Mapping and
 * Image Warping", square-to-quad). Null when the quad is degenerate or not convex.
 */
export const homographyMap = (c: Pt[]): UnitMap | null => {
  if (!isConvexQuad(c)) return null
  const [p0, p1, p2, p3] = c
  const dx1 = p1.x - p2.x
  const dx2 = p3.x - p2.x
  const dx3 = p0.x - p1.x + p2.x - p3.x
  const dy1 = p1.y - p2.y
  const dy2 = p3.y - p2.y
  const dy3 = p0.y - p1.y + p2.y - p3.y
  let g = 0
  let h = 0
  if (Math.abs(dx3) > 1e-12 || Math.abs(dy3) > 1e-12) {
    const den = dx1 * dy2 - dy1 * dx2
    if (Math.abs(den) < 1e-15) return null
    g = (dx3 * dy2 - dy3 * dx2) / den
    h = (dx1 * dy3 - dy1 * dx3) / den
  }
  const a = p1.x - p0.x + g * p1.x
  const b = p3.x - p0.x + h * p3.x
  const d = p1.y - p0.y + g * p1.y
  const e = p3.y - p0.y + h * p3.y
  return (u, v) => {
    const w = g * u + h * v + 1
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w }
  }
}

/**
 * The map the effect `name` applies for these unit corners; a perspective whose corners are not convex falls
 * back to the bilinear map.
 * @param name `freeDistort` or `perspective`
 */
export const distortMap = (name: string, corners: Pt[]): UnitMap => (name === 'perspective' ? homographyMap(corners) : null) ?? bilinearMap(corners)

/**
 * Distort anchor subpaths inside `bbox`.
 */
export const distortSubpaths = (name: string, subpaths: SubPath[], bbox: Box, params: Record<string, number>): SubPath[] => {
  const map = distortMap(name, cornersFromParams(params))
  return mapInFrame(subpaths, bbox, params, (p, w, h) => {
    const out = map(p.x / w, p.y / h)
    return { x: out.x * w, y: out.y * h }
  })
}

/**
 * The perspective map for a shape placed on a plane of the perspective grid (`perspective.ts`): the same projective
 * map as `perspective`, but a straight segment stays one segment (its ends are all a projective map needs), so a
 * placed rectangle is still four anchors. A separate effect because `perspective` paths already saved are the
 * subdivided ones, and recomputing them otherwise would read as an edit.
 */
export const placeOnPlane = (subpaths: SubPath[], bbox: Box, params: Record<string, number>): SubPath[] => {
  const map = distortMap('perspective', cornersFromParams(params))
  const { m, w, h } = effectFrame(bbox, params)
  const back = invert(m) as Matrix
  const f = (q: Pt): Pt => {
    const p = applyMatrix(m, q)
    const out = map(p.x / w, p.y / h)
    return Number.isFinite(out.x) && Number.isFinite(out.y) ? applyMatrix(back, { x: out.x * w, y: out.y * h }) : q
  }
  const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9
  return subpaths.map((sp) => {
    const n = sp.anchors.length
    const straight = sp.anchors.every((a, i) => {
      if (!sp.closed && i === n - 1) return true
      const next = sp.anchors[(i + 1) % n]
      return same(a.hOut, a.p) && same(next.hIn, next.p)
    })
    if (!straight) return mapNonlinear([sp], Math.hypot(bbox.width, bbox.height) / 16, f)[0]
    return { closed: sp.closed, anchors: sp.anchors.map((a) => { const p = f(a.p); return { p, hIn: p, hOut: p } }) }
  })
}

/** Register `freeDistort`, `perspective` and `plane` (idempotent). */
export const registerDistortEffects = (): void => {
  const defaults = { ...paramsFromCorners(IDENTITY_CORNERS), ...NO_FRAME }
  const ranges = Object.fromEntries(CORNER_KEYS.map((k) => [k, { min: -10, max: 10, step: 0.05 }]))
  for (const [name, label] of [['freeDistort', 'Free distort'], ['perspective', 'Perspective distort']]) {
    registerLiveEffect(name, {
      label,
      defaults: { ...defaults },
      ranges,
      hidden: FRAME_KEYS,
      apply: (subpaths, bbox, params) => distortSubpaths(name, subpaths, bbox, params as Record<string, number>)
    })
  }
  registerLiveEffect('plane', {
    label: 'Perspective plane',
    defaults: { ...defaults },
    ranges,
    hidden: FRAME_KEYS,
    internal: true,
    apply: (subpaths, bbox, params) => placeOnPlane(subpaths, bbox, params as Record<string, number>)
  })
}

export const init = () => registerDistortEffects()
