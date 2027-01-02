/**
 * The perspective grid's model and maths: 1- or 2-point perspective, each plane a homography from plane
 * coordinates `(u, v)` (document units on the wall or floor) to the page. Pure: no DOM. The canvas side is
 * `perspective.ts`.
 *
 * A plane is `H = [c1 c2 O]` in homogeneous columns: `O` is the ground-level corner where the walls meet, and a
 * plane axis is a vanishing point scaled by `1/distance` (a receding axis, so `u` maps to
 * `O + (VP - O) u / (u + distance)`) or a direction (an axis parallel to the picture).
 *
 * - 1-point: `left` is the flat front wall, `right` the side wall receding to the vanishing point (`vpLeft`),
 *   `ground` recedes to it too.
 * - 2-point: `left` recedes to `vpLeft`, `right` to `vpRight`, verticals stay vertical, `ground` spans both.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/distort/perspective.rs`,
 * MIT OR Apache-2.0. Not ported: 3-point, the station-point camera, presets, units and plane offsets.
 *
 * @module perspective-grid
 * @license MIT
 */

export type Pt = { x: number, y: number }
export type Plane = 'left' | 'right' | 'ground'
export const PLANES: Plane[] = ['left', 'right', 'ground']

export interface PerspectiveGrid {
  kind: 1 | 2
  /** the horizon's y */
  horizon: number
  /** x of the left vanishing point (the only one in 1-point perspective) */
  vpLeft: number
  vpRight: number
  /** the ground-level corner where the walls meet */
  originX: number
  originY: number
  /** viewing distance: how fast receding axes foreshorten */
  distance: number
  /** gridline spacing, in plane units */
  cell: number
  /** horizontal extent of the planes, and the walls' height, in plane units */
  extent: number
  height: number
}

/** A homography, row major. */
export type Homography = number[]

const MAX = 4e6
const MIN_W = 1e-9
const MAX_LINES = 120

const KEYS: Array<keyof PerspectiveGrid> = ['kind', 'horizon', 'vpLeft', 'vpRight', 'originX', 'originY', 'distance', 'cell', 'extent', 'height']

/** @returns why the grid cannot be used, or true */
export const checkGrid = (g: PerspectiveGrid): true | string => {
  if (g.kind !== 1 && g.kind !== 2) return 'kind must be 1 or 2'
  if (KEYS.some((k) => !Number.isFinite(g[k]) || Math.abs(g[k]) > MAX)) return 'values must be finite'
  if (g.distance <= 0 || g.cell <= 0 || g.extent <= 0 || g.height <= 0) return 'distance, cell, extent and height must be positive'
  if (Math.abs(g.originY - g.horizon) < 1e-6) return 'the ground level must differ from the horizon'
  if (g.kind === 2 && Math.abs(g.vpRight - g.vpLeft) < 1e-6) return 'the vanishing points must differ'
  return true
}

const round = (n: number): number => Math.round(n * 1000) / 1000

/** @returns the `se:persp-grid` value */
export const formatGrid = (g: PerspectiveGrid): string => KEYS.map((k) => `${k}:${round(g[k])}`).join(';')

/** @returns the grid an `se:persp-grid` value holds, null when it holds no usable one */
export const parseGrid = (text: string | null | undefined): PerspectiveGrid | null => {
  if (!text) return null
  const values = new Map(text.split(';').map((part) => {
    const [k, v] = part.split(':')
    return [k.trim(), v === undefined || v.trim() === '' ? NaN : Number(v)]
  }))
  const g = Object.fromEntries(KEYS.map((k) => [k, values.get(k) ?? NaN])) as unknown as PerspectiveGrid
  return checkGrid(g) === true ? g : null
}

/** A grid that fits a `width` × `height` page. */
export const defaultGrid = (width: number, height: number, kind: 1 | 2 = 2): PerspectiveGrid => {
  const w = Math.max(width, 1)
  const h = Math.max(height, 1)
  const ground = 0.78 * h
  return {
    kind,
    horizon: round(0.42 * h),
    originX: (kind === 1 ? 0.3 : 0.5) * w,
    originY: ground,
    vpLeft: (kind === 1 ? 0.55 : 0.02) * w,
    vpRight: 0.98 * w,
    distance: 0.5 * w,
    cell: Math.max(Math.round(w / 30), 1),
    extent: 0.6 * w,
    height: round(ground * 0.8)
  }
}

/** The grid moved with the page's content by (dx, dy). */
export const translateGrid = (g: PerspectiveGrid, dx: number, dy: number): PerspectiveGrid => ({
  ...g, horizon: g.horizon + dy, vpLeft: g.vpLeft + dx, vpRight: g.vpRight + dx, originX: g.originX + dx, originY: g.originY + dy
})

/** The homography of `plane`, null when it is flat (no inverse). */
export const planeHomography = (g: PerspectiveGrid, plane: Plane): Homography | null => {
  const l = 1 / g.distance
  const left = [g.vpLeft * l, g.horizon * l, l]
  const x = g.kind === 1 ? [1, 0, 0] : [g.vpRight * l, g.horizon * l, l]
  const up = [0, -1, 0]
  const [u, v] = plane === 'ground'
    ? [x, left]
    : plane === 'left' ? [g.kind === 1 ? x : left, up] : [g.kind === 1 ? left : x, up]
  const h = [u[0], v[0], g.originX, u[1], v[1], g.originY, u[2], v[2], 1]
  return invertHomography(h) ? h : null
}

