/**
 * Live Corners: per-corner radius and kind (round, inverted round, chamfer)
 * on the corners of any path — the anchors where two straight sides meet.
 *
 * Attribute-driven and non-destructive: the pre-cut geometry is kept on the
 * element as `se:orig-d` (canonical absolute `M/L/C/Z`, always written by this
 * module) and the user's choice as `se:corner-radius`. Edits always regenerate
 * `d` from the stored source; radius 0 restores the source geometry and
 * removes both attributes. `se:` attributes bypass the sanitize whitelist, so
 * they round-trip through save/load.
 *
 * `se:corner-radius` grammar (backward compatible):
 *   - `8`            every corner round with radius 8 (the original format);
 *   - `8:i,0,5:c`    a list indexed by anchor index (across all subpaths, in
 *                    order); each entry is `radius[:kind]`, kind `r` (round,
 *                    the default), `i` (inverted round) or `c` (chamfer);
 *                    missing / non-corner entries are 0.
 * A list of one entry is always written with its kind (`8:r`) so it is never
 * mistaken for the single-number format.
 *
 * A `<rect>` drawn with `rx` / `ry` is already cut: its rounding is every
 * corner's radius until it becomes a path, so changing one corner keeps the
 * others. Elliptical rounding (rx ≠ ry as drawn) has no circular radius, and
 * such a rect takes no corners.
 *
 * A corner is an anchor without handles between two straight sides that meet
 * at an angle — the path may curve elsewhere. Each cut is trimmed
 * `t = min(r / tan(θ/2), len₁/2, len₂/2)` from the corner (the per-corner
 * clamp stops cuts overlapping on short sides), with the round arc's radius
 * re-derived from the clamped trim so short sides get a smaller, still-tangent
 * arc. Round cuts are SVG arcs tangent to both sides (exactly the construction
 * of the original single-radius feature, so saved drawings render unchanged);
 * inverted cuts are the arc centred on the corner through both trim points;
 * chamfers are the straight line between them. Geometry ported from
 * VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/geom/src/corners.rs`, MIT OR Apache-2.0.
 *
 * `remapCornerSource(elem, remap)` is registered with
 * `geometry-remap-registry.js` (from this module's own `init`) and run by
 * `coords.js` `remapElement` when a transform is baked into a cut path: it
 * remaps the stored source, scales the radii uniformly, and regenerates `d` —
 * without it the stored original would go stale and the next edit would
 * teleport the shape.
 *
 * @module corner-radius
 * @license MIT
 */

import { scanNumbers } from './model/matrix.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { swapForPath } from './path-utils.ts'
import { registerGeometryRemap, remapDeterminant } from './geometry-remap-registry.ts'
import type { RemapPoint } from './geometry-remap-registry.ts'
import { registerLiveStage, stackSource, canAddStage, planStack, removalSet, commitPlan, shapeTolerance } from './live-stack.ts'
import { registerAttrValidator, pathDataValidator } from './drawing-invariants.ts'
import { parseAnchors, hasIn, hasOut, isLineSegment, sameAnchorGeometry, samePathCommands, CLOSE_TOL, drawsInk } from './anchor-path.ts'
import type { Anchor, Pt, SubPath } from './anchor-path.ts'

export const CORNER_RADIUS_ATTR = 'se:corner-radius'
export const CORNER_SOURCE_ATTR = 'se:orig-d'

/** Corner kinds, in the order the UI cycles through them. */
export type CornerKind = 'r' | 'i' | 'c'
export const CORNER_KINDS: CornerKind[] = ['r', 'i', 'c']

const EPS = 1e-9
/** An anchor that may carry a round or inverted cut towards the next anchor. */
export type ArcAnchor = Anchor & { arc?: { r: number, sweep: 0 | 1 } }
export interface CornerSpec { uniform: number | null, radii: number[], kinds: string[] }

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6
const fmt = (p: Pt): string => `${round6(p.x)},${round6(p.y)}`

/**
 * Parse path data into the anchor model, dropping a point that repeats its
 * predecessor (common in hand-built geometry) so the neighbouring vertex is a
 * proper corner.
 */
export const parseSource = (d: string): SubPath[] => {
  const subpaths = parseAnchors(d)
  for (const sp of subpaths) {
    const kept: Anchor[] = []
    for (const a of sp.anchors) {
      const prev = kept[kept.length - 1]
      if (prev && Math.abs(a.p.x - prev.p.x) < EPS && Math.abs(a.p.y - prev.p.y) < EPS) {
        prev.hOut = a.hOut
      } else {
        kept.push(a)
      }
    }
    sp.anchors = kept
  }
  return subpaths.filter(drawsInk)
}

