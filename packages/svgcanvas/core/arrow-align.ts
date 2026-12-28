/**
 * Arrowhead alignment: where a marker head sits on the end of its line.
 *
 * A marker is centred on the vertex (`refX=50`), so the stroke runs on through
 * the head and the tip overshoots (or a hollow head shows the stroke inside it).
 * SVG cannot clip a stroke under a marker, so two alignments move one or the
 * other instead. Ported from VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/effects/src/stroke/arrow.rs`, MIT OR Apache-2.0.
 *
 * - **Tip** — the head's tip is on the endpoint and the stroke is shortened by the
 *   head's *inset* (how far from the tip the stroke may end without showing:
 *   halfway into a solid head, in the back wall of a hollow one, at a chevron's
 *   inner corner).
 * - **Extend** — the stroke keeps its length and the tip sits one inset past the end.
 *
 * Both are stored as `se:arrow-align="tip|extend"` on the element (absent = the
 * legacy centred head, untouched). For Tip the untrimmed geometry is kept as the
 * source — `se:arrow-pts` ("x,y x,y …") for a `<line>`/`<polyline>`, `se:arrow-d`
 * for a `<path>` — with the trim last applied in `se:arrow-trim` ("start,end", user
 * units); the visible geometry is regenerated from it whenever the stroke width,
 * the markers or the source change (`syncArrowAlign`). A source that no longer
 * matches its geometry was edited from outside (node editing, an undo that restored
 * only the geometry): the element then becomes Extend on the geometry it has now,
 * which draws the same picture.
 *
 * The heads' geometry (tip, inset) is the table in `HEADS`; the markers themselves
 * are built by `ext-markers`. Everything here is user units of the element.
 *
 * @module arrow-align
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { parseAnchors, anchorsToD, segCubic, splitCubic, cubicLength, evalCubic, isLineSegment, segmentCount, CLOSE_TOL } from './anchor-path.ts'
import type { Anchor, Cubic, Pt, SubPath } from './anchor-path.ts'
import { LIVE_ATTRS } from './path-join.ts'
import { registerGeometryRemap } from './geometry-remap-registry.ts'
import type { RemapPoint } from './geometry-remap-registry.ts'
import { registerAttrValidator, pathDataValidator } from './drawing-invariants.ts'

export const ARROW_ALIGN_ATTR = 'se:arrow-align'
/** The same choice on a width stroke, whose heads are drawn into its outline. */
export const HEAD_ALIGN_ATTR = 'se:head-align'
export const ARROW_PTS_ATTR = 'se:arrow-pts'
export const ARROW_D_ATTR = 'se:arrow-d'
export const ARROW_TRIM_ATTR = 'se:arrow-trim'

/** Marker boxes are `viewBox 0 0 100 100` and `markerWidth=5` stroke widths. */
const BOX = 100
const DEFAULT_MARKER_SIZE = 5
/** Centre of the box: where legacy (unaligned) heads sit on the vertex. */
const CENTRE = 50
/** The trim never takes more than this share of the stroke's length. */
const MAX_TRIMMED = 0.95
/** Geometry this close to what the source would give counts as current (user units). */
const SAME_TOL = 0.05

/**
 * The heads that point somewhere. `tip` is where the head's tip is in the box
 * (100 = +x, 0 = −x; a head that is the same both ways has its tip at the outward
 * end), `solid`/`hollow` the inset in box units. Anything not listed (box, circle,
 * star, slashes, X) has no tip and stays centred.
 */
