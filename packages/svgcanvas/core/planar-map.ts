/**
 * Planar map: the faces of an arrangement of shapes, the one geometry kernel behind the Pathfinder operations
 * (`pathfinder.ts`) and the Shape Builder (`shape-builder.ts`).
 *
 * Every curve of every shape is cut where it meets another curve (or itself), the pieces become the edges of a
 * planar graph, and the faces are traced from it (a doubly-connected edge list: each edge is two half-edges, the face
 * of a half-edge lies on its left). A face knows which shapes cover it (`sources`), so each Pathfinder operation is a
 * choice of faces and a merge is the outline of a set of faces — computed from the graph, not by running boolean
 * operations over and over. Curves stay curves: a piece that came from one cubic is rebuilt as a sub-curve of it, and
 * neighbouring pieces of the same cubic are joined again in an outline, so a union of circles keeps its arcs.
 *
 *  - Closed subpaths bound an area, open subpaths are only edges (a line across a shape cuts it; lines can enclose a
 *    region nothing fills, which is a face with no sources).
 *  - Fill rules are honoured per part (`evenodd` ring, `nonzero` self-overlap).
 *  - `gap` closes the dangling end of an open path onto the nearest edge within that distance with a straight bridge
 *    (the Shape Builder's gap detection).
 *  - Budgets (`MAX_CURVES`, `MAX_PAIRS`, `MAX_PIECES`) and an Euler-characteristic check turn input too large or too
 *    degenerate to trust into an error instead of a wrong answer.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/pathops` (`planar`, `pathfinder`),
 * MIT OR Apache-2.0: the planar-map construction, the "sources per face" model and the error vocabulary.
 *
 * @module planar-map
 * @license MIT
 */

export type FillRule = 'nonzero' | 'evenodd'

/** One path item of a shape (a `Path` or `CompoundPath`, in the frame all shapes share) and how it is filled. */
export interface MapPart { item: paper.Path | paper.CompoundPath, rule: FillRule }
/** A shape of the arrangement: a drawn element, or a group of them (its parts together cover what the group does). */
export interface MapShape { parts: MapPart[] }

export interface MapOptions {
  /** Close the dangling end of an open path onto an edge within this distance (0 or absent: off). */
  gap?: number
}

/** Why no map was built: the input is too large to sweep, or too degenerate to trust. */
export type MapError = 'too-complex' | 'degenerate'

export interface MapFace {
  id: number
  /** outline (outer contour and holes) as absolute path data */
  d: string
  /** unsigned area (user units²) */
  area: number
  /** the shapes covering it, ascending; empty for an area only enclosed by edges */
  sources: number[]
  bounds: [number, number, number, number]
}

export interface PlanarMap {
  faces: MapFace[]
  /** the face containing the point, or -1 */
  faceAt: (x: number, y: number) => number
  /** outline of the union of the faces (exact: shared edges vanish, curves stay curves) as one path's data; '' for none */
  outline: (faceIds: Iterable<number>) => string
  /** the faces split into groups that touch along an edge */
  components: (faceIds: Iterable<number>) => number[][]
}

export type MapResult = { map: PlanarMap } | { error: MapError }

/** Most curves taken in; more is `too-complex`. */
export const MAX_CURVES = 5000
/** Most curve pairs with overlapping bounds the sweep will intersect. */
export const MAX_PAIRS = 200_000
/** Most pieces the curves may be cut into. */
export const MAX_PIECES = 40_000

/** Points closer than this are one vertex (user units). */
const EPS = 1e-3
const T_EPS = 1e-9
/** Two edges between the same vertices that stay this close are one edge. */
const DEDUPE_TOL = 0.02

type Vals = number[]

// ---------------------------------------------------------------------------------------------------------------------
// Cubic helpers (8 values: p0, c1, c2, p3 — absolute)
// ---------------------------------------------------------------------------------------------------------------------

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** de Casteljau split at t: [left, right]. */
const split = (v: Vals, t: number): [Vals, Vals] => {
  const x01 = lerp(v[0], v[2], t); const y01 = lerp(v[1], v[3], t)
  const x12 = lerp(v[2], v[4], t); const y12 = lerp(v[3], v[5], t)
  const x23 = lerp(v[4], v[6], t); const y23 = lerp(v[5], v[7], t)
  const xa = lerp(x01, x12, t); const ya = lerp(y01, y12, t)
  const xb = lerp(x12, x23, t); const yb = lerp(y12, y23, t)
  const xm = lerp(xa, xb, t); const ym = lerp(ya, yb, t)
  return [[v[0], v[1], x01, y01, xa, ya, xm, ym], [xm, ym, xb, yb, x23, y23, v[6], v[7]]]
}