/**
 * Serialise subpaths to path data: absolute `M/L/C`, `A` for an anchor carrying
 * an `arc` ({r, sweep}) towards the next one, and `Z` for closed subpaths. A
 * straight closing segment is left to `Z`.
 */
export const subpathsToD = (subpaths: Array<{ closed: boolean, anchors: ArcAnchor[] }>): string => subpaths.map((sp) => {
  const { anchors, closed } = sp
  const n = anchors.length
  const parts = [`M${fmt(anchors[0].p)}`]
  const segs = closed ? n : n - 1
  for (let i = 0; i < segs; i++) {
    const a = anchors[i]
    const b = anchors[(i + 1) % n]
    if (a.arc) {
      parts.push(`A${round6(a.arc.r)} ${round6(a.arc.r)} 0 0 ${a.arc.sweep} ${fmt(b.p)}`)
    } else if (isLineSegment(a, b)) {
      if (!(closed && i === n - 1)) parts.push(`L${fmt(b.p)}`)
    } else {
      parts.push(`C${fmt(a.hOut)} ${fmt(b.hIn)} ${fmt(b.p)}`)
    }
  }
  if (closed) parts.push('Z')
  return parts.join(' ')
}).join(' ')

/** A corner Live Corners can cut. */
export interface Corner {
  /** Anchor index counting every subpath's anchors in order. */
  index: number
  /** Subpath index. */
  sub: number
  /** Anchor index within its subpath. */
  i: number
  at: Pt
  /** Unit direction towards the previous anchor. */
  u: Pt
  /** Unit direction towards the next anchor. */
  v: Pt
  /** Length of the arriving side. */
  lu: number
  /** Length of the leaving side. */
  lv: number
  /** tan(θ/2), θ the angle between the sides. */
  tanHalf: number
  /** SVG sweep flag of the round arc. */
  sweep: 0 | 1
}

const cornerOf = (sp: SubPath, i: number, sub: number, index: number): Corner | null => {
  const n = sp.anchors.length
  let prevI: number
  let nextI: number
  if (sp.closed) {
    prevI = (i + n - 1) % n
    nextI = (i + 1) % n
  } else {
    if (i === 0 || i === n - 1) return null // ends of an open subpath
    prevI = i - 1
    nextI = i + 1
  }
  const a = sp.anchors[i]
  const prev = sp.anchors[prevI]
  const next = sp.anchors[nextI]
  if (prevI === nextI) return null
  if (hasIn(a) || hasOut(a) || hasOut(prev) || hasIn(next)) return null // a curve on a side
  const v1x = prev.p.x - a.p.x
  const v1y = prev.p.y - a.p.y
  const v2x = next.p.x - a.p.x
  const v2y = next.p.y - a.p.y
  const lu = Math.hypot(v1x, v1y)
  const lv = Math.hypot(v2x, v2y)
  if (lu < EPS || lv < EPS) return null
  const cross = v1x * v2y - v1y * v2x
  const dot = v1x * v2x + v1y * v2y
  const theta = Math.atan2(Math.abs(cross), dot)
  if (theta < 1e-6 || Math.PI - theta < 1e-6) return null // spike or straight-through
  return {
    index,
    sub,
    i,
    at: a.p,
    u: { x: v1x / lu, y: v1y / lu },
    v: { x: v2x / lv, y: v2y / lv },
    lu,
    lv,
    tanHalf: Math.tan(theta / 2),
    sweep: cross < 0 ? 1 : 0
  }
}

/** The corners of `subpaths` Live Corners can cut, in anchor order. */
export const pathCorners = (subpaths: SubPath[]): Corner[] => {
  const out: Corner[] = []
  let first = 0
  subpaths.forEach((sp, sub) => {
    sp.anchors.forEach((_a, i) => {
      const c = cornerOf(sp, i, sub, first + i)
      if (c) out.push(c)
    })
    first += sp.anchors.length
  })
  return out
}

/**
 * How far from the corner a cut of `radius` meets each side, no further than
 * halfway along the shorter side (so neighbouring corners at their largest
 * meet without overlapping).
 */
export const cornerSetback = (c: Corner, radius: number): number => Math.min(radius / c.tanHalf, c.lu / 2, c.lv / 2)

