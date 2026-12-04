/**
 * Rotation-first transforms: restates a transform as `rotate(angle cx cy)` followed by what is left, so the turn stays the
 * element's readable rotation.
 *
 * The editor reads an element's rotation from its leading `rotate()` (the selection box is turned by it, the rotate handle
 * turns from it, `setRotationAngle` replaces it). A turn folded into a `matrix()` (a flip of a turned shape, an ungroup of a
 * turned group) or a `rotate()` behind other items (an ungroup prepending the group's matrix) is drawn right but read
 * wrong: the box no longer hugs the shape and the next turn lands on top of the old one. Every operation that collapses a
 * transform list writes it back through here.
 * @module rotation-first
 * @license MIT
 */

/** A 2D affine matrix in SVG's `matrix(a b c d e f)` order. */
export interface Matrix6 { a: number, b: number, c: number, d: number, e: number, f: number }

const EPS = 1e-6

/** Degrees in (-180, 180]. */
const normalize = (deg: number): number => {
  let out = deg % 360
  if (out <= -180) out += 360
  if (out > 180) out -= 360
  return out
}

/**
 * The turn a matrix carries: `m = R(angle) · U` with `U` free of rotation (its first column on the x axis, so a box
 * transformed by `U` is axis-aligned unless the matrix skews). A mirrored matrix can be read with the mirror on either
 * axis, a half turn apart; the reading nearest `hint` is taken (a flipped turned shape keeps the negated angle it shows).
 * @param m - The matrix
 * @param hint - Preferred angle in degrees, used to choose between the two readings of a mirrored matrix
 * @returns The angle in degrees, in (-180, 180]; 0 for a matrix without a turn
 */
export const leadingAngle = (m: Matrix6, hint = 0): number => {
  const det = m.a * m.d - m.b * m.c
  if (Math.hypot(m.a, m.b) < EPS) return 0
  if (det >= 0) return normalize(Math.atan2(m.b, m.a) * 180 / Math.PI)
  // mirrored: R(φ) · diag(-1, 1) · U or, half a turn away, R(φ + 180) · diag(1, -1) · U
  const first = normalize(Math.atan2(-m.b, -m.a) * 180 / Math.PI)
  const second = normalize(first + 180)
  const dist = (x: number): number => Math.abs(normalize(x - hint))
  return dist(second) < dist(first) ? second : first
}

const multiply = (p: Matrix6, q: Matrix6): Matrix6 => ({
  a: p.a * q.a + p.c * q.b,
  b: p.b * q.a + p.d * q.b,
  c: p.a * q.c + p.c * q.d,
  d: p.b * q.c + p.d * q.d,
  e: p.a * q.e + p.c * q.f + p.e,
  f: p.b * q.e + p.d * q.f + p.f
})

/** The rotation by `deg` degrees about (`cx`, `cy`). */
const rotation = (deg: number, cx: number, cy: number): Matrix6 => {
  const r = deg * Math.PI / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  return { a: cos, b: sin, c: -sin, d: cos, e: cx - cos * cx + sin * cy, f: cy - sin * cx - cos * cy }
}

/** A number as a transform writes it: 6 decimals, no `-0`. */
const num = (v: number): string => {
  const r = Number(v.toFixed(6))
  return String(Object.is(r, -0) ? 0 : r)
}

/** A transform split as `rotate(angle cx cy)` then `rest`. */
export interface RotationSplit { angle: number, cx: number, cy: number, rest: Matrix6 }

const isIdentity6 = (r: Matrix6): boolean =>
  Math.abs(r.a - 1) < EPS && Math.abs(r.b) < EPS && Math.abs(r.c) < EPS && Math.abs(r.d - 1) < EPS &&
  Math.abs(r.e) < EPS && Math.abs(r.f) < EPS

/**
 * Splits `m` into the turn about the point the element's own centre lands on and the rest, which leaves that point where
 * it is too (the editor's rotate() convention). `angle` is 0 and `rest` is `m` when there is no turn.
 * @param m - The element's whole transform
 * @param centre - The centre of the element's own (untransformed) box
 * @param hint - Preferred angle, see {@link leadingAngle}
 * @returns The split
 */
export const splitRotation = (m: Matrix6, centre: { x: number, y: number }, hint = 0): RotationSplit => {
  const cx = m.a * centre.x + m.c * centre.y + m.e
  const cy = m.b * centre.x + m.d * centre.y + m.f
  const angle = leadingAngle(m, hint)
  if (Math.abs(angle) < EPS) return { angle: 0, cx, cy, rest: { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f } }
  return { angle, cx, cy, rest: multiply(rotation(-angle, cx, cy), m) }
}

/**
 * Restates `m` as `rotate(angle cx cy) matrix(…)` ({@link splitRotation}): no `matrix()` when the rest is the identity,
 * no `rotate()` when there is no turn, `''` for the identity.
 * @param m - The element's whole transform
 * @param centre - The centre of the element's own (untransformed) box
 * @param hint - Preferred angle, see {@link leadingAngle}
 * @returns The transform attribute value
 */
export const rotationFirst = (m: Matrix6, centre: { x: number, y: number }, hint = 0): string => {
  const { angle, cx, cy, rest } = splitRotation(m, centre, hint)
  const matrix = isIdentity6(rest) ? '' : `matrix(${[rest.a, rest.b, rest.c, rest.d, rest.e, rest.f].map(num).join(' ')})`
  return [angle ? `rotate(${num(angle)} ${num(cx)} ${num(cy)})` : '', matrix].filter(Boolean).join(' ')
}

/**
 * How far the content moves when the leading `rotate()` of a list is re-centred on the point the content's centre lands on
 * (what `setRotationAngle` and the rotate handle once did unasked): 0 for a list in rotation-first form, and for a list that
 * does not start with a `rotate()`. A resize release once left a turned group `rotate(a, old centre) translate scale
 * translate`, and the next turn threw it elsewhere.
 * @param items - The list's items as `{ type, matrix }` (SVGTransform: type 4 is `rotate`)
 * @param centre - The centre of the element's own (untransformed) box
 * @returns The distance, in the units of the element's parent
 */
export const rotationDrift = (items: Array<{ type: number, matrix: Matrix6 }>, centre: { x: number, y: number }): number => {
  if (items[0]?.type !== 4) return 0
  const lead = items[0].matrix
  let rest: Matrix6 = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (let i = 1; i < items.length; i++) rest = multiply(rest, items[i].matrix)
  const cx = rest.a * centre.x + rest.c * centre.y + rest.e
  const cy = rest.b * centre.x + rest.d * centre.y + rest.f
  // the same turn about (cx, cy): its translation part, against the one the list holds
  const e = cx - lead.a * cx - lead.c * cy
  const f = cy - lead.b * cx - lead.d * cy
  return Math.hypot(lead.e - e, lead.f - f)
}

/**
 * Whether a transform list hides a turn from the editor: a `rotate()` that is not the first item, or a turn inside the
 * items after the leading `rotate()` (or in the whole list when there is none).
 * @param items - The list's items as `{ type, matrix }` (SVGTransform: type 4 is `rotate`)
 * @returns true when the list should be restated with {@link rotationFirst} before it is turned
 */
export const hidesRotation = (items: Array<{ type: number, matrix: Matrix6 }>): boolean => {
  const start = items[0]?.type === 4 ? 1 : 0
  let rest: Matrix6 = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  for (let i = start; i < items.length; i++) {
    if (items[i].type === 4) return true
    rest = multiply(rest, items[i].matrix)
  }
  return Math.abs(leadingAngle(rest)) > 1e-3
}