const reverseVals = (v: Vals): Vals => [v[6], v[7], v[4], v[5], v[2], v[3], v[0], v[1]]

/**
 * Move the cubic's ends onto the two vertices, each with its handle: a handle left behind would be a tiny arm pointing
 * anywhere, and the angular order at the vertex is read from it.
 */
const pin = (v: Vals, from: [number, number], to: [number, number]): void => {
  v[2] += from[0] - v[0]; v[3] += from[1] - v[1]; v[0] = from[0]; v[1] = from[1]
  v[4] += to[0] - v[6]; v[5] += to[1] - v[7]; v[6] = to[0]; v[7] = to[1]
}

/** The part of the cubic between a and b (b < a runs it backwards). */
const partOf = (v: Vals, a: number, b: number): Vals => {
  if (b < a) return reverseVals(partOf(v, b, a))
  let out = v
  if (a > 0) out = split(out, a)[1]
  if (b < 1) out = split(out, a >= 1 ? 1 : (b - a) / (1 - a))[0]
  return out
}

const pointAt = (v: Vals, t: number): [number, number] => {
  const s = 1 - t
  const a = s * s * s; const b = 3 * s * s * t; const c = 3 * s * t * t; const d = t * t * t
  return [a * v[0] + b * v[2] + c * v[4] + d * v[6], a * v[1] + b * v[3] + c * v[5] + d * v[7]]
}

const derivAt = (v: Vals, t: number): [number, number] => {
  const s = 1 - t
  const a = 3 * s * s; const b = 6 * s * t; const c = 3 * t * t
  return [
    a * (v[2] - v[0]) + b * (v[4] - v[2]) + c * (v[6] - v[4]),
    a * (v[3] - v[1]) + b * (v[5] - v[3]) + c * (v[7] - v[5])
  ]
}

/** ∫ (x dy − y dx) / 2 along the cubic (3-point Gauss-Legendre is exact for this degree-5 integrand). */
const GL_T = [0.5 - Math.sqrt(0.6) / 2, 0.5, 0.5 + Math.sqrt(0.6) / 2]
const GL_W = [5 / 18, 8 / 18, 5 / 18]
const areaTerm = (v: Vals): number => {
  let sum = 0
  for (let i = 0; i < 3; i++) {
    const [x, y] = pointAt(v, GL_T[i])
    const [dx, dy] = derivAt(v, GL_T[i])
    sum += GL_W[i] * (x * dy - y * dx)
  }
  return sum / 2
}

const hullBounds = (v: Vals): [number, number, number, number] => [
  Math.min(v[0], v[2], v[4], v[6]), Math.min(v[1], v[3], v[5], v[7]),
  Math.max(v[0], v[2], v[4], v[6]), Math.max(v[1], v[3], v[5], v[7])
]

const isDegenerate = (v: Vals): boolean => {
  const [x0, y0, x1, y1] = hullBounds(v)
  return x1 - x0 < EPS && y1 - y0 < EPS
}

const isLine = (v: Vals): boolean => {
  const dx = v[6] - v[0]; const dy = v[7] - v[1]
  const len = Math.hypot(dx, dy)
  if (len < 1e-12) return false
  for (const [px, py] of [[v[2], v[3]], [v[4], v[5]]]) {
    const along = ((px - v[0]) * dx + (py - v[1]) * dy) / (len * len)
    const off = Math.abs((px - v[0]) * dy - (py - v[1]) * dx) / len
    if (off > 1e-6 || along < -1e-9 || along > 1 + 1e-9) return false
  }
  return true
}

