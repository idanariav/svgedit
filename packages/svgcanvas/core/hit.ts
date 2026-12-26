/**
 * Geometric hit testing: what a rectangle (the marquee, a lasso's box) reaches, by the shapes themselves rather than by their
 * boxes. One module answers "which objects does this region select?" for the rubber band and the select-by-path tool, in
 * one place, so the rules (touching, enclosed, by drag direction) and the geometry are tested without a browser.
 *
 * The geometry is pure: an element is flattened into polylines in content space (`flattenElement`, the only part that asks the
 * DOM, through `getTotalLength` / `getPointAtLength` for the curves), then `flatTouchesRect` / `flatTouchesPolyline` ask
 * whether stroke or fill meets the region. A shape with no outline to follow (text, an image, `<use>`) counts as its box:
 * on its own the object's box, which the region (a band, or the trail itself) must meet, and inside a group its own box, so
 * that the group is reached by its members and not by the box around all of them. VectorCraft's `hit.rs`
 * (`marquee_in_view`, `touched_by_path`) is the model.
 * @module hit
 * @license MIT
 */

import { isObjectHidden } from './object-state.ts'

/** A point in content space. */
export interface Pt { x: number, y: number }
/** A rectangle in content space. */
export interface Box { x: number, y: number, width: number, height: number }
/** A 2D affine matrix as the SVG matrices carry it. */
export interface Mat { a: number, b: number, c: number, d: number, e: number, f: number }

export const IDENTITY: Mat = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })

// ---- the marquee's rules ---------------------------------------------------------------------------------------------

/**
 * Which objects a marquee takes: `touch` every one it reaches, `enclose` only those wholly inside it, `direction` the
 * enclosed ones when dragged left to right and the touched ones when dragged right to left (the CAD convention).
 */
export type MarqueeMode = 'touch' | 'enclose' | 'direction'
export const MARQUEE_MODES: readonly MarqueeMode[] = Object.freeze(['touch', 'enclose', 'direction'])
export const normalizeMarqueeMode = (value: unknown): MarqueeMode =>
  (MARQUEE_MODES as readonly unknown[]).includes(value) ? value as MarqueeMode : 'touch'

/** Screen pixels of sideways movement from the press within which the drag direction keeps its previous reading. */
export const DIRECTION_DEAD_PX = 3

/** Whether a drag from `startX` to `curX` (screen pixels) reads as left to right; inside the dead zone, `previous` stands. */
export const dragReadsRightward = (startX: number, curX: number, previous: boolean): boolean => {
  const dx = curX - startX
  if (dx > DIRECTION_DEAD_PX) return true
  if (dx < -DIRECTION_DEAD_PX) return false
  return previous
}

/**
 * The rule a marquee applies right now: `inverted` (the E key, an odd number of presses this drag) reverses what the mode
 * says; `rightward` is the drag direction.
 * @returns true to take only what the marquee encloses
 */
export const marqueeEncloses = (mode: MarqueeMode, inverted: boolean, rightward: boolean): boolean => {
  const base = mode === 'enclose' || (mode === 'direction' && rightward)
  return base !== inverted
}

/**
 * The selection a marquee leaves: with `toggle` (Shift) the objects it takes are flipped against what was selected when the
 * press went down, otherwise it is exactly what the marquee takes. Order is the document's, applied by the caller.
 */
export const marqueeSelection = <T>(base: readonly T[], taken: readonly T[], toggle: boolean): T[] => {
  if (!toggle) return [...taken]
  const takenSet = new Set(taken)
  const baseSet = new Set(base)
  return [...base.filter((el) => !takenSet.has(el)), ...taken.filter((el) => !baseSet.has(el))]
}

// ---- boxes -----------------------------------------------------------------------------------------------------------

/** The two boxes share at least a point. */
export const boxesTouch = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height

