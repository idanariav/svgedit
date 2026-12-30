/**
 * Measure tool maths: the distance, angle and offsets between two points, the 45° constraint, and the readout
 * lines. Pure; `ext-measure` draws it and supplies the unit conversion.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/xform/measure.rs`
 * (MIT OR Apache-2.0).
 * @module measure
 * @license MIT
 */

interface Point { x: number, y: number }

export interface Measurement {
  distance: number
  /** degrees, counter-clockwise from the +x axis as on paper (the y axis points down on screen), in (-180, 180] */
  angle: number
  dx: number
  dy: number
}

export const measureSegment = (a: Point, b: Point): Measurement => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  // `0 - dy` and `+ 0` keep a horizontal line at 0° / 180° (not -0°, not -180°)
  return { distance: Math.hypot(dx, dy), angle: Math.atan2(0 - dy, dx) * 180 / Math.PI + 0, dx, dy }
}

/** The point at the same distance from `a` as `b`, on the nearest multiple of `step` degrees. */
export const constrainAngle = (a: Point, b: Point, step = 45): Point => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dist = Math.hypot(dx, dy)
  const snapped = Math.round(Math.atan2(dy, dx) / (step * Math.PI / 180)) * step * Math.PI / 180
  // keep the result exact on the axes (cos(90°) is not 0 in floating point)
  const round = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v)
  return { x: a.x + round(dist * Math.cos(snapped)), y: a.y + round(dist * Math.sin(snapped)) }
}

/**
 * The end of a `step`-constrained line from `a`: `raw` is the pointer, `snapped` where the pointer's snapping put it (the
 * same point when nothing applied). The pointer picks the step; the end then goes along it to where it meets what was
 * snapped to: the grid column / row or guide line of an axis that moved, the nearer to the pointer when both did (a
 * snapped point on the step is where they meet). VectorCraft's `end_point` snaps again along the step.
 */
export const constrainedEnd = (a: Point, raw: Point, snapped: Point, step = 45): Point => {
  const free = constrainAngle(a, raw, step)
  const length = Math.hypot(free.x - a.x, free.y - a.y)
  if (!length) return free
  const u = { x: (free.x - a.x) / length, y: (free.y - a.y) / length }
  // how far along the step each snap is met; none behind the start, none for a line the step runs beside
  const met = (['x', 'y'] as const)
    .filter((k) => snapped[k] !== raw[k] && u[k] !== 0)
    .map((k) => (snapped[k] - a[k]) / u[k])
    .filter((d) => d > 0)
    .sort((p, q) => Math.abs(p - length) - Math.abs(q - length))
  if (!met.length) return free
  return { x: a.x + u.x * met[0], y: a.y + u.y * met[0] }
}

/** Whether `p` lies on the ray from `a` through `end`. */
export const onStep = (a: Point, end: Point, p: Point): boolean => {
  const u = { x: end.x - a.x, y: end.y - a.y }
  const v = { x: p.x - a.x, y: p.y - a.y }
  return Math.abs(u.x * v.y - u.y * v.x) <= 1e-6 * Math.hypot(u.x, u.y) && u.x * v.x + u.y * v.y >= 0
}

/** @returns without trailing zeros ("12.5", "3") */
export const trimNumber = (value: number, digits = 2): string => String(Number(value.toFixed(digits)) + 0)

/**
 * The readout's lines.
 * @param toUnit px → the document's unit
 * @param unit its name
 */
export const readoutLines = (m: Measurement, toUnit: (px: number) => number, unit: string): string[] => [
  `D: ${trimNumber(toUnit(m.distance))} ${unit}`,
  `Angle: ${trimNumber(m.angle, 1)}°`,
  `Δx: ${trimNumber(toUnit(m.dx))} ${unit}`,
  `Δy: ${trimNumber(toUnit(m.dy))} ${unit}`
]