/** @returns where `h` sends `p`, null when that is at infinity or behind the viewer */
export const applyHomography = (h: Homography, p: Pt): Pt | null => {
  const w = h[6] * p.x + h[7] * p.y + h[8]
  if (!(w > MIN_W)) return null
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w }
}

export const invertHomography = (h: Homography): Homography | null => {
  const [a, b, c, d, e, f, g, i, j] = h
  const A = e * j - f * i
  const B = f * g - d * j
  const C = d * i - e * g
  const det = a * A + b * B + c * C
  if (!(Math.abs(det) > 1e-12)) return null
  return [A, c * i - b * j, b * f - c * e, B, a * j - c * g, c * d - a * f, C, b * g - a * i, a * e - b * d].map((n) => n / det)
}

/** @returns page point → plane coordinates, null beyond the horizon */
export const toPlane = (g: PerspectiveGrid, plane: Plane, p: Pt): Pt | null => {
  const h = planeHomography(g, plane)
  const back = h && invertHomography(h)
  return back ? applyHomography(back, p) : null
}

/** @returns plane coordinates → page point, null behind the viewer */
export const toPage = (g: PerspectiveGrid, plane: Plane, q: Pt): Pt | null => {
  const h = planeHomography(g, plane)
  return h ? applyHomography(h, q) : null
}

/** @returns the page position of the gridline intersection nearest to `p` on `plane`, null beyond the horizon */
export const snapOnPlane = (g: PerspectiveGrid, plane: Plane, p: Pt): Pt | null => {
  const q = toPlane(g, plane, p)
  return q && toPage(g, plane, { x: Math.round(q.x / g.cell) * g.cell, y: Math.round(q.y / g.cell) * g.cell })
}

/** The plane-coordinate size of `plane`. */
export const planeSize = (g: PerspectiveGrid, plane: Plane): { w: number, h: number } => ({
  w: g.extent, h: plane === 'ground' ? g.extent : g.height
})

/** The gridlines of `plane` in page space; the spacing doubles while there would be more than 120 one way. */
export const gridLines = (g: PerspectiveGrid, plane: Plane): Array<[Pt, Pt]> => {
  const h = planeHomography(g, plane)
  if (!h) return []
  const { w, h: tall } = planeSize(g, plane)
  const out: Array<[Pt, Pt]> = []
  const run = (length: number, ends: (at: number) => [Pt, Pt]) => {
    let step = g.cell
    while (length / step > MAX_LINES) step *= 2
    const count = Math.floor((length + 1e-9) / step)
    for (let i = 0; i <= count; i++) {
      const [a, b] = ends(i * step).map((q) => applyHomography(h, q))
      if (a && b) out.push([a, b])
    }
  }
  run(w, (u) => [{ x: u, y: 0 }, { x: u, y: tall }])
  run(tall, (v) => [{ x: 0, y: v }, { x: w, y: v }])
  return out
}

export type PointMap = (p: Pt) => Pt | null

type Box = { x: number, y: number, width: number, height: number }

/** `h` after the affine map of the flat box `b` onto the plane: `a` at its top left, `(sx, sy)` per unit. */
const boxThrough = (h: Homography, b: Box, a: Pt, sx: number, sy: number): PointMap =>
  (p) => applyHomography(h, { x: a.x + (p.x - b.x) * sx, y: a.y + (p.y - b.y) * sy })

/**
 * The map that puts a shape drawn flat with bounds `b` onto `plane`: the plane rectangle whose opposite corners
 * show at `b`'s top left and bottom right, so a drawn rectangle keeps the two corners it was dragged between.
 * Null when `b` reaches beyond the horizon.
 */
export const drawnMap = (g: PerspectiveGrid, plane: Plane, b: Box): PointMap | null => {
  const h = planeHomography(g, plane)
  const a = toPlane(g, plane, { x: b.x, y: b.y })
  const c = toPlane(g, plane, { x: b.x + b.width, y: b.y + b.height })
  if (!h || !a || !c || !(b.width > 0) || !(b.height > 0)) return null
  return boxThrough(h, b, a, (c.x - a.x) / b.width, (c.y - a.y) / b.height)
}

/**
 * The map that puts existing art with bounds `b` onto `plane` keeping its proportions: `b`'s top left stays where
 * it is, one scale for both plane axes, right and down on the page staying right and down there.
 */
