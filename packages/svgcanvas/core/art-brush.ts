/**
 * Art and pattern brush geometry: artwork bent along a path by arc length.
 *
 * Art coordinates `(x, y)` map to the path point at arc length `s(x)`, offset by `(y - centre) · cross` along the
 * path's left normal. Art outlines are flattened and subdivided first so long straight edges bend with the path
 * instead of cutting chords. An **art brush** stretches one copy of the art over the whole path; a **pattern
 * brush** tiles it along each straight run of the path (a corner starts a new run, so tiles never straddle one).
 *
 * The bent art is written as fitted cubics where it is smooth (`polyline-fit.ts`) and as lines where it has corners.
 *
 * This module is pure geometry (path data in, path data out); `art-brush-canvas.js` owns the elements.
 * A pattern brush also has the corners and the ends of the path (`CornerSource`, `PatternParts`): at each corner a tile of its
 * own (outer: the path turns away from the tile's +y side, inner: towards it) or one of four **automatic** corners made from
 * the side tile (centred on the corner, two halves between the sides, two sliced on the corner's diagonal like a mitred
 * frame, or two overlapping); a start and an end tile at the ends of an open path.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/brush/src/warp.rs` and `track.rs`
 * (`Track`, `art`, `pattern`), MIT OR Apache-2.0.
 *
 * @module art-brush
 * @license MIT
 */

import { parseAnchors, anchorBBox, CLOSE_TOL } from './anchor-path.ts'
import { flatten } from './width-outline.ts'
import { fitPolyline } from './polyline-fit.ts'
import type { Pt } from './anchor-path.ts'

interface Poly { pts: Pt[], closed: boolean }

/** Turn angle (degrees) above which a vertex of the path is a corner: tangents are blended across the rest. */
const CORNER_DEG = 30
/** Longest mapped segment (document units). */
const MAX_SEG = 1.5
/** Hard cap on subdivisions of one art segment. */
const MAX_SUB = 4000
/** Flatness of the path the art follows. */
const TRACK_TOL = 0.05
const EPS = 1e-9

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
const unit = (v: Pt): Pt => {
  const l = Math.hypot(v.x, v.y)
  return l < 1e-12 ? { x: 1, y: 0 } : { x: v.x / l, y: v.y / l }
}
const normalOf = (t: Pt): Pt => ({ x: -t.y, y: t.x })

// ---------------------------------------------------------------------------
// Tracks: arc-length parameterised polylines
// ---------------------------------------------------------------------------

export interface Track {
  /** vertices; a closed track repeats its first vertex at the end */
  verts: Pt[]
  /** arc length at each vertex */
  cum: number[]
  closed: boolean
  /** unit direction of each segment */
  dirs: Pt[]
  /** smoothed unit tangent at each vertex */
  tangents: Pt[]
  /** whether each vertex is a corner (open ends never are) */
  corner: boolean[]
  length: number
}

export const makeTrack = (input: Pt[], closedIn: boolean): Track | null => {
  const verts: Pt[] = []
  for (const p of input) if (!verts.length || dist(verts[verts.length - 1], p) >= EPS) verts.push(p)
  if (closedIn && verts.length > 2 && dist(verts[0], verts[verts.length - 1]) < EPS) verts.pop()
  if (verts.length < 2) return null
  const closed = closedIn && verts.length > 2
  if (closed) verts.push(verts[0])
  const nseg = verts.length - 1
  const dirs: Pt[] = []
  const cum = [0]
  for (let i = 0; i < nseg; i++) {
    dirs.push(unit({ x: verts[i + 1].x - verts[i].x, y: verts[i + 1].y - verts[i].y }))
    cum.push(cum[i] + dist(verts[i], verts[i + 1]))
  }
  const tangents: Pt[] = []
  const corner: boolean[] = []
  const cosLimit = Math.cos((CORNER_DEG * Math.PI) / 180)
  for (let i = 0; i <= nseg; i++) {
    const a = i > 0 ? dirs[i - 1] : closed ? dirs[nseg - 1] : null
    const b = i < nseg ? dirs[i] : closed ? dirs[0] : null
    if (a && b) {
      corner.push(a.x * b.x + a.y * b.y < cosLimit)
      tangents.push(unit({ x: a.x + b.x, y: a.y + b.y }))
    } else {
      corner.push(false)
      tangents.push(a ?? b ?? { x: 1, y: 0 })
    }
  }
  return { verts, cum, closed, dirs, tangents, corner, length: cum[cum.length - 1] }
}

