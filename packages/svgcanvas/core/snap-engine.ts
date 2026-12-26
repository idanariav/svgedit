/**
 * The snap engine: pure geometry over `SnapTargets` (snap-targets.ts) and `SnapSettings` (snap-settings.ts). One module
 * answers every kind of snap, so a move, a resize, a turn and a drawn point agree on what a target is and how near it pulls:
 *  - `snapMoveBox`: a box being moved lands its edges and centre on lines, on an equal gap (snap-spacing.ts) or back where
 *    it began, along the axis a Shift lock leaves;
 *  - `snapScale`: the edges a resize handle moves land on lines, anchors and corners (a proportional drag slides along its
 *    diagonal until one of them is hit), or on whole pixels;
 *  - `snapAngle`: a turn lands on the axes and on the turns of the other objects;
 *  - `snapPoint`: a point being drawn or grabbed lands on a point target, a perpendicular or tangent point, a construction
 *    angle (and where it crosses a line), the outline of a shape, or a line.
 * Every result carries the marks that show it (snap-overlay.ts). All coordinates are content units; tolerances are passed in
 * content units already (screen pixels divided by zoom), except angles, which are degrees. VectorCraft's `Targets::snap_*`
 * (`guides/targets.rs`) is the model.
 * @module snap-engine
 * @license MIT
 */

import { kindLabel } from './snap-overlay.ts'
import type { SnapMark } from './snap-overlay.ts'
import { ANGLE_SETS } from './snap-settings.ts'
import type { SnapSettings } from './snap-settings.ts'
import { snapSpacing } from './snap-spacing.ts'
import { within } from './snap-targets.ts'
import type { Box, Pt, SnapTargets, TargetLine, TargetPoint } from './snap-targets.ts'

export type Axis = 'x' | 'y'

/** Whether a line target is on: guides and the page by `guides`, box edges and centre lines by `edges`. */
const lineOn = (l: TargetLine, s: SnapSettings): boolean => (l.role === 'guide' || l.page ? s.guides : s.edges)
const pointOn = (p: TargetPoint, s: SnapSettings): boolean => (p.kind === 'page' ? s.guides : s.points)

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps

/** The lines of `sorted` (by `pos`) within `tol` of `v` that are on. */
const linesNear = (sorted: readonly TargetLine[], v: number, tol: number, s: SnapSettings): TargetLine[] =>
  within(sorted, v, tol, (l) => l.pos).filter((l) => lineOn(l, s))

/** The nearest of those. */
const nearestLine = (sorted: readonly TargetLine[], v: number, tol: number, s: SnapSettings): TargetLine | null =>
  linesNear(sorted, v, tol, s).reduce<TargetLine | null>((best, l) => (!best || Math.abs(l.pos - v) < Math.abs(best.pos - v) ? l : best), null)

/** The point targets within `tol` of `at`: anchors first (a corner a pixel away must not win over the anchor beside it), each kind nearest first. */
const pointsNear = (t: SnapTargets, at: Pt, tol: number, s: SnapSettings): TargetPoint[] =>
  within(t.points, at.x, tol, (p) => p.x)
    .filter((p) => pointOn(p, s) && dist(p, at) <= tol)
    .sort((a, b) => Number(b.kind === 'anchor') - Number(a.kind === 'anchor') || dist(a, at) - dist(b, at))

const ringMarks = (p: Pt, kind: Parameters<typeof kindLabel>[0], s: SnapSettings): SnapMark[] => {
  const marks: SnapMark[] = [{ t: 'ring', x: p.x, y: p.y }]
  if (s.labels) marks.push({ t: 'label', x: p.x, y: p.y, text: kindLabel(kind), dx: 10, dy: -10, anchor: 'start' })
  return marks
}

/** A guide line along a target line to a point: from the line's far end (`lo` / `hi`) to `at`. */
const lineMark = (axis: Axis, l: TargetLine, at: Pt): SnapMark => axis === 'x'
  ? { t: 'line', x1: l.pos, y1: Math.min(l.lo, at.y), x2: l.pos, y2: Math.max(l.hi, at.y) }
  : { t: 'line', x1: Math.min(l.lo, at.x), y1: l.pos, x2: Math.max(l.hi, at.x), y2: l.pos }