/** `inner` lies wholly inside `outer` (a hair of tolerance for the float noise of a transformed box). */
export const boxContains = (outer: Box, inner: Box, eps = 1e-6): boolean =>
  inner.x >= outer.x - eps && inner.y >= outer.y - eps &&
  inner.x + inner.width <= outer.x + outer.width + eps && inner.y + inner.height <= outer.y + outer.height + eps

export const inflateBox = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by })

export const boxOfPoints = (pts: readonly Pt[]): Box | null => {
  if (!pts.length) return null
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity
  for (const p of pts) {
    if (p.x < x0) x0 = p.x
    if (p.y < y0) y0 = p.y
    if (p.x > x1) x1 = p.x
    if (p.y > y1) y1 = p.y
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

const boxCorners = (b: Box): Pt[] => [
  { x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }
]

// ---- pure geometry ---------------------------------------------------------------------------------------------------

/** The segment `a`-`b` meets the box (Liang-Barsky clipping: an endpoint inside, or a crossing of its edges). */
export const segmentTouchesBox = (a: Pt, b: Pt, box: Box): boolean => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let t0 = 0
  let t1 = 1
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0
    const r = q / p
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r }
    return true
  }
  return clip(-dx, a.x - box.x) && clip(dx, box.x + box.width - a.x) &&
    clip(-dy, a.y - box.y) && clip(dy, box.y + box.height - a.y)
}

/** Whether `p` is inside the closed polylines, by the nonzero or the even-odd rule (every polyline closes itself). */
export const pointInPolys = (p: Pt, polys: readonly (readonly Pt[])[], evenOdd: boolean): boolean => {
  let winding = 0
  let crossings = 0
  for (const poly of polys) {
    const n = poly.length
    if (n < 3) continue
    for (let i = 0; i < n; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % n]
      if ((a.y <= p.y) === (b.y <= p.y)) continue
      const cross = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)
      if (a.y <= p.y ? cross > 0 : cross < 0) winding += a.y <= p.y ? 1 : -1
      // the edge passes right of p
      const xAt = a.x + (p.y - a.y) / (b.y - a.y) * (b.x - a.x)
      if (xAt > p.x) crossings++
    }
  }
  return evenOdd ? crossings % 2 === 1 : winding !== 0
}

/**
 * Cut a sampled outline where it jumps: a path's sampled length runs on across its subpaths, so two consecutive samples
 * farther apart than one step are the end of one subpath and the start of the next. (An arc between samples is never
 * shorter than its chord, so no real step exceeds `step`.)
 */
export const splitAtJumps = (points: readonly Pt[], step: number): Pt[][] => {
  const out: Pt[][] = []
  let cur: Pt[] = []
  const limit = step * 1.5 + 1e-6
  for (const p of points) {
    const last = cur[cur.length - 1]
    if (last && Math.hypot(p.x - last.x, p.y - last.y) > limit) { out.push(cur); cur = [] }
    cur.push(p)
  }
  if (cur.length) out.push(cur)
  return out
}

/** One shape's outline in content space, with what is painted. */
export interface Flat {
  polys: Pt[][]
  /** the fill is painted: the interior is part of the shape */
  filled: boolean
  evenOdd: boolean
  /** half the painted stroke width in content units (0 = no stroke) */
  halfStroke: number
  /** a box standing for a shape with no outline: all of it is the shape, so ignoring fills does not empty it */
  solid?: boolean
}

/** A box, carried through `m`, as the shape it stands for. */
const boxFlat = (box: Box, m: Mat = IDENTITY): Flat => {
  const corners = boxCorners(box).map((p) => apply(m, p.x, p.y))
  return { polys: [[...corners, corners[0]]], filled: true, evenOdd: false, halfStroke: 0, solid: true }
}