/** The tracks (one per subpath) of path data. */
export const tracksOf = (d: string, tol = TRACK_TOL): Track[] => {
  const out: Track[] = []
  for (const sp of parseAnchors(d || '', CLOSE_TOL)) {
    if (sp.anchors.length < 2) continue
    const t = makeTrack(flatten(sp, tol).pts, sp.closed)
    if (t) out.push(t)
  }
  return out
}

/**
 * Point and unit tangent at arc length `s`. An open track continues past its ends along the end tangents; a closed
 * one wraps. Tangents blend across the gentle vertices of a flattened curve, and stay put at real corners.
 */
export const frameAt = (t: Track, s: number): { p: Pt, t: Pt } => {
  const l = t.length
  const n = t.dirs.length
  const at = t.closed && l > 0 ? ((s % l) + l) % l : s
  if (at <= 0 && !t.closed) {
    const d = t.dirs[0]
    return { p: { x: t.verts[0].x + d.x * at, y: t.verts[0].y + d.y * at }, t: d }
  }
  if (at >= l && !t.closed) {
    const d = t.dirs[n - 1]
    return { p: { x: t.verts[n].x + d.x * (at - l), y: t.verts[n].y + d.y * (at - l) }, t: d }
  }
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (t.cum[mid] <= at) lo = mid
    else hi = mid - 1
  }
  const i = lo
  const seg = t.cum[i + 1] - t.cum[i]
  const u = seg > 1e-12 ? Math.min(1, Math.max(0, (at - t.cum[i]) / seg)) : 0
  const a = t.verts[i]
  const b = t.verts[i + 1]
  const t0 = t.corner[i] ? t.dirs[i] : t.tangents[i]
  const t1 = t.corner[i + 1] ? t.dirs[i] : t.tangents[i + 1]
  return {
    p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u },
    t: unit({ x: t0.x + (t1.x - t0.x) * u, y: t0.y + (t1.y - t0.y) * u })
  }
}

/** The point at arc length `s`, offset `off` along the left normal. */
export const mapOnTrack = (t: Track, s: number, off: number): Pt => {
  const { p, t: tg } = frameAt(t, s)
  const n = normalOf(tg)
  return { x: p.x + n.x * off, y: p.y + n.y * off }
}

/** The corner vertices of a track: the vertex index and its arc length (a closed track lists vertex 0 once). */
const cornersOf = (t: Track): Array<{ i: number, s: number }> => {
  const last = t.closed ? t.dirs.length : t.dirs.length + 1
  const out: Array<{ i: number, s: number }> = []
  for (let i = 0; i < last; i++) if (t.corner[i]) out.push({ i, s: t.cum[i] })
  return out
}

/** The directions the path arrives at and leaves vertex `i` in. */
const inOut = (t: Track, i: number): [Pt, Pt] => {
  const n = t.dirs.length
  const inc = i > 0 ? t.dirs[i - 1] : t.closed ? t.dirs[n - 1] : t.dirs[0]
  const out = i < n ? t.dirs[i] : t.closed ? t.dirs[0] : t.dirs[n - 1]
  return [inc, out]
}

// ---------------------------------------------------------------------------
// Art
// ---------------------------------------------------------------------------

/** One piece of art, as the paths it is made of: absolute path data plus the presentation attributes to paint it. */
export interface ArtPath {
  d: string
  attrs?: Record<string, string>
}

interface FlatArt { poly: Poly[], attrs: Record<string, string> }

/** @param dir 'ltr' | 'rtl' | 'ttb' | 'btt': the direction the art runs in as drawn */
const orientation = (dir: string, flipAlong: boolean, flipAcross: boolean): ((p: Pt) => Pt) => {
  const turns: Record<string, (p: Pt) => Pt> = {
    rtl: (p) => ({ x: -p.x, y: p.y }),
    ttb: (p) => ({ x: p.y, y: -p.x }),
    btt: (p) => ({ x: -p.y, y: p.x })
  }
  const rot: (p: Pt) => Pt = turns[dir] ?? ((p) => p)
  const fx = flipAlong ? -1 : 1
  const fy = flipAcross ? -1 : 1
  return (p) => {
    const q = rot(p)
    return { x: q.x * fx, y: q.y * fy }
  }
}