/**
 * The largest radius a corner draws: its cut then reaches halfway along the
 * shorter side (half the shorter side at a rectangle's corners).
 */
export const maxCornerRadius = (c: Corner): number => Math.min(c.lu, c.lv) / 2 * c.tanHalf

/**
 * The radius a corner draws for a stored `radius`: no larger than {@link maxCornerRadius}, 0 when negative or not
 * a number.
 */
export const fittedCornerRadius = (c: Corner, radius: number): number => Math.min(Math.max(radius, 0) || 0, maxCornerRadius(c))

const cornerCos = (c: Corner): number => c.u.x * c.v.x + c.u.y * c.v.y
const cornerSin = (c: Corner): number => Math.abs(c.u.x * c.v.y - c.u.y * c.v.x)

/**
 * Where a corner's on-canvas widget sits (in the corner's own space): on the bisector at the centre of the arc
 * as drawn, at least `minInset` in from the corner along each side of a right angle (√2 times it along the
 * bisector, at any angle) and at most halfway along the shorter side.
 * @param radius - The stored radius.
 * @param minInset - In the corner's units (a screen distance divided by the scale).
 */
export const cornerWidgetAt = (c: Corner, radius: number, minInset = 0): Pt => {
  const k = Math.min(Math.max(fittedCornerRadius(c, radius) / cornerSin(c), minInset / Math.sqrt(1 + cornerCos(c))),
    Math.min(c.lu, c.lv) / 2)
  return { x: c.at.x + (c.u.x + c.v.x) * k, y: c.at.y + (c.u.y + c.v.y) * k }
}

/**
 * How much a corner's round radius grows when the centre of its arc moves by `d` (in the corner's units): `d`'s
 * part along the bisector, in radius units. A widget dragged by `d` changes the radius by this.
 */
export const cornerRadiusChange = (c: Corner, d: Pt): number =>
  ((d.x * (c.u.x + c.v.x) + d.y * (c.u.y + c.v.y)) * cornerSin(c)) / (2 + 2 * cornerCos(c))

/**
 * The two anchors replacing a corner: where the cut meets the arriving side,
 * then the leaving one. The first carries the `arc` towards the second.
 * @param kind - `r`, `i` or `c`.
 * @returns null when the cut is too small to draw.
 */
export const cutCorner = (c: Corner, radius: number, kind: string): ArcAnchor[] | null => {
  const t = cornerSetback(c, radius)
  if (!(t >= 1e-6)) return null
  const entry = { x: c.at.x + c.u.x * t, y: c.at.y + c.u.y * t }
  const exit = { x: c.at.x + c.v.x * t, y: c.at.y + c.v.y * t }
  const mk = (p: Pt): ArcAnchor => ({ p, hIn: { ...p }, hOut: { ...p } })
  const a = mk(entry)
  if (kind === 'r') a.arc = { r: t * c.tanHalf, sweep: c.sweep }
  else if (kind === 'i') a.arc = { r: t, sweep: (1 - c.sweep) as 0 | 1 }
  return [a, mk(exit)]
}

/**
 * Parse `se:corner-radius`.
 * @returns `uniform` is set for the single-number format (every corner round); otherwise the
 *   per-anchor-index `radii` / `kinds`.
 */
export const parseCornerSpec = (str: string | null | undefined): CornerSpec => {
  const s = String(str ?? '').trim()
  const num = (x: string): number => Math.max(0, parseFloat(x) || 0)
  if (!/[,:]/.test(s)) return { uniform: num(s), radii: [], kinds: [] }
  const radii: number[] = []
  const kinds: string[] = []
  for (const entry of s.split(',')) {
    const [r, k] = entry.split(':')
    radii.push(num(r))
    kinds.push(CORNER_KINDS.includes((k || '').trim() as CornerKind) ? k.trim() : 'r')
  }
  return { uniform: null, radii, kinds }
}

export const specRadius = (spec: CornerSpec, index: number): number => spec.uniform ?? spec.radii[index] ?? 0
export const specKind = (spec: CornerSpec, index: number): string => (spec.uniform != null ? 'r' : spec.kinds[index] || 'r')

/**
 * Serialise per-corner choices to `se:corner-radius`.
 * @param radii - corner index → radius.
 * @param kinds - corner index → kind.
 * @returns null when no corner is cut.
 */