// ---- moving a box -------------------------------------------------------------------------------------------------

export interface MoveInput {
  /** the box at the start of the drag, content space */
  box: Box
  dx: number
  dy: number
  /** pull distance, content units */
  tol: number
  /** a Shift lock: the drag runs along this axis only, so only it snaps (`null`: free) */
  axis?: Axis | null
}

export interface MoveResult {
  dx: number
  dy: number
  marks: SnapMark[]
  snapped: { x: boolean, y: boolean }
}

interface AlignHit { delta: number, pos: number, same: boolean, lines: TargetLine[] }

const REFS: Array<{ key: 'lo' | 'mid' | 'hi', role: 'edge' | 'center' }> = [{ key: 'lo', role: 'edge' }, { key: 'mid', role: 'center' }, { key: 'hi', role: 'edge' }]

/**
 * The best alignment of a box's edges / centre (`refs`, start `lo`, centre, end `hi`) to the lines of one axis. A match of the
 * same kind (edge to edge, centre to centre; a guide takes either) beats a mixed one (edge to centre), and a mixed one only
 * pulls at 0.6 of the tolerance, or the page's centre line would grab every passing edge.
 */
const alignAxis = (sorted: readonly TargetLine[], refs: { lo: number, mid: number, hi: number }, tol: number, s: SnapSettings): AlignHit | null => {
  let best: AlignHit | null = null
  for (const ref of REFS) {
    const v = refs[ref.key]
    for (const l of linesNear(sorted, v, tol, s)) {
      const same = l.role === 'guide' || l.role === ref.role
      const d = l.pos - v
      if (!same && Math.abs(d) > tol * 0.6) continue
      if (!best || (same && !best.same) || (same === best.same && Math.abs(d) < Math.abs(best.delta))) best = { delta: d, pos: l.pos, same, lines: [] }
    }
  }
  if (best) {
    // every line at that position counts, so each object it lines up with is drawn, not only the first
    best.lines = within(sorted, best.pos, 1e-4, (l) => l.pos).filter((l) => lineOn(l, s))
  }
  return best
}

const refsOf = (box: Box, x: boolean): { lo: number, mid: number, hi: number } => (x
  ? { lo: box.x, mid: box.x + box.width / 2, hi: box.x + box.width }
  : { lo: box.y, mid: box.y + box.height / 2, hi: box.y + box.height })

/** The marks of an alignment: one line at its position from the moving box out to the farthest object it lines up with. */
const alignMarks = (hit: AlignHit, x: boolean, moved: Box): SnapMark[] => {
  const lo = Math.min(x ? moved.y : moved.x, ...hit.lines.map((l) => l.lo))
  const hi = Math.max(x ? moved.y + moved.height : moved.x + moved.width, ...hit.lines.map((l) => l.hi))
  return [x ? { t: 'line', x1: hit.pos, y1: lo, x2: hit.pos, y2: hi } : { t: 'line', x1: lo, y1: hit.pos, x2: hi, y2: hit.pos }]
}

/**
 * Snap a box being moved. Precedence on each axis: back to where the drag began (when on), then same-kind alignment, then
 * an equal gap, then mixed alignment. An axis a Shift lock took away neither snaps nor draws.
 */