/**
/** The art flattened and turned to run left → right (flipped as asked), with its bounds. */
export interface OrientedArt {
  flat: FlatArt[]
  x0: number
  x1: number
  cy: number
  width: number
  height: number
}

/** The art flattened and turned to run left → right (flipped as asked), with its bounds. Null when it has no width. */
export const orientArt = (art: ArtPath[], dir: string, flipAlong: boolean, flipAcross: boolean): OrientedArt | null => {
  const turn = orientation(dir, flipAlong, flipAcross)
  const flat: FlatArt[] = []
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const piece of art) {
    const subs = parseAnchors(piece.d || '', CLOSE_TOL)
    if (!subs.length) continue
    const box = anchorBBox(subs)
    const tol = Math.min(0.25, Math.max(0.01, 0.02 * Math.max(box.width, box.height)))
    const poly: Poly[] = []
    for (const sp of subs) {
      if (!sp.anchors.length) continue
      const pts = flatten(sp, tol).pts.map(turn)
      if (pts.length < 2) continue
      for (const p of pts) {
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
        minY = Math.min(minY, p.y)
        maxY = Math.max(maxY, p.y)
      }
      poly.push({ pts, closed: sp.closed })
    }
    if (poly.length) flat.push({ poly, attrs: piece.attrs ?? {} })
  }
  if (!flat.length || !(maxX - minX > EPS)) return null
  return { flat, x0: minX, x1: maxX, cy: (minY + maxY) / 2, width: maxX - minX, height: maxY - minY }
}

/** Piecewise-linear map from art x (offset from the art's left edge) to arc length: four breakpoints. */
interface AlongMap { xs: number[], ss: number[] }

const linearAlong = (width: number, s0: number, s1: number): AlongMap => ({ xs: [0, 0, width, width], ss: [s0, s0, s1, s1] })

const slopeOf = (m: AlongMap, i: number): number => {
  const w = m.xs[i + 1] - m.xs[i]
  return w <= 1e-12 ? 1 : (m.ss[i + 1] - m.ss[i]) / w
}

const alongAt = (m: AlongMap, x: number): number => {
  if (x <= m.xs[0]) return m.ss[0] + (x - m.xs[0]) * slopeOf(m, 0)
  for (let i = 0; i < 3; i++) {
    if (x <= m.xs[i + 1]) {
      const w = m.xs[i + 1] - m.xs[i]
      return w <= 1e-12 ? m.ss[i + 1] : m.ss[i] + ((x - m.xs[i]) / w) * (m.ss[i + 1] - m.ss[i])
    }
  }
  return m.ss[3] + (x - m.xs[3]) * slopeOf(m, 2)
}

/** Largest arc length per art unit of the map's pieces. */
const maxAlongScale = (m: AlongMap): number => Math.max(1e-6, ...[0, 1, 2].map((i) => Math.abs(slopeOf(m, i))))

const num = (n: number): string => String(Math.round(n * 100) / 100)

/**
 * Bend the flattened art along a track: every polyline is densified so no mapped segment is longer than
 * `MAX_SEG`, then each point goes through the arc-length map and the cross offset.
 */
const bend = (t: Track, art: OrientedArt, along: AlongMap, cross: number): ArtPath[] => {
  const maxDu = MAX_SEG / maxAlongScale(along)
  return bendWith(art, (p) => mapOnTrack(t, alongAt(along, p.x - art.x0), (p.y - art.cy) * cross), maxDu, cross)
}

/**
 * Bend the flattened art through any map of its points: every polyline is densified along x so no segment is longer than
 * `maxDu` art units, mapped, and thinned. `cross` scales the stroke widths.
 */