/** Distance from (x, y) to the cubic and the parameter of the nearest point (sampled, then refined). */
const nearest = (v: Vals, x: number, y: number): { t: number, dist: number } => {
  const N = 32
  let best = 0; let bestD = Infinity
  for (let i = 0; i <= N; i++) {
    const [px, py] = pointAt(v, i / N)
    const d = Math.hypot(px - x, py - y)
    if (d < bestD) { bestD = d; best = i / N }
  }
  let lo = Math.max(0, best - 1 / N); let hi = Math.min(1, best + 1 / N)
  const dist = (t: number): number => { const [px, py] = pointAt(v, t); return Math.hypot(px - x, py - y) }
  for (let i = 0; i < 40; i++) {
    const m1 = lo + (hi - lo) / 3; const m2 = hi - (hi - lo) / 3
    if (dist(m1) < dist(m2)) hi = m2
    else lo = m1
  }
  const t = (lo + hi) / 2
  return { t, dist: dist(t) }
}

/** Largest distance from the sampled points of `a` to the curve `b`. */
const deviation = (a: Vals, b: Vals): number => {
  let worst = 0
  for (let i = 1; i < 8; i++) {
    const [x, y] = pointAt(a, i / 8)
    worst = Math.max(worst, nearest(b, x, y).dist)
  }
  return worst
}

// ---------------------------------------------------------------------------------------------------------------------
// Graph
// ---------------------------------------------------------------------------------------------------------------------

/** the cubic an edge was cut from, and the parameter range it covers (null: a bridge, or a straight edge of no origin) */
interface Origin { key: number, t0: number, t1: number }
interface Edge { v0: number, v1: number, vals: Vals, origin: Origin | null }

/** Vertices, merged when closer than EPS. */
class Vertices {
  pts: Array<[number, number]> = []
  private cells = new Map<string, number[]>()
  private cs = EPS * 4

  find (x: number, y: number): number {
    const cx = Math.floor(x / this.cs); const cy = Math.floor(y / this.cs)
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const id of this.cells.get(`${cx + i},${cy + j}`) ?? []) {
          const p = this.pts[id]
          if (Math.abs(p[0] - x) <= EPS && Math.abs(p[1] - y) <= EPS) return id
        }
      }
    }
    const id = this.pts.length
    this.pts.push([x, y])
    const key = `${cx},${cy}`
    const list = this.cells.get(key)
    if (list) list.push(id)
    else this.cells.set(key, [id])
    return id
  }
}

interface Dcel {
  /** the outgoing half-edges of each vertex, counter-clockwise */
  out: number[][]
  /** index of a half-edge in `out[origin]` */
  pos: number[]
  cycleOf: number[]
  cycles: number[][]
}

/** How far the edge gets from its start. */
const reach = (v: Vals): number => {
  let far = 0
  for (let i = 1; i <= 8; i++) {
    const [x, y] = pointAt(v, i / 8)
    far = Math.max(far, Math.hypot(x - v[0], y - v[1]))
  }
  return far
}

/** From the start of the edge to where it first gets `dist` away. */
const chordAt = (v: Vals, dist: number): [number, number] => {
  const away = (t: number): number => { const [x, y] = pointAt(v, t); return Math.hypot(x - v[0], y - v[1]) }
  let hi = 1
  for (let i = 1; i <= 8; i++) if (away(i / 8) >= dist) { hi = i / 8; break }
  let lo = 0
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (away(mid) < dist) lo = mid
    else hi = mid
  }
  const [x, y] = pointAt(v, hi)
  return [x - v[0], y - v[1]]
}