export const snapMoveBox = (targets: SnapTargets, s: SnapSettings, input: MoveInput): MoveResult => {
  const { box, tol, axis = null } = input
  let { dx, dy } = input
  const result: MoveResult = { dx, dy, marks: [], snapped: { x: false, y: false } }
  const free = { x: axis !== 'y', y: axis !== 'x' }

  // how far the drag is from where it began, on the axes a Shift lock leaves (the other one is dropped by the caller)
  const off = { x: free.x ? Math.abs(dx) : 0, y: free.y ? Math.abs(dy) : 0 }
  if (s.lastLocation && off.x <= tol && off.y <= tol && Math.max(off.x, off.y) > 1e-9) {
    const back = { x: free.x ? 0 : dx, y: free.y ? 0 : dy }
    return {
      dx: back.x,
      dy: back.y,
      snapped: { x: free.x, y: free.y },
      marks: ringMarks({ x: box.x + box.width / 2 + back.x, y: box.y + box.height / 2 + back.y }, 'start', s)
    }
  }

  const moved = (): Box => ({ x: box.x + dx, y: box.y + dy, width: box.width, height: box.height })
  const align: { x: AlignHit | null, y: AlignHit | null } = {
    x: free.x && (s.edges || s.guides) ? alignAxis(targets.xLines, refsOf(moved(), true), tol, s) : null,
    y: free.y && (s.edges || s.guides) ? alignAxis(targets.yLines, refsOf(moved(), false), tol, s) : null
  }
  const gaps = {
    x: free.x && s.spacing ? snapSpacing(targets.boxes, moved(), true, tol) : null,
    y: free.y && s.spacing ? snapSpacing(targets.boxes, moved(), false, tol) : null
  }
  const choose = (a: AlignHit | null, g: ReturnType<typeof snapSpacing>): { delta: number, kind: 'align' | 'gap' } | null =>
    g && !a?.same ? { delta: g.delta, kind: 'gap' } : a ? { delta: a.delta, kind: 'align' } : null
  const cx = choose(align.x, gaps.x)
  const cy = choose(align.y, gaps.y)
  if (cx) { dx += cx.delta; result.snapped.x = true }
  if (cy) { dy += cy.delta; result.snapped.y = true }
  const final = moved()
  if (cx) result.marks.push(...(cx.kind === 'gap' ? (gaps.x?.marks ?? []) : alignMarks(align.x as AlignHit, true, final)))
  if (cy) result.marks.push(...(cy.kind === 'gap' ? (gaps.y?.marks ?? []) : alignMarks(align.y as AlignHit, false, final)))
  result.dx = dx
  result.dy = dy
  return result
}

/** Round the box's top-left to whole pixels (the move's Snap to Pixel). */
export const snapMovePixel = (box: Box, dx: number, dy: number, axis: Axis | null = null): { dx: number, dy: number } => ({
  dx: axis === 'y' ? dx : Math.round(box.x + dx) - box.x,
  dy: axis === 'x' ? dy : Math.round(box.y + dy) - box.y
})

// ---- a point being drawn or grabbed -------------------------------------------------------------------------------

export interface PointInput {
  pt: Pt
  tol: number
  /** where the line being drawn leaves from: construction angles, perpendicular and tangent need it */
  from?: Pt | null
  /** a Shift lock: the point slides along this axis only */
  axis?: Axis | null
  /** leave the lines out: a grab by the centre takes a point only, or its lines would drown the edge guides */
  pointsOnly?: boolean
}

export interface PointResult {
  x: number
  y: number
  /** what it took hold of */
  how: 'point' | 'perpendicular' | 'tangent' | 'ray' | 'path' | 'line' | null
  point: TargetPoint | null
  xLine: TargetLine | null
  yLine: TargetLine | null
  marks: SnapMark[]
}

const none = (pt: Pt): PointResult => ({ x: pt.x, y: pt.y, how: null, point: null, xLine: null, yLine: null, marks: [] })

/** The point of a straight piece nearest `p`. */
const nearestOnSegment = (a: Pt, b: Pt, p: Pt): Pt => {
  const vx = b.x - a.x; const vy = b.y - a.y
  const len2 = vx * vx + vy * vy
  if (!len2) return a
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2))
  return { x: a.x + vx * t, y: a.y + vy * t }
}

