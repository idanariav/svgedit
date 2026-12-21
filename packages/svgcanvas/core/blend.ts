/**
 * Blends: the geometry and paint of the steps between two key shapes. DOM-free; `blend-canvas.js` has the elements.
 *
 * - **Paths** are matched anchor by anchor: subpaths are paired in order (a missing one grows out of a point at the
 *   centre of the other path), resampled to equal anchor counts by splitting the longest segments, closed ones turned
 *   to the same winding and to the start anchor that twists least.
 * - **Paint** (`fill`, `stroke`) interpolates in OKLab, so mid-colours are perceptually even; opacities, stroke width,
 *   miter limit, dashes and dash offset interpolate as numbers; everything that cannot (caps, joins, fill rule,
 *   gradients, `none` against a colour) switches halfway.
 * - **Step counts**: a fixed number, a distance between steps, or "smooth colour" (enough steps that neighbours differ
 *   by about two levels of the largest colour channel).
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/doc/src/blend.rs`
 * (`PathPair`, `lerp_paint`, `lerp_dash`, `blend_step_count`), MIT OR Apache-2.0. Colours go through OKLab (VectorCraft
 * interpolates in the document's colour model); groups, text and gradient stop resampling are not ported. Spines
 * (`reverseSubpath`, `spineStops`, `centreOn`) are in `blend-canvas.js`: steps ride the spine by arc length.
 *
 * @module blend
 * @license MIT
 */

import { useMode, useParser, parse, modeRgb, modeOklab, parseHex, parseNamed, parseRgb, parseHsl, modeHsl, parseTransparent, formatHex } from 'culori/fn'
import { segCubic, splitCubic, evalCubic, isLineSegment, anchorBBox, cubicLength } from './anchor-path.ts'

import type { Anchor, Pt, SubPath } from './anchor-path.ts'

const toRgb = useMode(modeRgb)
const toOklab = useMode(modeOklab)
useMode(modeHsl)
for (const parser of [parseHex, parseNamed, parseRgb, parseHsl, parseTransparent]) useParser(parser)

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) })
const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y)

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const cloneAnchor = (a: Anchor): Anchor => ({ p: { ...a.p }, hIn: { ...a.hIn }, hOut: { ...a.hOut } })
const cloneSub = (sp: SubPath): SubPath => ({ closed: sp.closed, anchors: sp.anchors.map(cloneAnchor) })

/**
 * Split segment `i` of `sp` at parameter `t` (its middle by default), adding an anchor.
 * @param sp edited in place
 */
const splitSegment = (sp: SubPath, i: number, t = 0.5): void => {
  const n = sp.anchors.length
  const a = sp.anchors[i]
  const j = (i + 1) % n
  const b = sp.anchors[j]
  const straight = isLineSegment(a, b)
  const c = segCubic(sp, i)
  const left = splitCubic(c, 0, t)
  const right = splitCubic(c, t, 1)
  const mid = left.p3
  if (!straight) {
    a.hOut = left.p1
    b.hIn = right.p2
  }
  const anchor: Anchor = straight
    ? { p: mid, hIn: { ...mid }, hOut: { ...mid } }
    : { p: mid, hIn: left.p2, hOut: right.p1 }
  sp.anchors.splice(i + 1, 0, anchor)
}

/**
 * Add anchors to `sp` until it has `n`, splitting the longest segment each time.
 * @param sp edited in place
 */
const grow = (sp: SubPath, n: number): void => {
  let guard = 0
  while (sp.anchors.length < n && guard++ < 20000) {
    const segs = sp.closed ? sp.anchors.length : sp.anchors.length - 1
    if (segs < 1) {
      const last = sp.anchors[sp.anchors.length - 1]
      sp.anchors.push(cloneAnchor(last))
      continue
    }
    let best = 0
    let bestLen = -1
    for (let i = 0; i < segs; i++) {
      const len = dist(sp.anchors[i].p, sp.anchors[(i + 1) % sp.anchors.length].p)
      if (len > bestLen) {
        bestLen = len
        best = i
      }
    }
    splitSegment(sp, best)
  }
}

/**
 * Signed area of a subpath (positive: clockwise on screen), from points along its segments.
 */