const HEADS: Record<string, { tip: number | null, solid: number, hollow: number }> = {
  leftarrow: { tip: 0, solid: 50, hollow: 70 }, // hollow: the notch of the dart
  rightarrow: { tip: 100, solid: 50, hollow: 70 },
  triangle: { tip: 100, solid: 50, hollow: 97.5 }, // hollow: into the base wall
  diamond: { tip: null, solid: 50, hollow: 97.5 },
  openarrow: { tip: 100, solid: 13.5, hollow: 13.5 }, // the chevron's inner corner
  halfarrowtop: { tip: 100, solid: 50, hollow: 50 },
  halfarrowbottom: { tip: 100, solid: 50, hollow: 50 },
  doublearrow: { tip: 100, solid: 50, hollow: 50 }, // the front head's base wall
  barbed: { tip: 100, solid: 50, hollow: 50 },
  doublechevron: { tip: 100, solid: 8, hollow: 8 } // the front chevron's inner corner (a steeper V than the open arrow's)
}

/**
 * Where a head of marker kind `kind` sits at `pos` for `mode`.
 * @param kind the marker's `se_type`, e.g. `rightarrow_o`
 * @returns `refX` in box units; `inset` is the part of the head
 *   the stroke may run into, in box units (0 when the head points into the line).
 */
export const headPlacement = (kind: string, pos: 'start' | 'end', mode: 'tip' | 'extend' | null): { refX: number, inset: number } => {
  const hollow = kind.endsWith('_o')
  const head = HEADS[hollow ? kind.slice(0, -2) : kind]
  if (!head || !mode) return { refX: CENTRE, inset: 0 }
  // At the end the marker's +x is away from the line, at the start it is into it.
  const outwardTip = pos === 'end' ? BOX : 0
  const tip = head.tip ?? outwardTip
  if (tip !== outwardTip) return { refX: tip, inset: 0 } // points into the line: tip on the end, nothing to trim
  const inset = hollow ? head.hollow : head.solid
  // One `refX` for both: the head's tip is one inset past the vertex, which is the real end (Extend) or the trimmed one,
  // an inset short of it (Tip), so a Tip head's tip is on the endpoint.
  return { refX: tip + (pos === 'end' ? -inset : inset), inset }
}

const pt = (x: number, y: number): Pt => ({ x, y })
const anchor = (p: Pt, hIn: Pt = p, hOut: Pt = p): Anchor => ({ p, hIn, hOut })
const num = (n: number): number => Math.round(n * 1e5) / 1e5

/** The parameter of `c` at arc length `len` from its start. */
const tAt = (c: Cubic, len: number): number => {
  const n = 40
  let prev = c.p0
  let acc = 0
  for (let k = 1; k <= n; k++) {
    const q = evalCubic(c, k / n)
    const step = Math.hypot(q.x - prev.x, q.y - prev.y)
    if (acc + step >= len) return ((k - 1) + (step ? (len - acc) / step : 0)) / n
    acc += step
    prev = q
  }
  return 1
}

/**
 * The open subpath without its first `start` and last `end` units of arc length.
 */
export const trimSubpath = (sp: SubPath, start: number, end: number): SubPath => {
  const segs: Array<{ c: Cubic, len: number, straight: boolean }> = []
  let total = 0
  for (let i = 0; i < segmentCount(sp); i++) {
    const straight = isLineSegment(sp.anchors[i], sp.anchors[i + 1])
    const c = segCubic(sp, i)
    const len = straight ? Math.hypot(c.p3.x - c.p0.x, c.p3.y - c.p0.y) : cubicLength(c)
    segs.push({ c, len, straight })
    total += len
  }
  const room = total * MAX_TRIMMED
  const want = start + end
  const k = want > room && want > 0 ? room / want : 1
  const from = start * k
  const to = total - end * k
  const kept: Array<Cubic & { straight: boolean }> = []
  let at = 0
  for (const { c, len, straight } of segs) {
    const s0 = at
    at += len
    if (at <= from || s0 >= to) continue
    const a = from > s0 ? from - s0 : 0
    const b = to < at ? to - s0 : len
    if (straight) {
      const lerp = (u: number): Pt => pt(c.p0.x + (c.p3.x - c.p0.x) * u, c.p0.y + (c.p3.y - c.p0.y) * u)
      const p0 = lerp(a / len)
      const p3 = lerp(b / len)
      kept.push({ p0, p1: p0, p2: p3, p3, straight })
    } else {
      kept.push({ ...splitCubic(c, a > 0 ? tAt(c, a) : 0, b < len ? tAt(c, b) : 1), straight })
    }
  }
  if (!kept.length) return sp
  const anchors = [anchor(kept[0].p0, kept[0].p0, kept[0].straight ? kept[0].p0 : kept[0].p1)]
  kept.forEach((s, i) => {
    const next = kept[i + 1]
    anchors.push(anchor(s.p3, s.straight ? s.p3 : s.p2, next && !next.straight ? next.p1 : s.p3))
  })
  return { closed: false, anchors }
}

