/**
 * The Curvature rule: how a smooth anchor curves between its two neighbours, and the edits built on it. Pure geometry on the
 * anchor model (`anchor-path.ts`), shared by the Curvature tool, the Pen's smooth anchors and the Smooth Node / Make Corner
 * commands, so there is ONE answer to "what does a smooth point look like".
 *
 * **The rule is local.** Each stretch of three points follows the circle through them: a smooth anchor's handles lie along
 * that circle's tangent at the anchor, as long as a circular arc needs (`arcHandle`); a turn tighter than 30° is cut back
 * toward a corner so a narrow V comes to a point. A point therefore depends on its two neighbours only: moving, adding or
 * removing one re-curves at most the two segments beside it and never swings the rest of the path (a global spline, as the
 * Spiro this replaced was, cannot do that). Curvature is continuous only in tangent (G1), not in rate: a deliberate trade
 * for a predictable edit.
 *
 * An anchor's kind is not stored. It is derived (`isSmooth`: both handles out, collinear, opposite); an open path's end has
 * one handle at most and counts as a corner that curves into its segment (`endHandle`).
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/tools/src/draw2.rs` (`smooth_handles`, `end_handle`, `curvature_spline`) and `draw2/curvature.rs`
 * (`curvature_move`, `_insert`, `_smooth`, `_remove`, `_extend`, `_close`), MIT OR Apache-2.0.
 *
 * @module curvature-spline
 * @license MIT
 */

import { hasIn, hasOut, isSmooth } from './anchor-path.ts'
import { insertAnchor } from './path-edit.ts'
import type { Anchor, Pt, SubPath } from './anchor-path.ts'

// ---- small vector helpers ---------------------------------------------------------------------------------------------

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k })
const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y
const cross = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x
const len = (a: Pt): number => Math.hypot(a.x, a.y)
const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
const finite = (p: Pt): boolean => Number.isFinite(p.x) && Number.isFinite(p.y)
const copy = (p: Pt): Pt => ({ x: p.x, y: p.y })

/** An anchor with no handles. */
export const cornerAnchor = (p: Pt): Anchor => ({ p: copy(p), hIn: copy(p), hOut: copy(p) })

/** A handle's length as a fraction of its segment's chord where the handle runs along the chord. */
const HANDLE_K = 1 / 3

/**
 * sin 15°: the sine of half the angle between a smooth point's chords below which its handles shorten (a turn tighter than
 * 30° is cut back toward a corner instead of swinging round the circle through the three points, which for a narrow V is
 * a near-whole circle). Also `cos 75°`, the turn up to which `fitToTangent` shortens in full.
 */
const TIGHT_TURN = 0.2588190451025208

/**
 * How long a handle leaving along `dir` should be for its segment, `chord`, to follow a circular arc: `|chord| / (3 cos²(α/2))`,
 * `α` the angle between the handle and the chord. A third of the chord along it, up to two thirds at 90° (the cap: a handle
 * turned further is treated as at 90°).
 */
export const arcHandle = (chord: Pt, dir: Pt): number => {
  const l = len(chord)
  const ld = len(dir)
  if (!(l > 1e-9 && ld > 1e-12)) return 0
  const cos = Math.min(1, Math.max(0, dot(dir, chord) / (ld * l)))
  return 2 * HANDLE_K * l / (1 + cos)
}

/**
 * The handles `[in, out]` of a smooth point `p` between `prev` and `next`, so the curve through the three follows the
 * circle through them: both along that circle's tangent at `p`, the direction of
 * `(next − p)/|next − p|² − (prev − p)/|prev − p|²` (the shorter side weighs more), each as long as `arcHandle` says for its
 * own segment; in a turn tighter than 30° shorter, by the square of how far it is under, so a narrow V comes to a point.
 * Three points in a line give a straight tangent. `null` when there is no direction (a chord of no length, or a fold
 * straight back on itself): the point is then a corner.
 */