/** The shape meets the box: its outline (stroke included) crosses or lies inside it, or the box lies inside its fill. */
export const flatTouchesBox = (flat: Flat, box: Box): boolean => {
  const probe = flat.halfStroke > 0 ? inflateBox(box, flat.halfStroke) : box
  for (const poly of flat.polys) {
    if (poly.length === 1 && boxContains(probe, { x: poly[0].x, y: poly[0].y, width: 0, height: 0 }, 0)) return true
    const n = poly.length
    for (let i = 0; i + 1 < n; i++) if (segmentTouchesBox(poly[i], poly[i + 1], probe)) return true
    // a filled subpath is closed by its fill's implicit edge
    if (flat.filled && n > 2 && segmentTouchesBox(poly[n - 1], poly[0], probe)) return true
  }
  return flat.filled && boxCorners(box).some((c) => pointInPolys(c, flat.polys, flat.evenOdd))
}

/** The shape meets the freehand path (a polyline of the lasso): the trail crosses the shape's stroke or outline, or runs inside its fill. */
export const flatTouchesPolyline = (flat: Flat, trail: readonly Pt[], opts: { ignoreFill?: boolean } = {}): boolean => {
  if (!trail.length) return false
  const fillCounts = flat.filled && (flat.solid || !opts.ignoreFill)
  for (let i = 0; i < Math.max(1, trail.length - 1); i++) {
    const a = trail[i]
    const b = trail[i + 1] ?? a
    for (const poly of flat.polys) {
      const n = poly.length
      if (n === 1 && segmentsDistance(a, b, poly[0], poly[0]) <= flat.halfStroke) return true
      // a filled subpath is closed by its fill's implicit edge
      const edges = flat.filled && n > 2 ? n : n - 1
      for (let k = 0; k < edges; k++) {
        if (segmentsDistance(a, b, poly[k], poly[(k + 1) % n]) <= flat.halfStroke) return true
      }
    }
    if (fillCounts && pointInPolys(a, flat.polys, flat.evenOdd)) return true
  }
  return false
}

const cross2 = (o: Pt, a: Pt, b: Pt): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

const pointSegDistance = (p: Pt, a: Pt, b: Pt): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** The distance between two segments: 0 when they cross. */
const segmentsDistance = (a: Pt, b: Pt, p: Pt, q: Pt): number => {
  const d1 = cross2(a, b, p); const d2 = cross2(a, b, q); const d3 = cross2(p, q, a); const d4 = cross2(p, q, b)
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0
  return Math.min(pointSegDistance(a, p, q), pointSegDistance(b, p, q), pointSegDistance(p, a, b), pointSegDistance(q, a, b))
}

// ---- flattening an element (asks the DOM) ----------------------------------------------------------------------------

const apply = (m: Mat, x: number, y: number): Pt => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f })

/** `outer` then `inner` applied first (SVG's `outer * inner`). */
export const compose = (outer: Mat, inner: Mat): Mat => ({
  a: outer.a * inner.a + outer.c * inner.b,
  b: outer.b * inner.a + outer.d * inner.b,
  c: outer.a * inner.c + outer.c * inner.d,
  d: outer.b * inner.c + outer.d * inner.d,
  e: outer.a * inner.e + outer.c * inner.f + outer.e,
  f: outer.b * inner.e + outer.d * inner.f + outer.f
})

/** How far apart, in content units, the samples along a curve lie at most; the count is capped for long paths. */
const SAMPLE_STEP = 1.5
const MAX_SAMPLES = 800

/** What a shape's outline could not be measured as: its box, already tested by the caller, stands. */
export const UNMEASURED = 'unmeasured'
export type Flattened = Flat[] | typeof UNMEASURED

/** What the DOM tells of an element's own transform, its paint and its geometry: kept out of the pure part. */
export interface FlattenProbe {
  /** the element's own transform as a matrix (identity when none) */
  own(el: Element): Mat
  paint(el: Element): { fill: boolean, stroke: boolean, strokeWidth: number, evenOdd: boolean }
  /** the geometry API's length, or null when the element has none (jsdom) */
  length(el: Element): number | null
  at(el: Element, distance: number): Pt
  /** the element's box in its own coordinates (its transform not applied), or null when it cannot be had */
  box(el: Element): Box | null
}