const parsePoints = (str: string | null | undefined): Pt[] => {
  const n = (str || '').trim().split(/[\s,]+/).map(Number)
  const out: Pt[] = []
  for (let i = 0; i + 1 < n.length; i += 2) out.push(pt(n[i], n[i + 1]))
  return out.length === n.length / 2 && out.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? out : []
}
const pointsToStr = (anchors: Anchor[]): string => anchors.map((a) => `${num(a.p.x)},${num(a.p.y)}`).join(' ')

const isPathTag = (elem: Element): boolean => elem.tagName === 'path'

/** The element's current geometry as one open subpath, or null. */
const readSubpath = (elem: Element, attr?: string | null): SubPath | null => {
  if (isPathTag(elem)) {
    const sps = parseAnchors(attr ?? elem.getAttribute('d') ?? '', CLOSE_TOL)
    return sps.length === 1 && !sps[0].closed && sps[0].anchors.length >= 2 ? sps[0] : null
  }
  const pts = elem.tagName === 'line'
    ? (attr ? parsePoints(attr) : [pt(Number(elem.getAttribute('x1')), Number(elem.getAttribute('y1'))), pt(Number(elem.getAttribute('x2')), Number(elem.getAttribute('y2')))])
    : parsePoints(attr ?? elem.getAttribute('points'))
  if (pts.length < 2 || pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null
  return { closed: false, anchors: pts.map((p) => anchor(p)) }
}

const writeGeometry = (elem: Element, sp: SubPath): void => {
  if (isPathTag(elem)) {
    elem.setAttribute('d', anchorsToD([sp]))
  } else if (elem.tagName === 'line') {
    const a = sp.anchors[0].p
    const b = sp.anchors[sp.anchors.length - 1].p
    elem.setAttribute('x1', String(num(a.x))); elem.setAttribute('y1', String(num(a.y)))
    elem.setAttribute('x2', String(num(b.x))); elem.setAttribute('y2', String(num(b.y)))
  } else {
    elem.setAttribute('points', pointsToStr(sp.anchors))
  }
}

const sourceAttr = (elem: Element): string => (isPathTag(elem) ? ARROW_D_ATTR : ARROW_PTS_ATTR)

/** A string that changes when the element's geometry does. */
const geometryKey = (elem: Element): string => ['d', 'points', 'x1', 'y1', 'x2', 'y2'].map((a) => elem.getAttribute(a)).join('|')

const sameGeometry = (a: SubPath, b: SubPath): boolean => a.anchors.length === b.anchors.length && a.anchors.every((an, i) => {
  const bn = b.anchors[i]
  return (['p', 'hIn', 'hOut'] as const).every((k) => Math.abs(an[k].x - bn[k].x) <= SAME_TOL && Math.abs(an[k].y - bn[k].y) <= SAME_TOL)
})

/** The element's untrimmed geometry: its stored source, or what it has now. */
const sourceOf = (elem: Element): SubPath | null => {
  const attr = elem.getAttribute(sourceAttr(elem))
  return attr ? readSubpath(elem, attr) : readSubpath(elem)
}

/** The members `arrow-align.ts` gives its canvas. */
export interface ArrowAlignApi {
  /** Whether the element's ends can carry an aligned arrowhead (a line, polyline or one open path with its own geometry). */
  canAlignArrows(elem: Element | null): boolean
  /** The element's head alignment (`se:arrow-align`), or null for the legacy centred heads. */
  getArrowAlign(elem: Element): 'tip' | 'extend' | null
  /** Set (or with null clear) the alignment and re-derive markers and geometry; records no history. */
  setArrowAlign(elem: Element, mode: 'tip' | 'extend' | null): boolean
  /** Re-derive an aligned element's marker `refX` and trimmed geometry; returns whether the geometry changed. */
  syncArrowAlign(elem: Element, trusted?: boolean): boolean
  /** The distance a connector keeps an aligned head's end from its shape, or null when not aligned. */
  getArrowOffset(elem: Element, pos: 'start' | 'end'): number | null
  /** The untrimmed points of an aligned line or polyline, or null. */
  getArrowSourcePoints(elem: Element): Array<{ x: number; y: number }> | null
  /** Replace the untrimmed points of an aligned line or polyline and trim again. */
  setArrowSourcePoints(elem: Element, pts: Array<{ x: number; y: number }>): boolean
}

export const createArrowAlign = (canvas: SvgCanvas): ArrowAlignApi => {
  const svgCanvas = canvas

  /**
   * The `se_type` of the marker linked at `pos` (`marker-start`/`-end`), by marker element.
   */
  const markerAt = (elem: Element, pos: string): { marker: Element, kind: string } | null => {
    const m = /\(#(.+)\)/.exec(elem.getAttribute(`marker-${pos}`) || '')
    const marker = m && svgCanvas.getElement(m[1])
    const kind = marker?.getAttribute('se_type')
    return marker && kind ? { marker, kind } : null
  }

  const strokeWidth = (elem: Element): number => {
    const sw = parseFloat(elem.getAttribute('stroke-width') ?? '')
    return Number.isFinite(sw) ? sw : 1
  }

  /**
   * The unit one box unit of the marker is worth, in the element's user units.
   */
  const boxUnit = (elem: Element, marker: Element): number => strokeWidth(elem) * (parseFloat(marker.getAttribute('markerWidth') ?? '') || DEFAULT_MARKER_SIZE) / BOX

  /**
   * Whether the element's start and end can carry an aligned head: a line, a polyline or a path
   * of one open subpath, whose geometry is its own (no live effect, taper or corner source).
   */
  const canAlignArrows = (elem: Element | null | undefined): boolean => {
    if (!elem || !['line', 'polyline', 'path'].includes(elem.tagName)) return false
    if (LIVE_ATTRS.some((a) => elem.hasAttribute(a) && a !== ARROW_D_ATTR)) return false
    return !!readSubpath(elem, elem.getAttribute(sourceAttr(elem)) ?? undefined)
  }

  const getArrowAlign = (elem: Element | null | undefined): 'tip' | 'extend' | null => {
    // a width stroke's heads are part of its outline, and keep their alignment beside them (width-heads.ts)
    const mode = elem?.getAttribute(elem.hasAttribute('se:taper-d') ? HEAD_ALIGN_ATTR : ARROW_ALIGN_ATTR)
    return mode === 'tip' || mode === 'extend' ? mode : null
  }

  const restore = (elem: Element): void => {
    const src = elem.getAttribute(sourceAttr(elem))
    if (src) {
      const sp = readSubpath(elem, src)
      if (sp) writeGeometry(elem, sp)
    }
    elem.removeAttribute(sourceAttr(elem))
    elem.removeAttribute(ARROW_TRIM_ATTR)
  }

  /**
   * Make the element's markers and geometry follow its alignment: `refX` of both end markers, and for
   * Tip the stroke trimmed by each outward head's inset. Idempotent; records no history (callers
   * run it inside a transaction or as part of a change that is already recorded).
   * @param trusted the source was just rewritten by the caller: skip the staleness check
   * @returns Whether the element's geometry changed.
   */
  const syncArrowAlign = (elem: Element, trusted = false): boolean => {
    if (!elem?.hasAttribute?.(ARROW_ALIGN_ATTR)) return false
    // Not in the drawing (an undo just took it out), or its marker is not there (yet): its state is not ours to judge.
    if (!elem.isConnected || ['start', 'end'].some((pos) => {
      const ref = /\(#(.+)\)/.exec(elem.getAttribute(`marker-${pos}`) || '')
      return ref && !svgCanvas.getElement(ref[1])
    })) return false
    let mode: 'tip' | 'extend' | null = getArrowAlign(elem)
    const before = geometryKey(elem)
    const ends = { start: markerAt(elem, 'start'), end: markerAt(elem, 'end') }
    let hasSource = elem.hasAttribute(sourceAttr(elem))

    if (mode === 'tip' && hasSource && !trusted) {
      // The geometry must still be the source minus the trim we applied.
      const [ts = 0, te = 0] = (elem.getAttribute(ARROW_TRIM_ATTR) || '').split(',').map(Number)
      const src = readSubpath(elem, elem.getAttribute(sourceAttr(elem)))
      const now = readSubpath(elem)
      if (!src || !now || !sameGeometry(trimSubpath(src, ts, te), now)) {
        elem.removeAttribute(sourceAttr(elem)) // edited from outside: keep what is drawn, as Extend
        elem.removeAttribute(ARROW_TRIM_ATTR)
        elem.setAttribute(ARROW_ALIGN_ATTR, 'extend')
        mode = 'extend'
        hasSource = false
      }
    }

    if (!mode || !canAlignArrows(elem)) { // not ours any more (a closed path, or another feature took the geometry over)
      if (LIVE_ATTRS.some((a) => elem.hasAttribute(a))) { // the geometry is theirs now: leave it as it is
        elem.removeAttribute(sourceAttr(elem))
        elem.removeAttribute(ARROW_TRIM_ATTR)
      } else {
        restore(elem)
      }
      elem.removeAttribute(ARROW_ALIGN_ATTR)
      for (const pos of ['start', 'end'] as const) ends[pos]?.marker.setAttribute('refX', String(CENTRE))
      mode = null
      hasSource = false
    }

    // Heads: refX, and the trims they ask for.
    const trims = { start: 0, end: 0 }
    for (const pos of ['start', 'end'] as const) {
      const e = ends[pos]
      if (!e) continue
      const { refX, inset } = headPlacement(e.kind, pos, mode)
      e.marker.setAttribute('refX', String(refX))
      e.marker.setAttribute('refY', String(CENTRE))
      if (mode === 'tip') trims[pos] = inset * boxUnit(elem, e.marker)
    }

    if (mode === 'tip' && (trims.start > 1e-9 || trims.end > 1e-9)) {
      const src = sourceOf(elem)
      if (src) {
        if (!hasSource) elem.setAttribute(sourceAttr(elem), isPathTag(elem) ? anchorsToD([src]) : pointsToStr(src.anchors))
        elem.setAttribute(ARROW_TRIM_ATTR, `${num(trims.start)},${num(trims.end)}`)
        // A saved drawing's geometry is rounded: leave it be while it is the trim, so a sync that changes nothing writes nothing.
        const trimmed = trimSubpath(src, trims.start, trims.end)
        const now = readSubpath(elem)
        if (!now || !sameGeometry(trimmed, now)) writeGeometry(elem, trimmed)
      }
    } else if (hasSource) {
      restore(elem)
    }

    return before !== geometryKey(elem)
  }

  /**
   * Set (or with `null`, clear) the element's head alignment, re-deriving markers and geometry.
   * Records no history: run it in `transact` or alongside a recorded change.
   * @returns Whether the element took it.
   */
  const setArrowAlign = (elem: Element, mode: 'tip' | 'extend' | null): boolean => {
    if (elem?.hasAttribute('se:taper-d')) {
      return svgCanvas.redrawWidthStroke(elem, { [HEAD_ALIGN_ATTR]: mode })
    }
    if (!mode) {
      if (!elem?.hasAttribute(ARROW_ALIGN_ATTR)) return true
      restore(elem)
      elem.removeAttribute(ARROW_ALIGN_ATTR)
      for (const pos of ['start', 'end']) markerAt(elem, pos)?.marker.setAttribute('refX', String(CENTRE))
      return true
    }
    if (!canAlignArrows(elem)) return false
    elem.setAttribute(ARROW_ALIGN_ATTR, mode)
    syncArrowAlign(elem)
    return true
  }

  /**
   * How far a connector's endpoint must stay from the shape it is bound to, in user units, for an aligned head
   * (0 for Tip: the tip is the endpoint; the inset for Extend: the stroke stops short and the tip lands on the edge).
   * @returns null when the element is not aligned (the caller keeps its own offset).
   */
  const getArrowOffset = (elem: Element, pos: 'start' | 'end'): number | null => {
    const mode = getArrowAlign(elem)
    if (!mode) return null
    const e = markerAt(elem, pos)
    if (!e) return 0
    return mode === 'extend' ? headPlacement(e.kind, pos, 'extend').inset * boxUnit(elem, e.marker) : 0
  }

  /**
   * The untrimmed geometry of a line or polyline as points, so that code that moves its ends
   * (the connector) works on the real ends.
   */
  const getArrowSourcePoints = (elem: Element): Pt[] | null => {
    if (!elem?.hasAttribute?.(ARROW_PTS_ATTR)) return null
    return parsePoints(elem.getAttribute(ARROW_PTS_ATTR))
  }

  /**
   * Replace the untrimmed geometry of an aligned line or polyline (a connector re-routing) and trim again.
   * @returns false when the element holds no source (nothing was done).
   */
  const setArrowSourcePoints = (elem: Element, pts: Pt[]): boolean => {
    if (!elem?.hasAttribute?.(ARROW_PTS_ATTR) || pts.length < 2) return false
    elem.setAttribute(ARROW_PTS_ATTR, pts.map((p) => `${num(p.x)},${num(p.y)}`).join(' '))
    syncArrowAlign(elem, true)
    return true
  }

  /**
   * A transform baked into the element: its own geometry was remapped by coords.js, the source is ours.
   */
  const remapSource = (elem: Element, remap: RemapPoint): void => {
    const sp = readSubpath(elem, elem.getAttribute(sourceAttr(elem)))
    if (!sp) return
    const map = (p: Pt): Pt => remap(p.x, p.y)
    const moved = { closed: false, anchors: sp.anchors.map((a) => anchor(map(a.p), map(a.hIn), map(a.hOut))) }
    elem.setAttribute(sourceAttr(elem), isPathTag(elem) ? anchorsToD([moved]) : pointsToStr(moved.anchors))
    syncArrowAlign(elem, true)
  }
  registerGeometryRemap(ARROW_D_ATTR, remapSource)
  registerGeometryRemap(ARROW_PTS_ATTR, remapSource)

  registerAttrValidator(ARROW_D_ATTR, pathDataValidator)
  registerAttrValidator(ARROW_PTS_ATTR, (value) => (parsePoints(value).length >= 2 ? true : 'is not a list of points'))
  registerAttrValidator(ARROW_TRIM_ATTR, (value) => (/^[\d.]+,[\d.]+$/.test(value) ? true : 'is not "start,end"'))
  registerAttrValidator(ARROW_ALIGN_ATTR, (value) => (value === 'tip' || value === 'extend' ? true : 'is not "tip" or "extend"'))

  return {
    canAlignArrows,
    getArrowAlign,
    setArrowAlign,
    syncArrowAlign,
    getArrowOffset,
    getArrowSourcePoints,
    setArrowSourcePoints
  }
}