export const formatCornerSpec = (corners: Corner[], radii: Map<number, number>, kinds: Map<number, string>): string | null => {
  const cut = corners.filter((c) => (radii.get(c.index) || 0) > 0)
  if (!cut.length) return null
  const r0 = radii.get(cut[0].index) ?? 0
  const uniform = cut.length === corners.length &&
    cut.every((c) => radii.get(c.index) === r0 && (kinds.get(c.index) || 'r') === 'r')
  if (uniform) return String(round6(r0))
  const last = Math.max(...cut.map((c) => c.index))
  const entries: string[] = []
  for (let idx = 0; idx <= last; idx++) {
    const r = radii.get(idx) || 0
    const k = kinds.get(idx) || 'r'
    entries.push(r > 0 ? `${round6(r)}${k !== 'r' ? ':' + k : ''}` : '0')
  }
  if (entries.length === 1) entries[0] += ':r'
  return entries.join(',')
}

/**
 * Generate the cut `d` from the source subpaths and a parsed spec.
 */
export const cornersD = (subpaths: SubPath[], spec: CornerSpec): string => {
  const byIndex = new Map(pathCorners(subpaths).map((c) => [c.index, c]))
  let first = 0
  const out = subpaths.map((sp) => {
    const anchors: ArcAnchor[] = []
    sp.anchors.forEach((a, i) => {
      const index = first + i
      const c = byIndex.get(index)
      const r = c ? specRadius(spec, index) : 0
      const cut = c && r > 0 ? cutCorner(c, r, specKind(spec, index)) : null
      if (cut) anchors.push(...cut)
      else anchors.push(a)
    })
    first += sp.anchors.length
    return { closed: sp.closed, anchors }
  })
  return subpathsToD(out)
}

/**
 * The `d` an element should carry given its stored source and radius spec.
 * @returns null when the element has no (parseable) source.
 */
export const expectedCornerD = (elem: Element): string | null => {
  const src = elem.getAttribute(CORNER_SOURCE_ATTR)
  if (!src) return null
  const subpaths = parseSource(src)
  if (!subpaths.length) return null
  return cornersD(subpaths, parseCornerSpec(elem.getAttribute(CORNER_RADIUS_ATTR)))
}

/**
 * Whether the element's `d` is still what the stored source + spec produce.
 * Tolerance-based: the saver rewrites `d` with rounded relative commands. The
 * commands are compared too, arcs as arcs: read as cubics, a quarter arc whose
 * rounded ends span a hair over 90° is two pieces where it was one.
 */
export const isCornerStateCurrent = (elem: Element): boolean => {
  const expected = expectedCornerD(elem)
  if (expected == null) return false
  const d = elem.getAttribute('d') || ''
  const want = parseAnchors(expected, CLOSE_TOL)
  return sameAnchorGeometry(want, parseAnchors(d, CLOSE_TOL)) ||
    samePathCommands(expected, d, shapeTolerance(want))
}

/**
 * Called from `remapElement` (coords.js) when a transform is baked into a path
 * carrying corner attributes: remap the stored source, scale the radii by the
 * uniform scale factor, regenerate `d`.
 * @param remap - `(x, y) → {x, y}` from remapElement.
 */
export const remapCornerSource = (elem: Element, remap: RemapPoint): void => {
  const src = elem.getAttribute(CORNER_SOURCE_ATTR)
  if (!src) return
  const subpaths = parseSource(src)
  if (!subpaths.length) return
  const map = (pt: Pt): Pt => {
    const q = remap(pt.x, pt.y)
    return { x: q.x, y: q.y }
  }
  for (const sp of subpaths) {
    sp.anchors = sp.anchors.map((a) => ({ p: map(a.p), hIn: map(a.hIn), hOut: map(a.hOut) }))
  }
  const k = Math.sqrt(Math.abs(remapDeterminant(remap)))
  const spec = parseCornerSpec(elem.getAttribute(CORNER_RADIUS_ATTR))
  const scaled = {
    uniform: spec.uniform != null ? round6(spec.uniform * k) : null,
    radii: spec.radii.map((r) => round6(r * k)),
    kinds: spec.kinds
  }
  elem.setAttribute(CORNER_SOURCE_ATTR, subpathsToD(subpaths))
  if (scaled.uniform != null) {
    elem.setAttribute(CORNER_RADIUS_ATTR, String(scaled.uniform))
  } else {
    elem.setAttribute(CORNER_RADIUS_ATTR, scaled.radii
      .map((r, i) => (r > 0 ? `${r}${scaled.kinds[i] !== 'r' ? ':' + scaled.kinds[i] : ''}` : '0'))
      .join(',') + (scaled.radii.length === 1 ? ':r' : ''))
  }
  elem.setAttribute('d', cornersD(subpaths, scaled))
}