export const smoothHandles = (prev: Pt, p: Pt, next: Pt): [Pt, Pt] | null => {
  const a = sub(prev, p)
  const b = sub(next, p)
  const la2 = dot(a, a)
  const lb2 = dot(b, b)
  if (!(Number.isFinite(la2) && Number.isFinite(lb2)) || la2 <= 1e-18 || lb2 <= 1e-18) return null
  const la = Math.sqrt(la2)
  const lb = Math.sqrt(lb2)
  // in a line with `p` not between its neighbours, the path folds straight back
  if (Math.abs(cross(a, b)) <= 1e-9 * la * lb && dot(a, b) > 0) return null
  const t = sub(mul(b, 1 / lb2), mul(a, 1 / la2))
  const lt = len(t)
  if (!Number.isFinite(lt) || lt * Math.min(la, lb) <= 1e-9) return null
  const u = mul(t, 1 / lt)
  // sin(φ/2) = √((1 − cos φ) / 2), φ the angle at `p` between the chords
  const cos = Math.min(1, Math.max(-1, dot(a, b) / (la * lb)))
  const k = Math.min(1, Math.sqrt((1 - cos) / 2) / TIGHT_TURN) ** 2
  const hIn = sub(p, mul(u, k * arcHandle(a, mul(u, -1))))
  const hOut = add(p, mul(u, k * arcHandle(b, u)))
  return finite(hIn) && finite(hOut) ? [hIn, hOut] : null
}

/**
 * The one handle an end `p` of an open path gets so its segment, to the neighbour `q`, follows the same circle as the curve at
 * `q`: `q`'s tangent mirrored in the chord, so the end leaves the chord at the angle the curve meets `q` at, and as long as
 * `arcHandle` says. Where `q`'s own handle on their segment falls short of the circle's (a tight turn at `q`), the end handle
 * turns toward the chord and shortens in that share, so the end segment straightens too. `forward` when `p` comes before `q`
 * on the path (its first anchor), else after it (its last). `null` when `q` has no handle to take a tangent from (a corner):
 * the segment stays straight.
 */
export const endHandle = (p: Pt, q: Anchor, forward: boolean): Pt | null => {
  let t: Pt
  if (hasOut(q)) t = sub(q.hOut, q.p)
  else if (hasIn(q)) t = sub(q.p, q.hIn)
  else return null
  if (!forward) t = mul(t, -1)
  const chord = sub(q.p, p)
  const lt = len(t)
  const lc = len(chord)
  if (!(lt > 1e-12 && lc > 1e-9)) return null
  const tn = mul(t, 1 / lt)
  const c = mul(chord, 1 / lc)
  let d = sub(mul(c, 2 * dot(tn, c)), tn)
  const back = sub(forward ? q.hIn : q.hOut, q.p)
  const full = arcHandle(sub(p, q.p), back)
  const share = len(back) > 1e-9 && full > 1e-9 ? Math.min(1, len(back) / full) : 1
  // short of the circle, the end also turns toward its chord in that share
  d = add(mul(c, 1 - share), mul(d, share))
  d = mul(d, 1 / Math.max(len(d), 1e-12))
  const h = add(p, mul(d, share * arcHandle(chord, d)))
  return finite(h) ? h : null
}

/**
 * The handle that carries the curve on from the anchor `e` toward `to`: along the way it comes in (its own handle, else the
 * tangent of the segment from `prev`), a third of the distance long. None when there is no way in.
 */
const continueHandle = (e: Anchor, prev: Anchor | null, to: Pt): Pt => {
  const back = hasIn(e) ? e.hIn : prev ? (dist(prev.hOut, e.p) > 1e-9 ? prev.hOut : prev.p) : null
  const d = back ? sub(e.p, back) : { x: 0, y: 0 }
  const l = len(d)
  return l > 1e-9 ? add(e.p, mul(d, dist(e.p, to) / 3 / l)) : copy(e.p)
}

/**
 * A point of a Curvature path: a corner (no handles), a smooth stop (`stop`: the segment into it is shaped as if the path
 * ended there, and the path goes on along its tangent, so later points leave that segment alone), else smooth.
 */
export interface CurvaturePoint { p: Pt, corner: boolean, stop?: boolean }

/**
 * A spline through `points` by the Curvature rule: each stretch of three points follows the circle through them. Every smooth
 * point takes `smoothHandles` from its neighbours (a corner, or one with no direction, gets none); with three or more points
 * the ends of an open path get `endHandle` into the curve unless flagged a corner, and a closed path has no ends. Two points
 * are a straight line. A `stop` point takes nothing from the point after it (the first point has no segment in, so it ignores
 * the flag). Drawing, preview and every re-curve use this one rule.
 */