const signedArea = (sp: SubPath): number => {
  const pts: Pt[] = []
  const segs = sp.anchors.length
  for (let i = 0; i < segs; i++) {
    const c = segCubic(sp, i)
    for (let k = 0; k < 4; k++) pts.push(evalCubic(c, k / 4))
  }
  let area = 0
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    area += p.x * q.y - q.x * p.y
  })
  return area / 2
}

/**
 * Reverse a closed subpath, keeping its first anchor first.
 * @param sp edited in place
 */
const reverseClosed = (sp: SubPath): void => {
  const flipped = sp.anchors.map((a) => ({ p: a.p, hIn: a.hOut, hOut: a.hIn })).reverse()
  flipped.unshift(flipped.pop() as Anchor) // the old first anchor stays first
  sp.anchors = flipped
}

/**
 * `sp` backwards: the same curve, run the other way (an open subpath's ends swap; a closed one keeps its first anchor).
 * @returns a new subpath
 */
export const reverseSubpath = (sp: SubPath): SubPath => {
  const out = cloneSub(sp)
  if (sp.closed) reverseClosed(out)
  else out.anchors = out.anchors.map((x) => ({ p: x.p, hIn: x.hOut, hOut: x.hIn })).reverse()
  return out
}

/**
 * The arc lengths at which `count` keys sit along a spine of `length`, evenly spread, the first at the start and the
 * last at the end.
 */
export const spineStops = (length: number, count: number): number[] => Array.from({ length: count }, (_, i) => (length * i) / Math.max(1, count - 1))

/**
 * The index of the anchor of an open subpath that sits `s` along it, adding one (splitting a segment) when none does.
 * Lengths are those of the cubics, scaled so that the whole is `total` (the length the caller measured the stop by).
 * @param sp edited in place
 * @param s arc length from the start
 * @param total the subpath's length
 */
export const splitAtLength = (sp: SubPath, s: number, total: number): number => {
  const segs = sp.anchors.length - 1
  const lens = Array.from({ length: segs }, (_, i) => cubicLength(segCubic(sp, i)))
  const sum = lens.reduce((a, b) => a + b, 0)
  if (segs < 1 || sum < 1e-9 || total < 1e-9) return 0
  const target = Math.min(1, Math.max(0, s / total)) * sum
  let before = 0
  for (let i = 0; i < segs; i++) {
    if (target <= before + lens[i] + 1e-9) {
      const u = lens[i] > 1e-12 ? (target - before) / lens[i] : 0
      if (u < 1e-4) return i
      if (u > 1 - 1e-4) return i + 1
      const c = segCubic(sp, i)
      let lo = 0
      let hi = 1
      for (let k = 0; k < 30; k++) {
        const mid = (lo + hi) / 2
        if (cubicLength(splitCubic(c, 0, mid)) < u * lens[i]) lo = mid
        else hi = mid
      }
      splitSegment(sp, i, (lo + hi) / 2)
      return i + 1
    }
    before += lens[i]
  }
  return sp.anchors.length - 1
}

/**
 * A copy of an open subpath with an anchor under each of `count` keys spread evenly along it (the stops of `spineStops`),
 * and the anchors' indices: those are the pins, the places a key holds the spine by.
 * @param total the subpath's length
 * @returns `pins` is null when two keys would share an anchor
 */
export const pinSpine = (sp: SubPath, count: number, total: number): { sp: SubPath, pins: number[] | null } => {
  const out = cloneSub(sp)
  const stops = spineStops(total, count)
  const marks: Anchor[] = []
  // From the far end back: a split further along does not move the indices of the stops before it.
  for (let k = count - 1; k >= 0; k--) marks[k] = out.anchors[splitAtLength(out, stops[k], total)]
  const pins = marks.map((a) => out.anchors.indexOf(a))
  return { sp: out, pins: pins.every((v, i) => i === 0 || v > pins[i - 1]) ? pins : null }
}

/**
 * The pins of a spine run the other way, for the keys in the same order (the first key now holds where the last did).
 * @param anchors how many anchors the spine has
 */
export const reversePins = (pins: number[], anchors: number): number[] => pins.map((i) => anchors - 1 - i).reverse()

/**
 * `subpaths` moved so that the centre of their bounding box is at `to`.
 * @returns new subpaths
 */