/** The perpendicular feet from `from` onto the outline pieces near `p`, and the points of curves where the line from `from` grazes. */
const touchPoints = (t: SnapTargets, from: Pt, p: Pt, tol: number): Array<{ at: Pt, kind: 'perpendicular' | 'tangent', dir: Pt }> => {
  const out: Array<{ at: Pt, kind: 'perpendicular' | 'tangent', dir: Pt }> = []
  const segs = t.segments
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i]
    const vx = g.b.x - g.a.x; const vy = g.b.y - g.a.y
    const len2 = vx * vx + vy * vy
    if (!len2) continue
    // perpendicular: the foot of `from` on this piece, when it lies on the piece
    const u = ((from.x - g.a.x) * vx + (from.y - g.a.y) * vy) / len2
    if (u > 0 && u < 1) {
      const foot = { x: g.a.x + vx * u, y: g.a.y + vy * u }
      if (dist(foot, p) <= tol && dist(foot, from) > tol) out.push({ at: foot, kind: 'perpendicular', dir: { x: vx, y: vy } })
    }
    // tangent: where the direction of the curve is the direction from `from` (a sign change of the cross product between samples)
    const prev = segs[i - 1]
    if (g.curve && prev && prev.curve && near(prev.b.x, g.a.x, 1e-9) && near(prev.b.y, g.a.y, 1e-9)) {
      const cross = (q: Pt, dir: Pt): number => (q.x - from.x) * dir.y - (q.y - from.y) * dir.x
      const f0 = cross(g.a, { x: g.b.x - prev.a.x, y: g.b.y - prev.a.y })
      const next = segs[i + 1]
      if (next && next.curve && near(g.b.x, next.a.x, 1e-9) && near(g.b.y, next.a.y, 1e-9)) {
        const f1 = cross(g.b, { x: next.b.x - g.a.x, y: next.b.y - g.a.y })
        if (f0 * f1 < 0) {
          const k = Math.abs(f0) / (Math.abs(f0) + Math.abs(f1))
          const at = { x: g.a.x + vx * k, y: g.a.y + vy * k }
          if (dist(at, p) <= tol && dist(at, from) > tol) out.push({ at, kind: 'tangent', dir: { x: at.x - from.x, y: at.y - from.y } })
        }
      }
    }
  }
  return out
}

const rightAngle = (at: Pt, from: Pt, dir: Pt): SnapMark => {
  const a = { x: from.x - at.x, y: from.y - at.y }
  const la = Math.hypot(a.x, a.y) || 1
  const lb = Math.hypot(dir.x, dir.y) || 1
  return { t: 'right', x: at.x, y: at.y, ax: a.x / la, ay: a.y / la, bx: dir.x / lb, by: dir.y / lb }
}

/** The construction ray (angle in degrees, counter-clockwise on screen) through `from` nearest `p`, and the point on it nearest `p`. */
const rayNear = (from: Pt, p: Pt, angles: readonly number[], tol: number): { angle: number, at: Pt, dir: Pt, d: number } | null => {
  let best: { angle: number, at: Pt, dir: Pt, d: number } | null = null
  if (dist(from, p) <= tol * 1.5) return null // too close to its start for a direction to mean anything
  for (const angle of angles) {
    const rad = (angle * Math.PI) / 180
    const dir = { x: Math.cos(rad), y: -Math.sin(rad) }
    const along = (p.x - from.x) * dir.x + (p.y - from.y) * dir.y
    const at = { x: from.x + dir.x * along, y: from.y + dir.y * along }
    const d = dist(at, p)
    if (d <= tol && (!best || d < best.d)) best = { angle: angle % 360, at, dir, d }
  }
  return best
}

const SMALL = 1e-9

/**
 * Snap a point. Priority: a point target (anchor, corner, midpoint, centre, page) within reach; a perpendicular or tangent
 * point from `from`; a construction ray from `from` (and where it crosses a line); the outline of a shape (and where it
 * crosses a line); then each axis independently to the nearest line.
 */