const bendWith = (art: OrientedArt, f: (p: Pt) => Pt, maxDu: number, cross: number): ArtPath[] => {
  const out: ArtPath[] = []
  for (const piece of art.flat) {
    const parts: string[] = []
    for (const { pts, closed } of piece.poly) {
      const n = pts.length
      const dense = [pts[0]]
      const segs = closed ? n : n - 1
      for (let i = 0; i < segs; i++) {
        const a = pts[i]
        const b = pts[(i + 1) % n]
        const k = Math.min(MAX_SUB, Math.max(1, Math.ceil(Math.abs(b.x - a.x) / maxDu)))
        for (let j = 1; j <= k; j++) {
          if (closed && i === segs - 1 && j === k) break
          dense.push({ x: a.x + (b.x - a.x) * (j / k), y: a.y + (b.y - a.y) * (j / k) })
        }
      }
      const mapped = thin(dense.map(f), closed)
      parts.push(fitPolyline(mapped, closed, num))
    }
    if (parts.length) out.push({ d: parts.join(' '), attrs: scaleStroke(piece.attrs, Math.abs(cross)) })
  }
  return out
}

/** How far a point may sit off the line through its neighbours and still be dropped (document units). */
const THIN_TOL = 0.01

/**
 * Drop the points of a mapped polyline that sit on the line between the points kept around them (Douglas-Peucker):
 * a straight spine bends nothing, so its densified art collapses back to its corners. A ring is cut at its start.
 */
const thin = (pts: Pt[], closed: boolean): Pt[] => {
  const line = closed ? [...pts, pts[0]] : pts
  const n = line.length
  if (n < 3) return pts
  const keep: boolean[] = new Array(n).fill(false)
  keep[0] = true
  keep[n - 1] = true
  const stack: Array<[number, number]> = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number]
    const pa = line[a]
    const pb = line[b]
    const len = dist(pa, pb)
    let worst = -1
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const p = line[i]
      const d = len < EPS ? dist(p, pa) : Math.abs((pb.x - pa.x) * (pa.y - p.y) - (pa.x - p.x) * (pb.y - pa.y)) / len
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (worst > THIN_TOL) {
      keep[at] = true
      stack.push([a, at], [at, b])
    }
  }
  const out = line.filter((_, i) => keep[i])
  return closed ? out.slice(0, -1) : out
}

/** Presentation attributes with the stroke width scaled by the cross factor. */
const scaleStroke = (attrs: Record<string, string> | undefined, k: number): Record<string, string> => {
  const out = { ...attrs }
  const w = parseFloat(out['stroke-width'])
  if (Number.isFinite(w)) out['stroke-width'] = num(w * k)
  return out
}

// ---------------------------------------------------------------------------
// Art brush
// ---------------------------------------------------------------------------

export interface ArtOptions {
  /** stretch: the art spans the path; proportional: it keeps its proportions; guides: the ends of the art outside the two guides keep their size and the middle stretches */
  scale: 'stretch' | 'proportional' | 'guides'
  /** the guides of `scale: 'guides'`, in percent of the art's length */
  guideStart: number
  guideEnd: number
  /** put the art on each run between sharp corners instead of folding one copy round them */
  overlap: boolean
  /** percent of the art's own height across the path */
  width: number
  flipAlong: boolean
  flipAcross: boolean
  /** the direction the art runs in as drawn */
  dir: 'ltr' | 'rtl' | 'ttb' | 'btt'
}

export const ART_DEFAULTS: ArtOptions = { scale: 'stretch', guideStart: 20, guideEnd: 80, overlap: false, width: 100, flipAlong: false, flipAcross: false, dir: 'ltr' }

/** The arc-length spans an art brush puts a copy of its art on: one run between each sharp corner (the whole track when it has none or `overlap` is off). */
const artRuns = (t: Track, overlap: boolean): Array<[number, number]> => {
  const l = t.length
  const corners = overlap ? cornersOf(t).map((c) => c.s) : []
  if (!corners.length) return [[0, l]]
  const bounds = t.closed ? [...corners, corners[0] + l] : [0, ...corners, l]
  return bounds.slice(0, -1).map((c, i) => [c, bounds[i + 1]])
}

/**
 * One copy of the art stretched along each subpath of `d` (or each run between its sharp corners with `overlap`).
 * @param d the path the art follows
 */