/** Trace the cycles of the graph: the face of a half-edge is on its left, the next half-edge turns as far left as it can. */
const buildDcel = (edges: Edge[], vertexCount: number): Dcel => {
  const out: number[][] = Array.from({ length: vertexCount }, () => [])
  edges.forEach((e, i) => { out[e.v0].push(2 * i); out[e.v1].push(2 * i + 1) })
  const valsOf = (he: number): Vals => (he & 1 ? reverseVals(edges[he >> 1].vals) : edges[he >> 1].vals)
  for (const list of out) {
    if (list.length < 3) continue
    // edges that do not cross keep their order all the way out, so it is read a little way along them rather than
    // from their tangents, which are equal where two curves touch
    const dist = 0.3 * Math.min(...list.map((he) => reach(valsOf(he))))
    const angle = new Map(list.map((he) => {
      const [dx, dy] = chordAt(valsOf(he), dist)
      return [he, Math.atan2(dy, dx)]
    }))
    list.sort((a, b) => angle.get(a)! - angle.get(b)!)
  }
  const pos: number[] = new Array(edges.length * 2).fill(0)
  for (const list of out) list.forEach((he, i) => { pos[he] = i })
  const originOf = (he: number): number => (he & 1 ? edges[he >> 1].v1 : edges[he >> 1].v0)
  const next = (he: number): number => {
    const t = he ^ 1
    const list = out[originOf(t)]
    return list[(pos[t] - 1 + list.length) % list.length]
  }
  const cycleOf: number[] = new Array(edges.length * 2).fill(-1)
  const cycles: number[][] = []
  for (let start = 0; start < cycleOf.length; start++) {
    if (cycleOf[start] >= 0) continue
    const cycle: number[] = []
    let he = start
    do {
      cycleOf[he] = cycles.length
      cycle.push(he)
      he = next(he)
    } while (he !== start)
    cycles.push(cycle)
  }
  return { out, pos, cycleOf, cycles }
}

const format = (n: number): string => String(+n.toFixed(4))

// ---------------------------------------------------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------------------------------------------------

interface SourceCurve { vals: Vals, curve: paper.Curve }

const curveVals = (c: paper.Curve): Vals => [
  c.point1.x, c.point1.y,
  c.point1.x + c.handle1.x, c.point1.y + c.handle1.y,
  c.point2.x + c.handle2.x, c.point2.y + c.handle2.y,
  c.point2.x, c.point2.y
]

const childPaths = (item: paper.Path | paper.CompoundPath): paper.Path[] =>
  ('children' in item && item.children ? [...item.children] : [item]) as paper.Path[]

/**
 * A point well inside the face: on a few horizontal scanlines across its outline, the middle of the stretch that keeps
 * furthest from it (paper's own `interiorPoint` may land on the outline of a concave face, which then counts as inside
 * every neighbour). The scanlines run between the heights of the outline's vertices, so none runs along a horizontal
 * edge (an L-shaped face has one at half its height). The outline is read as short chords, which only moves the
 * crossings by far less than the stretch is wide.
 */
const insidePoint = (rings: Vals[][], bounds: [number, number, number, number]): [number, number] => {
  const CHORDS = 12
  const heights = [...new Set([bounds[1], bounds[3], ...rings.flatMap((ring) => ring.map((v) => v[1]))])].sort((a, b) => a - b)
  const bands = heights.slice(1).map((hi, i) => [heights[i], hi]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))
  // how far the best point is from the outline, sideways or up and down
  let best = { room: -1, x: (bounds[0] + bounds[2]) / 2, y: (bounds[1] + bounds[3]) / 2 }
  for (const f of [0.5, 0.37, 0.63, 0.21, 0.79]) {
    for (const [lo, hi] of bands) {
      const y = lo + (hi - lo) * f
      const upDown = Math.min(y - lo, hi - y)
      // tallest band first: no later one has more room up and down
      if (upDown <= best.room) break
      const xs: number[] = []
      for (const ring of rings) {
        for (const v of ring) {
          let [px, py] = [v[0], v[1]]
          for (let i = 1; i <= CHORDS; i++) {
            const [qx, qy] = pointAt(v, i / CHORDS)
            if ((py <= y) !== (qy <= y)) xs.push(px + ((y - py) / (qy - py)) * (qx - px))
            px = qx; py = qy
          }
        }
      }
      if (xs.length < 2 || xs.length % 2) continue
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const room = Math.min((xs[i + 1] - xs[i]) / 2, upDown)
        if (room > best.room) best = { room, x: (xs[i] + xs[i + 1]) / 2, y }
      }
    }
    // a sixth of the face's width is clear of every edge: no need to look further
    if (best.room > (bounds[2] - bounds[0]) / 6) break
  }
  return [best.x, best.y]
}

/** Two edges between the same vertices are one edge when they stay this close. */
const sameGeometry = (a: Vals, b: Vals): boolean => deviation(a, b) < DEDUPE_TOL && deviation(b, a) < DEDUPE_TOL

/** A piece of an outline: its geometry and, when it was cut from a cubic, the cubic and the parameters it runs between. */
interface Piece { vals: Vals, origin: { key: number, a: number, b: number } | null }

