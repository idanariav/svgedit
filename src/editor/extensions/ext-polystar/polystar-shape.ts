// polystar-shape.ts — Star and polygon geometry: the canonical vertices, and the frame a drawn shape's points put them in
/**
 * A star or polygon is its `points`. Its parameters (`sides`, `point`, `starRadiusMultiplier`, `radialshift`) say which
 * canonical shape, of radius 1 about the origin, those points are an affine image of. That image (the frame) is read from
 * the points themselves, never from a stored centre or radius: every move, resize and flip rewrites the points and knows
 * nothing of those, so a shape rebuilt from them lost what had been done to it.
 * The idea is VectorCraft's live shape (parameters plus a placement transform, `crates/doc/src/node/live_shape.rs`).
 */

export interface Point { x: number, y: number }
/** x' = a x + c y + e, y' = b x + d y + f */
export interface Frame { a: number, b: number, c: number, d: number, e: number, f: number }
export interface StarParams { points: number, multiplier: number, shift: number, orient: string | null }

const bounded = (value: unknown, min: number, fallback: number): number => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && String(value).trim() !== '' ? Math.min(Math.max(n, min), 1000) : fallback
}

/** A typed number of sides, held to what a polygon can have. */
export const polygonSides = (value: unknown): number => bounded(value, 3, 3)
/** A typed number of star points. */
export const starPoints = (value: unknown): number => bounded(value, 2, 2)
/** A typed pointiness (outer radius over inner radius). */
export const starMultiplier = (value: unknown): number => Number(value) > 0 ? Number(value) : 1

const at = (angle: number, radius: number): Point => ({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) })

/** A regular polygon's corners, the first at angle 0. */
export const polygonVertices = (sides: number, radius = 1): Point[] =>
  Array.from({ length: sides }, (_, i) => at((2 * Math.PI * i) / sides, radius))

/** The radius of a polygon of `sides` sides of length 1. */
export const radiusOfSide = (sides: number): number => 1 / (2 * Math.sin(Math.PI / sides))

/** A star's corners: a tip and an inner corner in turn, from the first tip. */
export const starVertices = ({ points, multiplier, shift, orient }: StarParams): Point[] => {
  const turn = orient === 'point' ? -Math.PI / 2 : orient === 'edge' ? Math.PI / points - Math.PI / 2 : 0
  return Array.from({ length: points }, (_, i) => {
    const angle = (2 * Math.PI * i) / points + turn
    return [at(angle, 1), at(angle + Math.PI / points + shift, 1 / multiplier)]
  }).flat()
}

const centroid = (list: Point[]): Point => ({
  x: list.reduce((sum, p) => sum + p.x, 0) / list.length,
  y: list.reduce((sum, p) => sum + p.y, 0) / list.length
})

/**
 * The affine map that takes `canon` onto `actual`, vertex by vertex (least squares). Null when the two do not pair up or
 * the shape is flat.
 */
const fitFrame = (actual: Point[], canon: Point[]): Frame | null => {
  if (actual.length !== canon.length) return null
  const t = centroid(actual)
  const o = centroid(canon)
  let xx = 0; let xy = 0; let yy = 0; let ux = 0; let uy = 0; let vx = 0; let vy = 0
  canon.forEach((c, i) => {
    const x = c.x - o.x
    const y = c.y - o.y
    const u = actual[i].x - t.x
    const v = actual[i].y - t.y
    xx += x * x; xy += x * y; yy += y * y
    ux += u * x; uy += u * y; vx += v * x; vy += v * y
  })
  const det = xx * yy - xy * xy
  if (!(det > 1e-9 * (xx + yy) ** 2)) return null
  const a = (ux * yy - uy * xy) / det
  const c = (uy * xx - ux * xy) / det
  const b = (vx * yy - vy * xy) / det
  const d = (vy * xx - vx * xy) / det
  return { a, b, c, d, e: t.x - a * o.x - c * o.y, f: t.y - b * o.x - d * o.y }
}

/** The numbers of a `points` value, paired. */
export const parsePoints = (value: string): Point[] => {
  const numbers = (value.match(/[-+]?(\d*\.\d+|\d+\.?)(e[-+]?\d+)?/gi) ?? []).map(Number)
  return Array.from({ length: Math.floor(numbers.length / 2) }, (_, i) => ({ x: numbers[2 * i], y: numbers[2 * i + 1] }))
}

/**
 * The frame the points `actual` put the canonical shape `canon` in. The tool writes the first `repeat` corners again at
 * the end, to close the outline. Points that are no image of the shape (saved flat, or edited by another program) give
 * an upright frame about their middle, of their mean radius.
 */
export const frameOf = (actual: Point[], canon: Point[], repeat: number): { frame: Frame, fitted: boolean } | null => {
  const corners = actual.length === canon.length + repeat ? actual.slice(0, canon.length) : actual
  if (!corners.length) return null
  const fit = fitFrame(corners, canon)
  if (fit) return { frame: fit, fitted: true }
  const t = centroid(corners)
  const r = corners.reduce((sum, p) => sum + Math.hypot(p.x - t.x, p.y - t.y), 0) / corners.length
  return { frame: { a: r, b: 0, c: 0, d: r, e: t.x, f: t.y }, fitted: false }
}

/** The `points` value of the shape `vertices` in `frame`, closed by writing the first `repeat` corners again. */
export const pointsValue = (vertices: Point[], frame: Frame, repeat: number): string =>
  [...vertices, ...vertices.slice(0, repeat)]
    .map((p) => `${frame.a * p.x + frame.c * p.y + frame.e},${frame.b * p.x + frame.d * p.y + frame.f} `)
    .join('')