export const artAlongPath = (d: string, art: ArtPath[], options: Partial<ArtOptions> = {}): ArtPath[] => {
  const o = { ...ART_DEFAULTS, ...options }
  const oriented = orientArt(art, o.dir, o.flipAlong, o.flipAcross)
  if (!oriented) return []
  const out: ArtPath[] = []
  const cross = Math.max(0.01, o.width) / 100
  for (const t of tracksOf(d)) {
    if (t.length <= EPS) continue
    for (const [s0, e1] of artRuns(t, o.overlap)) {
      // a run ends just short of its corner, so its end is cut square to the side it runs along, not turned onto the next one
      const s1 = o.overlap ? e1 - 1e-6 : e1
      const run = s1 - s0
      if (run <= EPS) continue
      let along = linearAlong(oriented.width, s0, s1)
      let k = cross
      if (o.scale === 'proportional') {
        k = (run / oriented.width) * cross
      } else if (o.scale === 'guides') {
        // the ends outside the guides keep the proportions they have at this width; the middle takes the rest of the run
        const w = oriented.width
        const [g0, g1] = [o.guideStart, o.guideEnd].map((g) => Math.min(1, Math.max(0, g / 100)) * w).sort((a, b) => a - b)
        const fixed = g0 * cross + (w - g1) * cross
        if (fixed < run && g1 - g0 > 1e-9) along = { xs: [0, g0, g1, w], ss: [s0, s0 + g0 * cross, s1 - (w - g1) * cross, s1] }
      }
      out.push(...bend(t, oriented, along, k))
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Pattern brush
// ---------------------------------------------------------------------------

/** What a pattern brush draws at a corner it has no corner tile for: nothing (the side tiles run up to it), or a corner made from the side tile. */
export const CORNER_SOURCES = ['none', 'autoCentered', 'autoBetween', 'autoSliced', 'autoOverlap'] as const
export type CornerSource = (typeof CORNER_SOURCES)[number]

/** The tiles of a pattern brush besides its side tile: the corner tiles (outer: the path turns away from the tile's +y side, inner: towards it) and the tiles at the ends of an open path. */
export interface PatternParts {
  outer?: ArtPath[]
  inner?: ArtPath[]
  start?: ArtPath[]
  end?: ArtPath[]
}

export interface PatternOptions {
  /** percent of the tile's own size */
  scale: number
  /** space between tiles, percent of the tile width */
  spacing: number
  /** stretch: tiles stretch so a whole number fits; addSpace: tiles keep their size and the space grows;
   *  approximate: tiles keep their size and the run is centred */
  fit: 'stretch' | 'addSpace' | 'approximate'
  flipAlong: boolean
  flipAcross: boolean
  /** what the outer and inner corners take when the brush has no tile for them */
  outerSource: CornerSource
  innerSource: CornerSource
}

export const PATTERN_DEFAULTS: PatternOptions = { scale: 100, spacing: 0, fit: 'stretch', flipAlong: false, flipAcross: false, outerSource: 'none', innerSource: 'none' }

const lerpPt = (a: Pt, b: Pt, w: number): Pt => ({ x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w })
const dotPt = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y

/** The part of the polygons and polylines in `pieces` on the side of the line through `p` that `towards` points away from. */
const clipPieces = (pieces: ArtPath[], p: Pt, towards: Pt): ArtPath[] => {
  const side = (q: Pt): number => (q.x - p.x) * towards.x + (q.y - p.y) * towards.y
  const cross = (a: Pt, b: Pt): Pt => lerpPt(a, b, side(a) / (side(a) - side(b)))
  const out: ArtPath[] = []
  for (const piece of pieces) {
    const parts: string[] = []
    for (const sp of parseAnchors(piece.d, CLOSE_TOL)) {
      const pts = sp.anchors.map((a) => a.p)
      const n = pts.length
      if (sp.closed) {
        const kept: Pt[] = []
        for (let i = 0; i < n; i++) {
          const a = pts[i]
          const b = pts[(i + 1) % n]
          if (side(a) <= 0) kept.push(a)
          if ((side(a) <= 0) !== (side(b) <= 0)) kept.push(cross(a, b))
        }
        if (kept.length > 2) parts.push(kept.map((q, i) => `${i === 0 ? 'M' : 'L'}${num(q.x)},${num(q.y)}`).join(' ') + ' Z')
      } else {
        let run: Pt[] = []
        const flush = (): void => {
          if (run.length > 1) parts.push(run.map((q, i) => `${i === 0 ? 'M' : 'L'}${num(q.x)},${num(q.y)}`).join(' '))
          run = []
        }
        for (let i = 0; i < n; i++) {
          const a = pts[i]
          if (side(a) <= 0) run.push(a)
          if (i + 1 < n) {
            const b = pts[i + 1]
            if ((side(a) <= 0) !== (side(b) <= 0)) {
              run.push(cross(a, b))
              if (side(a) <= 0) flush()
            }
          }
        }
        flush()
      }
    }
    if (parts.length) out.push({ d: parts.join(' '), attrs: piece.attrs })
  }
  return out
}

/**
 * The pieces of the corner tile that `source` makes at vertex `i` of `t` from the side tile `art` at scale `k`, and the length
 * of path on each side of the corner they cover (at most `room`). At the corner the pieces run straight along the directions the
 * path arrives and leaves in; towards their far ends they move onto the path itself, so they meet the side tiles where the path
 * curves. The corner's diagonal is the line through the corner that halves the turn, where the two offset edges of the band
 * meet. `none`, and a turn of nearly 180°, give no pieces. (VectorCraft `warp.rs` `auto_corner`.)
 */
const autoCorner = (t: Track, i: number, source: CornerSource, art: OrientedArt, k: number, room: number): { pieces: ArtPath[], trim: number } => {
  const none = { pieces: [] as ArtPath[], trim: 0 }
  const [aDir, bDir] = inOut(t, i)
  const p = t.verts[i]
  const sc = t.cum[i]
  const bt = { x: aDir.x + bDir.x, y: aDir.y + bDir.y }
  if (source === 'none' || dotPt(aDir, bt) < 1e-3) return none
  const tw = art.width * k
  const r = (art.height * k) / 2
  const nrm = normalOf
  // how far along `d` (from the corner) the diagonal is at offset `y` across `d`
  const diag = (d: Pt, y: number): number => (-y * dotPt(nrm(d), bt)) / dotPt(d, bt)
  // `u` along `d` from the corner and `y` across, moved from the straight line onto the path as `u` goes from `from` to `far`
  const onPath = (d: Pt, u: number, y: number, from: number, far: number): Pt => {
    const n = nrm(d)
    const straight = { x: p.x + d.x * u + n.x * y, y: p.y + d.y * u + n.y * y }
    const span = far - from
    const w = Math.abs(span) > 1e-9 ? Math.min(1, Math.max(0, (u - from) / span)) : 0
    return w > 0 ? lerpPt(straight, mapOnTrack(t, sc + u, y), w) : straight
  }
  const ahead = (r * Math.abs(dotPt(nrm(aDir), bt))) / dotPt(aDir, bt)
  const clamp = (v: number, lim: number): number => Math.min(lim, Math.max(-lim, v))
  const into = (u: number, y: number, len: number): Pt => {
    const reach = Math.max(len, ahead)
    const e = clamp(diag(aDir, y), reach)
    return onPath(aDir, -len + ((u + len) * (e + len)) / Math.max(len, 1e-9), y, Math.min(e, 0), -len)
  }
  const outOf = (u: number, y: number, len: number): Pt => {
    const reach = Math.max(len, ahead)
    const e = clamp(diag(bDir, y), reach)
    return onPath(bDir, e + (u * (len - e)) / Math.max(len, 1e-9), y, Math.max(e, 0), len)
  }
  const r0 = Math.max(room, 0)
  const cap = source === 'autoCentered' ? 2 * r0 : source === 'autoBetween' ? r0 : r0 + ahead
  const len = Math.min(Math.max(tw, 2 * ahead), cap)
  if (len <= 1e-9) return none
  const s = tw > 1e-9 ? len / tw : 1
  const maxDu = MAX_SEG / (2 * k * Math.max(s, 1))
  const along = (q: Pt): { x: number, y: number } => ({ x: (q.x - art.x0) * k * s, y: (q.y - art.cy) * k })
  const warp = (f: (q: Pt) => Pt): ArtPath[] => bendWith(art, f, maxDu, k)
  if (source === 'autoCentered') {
    const half = len / 2
    return {
      pieces: warp((q) => {
        const { x, y } = along(q)
        const u = x - half
        return u < 0 ? into(u, y, half) : outOf(u, y, half)
      }),
      trim: half
    }
  }
  if (source === 'autoBetween') {
    return {
      pieces: [
        ...warp((q) => { const { x, y } = along(q); return into(x - len, y, len) }),
        ...warp((q) => { const { x, y } = along(q); return outOf(x, y, len) })
      ],
      trim: len
    }
  }
  // sliced / overlap: each side's tile runs `ahead` past the corner
  const far = len - ahead
  const before = warp((q) => { const { x, y } = along(q); return onPath(aDir, x - far, y, 0, -far) })
  const after = warp((q) => { const { x, y } = along(q); return onPath(bDir, x - ahead, y, 0, far) })
  if (source === 'autoOverlap') return { pieces: [...before, ...after], trim: far }
  // sliced: each tile is cut on the corner's diagonal, so the two meet like a mitred frame
  return { pieces: [...clipPieces(before, p, bt), ...clipPieces(after, p, { x: -bt.x, y: -bt.y })], trim: far }
}

/**
 * A corner tile of the brush's own, centred on vertex `i` and turned so that the line halving its two arms (+x and +y as the
 * flips leave them) lies on the line halving the sides at the corner: at a right angle the arms meet the side tiles, and at other
 * angles the difference is split between the two sides.
 */
const cornerTile = (t: Track, i: number, tile: OrientedArt, k: number, flipAlong: boolean, flipAcross: boolean): ArtPath[] => {
  const [a, b] = inOut(t, i)
  const arms = { x: flipAlong ? -1 : 1, y: flipAcross ? -1 : 1 }
  const angle = Math.atan2(b.y - a.y, b.x - a.x) - Math.atan2(arms.y, arms.x)
  const c = Math.cos(angle)
  const sn = Math.sin(angle)
  const cx = (tile.x0 + tile.x1) / 2
  const v = t.verts[i]
  const f = (q: Pt): Pt => {
    const x = (q.x - cx) * k
    const y = (q.y - tile.cy) * k
    return { x: v.x + x * c - y * sn, y: v.y + x * sn + y * c }
  }
  return bendWith(tile, f, MAX_SEG / Math.max(k, 1e-6), k)
}

/** Hard cap on tiles per run. */
const MAX_TILES = 20000

/**
 * The art repeated along each straight run of `d`, with the brush's corner and end tiles.
 * @param d the path the tiles follow
 * @param parts the corner tiles and the tiles at the ends of an open path
 */
export const patternAlongPath = (d: string, tile: ArtPath[], options: Partial<PatternOptions> = {}, parts: PatternParts = {}): ArtPath[] => {
  const o = { ...PATTERN_DEFAULTS, ...options }
  const side = orientArt(tile, 'ltr', o.flipAlong, o.flipAcross)
  if (!side) return []
  const orient = (art: ArtPath[] | undefined): OrientedArt | null => (art?.length ? orientArt(art, 'ltr', o.flipAlong, o.flipAcross) : null)
  const outerArt = orient(parts.outer)
  const innerArt = orient(parts.inner)
  const startArt = orient(parts.start)
  const endArt = orient(parts.end)
  const k = Math.max(1, o.scale) / 100
  const tw = side.width * k
  const gap = (tw * Math.max(0, o.spacing)) / 100
  const unitLen = tw + gap
  const out: ArtPath[] = []
  const place = (t: Track, s0: number, s1: number): void => { out.push(...bend(t, side, linearAlong(side.width, s0, s1), k)) }
  for (const t of tracksOf(d)) {
    const l = t.length
    if (l <= EPS) continue
    const corners = cornersOf(t)
    // the path a corner's tile may cover on each side: up to the ends of an open track, and half the way to the next corner
    const room = (ci: number): number => {
      const at = (j: number): number | undefined => corners[j]?.s
      const s = at(ci) ?? 0
      const last = corners.length - 1
      const prev = ci > 0 ? at(ci - 1) : undefined
      const next = at(ci + 1)
      const before = prev !== undefined ? (s - prev) / 2 : t.closed ? (s - ((at(last) ?? s) - l)) / 2 : s
      const after = next !== undefined ? (next - s) / 2 : t.closed ? ((at(0) ?? s) + l - s) / 2 : l - s
      return Math.min(before, after)
    }
    // Corner tiles; the path on each side of a corner is shortened by `trims` (null: half the widest corner tile).
    let cornerHalf = 0
    const trims: Array<number | null> = []
    corners.forEach(({ i }, ci) => {
      const [a, b] = inOut(t, i)
      // turning towards the left normal puts the tile's +y side on the inside
      const inside = a.x * b.y - a.y * b.x > 0
      // a corner takes its own tile, else what its source makes, else the other kind's tile
      const own = inside ? innerArt : outerArt
      const source = inside ? o.innerSource : o.outerSource
      const other = inside ? outerArt : innerArt
      const tileArt = own ?? (source !== 'none' ? null : other)
      if (tileArt) {
        out.push(...cornerTile(t, i, tileArt, k, o.flipAlong, o.flipAcross))
        trims.push(null)
        cornerHalf = Math.max(cornerHalf, (tileArt.width * k) / 2)
      } else if (source !== 'none') {
        const made = autoCorner(t, i, source, side, k, room(ci))
        out.push(...made.pieces)
        trims.push(made.trim)
      } else {
        trims.push(0)
      }
    })
    const trimOf = (c: number | null): number => {
      if (c === null) return 0
      const v = trims[c]
      return v === null || v === undefined ? cornerHalf : v
    }
    // Runs between corners (a closed track wraps past its end), with the corners they start and end at.
    const bounds = corners.map((c) => c.s)
    const nc = bounds.length
    let runs: Array<[number, number, number | null, number | null]>
    if (!nc) {
      runs = [[0, l, null, null]]
    } else if (t.closed) {
      const all = [...bounds, bounds[0] + l]
      runs = all.slice(0, -1).map((c, i) => [c, all[i + 1], i, (i + 1) % nc])
    } else {
      const all = [0, ...bounds, l]
      runs = all.slice(0, -1).map((c, i) => [c, all[i + 1], i > 0 ? i - 1 : null, i < nc ? i : null])
    }
    runs.forEach(([a0, b0, ca, cb], ri) => {
      let a = a0 + trimOf(ca)
      let b = b0 - trimOf(cb)
      if (!t.closed && ri === 0 && startArt) {
        const w = startArt.width * k
        if (b - a > w) {
          out.push(...bend(t, startArt, linearAlong(startArt.width, a, a + w), k))
          a += w
        }
      }
      if (!t.closed && ri + 1 === runs.length && endArt) {
        const w = endArt.width * k
        if (b - a > w) {
          out.push(...bend(t, endArt, linearAlong(endArt.width, b - w, b), k))
          b -= w
        }
      }
      const avail = b - a
      if (avail <= 1e-6) return
      if (o.fit === 'stretch') {
        const n = Math.max(1, Math.round((avail + gap) / unitLen))
        const f = avail / (n * tw + Math.max(0, n - 1) * gap)
        const w = tw * f
        const g = gap * f
        for (let i = 0; i < Math.min(n, MAX_TILES); i++) place(t, a + i * (w + g), a + i * (w + g) + w)
      } else if (o.fit === 'addSpace') {
        const n = Math.max(1, Math.floor((avail + gap) / unitLen))
        const g = n > 1 ? Math.max(0, (avail - n * tw) / (n - 1)) : 0
        const lead = n === 1 ? (avail - tw) / 2 : 0
        for (let i = 0; i < Math.min(n, MAX_TILES); i++) {
          const s0 = a + lead + i * (tw + g)
          place(t, s0, s0 + tw)
        }
      } else {
        const n = Math.max(1, Math.round((avail + gap) / unitLen))
        const lead = (avail - (n * tw + (n - 1) * gap)) / 2
        for (let i = 0; i < Math.min(n, MAX_TILES); i++) {
          const s0 = a + lead + i * unitLen
          place(t, s0, s0 + tw)
        }
      }
    })
  }
  return out
}