/**
 * The radius a `<rect>`'s own `rx` / `ry` round it with, read as the browser draws them: one left out is the other,
 * and neither passes half its side.
 * @returns 0 for a sharp rect; null when the corners are elliptical or a radius is not a plain number.
 */
const rectRounding = (elem: Element): number | null => {
  const [ownRx, ownRy] = ['rx', 'ry'].map((n) => {
    const raw = elem.getAttribute(n)
    if (raw == null || raw === 'auto') return null
    const v = Number(raw)
    return v < 0 ? null : v
  })
  const [w, h] = ['width', 'height'].map((n) => parseFloat(elem.getAttribute(n) ?? '') || 0)
  const rx = Math.min(ownRx ?? ownRy ?? 0, w / 2)
  const ry = Math.min(ownRy ?? ownRx ?? 0, h / 2)
  if (rx === 0 || ry === 0) return 0 // either at 0 draws the corner sharp
  return Math.abs(rx - ry) < 1e-6 ? rx : null
}

/** The corner choices an element carries now: its stored spec, else a rect's own rounding. */
const currentSpec = (elem: Element): CornerSpec => {
  if (elem.hasAttribute(CORNER_SOURCE_ATTR)) return parseCornerSpec(elem.getAttribute(CORNER_RADIUS_ATTR))
  return { uniform: elem.tagName === 'rect' ? rectRounding(elem) ?? 0 : 0, radii: [], kinds: [] }
}

/**
 * The path data an element's corners would be cut from: a path's stored source
 * (or current `d`), or the outline of a polygon / polyline / rect.
 */
const cornerSourceD = (elem: Element): string | null => {
  switch (elem.tagName) {
    case 'path':
      return elem.getAttribute(CORNER_SOURCE_ATTR) || stackSource(elem, 'corners') || elem.getAttribute('d')
    case 'polygon':
    case 'polyline': {
      const coords = scanNumbers(elem.getAttribute('points') || '').values
      let d = ''
      for (let i = 0; i + 1 < coords.length; i += 2) {
        d += `${i === 0 ? 'M' : 'L'}${coords[i]},${coords[i + 1]} `
      }
      if (!d) return null
      return elem.tagName === 'polygon' ? d + 'Z' : d.trim()
    }
    case 'rect': {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => parseFloat(elem.getAttribute(a) ?? '') || 0)
      if (!(w > 0 && h > 0) || rectRounding(elem) == null) return null
      return `M${x},${y} L${x + w},${y} L${x + w},${y + h} L${x},${y + h} Z`
    }
    default:
      return null
  }
}

registerLiveStage({
  id: 'corners',
  order: 10,
  srcAttr: CORNER_SOURCE_ATTR,
  attrs: [CORNER_SOURCE_ATTR, CORNER_RADIUS_ATTR],
  run: (view, inputD) => {
    const subpaths = parseSource(inputD)
    return subpaths.length ? cornersD(subpaths, parseCornerSpec(view.getAttribute(CORNER_RADIUS_ATTR))) : null
  }
})

/** The members `corner-radius.ts` gives its canvas. */
export interface CornerRadiusApi {
  applyCornerRadius(r?: number, opts?: { kind?: 'r' | 'i' | 'c', corners?: number[] }): Element | null
  canRoundCorners(elem: Element): boolean
  getCornerSettings(elem?: Element): Array<{
    index: number,
    radius: number,
    kind: 'r' | 'i' | 'c',
    max: number,
    /** The corner's geometry in the element's own space (`core/corner-radius.js`). */
    corner: Corner
  }>
}