export const snapPoint = (targets: SnapTargets, s: SnapSettings, input: PointInput): PointResult => {
  const { pt, tol, from = null, axis = null } = input
  if (axis) return snapAlong(targets, s, pt, tol, axis, input.pointsOnly)

  const hits = pointsNear(targets, pt, tol, s)
  if (hits.length) {
    const p = hits[0]
    return { x: p.x, y: p.y, how: 'point', point: p, xLine: null, yLine: null, marks: ringMarks(p, p.kind, s) }
  }

  if (s.paths && from && targets.segments.length) {
    const touch = touchPoints(targets, from, pt, tol).sort((a, b) => dist(a.at, pt) - dist(b.at, pt))[0]
    if (touch) {
      const marks = ringMarks(touch.at, touch.kind, s)
      if (touch.kind === 'perpendicular') marks.push(rightAngle(touch.at, from, touch.dir))
      return { x: touch.at.x, y: touch.at.y, how: touch.kind, point: null, xLine: null, yLine: null, marks }
    }
  }

  const lines = (x: number, y: number): { xLine: TargetLine | null, yLine: TargetLine | null } =>
    input.pointsOnly ? { xLine: null, yLine: null } : { xLine: nearestLine(targets.xLines, x, tol, s), yLine: nearestLine(targets.yLines, y, tol, s) }

  if (from && s.angles !== 'off') {
    const ray = rayNear(from, pt, [...ANGLE_SETS[s.angles], ...ANGLE_SETS[s.angles].map((a) => a + 180)], tol)
    if (ray) {
      // where the ray crosses a line target: the ray's point on it is the cleaner place to land
      let at = ray.at
      let crossed: { axis: Axis, line: TargetLine } | null = null
      let crossD = tol
      const consider = (axisName: Axis, sorted: readonly TargetLine[], v: number): void => {
        for (const l of linesNear(sorted, v, tol, s)) {
          const cos = axisName === 'x' ? ray.dir.x : ray.dir.y
          if (Math.abs(cos) < SMALL) continue
          const k = (l.pos - (axisName === 'x' ? from.x : from.y)) / cos
          const q = { x: from.x + ray.dir.x * k, y: from.y + ray.dir.y * k }
          const d = dist(q, pt)
          if (d <= crossD) { crossD = d; at = q; crossed = { axis: axisName, line: l } }
        }
      }
      if (!input.pointsOnly) {
        consider('x', targets.xLines, ray.at.x)
        consider('y', targets.yLines, ray.at.y)
      }
      const marks: SnapMark[] = [{ t: 'line', x1: from.x, y1: from.y, x2: at.x, y2: at.y, dashed: true }]
      const hit = crossed as { axis: Axis, line: TargetLine } | null
      if (hit) {
        marks.push(lineMark(hit.axis, hit.line, at), ...ringMarks(at, 'center', { ...s, labels: false }))
      }
      if (s.labels) marks.push({ t: 'label', x: at.x, y: at.y, text: `${Math.round(((ray.angle % 180) + 180) % 180 * 10) / 10}°`, dx: 10, dy: -10, anchor: 'start' })
      return { x: at.x, y: at.y, how: 'ray', point: null, xLine: hit?.axis === 'x' ? hit.line : null, yLine: hit?.axis === 'y' ? hit.line : null, marks }
    }
  }

  if (s.paths && targets.segments.length) {
    let best: { at: Pt, d: number } | null = null
    for (const g of targets.segments) {
      // a cheap reject before the projection
      if (Math.max(g.a.x, g.b.x) < pt.x - tol || Math.min(g.a.x, g.b.x) > pt.x + tol) continue
      if (Math.max(g.a.y, g.b.y) < pt.y - tol || Math.min(g.a.y, g.b.y) > pt.y + tol) continue
      const at = nearestOnSegment(g.a, g.b, pt)
      const d = dist(at, pt)
      if (d <= tol && (!best || d < best.d)) best = { at, d }
    }
    if (best) {
      const marks = ringMarks(best.at, 'path', s)
      return { x: best.at.x, y: best.at.y, how: 'path', point: null, xLine: null, yLine: null, marks }
    }
  }

  const { xLine, yLine } = lines(pt.x, pt.y)
  if (!xLine && !yLine) return none(pt)
  const out: PointResult = { x: xLine ? xLine.pos : pt.x, y: yLine ? yLine.pos : pt.y, how: 'line', point: null, xLine, yLine, marks: [] }
  if (xLine) out.marks.push(lineMark('x', xLine, out))
  if (yLine) out.marks.push(lineMark('y', yLine, out))
  return out
}

/**
 * A point that can only slide along `axis` (a Shift lock): it lands on the lines that cross its path and on the point targets
 * within reach of it (only the coordinate along the axis changes).
 */
const snapAlong = (targets: SnapTargets, s: SnapSettings, pt: Pt, tol: number, axis: Axis, pointsOnly = false): PointResult => {
  const x = axis === 'x'
  const sorted = x ? targets.xLines : targets.yLines
  const hits = pointsNear(targets, pt, tol, s).filter((p) => (x ? Math.abs(p.y - pt.y) : Math.abs(p.x - pt.x)) <= tol)
  if (hits.length) {
    const p = hits[0]
    const at = x ? { x: p.x, y: pt.y } : { x: pt.x, y: p.y }
    return { ...none(at), how: 'point', point: p, marks: ringMarks(p, p.kind, s) }
  }
  const line = pointsOnly ? null : nearestLine(sorted, x ? pt.x : pt.y, tol, s)
  if (!line) return none(pt)
  const at = x ? { x: line.pos, y: pt.y } : { x: pt.x, y: line.pos }
  return { ...at, how: 'line', point: null, xLine: x ? line : null, yLine: x ? null : line, marks: [lineMark(axis, line, at)] }
}