/** Bridge the dangling end of every open path to the nearest other edge within `gap`; returns the edges to use. */
const closeGaps = (edges: Edge[], vertices: Vertices, gap: number): Edge[] => {
  const list = [...edges]
  const degree = (v: number): number => list.reduce((n, e) => n + (e.v0 === v ? 1 : 0) + (e.v1 === v ? 1 : 0), 0)
  const ends = new Set<number>()
  const count = new Map<number, number>()
  for (const e of edges) {
    count.set(e.v0, (count.get(e.v0) ?? 0) + 1)
    count.set(e.v1, (count.get(e.v1) ?? 0) + 1)
  }
  for (const [v, n] of count) if (n === 1) ends.add(v)
  for (const v of ends) {
    if (degree(v) !== 1) continue
    const [vx, vy] = vertices.pts[v]
    let best: { dist: number, at: number, t: number } | null = null
    list.forEach((e, at) => {
      if (e.v0 === v || e.v1 === v) return
      const hit = nearest(e.vals, vx, vy)
      if (hit.dist <= gap && (!best || hit.dist < best.dist)) best = { dist: hit.dist, at, t: hit.t }
    })
    if (!best) continue
    const { at, t } = best as { dist: number, at: number, t: number }
    const target = list[at]
    const [tx, ty] = pointAt(target.vals, t)
    let tv: number
    if (Math.hypot(tx - vertices.pts[target.v0][0], ty - vertices.pts[target.v0][1]) <= EPS) tv = target.v0
    else if (Math.hypot(tx - vertices.pts[target.v1][0], ty - vertices.pts[target.v1][1]) <= EPS) tv = target.v1
    else {
      tv = vertices.find(tx, ty)
      const [a, b] = split(target.vals, t)
      pin(a, vertices.pts[target.v0], vertices.pts[tv])
      pin(b, vertices.pts[tv], vertices.pts[target.v1])
      const o = target.origin
      const mid = o ? lerp(o.t0, o.t1, t) : 0
      list[at] = { v0: target.v0, v1: tv, vals: a, origin: o ? { key: o.key, t0: o.t0, t1: mid } : null }
      list.push({ v0: tv, v1: target.v1, vals: b, origin: o ? { key: o.key, t0: mid, t1: o.t1 } : null })
    }
    if (tv === v) continue
    const [bx, by] = vertices.pts[tv]
    list.push({ v0: v, v1: tv, vals: [vx, vy, vx, vy, bx, by, bx, by], origin: null })
  }
  return list
}

/**
 * Build the planar map of `shapes` (any number, back to front: `sources` indexes them).
 * @param scope the paper scope the items belong to
 */