export const centreOn = (subpaths: SubPath[], to: Pt): SubPath[] => {
  const box = anchorBBox(subpaths)
  const dx = to.x - (box.x + box.width / 2)
  const dy = to.y - (box.y + box.height / 2)
  const move = (pt: Pt): Pt => ({ x: pt.x + dx, y: pt.y + dy })
  return subpaths.map((sp) => ({ closed: sp.closed, anchors: sp.anchors.map((x) => ({ p: move(x.p), hIn: move(x.hIn), hOut: move(x.hOut) })) }))
}

/**
 * `subpaths` turned by `angle` (radians, clockwise on screen) about the centre of their bounding box.
 * @returns new subpaths
 */
export const rotateSubpaths = (subpaths: SubPath[], angle: number): SubPath[] => {
  const box = anchorBBox(subpaths)
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const turn = (pt: Pt): Pt => ({ x: cx + (pt.x - cx) * cos - (pt.y - cy) * sin, y: cy + (pt.x - cx) * sin + (pt.y - cy) * cos })
  return subpaths.map((sp) => ({ closed: sp.closed, anchors: sp.anchors.map((x) => ({ p: turn(x.p), hIn: turn(x.hIn), hOut: turn(x.hOut) })) }))
}

/** Anchor positions relative to their box centre, scaled to unit size. */
const normalised = (sp: SubPath): Pt[] => {
  const xs = sp.anchors.map((a) => a.p.x)
  const ys = sp.anchors.map((a) => a.p.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const s = Math.max(x1 - x0, y1 - y0, 1e-9)
  return sp.anchors.map((a) => ({ x: (a.p.x - cx) / s, y: (a.p.y - cy) / s }))
}

/**
 * The rotation of `b`'s anchors that best matches `a`'s: the start point that keeps a closed blend from twisting.
 */
const bestRotation = (a: SubPath, b: SubPath): number => {
  const qa = normalised(a)
  const qb = normalised(b)
  const m = Math.min(qa.length, qb.length)
  if (m < 2) return 0
  const cost = (s: number): number => {
    let sum = 0
    for (let j = 0; j < m; j++) sum += Math.hypot(qa[j].x - qb[(j + s) % m].x, qa[j].y - qb[(j + s) % m].y) ** 2
    return sum
  }
  const stride = Math.ceil(m / 512)
  let best = 0
  let bestCost = Infinity
  for (let s = 0; s < m; s += stride) {
    const c = cost(s)
    if (c < bestCost) {
      bestCost = c
      best = s
    }
  }
  if (stride > 1) {
    for (let s = best - stride; s <= best + stride; s++) {
      const r = (s + m) % m
      const c = cost(r)
      if (c < bestCost) {
        bestCost = c
        best = r
      }
    }
  }
  return best
}

const centreOf = (subs: SubPath[]): Pt => {
  const box = anchorBBox(subs)
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : { x: 0, y: 0 }
}

export interface PathPair {
  a: SubPath[]
  b: SubPath[]
}

/**
 * Two paths prepared for interpolation: subpaths paired in order, with equal anchor counts, the same winding and
 * matching start points.
 */
export const pairPaths = (a: SubPath[], b: SubPath[]): PathPair => {
  const n = Math.max(a.length, b.length)
  const ca = centreOf(a)
  const cb = centreOf(b)
  const point = (like: SubPath, c: Pt): SubPath => ({
    closed: like.closed,
    anchors: like.anchors.map(() => ({ p: { ...c }, hIn: { ...c }, hOut: { ...c } }))
  })
  const outA: SubPath[] = []
  const outB: SubPath[] = []
  for (let i = 0; i < n; i++) {
    const sa = a[i] ? cloneSub(a[i]) : point(b[i], ca)
    const sb = b[i] ? cloneSub(b[i]) : point(a[i], cb)
    const closed = sa.closed && sb.closed && sa.anchors.length > 2 && sb.anchors.length > 2
    if (closed && signedArea(sa) * signedArea(sb) < 0) reverseClosed(sb)
    const m = Math.max(sa.anchors.length, sb.anchors.length)
    grow(sa, m)
    grow(sb, m)
    if (closed) {
      const r = bestRotation(sa, sb)
      sb.anchors = [...sb.anchors.slice(r), ...sb.anchors.slice(0, r)]
    }
    outA.push(sa)
    outB.push(sb)
  }
  return { a: outA, b: outB }
}

/**
 * The paired paths at `t` (0 = the first, 1 = the second).
 */
export const pathAt = (pair: PathPair, t: number): SubPath[] => pair.a.map((sa, i) => {
  const sb = pair.b[i]
  return {
    closed: t < 0.5 ? sa.closed : sb.closed,
    anchors: sa.anchors.map((x, j) => {
      const y = sb.anchors[j]
      return { p: lerpPt(x.p, y.p, t), hIn: lerpPt(x.hIn, y.hIn, t), hOut: lerpPt(x.hOut, y.hOut, t) }
    })
  }
})

// ---------------------------------------------------------------------------
// Paint
// ---------------------------------------------------------------------------

/**
 * The red, green and blue (0..1) of a plain CSS colour.
 * @returns null for `none`, `url(#…)`, `currentColor`, …
 */
export const rgbOf = (str: string | null | undefined): [number, number, number] | null => {
  const c = str ? parse(str.trim()) : undefined
  if (!c) return null
  const { r, g, b } = toRgb(c)
  return [r, g, b]
}

/**
 * Interpolate two paints: two plain colours in OKLab (as `#rrggbb`), anything else switches halfway.
 */
export const lerpPaint = (a: string, b: string, t: number): string => {
  const ca = a.trim() === 'none' ? undefined : parse(a.trim())
  const cb = b.trim() === 'none' ? undefined : parse(b.trim())
  if (!ca || !cb) return t < 0.5 ? a : b
  if (t <= 0) return formatHex(toRgb(ca))
  if (t >= 1) return formatHex(toRgb(cb))
  const x = toOklab(ca)
  const y = toOklab(cb)
  return formatHex(toRgb({ mode: 'oklab', l: lerp(x.l, y.l, t), a: lerp(x.a, y.a, t), b: lerp(x.b, y.b, t) }))
}

const round = (n: number, places = 4): number => {
  const k = 10 ** places
  return Math.round(n * k) / k
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/**
 * Interpolate dash patterns; patterns of different lengths repeat to a common one. A solid stroke against a dashed
 * one switches halfway.
 * @param a `stroke-dasharray` value
 */
const lerpDashes = (a: string, b: string, t: number): string => {
  const list = (s: string): number[] | null => {
    const nums = s.split(/[\s,]+/).filter(Boolean).map(Number)
    return nums.length && nums.every(Number.isFinite) ? (nums.length % 2 ? [...nums, ...nums] : nums) : null
  }
  const pa = list(a)
  const pb = list(b)
  if (!pa || !pb) return t < 0.5 ? a : b
  const n = Math.min(12, (pa.length * pb.length) / gcd(pa.length, pb.length))
  return Array.from({ length: n }, (_, i) => round(lerp(pa[i % pa.length], pb[i % pb.length], t))).join(' ')
}

/** Presentation attributes a blend interpolates (`NUMBERS`, `PAINTS`) or switches halfway (`SWITCHED`). */
const PAINTS = ['fill', 'stroke']
const NUMBERS = ['fill-opacity', 'stroke-opacity', 'opacity', 'stroke-width', 'stroke-miterlimit', 'stroke-dashoffset']
const SWITCHED = ['fill-rule', 'stroke-linecap', 'stroke-linejoin']
export const BLEND_STYLE_ATTRS = [...PAINTS, ...NUMBERS, ...SWITCHED, 'stroke-dasharray']

/** What an attribute is when a shape does not say. */
const DEFAULTS: Record<string, string> = {
  fill: 'black',
  stroke: 'none',
  'fill-opacity': '1',
  'stroke-opacity': '1',
  opacity: '1',
  'stroke-width': '1',
  'stroke-miterlimit': '4',
  'stroke-dashoffset': '0',
  'fill-rule': 'nonzero',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-dasharray': 'none'
}

/**
 * The style of a step between two keys at `t`.
 * @param a presentation attributes of the first key (those it does not set take the SVG default)
 * @param tColour where the paints are (`t` unless a colour shift moves them on their own)
 * @returns only attributes at least one key sets
 */
export const lerpStyle = (a: Record<string, string>, b: Record<string, string>, t: number, tColour: number = t): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const name of BLEND_STYLE_ATTRS) {
    if (!(name in a) && !(name in b)) continue
    const x = a[name] ?? DEFAULTS[name]
    const y = b[name] ?? DEFAULTS[name]
    if (PAINTS.includes(name)) out[name] = lerpPaint(x, y, tColour)
    else if (NUMBERS.includes(name)) {
      const nx = parseFloat(x)
      const ny = parseFloat(y)
      out[name] = Number.isFinite(nx) && Number.isFinite(ny) ? String(round(lerp(nx, ny, t))) : (t < 0.5 ? x : y)
    } else if (name === 'stroke-dasharray') {
      out[name] = x.trim() === 'none' && y.trim() === 'none' ? 'none' : lerpDashes(x, y, t)
    } else out[name] = t < 0.5 ? x : y
  }
  return out
}