export const curvatureSpline = (points: CurvaturePoint[], closed: boolean): SubPath => {
  const n = points.length
  const anchors: Anchor[] = points.map(({ p, corner }, i) => {
    const openEnd = !closed && (i === 0 || i + 1 === n)
    if (n < 3 || corner || openEnd) return cornerAnchor(p)
    const prev = points[(i + n - 1) % n].p
    const next = points[(i + 1) % n].p
    const h = smoothHandles(prev, p, next)
    return h ? { p: copy(p), hIn: h[0], hOut: h[1] } : cornerAnchor(p)
  })
  if (n >= 3) {
    // in path order: a stop takes its incoming handle from the point before it, which may be a stop too
    points.forEach(({ corner, stop }, i) => {
      if (!stop || corner || i === 0) return
      const e = cornerAnchor(anchors[i].p)
      const prev = anchors[i - 1]
      e.hIn = endHandle(e.p, prev, false) ?? e.hIn
      const next = i + 1 < n ? anchors[i + 1] : closed ? anchors[0] : null
      if (next) e.hOut = continueHandle(e, prev, next.p)
      anchors[i] = e
    })
  }
  if (n >= 3 && !closed) {
    // the end handles mirror the neighbours' tangents, which are in place by now
    if (!points[0].corner) {
      const h = endHandle(anchors[0].p, anchors[1], true)
      if (h) anchors[0].hOut = h
    }
    if (!points[n - 1].corner) {
      const h = endHandle(anchors[n - 1].p, anchors[n - 2], false)
      if (h) anchors[n - 1].hIn = h
    }
  }
  return { closed: closed && n > 2, anchors }
}

// ---- editing a path the tool did not draw ------------------------------------------------------------------------------

/** The anchors before and after anchor `i` of `sp` (round the start of a closed one). */
const neighbours = (sp: SubPath, i: number): [number | null, number | null] => {
  const n = sp.anchors.length
  const wrap = sp.closed && n > 1
  const prev = i > 0 ? i - 1 : wrap ? n - 1 : null
  const next = i + 1 < n ? i + 1 : wrap ? 0 : null
  return [prev, next]
}

const FADE_HALF_TURN = TIGHT_TURN

/**
 * Handle `h` of the point `q` on its segment to `b`, whose handle there is `hb`, shortened toward the handle of the circular
 * arc tangent to both handle lines: `2/3 · (1 − tan²(θ/4))` of `q`'s distance `r` to where the lines meet, `θ` the turn
 * between them. A longer handle swings the segment out past `b`'s tangent line. The shortening applies in full while the
 * lines meet at least half the chord ahead of `b` and the turn is at most 150°, and fades to none as the meeting point comes
 * back to `b` or the turn nears a half turn, so the handle changes continuously as `q` moves. Where `b` is on the circle
 * `smoothHandles` follows, the arc is the circle's and `h` is unchanged; `h` is also unchanged when `b` has no handle there
 * or the lines are parallel.
 */
const fitToTangent = (q: Pt, h: Pt, b: Pt, hb: Pt): Pt => {
  let d = sub(h, q)
  let t = sub(hb, b)
  const ld = len(d)
  const lt = len(t)
  const w = sub(b, q)
  const chord = len(w)
  if (!(ld > 1e-9 && lt > 1e-9 && chord > 1e-9)) return h
  d = mul(d, 1 / ld)
  t = mul(t, 1 / lt)
  const den = cross(d, t)
  if (Math.abs(den) <= 1e-12) return h
  // q + r·d = b + s·t
  const r = cross(w, t) / den
  const s = cross(w, d) / den
  // the curve leaves `b` along `t` and comes into `q` along −d
  const cosHalf = Math.sqrt(Math.min(1, Math.max(0, (1 - dot(t, d)) / 2)))
  // a circular arc under a half turn meets its tangents at least half its chord out; toward a half turn the lines meet ever
  // further away and the shortening fades out
  const weight = Math.min(1, Math.max(0, 2 * s / chord)) * Math.min(1, cosHalf / FADE_HALF_TURN)
  const tan2 = (1 - cosHalf) / (1 + cosHalf)
  const cap = (2 / 3) * (1 - tan2) * Math.abs(r)
  if (!(weight > 0 && Number.isFinite(cap) && ld > cap)) return h
  return add(q, mul(d, ld + (cap - ld) * weight))
}

/**
 * Move anchor `i` of `sp` to `q` as the Curvature tool drags a point: only the two segments at it change. A smooth anchor
 * takes the rule's own handles (`smoothHandles`: along the circle through it and its neighbours), each no longer than
 * `fitToTangent` allows against the neighbour's handle on its segment, so a point dragged far out narrows toward it instead of
 * swinging wide around that circle. The neighbours' handles on those segments, and a corner's own handles, keep their
 * directions, their lengths scaling with their segment's chord, so the segments beyond don't move and a corner without
 * handles keeps none.
 *
 * The neighbours' tangents are not re-curved: a selected path may come from the Pen or any other tool, and turning its smooth
 * points would reshape what the user drew. An open path's end keeps its one handle's direction.
 * @returns false (and `sp` untouched) when there is no anchor `i`
 */