const numbers = (s: string | null): number[] => (s ?? '').split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite)

const scaleOf = (m: Mat): number => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))

/**
 * An element as polylines in content space. `toContent` maps the element's parent's space to content; the element's own
 * transform is applied here. A group is the union of its shown children (so a group is touched where one of its shapes is),
 * a child with no outline standing as its box.
 */
export const flattenElement = (el: Element, toContent: Mat, probe: FlattenProbe): Flattened => {
  const m = compose(toContent, probe.own(el))
  const tag = el.localName
  if (tag === 'g' || tag === 'a') {
    const out: Flat[] = []
    for (const child of Array.from(el.children)) {
      // (an empty text draws nothing, and measuring one writes a placeholder into it)
      if (!isShape(child) || isObjectHidden(child) || (child.localName === 'text' && !child.textContent)) continue
      const f = flattenElement(child, m, probe)
      if (f !== UNMEASURED) { out.push(...f); continue }
      const box = BOXED.test(child.localName) ? probe.box(child) : null
      if (!box) return UNMEASURED
      out.push(boxFlat(box, compose(m, probe.own(child))))
    }
    return out
  }
  const paint = probe.paint(el)
  const flat = (polys: Pt[][]): Flattened => [{
    polys,
    filled: paint.fill,
    evenOdd: paint.evenOdd,
    halfStroke: paint.stroke ? paint.strokeWidth * scaleOf(m) / 2 : 0
  }]
  const to = (pts: Pt[]): Pt[] => pts.map((p) => apply(m, p.x, p.y))
  const num = (name: string): number => Number.parseFloat(el.getAttribute(name) ?? '') || 0
  // a length in percent or a unit is not the number it starts with: the browser resolves it, so such a shape is sampled
  const plain = (...names: string[]): boolean => names.every((name) => Number.isFinite(Number(el.getAttribute(name) ?? 0)))
  switch (tag) {
    case 'rect': {
      if (!plain('x', 'y', 'width', 'height') || num('rx') || num('ry')) break
      const x = num('x'); const y = num('y'); const w = num('width'); const h = num('height')
      return flat([to([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }])]) // closed: ends where it began
    }
    case 'line':
      if (!plain('x1', 'y1', 'x2', 'y2')) break
      return [{ polys: [to([{ x: num('x1'), y: num('y1') }, { x: num('x2'), y: num('y2') }])], filled: false, evenOdd: false, halfStroke: paint.stroke ? paint.strokeWidth * scaleOf(m) / 2 : 0 }]
    case 'polygon':
    case 'polyline': {
      const n = numbers(el.getAttribute('points'))
      const pts: Pt[] = []
      for (let i = 0; i + 1 < n.length; i += 2) pts.push({ x: n[i], y: n[i + 1] })
      if (pts.length < 1) return UNMEASURED
      if (tag === 'polygon' && pts.length > 2) pts.push(pts[0]) // closed: ends where it began
      return flat([to(pts)])
    }
    case 'path':
    case 'circle':
    case 'ellipse':
      break
    default:
      return UNMEASURED
  }
  // a curve (or a rounded rect): sampled along its length
  const length = probe.length(el)
  if (length === null || !Number.isFinite(length)) return UNMEASURED
  if (length === 0) return flat([to([probe.at(el, 0)])])
  const count = Math.max(8, Math.min(MAX_SAMPLES, Math.ceil(length * scaleOf(m) / SAMPLE_STEP)))
  const step = length / count
  const samples: Pt[] = []
  for (let i = 0; i <= count; i++) samples.push(probe.at(el, i * step))
  return flat(splitAtJumps(samples, step).map(to))
}

/** The members of a group that have a box but no outline to sample. */
const BOXED = /^(text|image|use|foreignObject)$/