// ---------------------------------------------------------------------------
// Step counts
// ---------------------------------------------------------------------------

/** How the steps are distributed between two keys (VectorCraft's Blend Type); `ramp` says how much. */
export type BlendEaseKind = 'in' | 'out' | 'inOut' | 'outIn'
export const EASE_KINDS: readonly BlendEaseKind[] = ['in', 'out', 'inOut', 'outIn']

export interface BlendSpacing {
  mode: 'steps' | 'distance' | 'smooth'
  /** steps between each pair of keys (mode `steps`) */
  steps: number
  /** distance between steps (mode `distance`) */
  distance: number
  /** the distribution of the steps along the way from one key to the next */
  ease: BlendEaseKind
  /** 0 (even spacing) to 100 (the full curve of `ease`) */
  ramp: number
  /** -100..100: moves the colours along their own way (0 keeps them on the even ramp); positive reaches the second key's colour sooner */
  colorShift: number
}

/**
 * Where step `u` (0..1, evenly spaced) lies: a monotone polynomial curve blended with the even position by `ramp`.
 * Ported from VectorCraft's `BlendEase::apply` (crates/doc/src/live/blend_spec.rs), MIT OR Apache-2.0.
 */
export const easeParam = (kind: BlendEaseKind, ramp: number, u: number): number => {
  const x = Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0
  const r = Number.isFinite(ramp) ? Math.min(1, Math.max(0, ramp / 100)) : 0
  let eased: number
  if (kind === 'in') eased = x * x
  else if (kind === 'out') eased = x * (2 - x)
  else if (kind === 'inOut') eased = x * x * (3 - 2 * x)
  else eased = x < 0.5 ? 2 * x * (1 - x) : 0.5 + 2 * (x - 0.5) * (x - 0.5)
  return x + r * (eased - x)
}