export const curvatureMove = (sp: SubPath, i: number, q: Pt): boolean => {
  const a = sp.anchors[i]
  if (!a) return false
  const smooth = isSmooth(a)
  const own: [Pt, Pt] = [sub(a.hIn, a.p), sub(a.hOut, a.p)]
  const ends: [Anchor | null, Anchor | null] = [null, null]
  neighbours(sp, i).forEach((j, side) => {
    const b = j === null ? undefined : sp.anchors[j]
    if (!b) return
    const old = dist(a.p, b.p)
    const s = old > 1e-9 ? dist(q, b.p) / old : 1
    if (side === 0) b.hOut = add(b.p, mul(sub(b.hOut, b.p), s))
    else b.hIn = add(b.p, mul(sub(b.hIn, b.p), s))
    own[side] = mul(own[side], s)
    ends[side] = b
  })
  const m: Anchor = { p: copy(q), hIn: add(q, own[0]), hOut: add(q, own[1]) }
  const [prev, next] = ends
  if (smooth && prev && next) {
    const h = smoothHandles(prev.p, q, next.p)
    if (h) {
      m.hIn = fitToTangent(q, h[0], prev.p, prev.hOut)
      m.hOut = fitToTangent(q, h[1], next.p, next.hIn)
    }
  }
  sp.anchors[i] = m
  return true
}

/**
 * Make anchor `i` of `sp` smooth as the Curvature tool curves a point: `smoothHandles` from its neighbours, or at an end of an
 * open path the one `endHandle` into the curve (no outer handle: it stays a corner, as the ends `curvatureSpline` makes).
 * @returns false (and `sp` unchanged) when there is no anchor `i` or no direction: the neighbours coincide with it or fold
 * back on it, or an end's neighbour has no handle to take a tangent from
 */
export const curvatureSmooth = (sp: SubPath, i: number): boolean => {
  const a = sp.anchors[i]
  if (!a) return false
  const [pi, ni] = neighbours(sp, i)
  const prev = pi === null ? null : sp.anchors[pi]
  const next = ni === null ? null : sp.anchors[ni]
  let m: Anchor | null = null
  if (prev && next) {
    const h = smoothHandles(prev.p, a.p, next.p)
    if (h) m = { p: copy(a.p), hIn: h[0], hOut: h[1] }
  } else if (next) {
    const h = endHandle(a.p, next, true)
    if (h) m = { p: copy(a.p), hIn: copy(a.p), hOut: h }
  } else if (prev) {
    const h = endHandle(a.p, prev, false)
    if (h) m = { p: copy(a.p), hIn: h, hOut: copy(a.p) }
  }
  if (!m) return false
  sp.anchors[i] = m
  return true
}

/** Make anchor `i` a corner: both handles go. @returns false when there is no anchor `i` */
export const curvatureCorner = (sp: SubPath, i: number): boolean => {
  const a = sp.anchors[i]
  if (!a) return false
  sp.anchors[i] = cornerAnchor(a.p)
  return true
}

/**
 * Whether anchor `i` reads as smooth to the Curvature tool: a smooth anchor, or an end of an open path with a handle into its
 * segment (the ends the tool curves are corners with one handle). What a click that toggles flips.
 */
export const curvesLikeSmooth = (sp: SubPath, i: number): boolean => {
  const a = sp.anchors[i]
  if (!a) return false
  if (!sp.closed && (i === 0 || i + 1 === sp.anchors.length)) return hasIn(a) || hasOut(a)
  return isSmooth(a)
}

/** Toggle anchor `i` between smooth and corner. @returns whether anything changed */
export const curvatureToggle = (sp: SubPath, i: number): boolean =>
  curvesLikeSmooth(sp, i) ? curvatureCorner(sp, i) : curvatureSmooth(sp, i)

/**
 * Add a smooth anchor at `t` on segment `seg` of `sp` without changing its shape: the new anchor's index. On a straight
 * segment its handles lie along it, each a third of its own part of the segment (a line is a circle's limit), so a drag bends
 * the line evenly; a drag then moves it as a smooth point (`curvatureMove`). `null` when there is no such segment.
 */