const isShape = (el: Element): boolean => !/^(defs|title|desc|metadata|style|clipPath|mask|marker|linearGradient|radialGradient|pattern|symbol|script)$/.test(el.localName)

/** The probe a browser answers (computed style, the transform list, the geometry API). */
export const domProbe = (own: FlattenProbe['own'], box: FlattenProbe['box']): FlattenProbe => ({
  own,
  box,
  paint (el) {
    const get = (name: string): string => {
      const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el).getPropertyValue(name) : ''
      return (cs || el.getAttribute(name) || '').trim()
    }
    const fill = get('fill'); const stroke = get('stroke')
    const sw = Number.parseFloat(get('stroke-width'))
    return {
      fill: fill !== 'none' && fill !== 'transparent',
      stroke: stroke !== '' && stroke !== 'none' && stroke !== 'transparent',
      strokeWidth: Number.isFinite(sw) ? sw : 1,
      evenOdd: get('fill-rule') === 'evenodd'
    }
  },
  length (el) {
    const g = el as Partial<SVGGeometryElement>
    if (typeof g.getTotalLength !== 'function') return null
    try { return g.getTotalLength() } catch { return null }
  },
  at (el, distance) {
    const p = (el as SVGGeometryElement).getPointAtLength(distance)
    return { x: p.x, y: p.y }
  }
})

// ---- the region's candidates -----------------------------------------------------------------------------------------

/** An object the region may take: its element, its (stroked) box in content space, and the matrix of the space it sits in. */
export interface Candidate { elem: Element, bbox: Box | null, toContent?: Mat }

/** Flattened shapes of one marquee, kept while it is dragged (the shapes do not change under it). */
export type FlatCache = Map<Element, Flattened>

/**
 * What `region` takes among `candidates`: with `enclosed`, the objects whose box lies inside it; otherwise those it
 * touches, a box that meets the region first and then the shape itself (a diagonal line is not taken by a region at the
 * empty corner of its box). `probe` null leaves the box as the whole test.
 */
export const takenByBox = (
  candidates: readonly Candidate[],
  region: Box,
  opts: { enclosed: boolean, probe?: FlattenProbe | null, cache?: FlatCache }
): Element[] => {
  const out: Element[] = []
  for (const { elem, bbox, toContent } of candidates) {
    if (!bbox) continue
    if (opts.enclosed) {
      if (boxContains(region, bbox)) out.push(elem)
      continue
    }
    if (!boxesTouch(region, bbox)) continue
    if (opts.probe) {
      let flat = opts.cache?.get(elem)
      if (!flat) {
        flat = flattenElement(elem, toContent ?? IDENTITY, opts.probe)
        opts.cache?.set(elem, flat)
      }
      if (flat !== UNMEASURED && !flat.some((f) => flatTouchesBox(f, region))) continue
    }
    out.push(elem)
  }
  return out
}

/** What a freehand trail touches among `candidates` (the lasso). */
export const takenByTrail = (
  candidates: readonly Candidate[],
  trail: readonly Pt[],
  opts: { probe: FlattenProbe, cache?: FlatCache, ignoreFill?: boolean }
): Element[] => {
  const box = boxOfPoints(trail)
  if (!box) return []
  const out: Element[] = []
  for (const { elem, bbox, toContent } of candidates) {
    if (!bbox || !boxesTouch(inflateBox(box, 0), bbox)) continue
    let flat = opts.cache?.get(elem)
    if (!flat) {
      flat = flattenElement(elem, toContent ?? IDENTITY, opts.probe)
      opts.cache?.set(elem, flat)
    }
    // (what has no outline at all stands as its box, which the trail itself must reach: not merely the trail's box)
    const shapes = flat === UNMEASURED ? [boxFlat(bbox)] : flat
    if (shapes.some((f) => flatTouchesPolyline(f, trail, { ignoreFill: opts.ignoreFill }))) out.push(elem)
  }
  return out
}