export const buildPlanarMap = (shapes: MapShape[], scope: paper.PaperScope, options: MapOptions = {}): MapResult => {
  // 1. the curves ------------------------------------------------------------------------------------------------------
  const curves: SourceCurve[] = []
  for (const shape of shapes) {
    for (const part of shape.parts) {
      for (const path of childPaths(part.item)) {
        for (const curve of path.curves) {
          const vals = curveVals(curve)
          if (vals.some((n) => !Number.isFinite(n))) return { error: 'degenerate' }
          if (!isDegenerate(vals)) curves.push({ vals, curve })
        }
      }
    }
  }
  if (curves.length > MAX_CURVES) return { error: 'too-complex' }

  // 2. where the curves meet -------------------------------------------------------------------------------------------
  const cuts: number[][] = curves.map(() => [])
  const bounds = curves.map((c) => hullBounds(c.vals))
  const order = curves.map((_, i) => i).sort((a, b) => bounds[a][0] - bounds[b][0])
  const timeOn = (i: number, x: number, y: number): number => {
    const t = curves[i].curve.getTimeOf(new scope.Point(x, y)) as number | null
    return t ?? nearest(curves[i].vals, x, y).t
  }
  /** cut curve `j` where an end of curve `i` lies on it */
  const endOn = (i: number, j: number): void => {
    const v = curves[i].vals
    const w = curves[j].vals
    const b = bounds[j]
    for (const [x, y] of [[v[0], v[1]], [v[6], v[7]]]) {
      if (x < b[0] - EPS || x > b[2] + EPS || y < b[1] - EPS || y > b[3] + EPS) continue
      // a shared end needs no cut
      if (Math.hypot(x - w[0], y - w[1]) <= EPS || Math.hypot(x - w[6], y - w[7]) <= EPS) continue
      const hit = nearest(w, x, y)
      if (hit.dist <= EPS) cuts[j].push(hit.t)
    }
  }
  let pairs = 0
  for (let a = 0; a < order.length; a++) {
    const i = order[a]
    for (let b = a + 1; b < order.length; b++) {
      const j = order[b]
      if (bounds[j][0] > bounds[i][2] + EPS) break
      if (bounds[j][1] > bounds[i][3] + EPS || bounds[j][3] < bounds[i][1] - EPS) continue
      if (++pairs > MAX_PAIRS) return { error: 'too-complex' }
      for (const loc of curves[i].curve.getIntersections(curves[j].curve)) {
        const { x, y } = loc.point
        cuts[i].push(timeOn(i, x, y))
        cuts[j].push(timeOn(j, x, y))
      }
      // paper can miss a curve that only touches another where it ends: cut there too
      endOn(i, j)
      endOn(j, i)
    }
  }
  // a cubic that loops crosses itself: paper reports that as the intersections of a curve with itself
  curves.forEach((c, i) => {
    for (const loc of c.curve.getIntersections(c.curve)) cuts[i].push(loc.time!, loc.intersection.time!)
  })

  // 3. cut them into edges ---------------------------------------------------------------------------------------------
  const vertices = new Vertices()
  let edges: Edge[] = []
  const byPair = new Map<string, number[]>()
  for (let i = 0; i < curves.length; i++) {
    const vals = curves[i].vals
    const times: number[] = [0]
    for (const t of [...cuts[i].filter((c) => c > T_EPS && c < 1 - T_EPS).sort((a, b) => a - b), 1]) {
      // drop a cut that leaves nothing behind it; two cuts at one point with a loop between them are both kept
      if (t < 1 && isDegenerate(partOf(vals, times[times.length - 1], t))) continue
      times.push(t)
    }
    for (let k = 0; k + 1 < times.length; k++) {
      const piece = partOf(vals, times[k], times[k + 1])
      const v0 = vertices.find(piece[0], piece[1])
      const v1 = vertices.find(piece[6], piece[7])
      pin(piece, vertices.pts[v0], vertices.pts[v1])
      // two cuts a hair apart can merge into one vertex: what is between them is no loop
      if (v0 === v1 && isDegenerate(piece)) continue
      const key = v0 < v1 ? `${v0}|${v1}` : `${v1}|${v0}`
      const same = byPair.get(key)
      if (same?.some((n) => sameGeometry(edges[n].vals, piece))) continue
      if (same) same.push(edges.length)
      else byPair.set(key, [edges.length])
      edges.push({ v0, v1, vals: piece, origin: { key: i, t0: times[k], t1: times[k + 1] } })
    }
    if (edges.length > MAX_PIECES) return { error: 'too-complex' }
  }

  // 4. close gaps ------------------------------------------------------------------------------------------------------
  if (options.gap && options.gap > 0) edges = closeGaps(edges, vertices, options.gap)

  // 5. faces: trace, drop what has one face on both sides (dangling lines, bridges), trace again -------------------------
  let dcel = buildDcel(edges, vertices.pts.length)
  const keep = edges.filter((_, i) => dcel.cycleOf[2 * i] !== dcel.cycleOf[2 * i + 1])
  if (keep.length !== edges.length) {
    edges = keep
    dcel = buildDcel(edges, vertices.pts.length)
  }
  const { out, pos, cycleOf, cycles } = dcel
  const originOf = (he: number): number => (he & 1 ? edges[he >> 1].v1 : edges[he >> 1].v0)
  const valsOfHe = (he: number): Vals => (he & 1 ? reverseVals(edges[he >> 1].vals) : edges[he >> 1].vals)

  // Euler's formula must hold (cycles = E - V + 2C); if it does not, the angular order broke somewhere
  const parent = vertices.pts.map((_, i) => i)
  const root = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x] } return x }
  for (const e of edges) parent[root(e.v0)] = root(e.v1)
  const used = new Set<number>()
  for (const e of edges) { used.add(e.v0); used.add(e.v1) }
  const components = new Set([...used].map(root)).size
  if (cycles.length !== edges.length - used.size + 2 * components) return { error: 'degenerate' }

  /** Half-edges as one closed subpath; neighbouring pieces cut from one cubic are joined again. */
  const ringData = (ring: number[]): string => {
    let pieces: Piece[] = ring.map((he) => {
      const e = edges[he >> 1]
      const o = e.origin
      return {
        vals: valsOfHe(he),
        origin: o ? (he & 1 ? { key: o.key, a: o.t1, b: o.t0 } : { key: o.key, a: o.t0, b: o.t1 }) : null
      }
    })
    const joins = (p: Piece, q: Piece): boolean => !!p.origin && !!q.origin && p.origin.key === q.origin.key &&
      Math.sign(p.origin.b - p.origin.a) === Math.sign(q.origin.b - q.origin.a) && Math.abs(p.origin.b - q.origin.a) < 1e-9
    const join = (p: Piece, q: Piece): Piece => {
      const o = { key: p.origin!.key, a: p.origin!.a, b: q.origin!.b }
      const vals = partOf(curves[o.key].vals, o.a, o.b)
      vals[0] = p.vals[0]; vals[1] = p.vals[1]; vals[6] = q.vals[6]; vals[7] = q.vals[7]
      return { vals, origin: o }
    }
    // start the ring where a run of one cubic begins, so the last piece never continues the first
    for (let k = 0; k < pieces.length && pieces.length > 1 && joins(pieces[pieces.length - 1], pieces[0]); k++) {
      pieces = [pieces[pieces.length - 1], ...pieces.slice(0, -1)]
    }
    const merged: Piece[] = []
    for (const p of pieces) {
      const last = merged[merged.length - 1]
      if (last && joins(last, p)) merged[merged.length - 1] = join(last, p)
      else merged.push(p)
    }
    let d = `M${format(merged[0].vals[0])} ${format(merged[0].vals[1])}`
    for (const { vals: v } of merged) {
      d += isLine(v) ? `L${format(v[6])} ${format(v[7])}` : `C${format(v[2])} ${format(v[3])} ${format(v[4])} ${format(v[5])} ${format(v[6])} ${format(v[7])}`
    }
    return d + 'Z'
  }

  const cycleArea = cycles.map((c) => c.reduce((s, he) => s + areaTerm(valsOfHe(he)), 0))
  const MIN_CYCLE = 1e-9
  const outers: number[] = []
  const inners: number[] = []
  cycleArea.forEach((a, i) => { if (a > MIN_CYCLE) outers.push(i); else if (a < -MIN_CYCLE) inners.push(i) })

  // 6. a hole belongs to the smallest outer boundary around it -----------------------------------------------------------
  const cycleBounds = cycles.map((c) => c.reduce<[number, number, number, number]>((b, he) => {
    const h = hullBounds(valsOfHe(he))
    return [Math.min(b[0], h[0]), Math.min(b[1], h[1]), Math.max(b[2], h[2]), Math.max(b[3], h[3])]
  }, [Infinity, Infinity, -Infinity, -Infinity]))
  const hostOf = new Map<number, number>()
  const holesOf = new Map<number, number[]>()
  const cyclePaths = new Map<number, paper.Path>()
  const cyclePath = (c: number): paper.Path => {
    let p = cyclePaths.get(c)
    if (!p) {
      p = new scope.Path({ pathData: ringData(cycles[c]), insert: false })
      cyclePaths.set(c, p)
    }
    return p
  }
  const compOf = (c: number): number => root(originOf(cycles[c][0]))
  for (const h of inners) {
    const [px, py] = vertices.pts[originOf(cycles[h][0])]
    const comp = compOf(h)
    let best = -1
    for (const o of outers) {
      const b = cycleBounds[o]
      if (px < b[0] || px > b[2] || py < b[1] || py > b[3]) continue
      if (cycleArea[o] <= -cycleArea[h] || compOf(o) === comp) continue
      if (best >= 0 && cycleArea[o] >= cycleArea[best]) continue
      if (cyclePath(o).contains(new scope.Point(px, py))) best = o
    }
    if (best >= 0) {
      hostOf.set(h, best)
      const list = holesOf.get(best)
      if (list) list.push(h)
      else holesOf.set(best, [h])
    }
  }

  // 7. the faces and the shapes covering them ---------------------------------------------------------------------------
  const areaItems = shapes.map((shape) => shape.parts.flatMap((part) => {
    const closed = childPaths(part.item).filter((p) => p.closed)
    if (!closed.length) return []
    const item = new scope.CompoundPath({ children: closed.map((p) => p.clone({ insert: false })), fillRule: part.rule, insert: false })
    return [{ item, bounds: item.bounds }]
  }))
  const faces: MapFace[] = []
  const faceItems = new Map<number, paper.CompoundPath>()
  /** a face's outline as a paper item, for hit tests (built on first use: a drawing has far more faces than hovers) */
  const faceItem = (f: MapFace): paper.CompoundPath => {
    let item = faceItems.get(f.id)
    if (!item) {
      item = new scope.CompoundPath({ pathData: f.d, insert: false })
      faceItems.set(f.id, item)
    }
    return item
  }
  const faceOfOuter = new Map<number, number>()
  for (const o of outers) {
    const members = [o, ...(holesOf.get(o) ?? [])]
    const d = members.map((c) => ringData(cycles[c])).join('')
    const [px, py] = insidePoint(members.map((c) => cycles[c].map(valsOfHe)), cycleBounds[o])
    const probe = new scope.Point(px, py)
    const sources: number[] = []
    areaItems.forEach((parts, s) => {
      if (parts.some((p) => p.bounds.contains(probe) && p.item.contains(probe))) sources.push(s)
    })
    faceOfOuter.set(o, faces.length)
    faces.push({ id: faces.length, d, area: members.reduce((s, c) => s + cycleArea[c], 0), sources, bounds: cycleBounds[o] })
  }
  /** the face on the left of a half-edge (-1: outside everything) */
  const faceOfHe = cycleOf.map((c) => faceOfOuter.get(c) ?? faceOfOuter.get(hostOf.get(c) ?? -1) ?? -1)

  // 8. outlines of sets of faces ----------------------------------------------------------------------------------------
  const outline = (faceIds: Iterable<number>): string => {
    const inSet = new Set(faceIds)
    if (!inSet.size) return ''
    const inside = (he: number): boolean => faceOfHe[he] >= 0 && inSet.has(faceOfHe[he])
    const isBoundary = (he: number): boolean => inside(he) && !inside(he ^ 1)
    const seen = new Set<number>()
    let d = ''
    for (let start = 0; start < faceOfHe.length; start++) {
      if (seen.has(start) || !isBoundary(start)) continue
      const ring: number[] = []
      let he = start
      do {
        seen.add(he)
        ring.push(he)
        const t = he ^ 1
        const list = out[originOf(t)]
        let k = pos[t]
        let found = -1
        for (let step = 0; step < list.length; step++) {
          k = (k - 1 + list.length) % list.length
          if (isBoundary(list[k])) { found = list[k]; break }
        }
        if (found < 0) return ''
        he = found
      } while (he !== start && !seen.has(he))
      if (he !== start) return ''
      d += ringData(ring)
    }
    return d
  }

  const componentsOf = (faceIds: Iterable<number>): number[][] => {
    const ids = [...new Set(faceIds)]
    const uf = new Map<number, number>(ids.map((id) => [id, id]))
    const find = (x: number): number => { let r = x; while (uf.get(r) !== r) r = uf.get(r)!; return r }
    for (let he = 0; he < faceOfHe.length; he++) {
      const a = faceOfHe[he]; const b = faceOfHe[he ^ 1]
      if (a >= 0 && b >= 0 && a !== b && uf.has(a) && uf.has(b)) uf.set(find(a), find(b))
    }
    const groups = new Map<number, number[]>()
    for (const id of ids) {
      const r = find(id)
      const list = groups.get(r)
      if (list) list.push(id)
      else groups.set(r, [id])
    }
    return [...groups.values()]
  }

  const faceAt = (x: number, y: number): number => {
    const pt = new scope.Point(x, y)
    for (const f of faces) {
      const b = f.bounds
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue
      if (faceItem(f).contains(pt)) return f.id
    }
    return -1
  }

  return { map: { faces, faceAt, outline, components: componentsOf } }
}