export const curvatureInsert = (sp: SubPath, seg: number, t: number): number | null => {
  const count = sp.closed ? sp.anchors.length : sp.anchors.length - 1
  if (!(seg >= 0 && seg < count)) return null
  const n = sp.anchors.length
  const line = !hasOut(sp.anchors[seg]) && !hasIn(sp.anchors[(seg + 1) % n])
  const i = insertAnchor(sp, seg, Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0.5)
  if (line) curvatureSmooth(sp, i)
  return i
}

/**
 * Remove anchor `i` of `sp` as the Curvature tool deletes a point: the curve where it was follows the remaining points. Each
 * neighbour that curves by the tool's rule (a smooth anchor, or an end of an open path with a handle into its segment) takes
 * new handles from its new neighbours, and so does an end beyond one of them whose handle mirrors its tangent. A corner
 * neighbour keeps its handles' directions, the one on the new segment scaled with its chord, as `curvatureMove` scales them.
 * With two anchors left the subpath is open and those that curve by the rule lose their handles (two points are a line); a
 * corner keeps its handles.
 * @returns false (and `sp` unchanged) when there is no anchor `i`
 */
export const curvatureRemove = (sp: SubPath, i: number): boolean => {
  const n = sp.anchors.length
  const a = sp.anchors[i]
  if (!a) return false
  const closed = sp.closed
  const isEnd = (j: number): boolean => !closed && (j === 0 || j + 1 === n)
  // An end without a handle beside a corner without handles is stored the same whether it was Alt-clicked or not, so it
  // curves, as an end the tool places does by default. Beside a tangent, a missing handle means a corner.
  const flags = sp.anchors.map((b, j) => {
    if (!isEnd(j)) return isSmooth(b)
    const near = sp.anchors[j === 0 ? 1 : Math.max(0, n - 2)]
    return hasIn(b) || hasOut(b) || !near || endHandle(b.p, near, j === 0) === null
  })
  const curved = (j: number): boolean => flags[j] ?? false
  const [prev, next] = neighbours(sp, i)
  // a corner on both sides of the removed point: its handle on the new segment scales with it
  if (prev !== null && next !== null && prev !== next) {
    for (const [j, other, out] of [[prev, next, true], [next, prev, false]] as Array<[number, number, boolean]>) {
      if (curved(j)) continue
      const b = sp.anchors[j]
      const to = sp.anchors[other].p
      const old = dist(b.p, a.p)
      const s = old > 1e-9 ? dist(b.p, to) / old : 1
      if (out) b.hOut = add(b.p, mul(sub(b.hOut, b.p), s))
      else b.hIn = add(b.p, mul(sub(b.hIn, b.p), s))
    }
  }
  let again = [prev, next].filter((j): j is number => j !== null && curved(j))
  // an end beside a smooth neighbour mirrors that neighbour's tangent, which changes
  for (const j of [...again]) {
    if (!isEnd(j)) again.push(...neighbours(sp, j).filter((k): k is number => k !== null && k !== i && isEnd(k) && curved(k)))
  }
  sp.anchors.splice(i, 1)
  again = [...new Set(again.map((j) => (j > i ? j - 1 : j)))].sort((x, y) => x - y)
  const m = sp.anchors.length
  if (m < 3) sp.closed = false
  if (!sp.closed && m) {
    // a new end has nothing beyond it
    sp.anchors[0].hIn = copy(sp.anchors[0].p)
    sp.anchors[m - 1].hOut = copy(sp.anchors[m - 1].p)
  }
  const end = (j: number): boolean => !sp.closed && (j === 0 || j + 1 === m)
  const inner = again.filter((j) => !end(j))
  const ends = again.filter(end)
  // the inner anchors first: an end's handle mirrors its neighbour's tangent
  for (const j of inner) {
    const [pi, ni] = neighbours(sp, j)
    const x = sp.anchors[j].p
    const h = pi !== null && ni !== null ? smoothHandles(sp.anchors[pi].p, x, sp.anchors[ni].p) : null
    sp.anchors[j] = h ? { p: copy(x), hIn: h[0], hOut: h[1] } : cornerAnchor(x)
  }
  for (const j of ends) {
    const first = j === 0
    const near = first ? sp.anchors[1] : sp.anchors[j - 1]
    const x = sp.anchors[j].p
    // two points are a line
    const h = near && m >= 3 ? endHandle(x, near, first) : null
    const e = cornerAnchor(x)
    if (h) {
      if (first) e.hOut = h
      else e.hIn = h
    }
    sp.anchors[j] = e
  }
  return true
}