/** Where the colours are at even position `u`: `shift` (-100..100) bends the way by a power, 0 leaves it straight. */
export const colourParam = (shift: number, u: number): number => {
  const x = Number.isFinite(u) ? Math.min(1, Math.max(0, u)) : 0
  const s = Number.isFinite(shift) ? Math.min(100, Math.max(-100, shift)) : 0
  return s === 0 ? x : x ** 2 ** (-s / 50)
}

export const MAX_STEPS = 200

/** What the step count of `smooth` spacing looks at. */
export interface KeyLook {
  fill: string | null
  stroke: string | null
  box: { x: number, y: number, width: number, height: number }
}

/** Largest difference (0..1) between the same channel of the fills, and of the strokes, of two keys. */
const colourDistance = (a: KeyLook, b: KeyLook): number => {
  let d = 0
  for (const name of ['fill', 'stroke'] as const) {
    const x = rgbOf(a[name])
    const y = rgbOf(b[name])
    if (x && y) for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(x[k] - y[k]))
  }
  return d
}

/**
 * The number of steps between two keys.
 * @param length distance between the keys (their centres)
 */
export const stepCount = (spacing: BlendSpacing, a: KeyLook, b: KeyLook, length: number): number => {
  if (spacing.mode === 'steps') return Math.min(MAX_STEPS, Math.max(1, Math.round(spacing.steps)))
  if (spacing.mode === 'distance') {
    const d = Math.max(spacing.distance, 0.01)
    return Math.min(MAX_STEPS, Math.max(0, Math.round(length / d) - 1))
  }
  const cd = colourDistance(a, b)
  if (cd > 1 / 255) return Math.min(256, Math.max(1, Math.ceil((cd * 255) / 2)), MAX_STEPS)
  // Same colours: base the count on how far apart the objects are.
  const far = Math.max(
    Math.abs(a.box.x - b.box.x), Math.abs(a.box.x + a.box.width - (b.box.x + b.box.width)),
    Math.abs(a.box.y - b.box.y), Math.abs(a.box.y + a.box.height - (b.box.y + b.box.height))
  )
  return Math.min(MAX_STEPS, Math.max(1, Math.ceil(far / 2)))
}