/** Round a point to whole pixels (Snap to Pixel while drawing). */
export const snapPointPixel = (pt: Pt): Pt => ({ x: Math.round(pt.x), y: Math.round(pt.y) })

// ---- scaling a box --------------------------------------------------------------------------------------------------

export interface ScaleInput {
  /** the scale factors the pointer asks for */
  sx: number
  sy: number
  /** the vertical edges that move with `sx`: content x of each, as a function of the factor (an affine one) */
  edgesX: Array<(s: number) => number>
  /** the horizontal edges that move with `sy` */
  edgesY: Array<(s: number) => number>
  /** one factor for both axes: the drag slides along its diagonal until an edge or corner hits a target */
  proportional: boolean
  tol: number
  /** the box at factors `sx`, `sy` (for the extent of the guide lines) */
  boxAt: (sx: number, sy: number) => Box
}

export interface ScaleResult { sx: number, sy: number, marks: SnapMark[], snapped: boolean }

interface Candidate { s: number, axis: Axis, d: number, line?: TargetLine, point?: TargetPoint }

/** The factor at which an affine edge `f` sits at `pos`, or null when the edge does not move. */
const solveEdge = (f: (s: number) => number, pos: number): number | null => {
  const e0 = f(0)
  const slope = f(1) - e0
  return Math.abs(slope) < SMALL ? null : (pos - e0) / slope
}

/** Snap the edges a resize handle moves to the targets. */
export const snapScale = (targets: SnapTargets, s: SnapSettings, input: ScaleInput): ScaleResult => {
  const { edgesX, edgesY, proportional, tol } = input
  let { sx, sy } = input
  const cands: Candidate[] = []

  const lineCands = (axis: Axis, edges: Array<(f: number) => number>, factor: number): void => {
    for (const edge of edges) {
      const v = edge(factor)
      const line = nearestLine(axis === 'x' ? targets.xLines : targets.yLines, v, tol, s)
      if (!line) continue
      const f = solveEdge(edge, line.pos)
      if (f !== null) cands.push({ s: f, axis, d: Math.abs(line.pos - v), line })
    }
  }
  lineCands('x', edgesX, sx)
  lineCands('y', edgesY, sy)

  // A corner handle moves one edge on each axis: a point target at the corner takes both.
  let pointHit: { sx: number, sy: number, point: TargetPoint } | null = null
  if (edgesX.length && edgesY.length && s.points) {
    for (const ex of edgesX) {
      for (const ey of edgesY) {
        const corner = { x: ex(sx), y: ey(sy) }
        const p = pointsNear(targets, corner, tol, s)[0]
        if (!p) continue
        const fx = solveEdge(ex, p.x)
        const fy = solveEdge(ey, p.y)
        if (fx === null || fy === null) continue
        if (!pointHit || dist(p, corner) < dist(pointHit.point, corner)) pointHit = { sx: fx, sy: fy, point: p }
      }
    }
  }

  const marks: SnapMark[] = []
  let snapped = false
  if (proportional) {
    // one factor: the nearest target of any edge decides it (a corner point counts as its x edge)
    let best: Candidate | null = cands.reduce<Candidate | null>((b, c) => (!b || c.d < b.d ? c : b), null)
    if (pointHit) best = { s: (pointHit as { sx: number }).sx, axis: 'x', d: 0, point: (pointHit as { point: TargetPoint }).point }
    if (best) {
      sx = sy = best.s
      snapped = true
    }
  } else {
    const bestOf = (axis: Axis): Candidate | null => cands.filter((c) => c.axis === axis).reduce<Candidate | null>((b, c) => (!b || c.d < b.d ? c : b), null)
    const hp = pointHit as { sx: number, sy: number, point: TargetPoint } | null
    if (hp) {
      sx = hp.sx
      sy = hp.sy
      snapped = true
    } else {
      const bx = bestOf('x'); const by = bestOf('y')
      if (bx) { sx = bx.s; snapped = true }
      if (by) { sy = by.s; snapped = true }
    }
  }
  if (!snapped) return { sx, sy, marks, snapped }

  // The marks: a ring on a corner point, else a line along each target line the edges now sit on.
  const box = input.boxAt(sx, sy)
  const corner = edgesX.length && edgesY.length ? { x: edgesX[0](sx), y: edgesY[0](sy) } : null
  const hit = pointHit as { point: TargetPoint } | null
  if (hit && corner && dist(hit.point, corner) <= Math.max(1e-6, tol * 0.01)) marks.push(...ringMarks(hit.point, hit.point.kind, s))
  const drawn = (axis: Axis, edges: Array<(f: number) => number>, factor: number): void => {
    for (const edge of edges) {
      const v = edge(factor)
      const sorted = axis === 'x' ? targets.xLines : targets.yLines
      const lines = within(sorted, v, 1e-4, (l) => l.pos).filter((l) => lineOn(l, s))
      if (!lines.length) continue
      const lo = Math.min(axis === 'x' ? box.y : box.x, ...lines.map((l) => l.lo))
      const hi = Math.max(axis === 'x' ? box.y + box.height : box.x + box.width, ...lines.map((l) => l.hi))
      marks.push(axis === 'x' ? { t: 'line', x1: v, y1: lo, x2: v, y2: hi } : { t: 'line', x1: lo, y1: v, x2: hi, y2: v })
    }
  }
  drawn('x', edgesX, sx)
  drawn('y', edgesY, sy)
  return { sx, sy, marks, snapped }
}