/** How the end a path goes on from bends into the new segment (`curvatureExtend`, `curvatureClose`). */
export type EndCurve = 'keep' | 'smooth' | 'corner'

const reverseInPlace = (sp: SubPath): void => {
  sp.anchors.reverse()
  for (const a of sp.anchors) [a.hIn, a.hOut] = [a.hOut, a.hIn]
}

/** Bend the last anchor of `sp` into a new segment on to `to`, as `how` says. */
const bendLast = (sp: SubPath, to: Pt, how: EndCurve): void => {
  const k = sp.anchors.length
  const e = sp.anchors[k - 1]
  if (!e) return
  const prev = k >= 2 ? sp.anchors[k - 2] : null
  if (how === 'corner') {
    e.hIn = copy(e.p)
    e.hOut = copy(e.p)
  } else if (how === 'smooth') {
    const h = prev ? smoothHandles(prev.p, e.p, to) : null
    if (h) {
      e.hIn = h[0]
      e.hOut = h[1]
    } else {
      // nothing before it, or no direction: the segment stays straight (two points are a line)
      e.hIn = copy(e.p)
      e.hOut = copy(e.p)
    }
  } else {
    e.hOut = continueHandle(e, prev, to)
  }
}

/**
 * Go on from an end of the open subpath `sp` (its start with `start`) to a new end at `p`; the old end bends into the new
 * segment as `how` says. The new end has no handle on the outer side and, unless it is a `corner`, the one `endHandle` into
 * the curve, so its segment curves as the last one of a path drawn from scratch does.
 */
export const curvatureExtend = (sp: SubPath, start: boolean, p: Pt, how: EndCurve, corner: boolean): void => {
  if (start) reverseInPlace(sp)
  bendLast(sp, p, how)
  const end = cornerAnchor(p)
  const old = sp.anchors[sp.anchors.length - 1]
  if (!corner && old) end.hIn = endHandle(p, old, false) ?? copy(p)
  sp.anchors.push(end)
  if (start) reverseInPlace(sp)
}

/** Close the open subpath `sp` from its end (its start with `start`): that end bends into the closing segment as `how` says, and the other keeps its curve. */
export const curvatureClose = (sp: SubPath, start: boolean, how: EndCurve): void => {
  if (start) reverseInPlace(sp)
  const first = sp.anchors[0]
  const last = sp.anchors[sp.anchors.length - 1]
  if (first && last) {
    const f = copy(first.p)
    const l = copy(last.p)
    bendLast(sp, f, how)
    reverseInPlace(sp)
    bendLast(sp, l, 'keep')
    reverseInPlace(sp)
    sp.closed = true
  }
  if (start) reverseInPlace(sp)
}

/**
 * Smooth every anchor of `sp` through its own position, by the rule, leaving the anchors where they are: a lossless "round
 * my polyline". An anchor whose path turns by more than `maxTurnDeg` there stays as it is (an intended sharp corner), and so
 * does one with no direction. Open ends curve into their segment once the path has three anchors.
 * @returns whether anything changed
 */
export const smoothThroughAnchors = (sp: SubPath, maxTurnDeg = 120): boolean => {
  const n = sp.anchors.length
  if (n < 3) return false
  const points = sp.anchors.map((a) => a.p)
  const next = sp.anchors.map((a) => a)
  let changed = false
  const apply = (j: number, a: Anchor): void => {
    next[j] = a
    changed = true
  }
  for (let j = 0; j < n; j++) {
    const open = !sp.closed && (j === 0 || j + 1 === n)
    if (open) continue
    const prev = points[(j + n - 1) % n]
    const nxt = points[(j + 1) % n]
    const a = sub(points[j], prev)
    const b = sub(nxt, points[j])
    const turn = Math.abs(Math.atan2(cross(a, b), dot(a, b))) * 180 / Math.PI
    if (turn > maxTurnDeg) continue
    const h = smoothHandles(prev, points[j], nxt)
    if (h) apply(j, { p: copy(points[j]), hIn: h[0], hOut: h[1] })
  }
  if (!sp.closed) {
    const head = endHandle(points[0], next[1], true)
    if (head && !hasOut(sp.anchors[0])) apply(0, { ...cornerAnchor(points[0]), hOut: head })
    const tail = endHandle(points[n - 1], next[n - 2], false)
    if (tail && !hasIn(sp.anchors[n - 1])) apply(n - 1, { ...cornerAnchor(points[n - 1]), hIn: tail })
  }
  if (changed) sp.anchors = next
  return changed
}