export const keepShapeMap = (g: PerspectiveGrid, plane: Plane, b: Box): PointMap | null => {
  const h = planeHomography(g, plane)
  const tl = { x: b.x, y: b.y }
  const a = toPlane(g, plane, tl)
  const c = toPlane(g, plane, { x: b.x + b.width, y: b.y + b.height })
  if (!h || !a || !c) return null
  const wide = b.width >= b.height
  const side = wide ? b.width : b.height
  let scale = side > 0 ? Math.abs(wide ? c.x - a.x : c.y - a.y) / side : 1
  if (!(scale > 1e-12) && side > 0) scale = Math.abs(wide ? c.y - a.y : c.x - a.x) / side
  if (!(scale > 1e-12)) return null
  const step = g.cell / 100
  const along = applyHomography(h, { x: a.x + step, y: a.y })
  const across = applyHomography(h, { x: a.x, y: a.y + step })
  if (!along || !across) return null
  return boxThrough(h, b, a, along.x < tl.x ? -scale : scale, across.y < tl.y ? -scale : scale)
}

/** The map that slides art lying on `plane` by the plane-space offset between the page points `from` and `to`. */
export const slideMap = (g: PerspectiveGrid, plane: Plane, from: Pt, to: Pt, constrain = false): PointMap | null => {
  const a = toPlane(g, plane, from)
  const b = toPlane(g, plane, to)
  if (!a || !b) return null
  let dx = b.x - a.x
  let dy = b.y - a.y
  if (constrain) { // to the nearest 45° of the plane's axes
    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
    const along = dx * Math.cos(angle) + dy * Math.sin(angle)
    dx = along * Math.cos(angle)
    dy = along * Math.sin(angle)
  }
  return (p) => {
    const q = toPlane(g, plane, p)
    return q && toPage(g, plane, { x: q.x + dx, y: q.y + dy })
  }
}

export type Handle = 'vpLeft' | 'vpRight' | 'horizon' | 'origin' | 'ground' | 'extentLeft' | 'extentRight' | 'height' | 'cell'

/**
 * Where the grid's handles sit on the page. `unit` is a screen pixel in document units (the ground handle and the
 * cell handle keep clear of the origin by a few of them).
 */
export const gridHandles = (g: PerspectiveGrid, unit: number): Array<{ id: Handle, at: Pt }> => {
  const o = { x: g.originX, y: g.originY }
  const out: Array<{ id: Handle, at: Pt }> = [
    { id: 'vpLeft', at: { x: g.vpLeft, y: g.horizon } },
    { id: 'origin', at: o },
    { id: 'horizon', at: { x: g.originX, y: g.horizon } },
    { id: 'ground', at: { x: o.x, y: o.y + 24 * unit } }
  ]
  if (g.kind === 2) out.push({ id: 'vpRight', at: { x: g.vpRight, y: g.horizon } })
  const on = (id: Handle, plane: Plane, q: Pt) => {
    const at = toPage(g, plane, q)
    if (at) out.push({ id, at })
  }
  on('extentLeft', 'left', { x: g.extent, y: 0 })
  on('extentRight', 'right', { x: g.extent, y: 0 })
  on('height', 'left', { x: 0, y: g.height })
  on('cell', 'left', { x: 0, y: g.cell * cellSteps(g, unit) })
  return out
}

/** How many cells up the cell handle sits, so that it stays clear of the origin. */
export const cellSteps = (g: PerspectiveGrid, unit: number): number => Math.min(Math.max(Math.ceil(24 * unit / g.cell), 1), 1e6)

/**
 * The grid with `handle` dragged from `press` to `at`. The handle moves by as far as the pointer did, so a handle
 * shown away from its point (an off-screen vanishing point) is not pulled to the pointer. `shift`: a vanishing
 * point keeps the horizon, the origin and ground handles move along one axis, extents and height go by whole cells.
 * An invalid result gives `g` back.
 */
export const dragHandle = (g: PerspectiveGrid, handle: Handle, press: Pt, at: Pt, shift: boolean, unit: number): PerspectiveGrid => {
  let dx = at.x - press.x
  let dy = at.y - press.y
  const axis = () => {
    if (!shift) return
    if (Math.abs(dx) >= Math.abs(dy)) dy = 0
    else dx = 0
  }
  const start = gridHandles(g, unit).find((h) => h.id === handle)?.at
  const cells = (v: number) => (shift ? Math.max(Math.round(v / g.cell), 1) * g.cell : Math.max(v, g.cell))
  const moved = start && { x: start.x + dx, y: start.y + dy }
  let n = { ...g }
  switch (handle) {
    case 'vpLeft':
    case 'vpRight':
      n[handle] = g[handle] + dx
      if (!shift) n.horizon = g.horizon + dy
      break
    case 'horizon': n.horizon = g.horizon + dy; break
    case 'origin': axis(); n.originX += dx; n.originY += dy; break
    case 'ground': axis(); n = translateGrid(g, dx, dy); break
    case 'extentLeft':
    case 'extentRight': {
      const q = moved && toPlane(g, handle === 'extentLeft' ? 'left' : 'right', moved)
      if (q) n.extent = cells(q.x)
      break
    }
    case 'height': {
      const q = moved && toPlane(g, 'left', moved)
      if (q) n.height = cells(q.y)
      break
    }
    case 'cell': {
      const q = moved && toPlane(g, 'left', moved)
      if (q) n.cell = Math.max(q.y / cellSteps(g, unit), 0.5)
      break
    }
  }
  return checkGrid(n) === true ? n : g
}