/** Snap the edges a resize handle moves to whole pixels (Snap to Pixel while scaling). */
export const snapScalePixel = (input: Pick<ScaleInput, 'sx' | 'sy' | 'edgesX' | 'edgesY' | 'proportional'>): { sx: number, sy: number } => {
  let { sx, sy } = input
  const cands: Candidate[] = []
  const add = (axis: Axis, edges: Array<(f: number) => number>, factor: number): void => {
    for (const edge of edges) {
      const v = edge(factor)
      const f = solveEdge(edge, Math.round(v))
      if (f !== null) cands.push({ s: f, axis, d: Math.abs(Math.round(v) - v) })
    }
  }
  add('x', input.edgesX, sx)
  add('y', input.edgesY, sy)
  if (input.proportional) {
    const best = cands.reduce<Candidate | null>((b, c) => (!b || c.d < b.d ? c : b), null)
    if (best) sx = sy = best.s
    return { sx, sy }
  }
  const pick = (axis: Axis): Candidate | null => cands.filter((c) => c.axis === axis).reduce<Candidate | null>((b, c) => (!b || c.d < b.d ? c : b), null)
  const bx = pick('x'); const by = pick('y')
  return { sx: bx ? bx.s : sx, sy: by ? by.s : sy }
}

// ---- turning ------------------------------------------------------------------------------------------------------

/** An angle in `(-180, 180]`. */
export const wrapDegrees = (a: number): number => {
  const r = ((a + 180) % 360 + 360) % 360 - 180
  return r === -180 ? 180 : r
}

export interface AngleResult { angle: number, snapped: boolean, marks: SnapMark[] }

/**
 * Snap a turn (degrees, clockwise as SVG writes it) to the axes and to the turns of the other objects, within `tolDeg`.
 * @param center where the turn's label sits (the shape's centre)
 */
export const snapAngle = (targets: SnapTargets, s: SnapSettings, angle: number, tolDeg: number, center: Pt): AngleResult => {
  const marks: SnapMark[] = []
  const cands: number[] = []
  for (let a = -180; a <= 180; a += 45) cands.push(a)
  for (const base of targets.angles) for (let k = -2; k <= 2; k++) cands.push(base + 90 * k)
  let best: number | null = null
  for (const c of cands) {
    if (Math.abs(wrapDegrees(angle - c)) <= tolDeg && (best === null || Math.abs(wrapDegrees(angle - c)) < Math.abs(wrapDegrees(angle - best)))) best = c
  }
  if (best === null) return { angle, snapped: false, marks }
  const snapped = wrapDegrees(best)
  if (s.labels) marks.push({ t: 'label', x: center.x, y: center.y, text: `${Math.round(snapped * 10) / 10}°`, dx: 0, dy: -14, anchor: 'middle' })
  return { angle: snapped, snapped: true, marks }
}