export const createCornerRadius = (canvas: SvgCanvas): CornerRadiusApi => {
  const svgCanvas = canvas

  registerGeometryRemap(CORNER_SOURCE_ATTR, remapCornerSource)
  registerAttrValidator(CORNER_SOURCE_ATTR, pathDataValidator)
  registerAttrValidator(CORNER_RADIUS_ATTR, (value) => {
    const entry = /^\s*\d*\.?\d+(?:e[+-]?\d+)?\s*(?::\s*[ric]\s*)?$/i
    return value.trim() && value.split(',').every((e) => entry.test(e)) ? true : 'is not a radius list'
  })

  /**
   * Whether corner cutting can apply to this element right now.
   */
  const canRoundCorners = (elem: Element | null | undefined): boolean => {
    if (!elem) return false
    if (!canAddStage(elem, 'corners')) return false // live-stack.js: only corners + width share an element
    if (elem.tagName === 'path' && elem.hasAttribute(CORNER_SOURCE_ATTR)) return true
    if (!['path', 'polygon', 'polyline', 'rect'].includes(elem.tagName)) return false
    const d = cornerSourceD(elem)
    return !!d && pathCorners(parseSource(d)).length > 0
  }

  /**
   * The corners of the selected element and their current radius / kind.
   * @param elem - Defaults to the selected element.
   */
  const getCornerSettings = (
    elem: Element | undefined = svgCanvas.getSelectedElements().filter(Boolean)[0]
  ): Array<{ index: number, radius: number, kind: CornerKind, max: number, corner: Corner }> => {
    if (!elem) return []
    const d = cornerSourceD(elem)
    if (!d) return []
    const spec = currentSpec(elem)
    return pathCorners(parseSource(d)).map((c) => ({
      index: c.index,
      radius: specRadius(spec, c.index),
      kind: specKind(spec, c.index) as CornerKind,
      max: maxCornerRadius(c),
      corner: c
    }))
  }

  /**
   * Cut the corners of the selected element, recording one undo step.
   * Polygons, polylines and rects are swapped for a `<path>` in the same batch.
   * @param r - Radius for the targeted corners (0 clears them); omit to change only the kind.
   * @param opts.kind - `r`, `i` or `c` for the targeted corners.
   * @param opts.corners - Corner (anchor) indices to change; default all corners.
   * @returns The (possibly new) element, or null when nothing changed.
   */
  const applyCornerRadius = (r?: number, opts: { kind?: string, corners?: number[] } = {}): Element | null => {
    let [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    if (!elem || !canRoundCorners(elem)) return null
    const { kind, corners: only } = opts
    const srcD = cornerSourceD(elem)
    const subpaths = srcD ? parseSource(srcD) : []
    const corners = pathCorners(subpaths)
    if (!corners.length) return null

    // Current choices per corner, then overlay the request.
    const hadSource = elem.hasAttribute(CORNER_SOURCE_ATTR)
    const spec = currentSpec(elem)
    const rounding = !hadSource && elem.tagName === 'rect' ? spec.uniform ?? 0 : 0
    const radii = new Map<number, number>()
    const kinds = new Map<number, string>()
    for (const c of corners) {
      const targeted = !only || only.includes(c.index)
      const cur = specRadius(spec, c.index)
      radii.set(c.index, targeted && r != null ? Math.max(0, r) : cur)
      kinds.set(c.index, targeted && kind ? kind : specKind(spec, c.index))
    }
    const value = formatCornerSpec(corners, radii, kinds)
    if (value == null && !hadSource) {
      if (!rounding) return null // nothing to cut, nothing to clear
      // A rounded rect squared off stays a rect.
      elem.removeAttribute('rx')
      elem.removeAttribute('ry')
      svgCanvas.undoMgr.record('Corner radius')
      svgCanvas.selectOnly([elem], true)
      return elem
    }
    // A rounded rect asked for what it already draws stays a rect.
    if (rounding && value === String(round6(rounding))) return null

    // Polygon / polyline / rect → equivalent <path> (arcs can't be drawn otherwise).
    if (elem.tagName !== 'path') elem = swapForPath(elem, srcD as string)

    // The element's other live stages (a width profile on top) run over the cut shape: the plan holds the
    // regenerated `d` and the mirror sources (live-stack.js).
    const plan = planStack(elem, value != null
      ? { [CORNER_SOURCE_ATTR]: subpathsToD(subpaths), [CORNER_RADIUS_ATTR]: value }
      : removalSet(elem, 'corners'), svgCanvas)
    if (!plan) return null

    commitPlan(elem, plan)
    if (plan.d == null) elem.setAttribute('d', subpathsToD(subpaths)) // no stage left: the sharp shape
    svgCanvas.undoMgr.record('Corner radius')
    svgCanvas.selectOnly([elem], true)
    return elem
  }

  return {
    applyCornerRadius,
    canRoundCorners,
    getCornerSettings
  }
}
