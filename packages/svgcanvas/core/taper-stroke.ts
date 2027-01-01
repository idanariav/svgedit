/**
 * Tapered strokes — turn a stroked open path into a filled outline whose
 * width follows a start/middle/end profile (paper.js-assisted).
 *
 * Attribute-driven and non-destructive, mirroring core/corner-radius.js: the
 * original centerline `d` is kept as `se:taper-d`, the original stroke
 * width + paint as `se:taper-style` ("width|paint"), and the profile as
 * `se:taper="startPct,endPct"`. Re-applying regenerates the outline from the
 * stored centerline; removing restores the original stroked path. `se:`
 * attributes bypass the sanitize whitelist, so everything survives
 * save/load, and the tapered element is a plain filled `<path>` that renders
 * identically anywhere.
 *
 * The width profile is a quadratic Bézier through (0, start), (0.5, 1),
 * (1, end) — full width mid-stroke, the given fractions at the tips — so
 * 100→0 is a classic brush taper and 0→0 a spindle. The outline is built by
 * offsetting dense samples along the flattened centerline by ±width/2 along
 * the normal, closing the tips with round caps, then refitting compact
 * cubics via paper's `simplify()`.
 *
 * A width profile (`se:width-profile`, see width-profile.js) generalises the taper: width points anywhere along
 * the path, each side apart. The element is the same kind of thing — `se:taper-d` is its centerline and
 * `se:taper-style` its width and paint — only the outline comes from `width-outline.js` (which also takes
 * closed paths and the stroke's caps and joins) instead of the three-point curve above. When a profile is
 * present it wins; `se:taper` is kept alongside it (the profile's two end widths) because code that only asks
 * "is this stroke tapered" reads that.
 *
 * `remapTaperSource(elem, remap, scalew, scaleh, svgCanvas)` is registered with
 * `geometry-remap-registry.js` (from this module's own `init`) and run by
 * `coords.js` `remapElement` when a transform is baked into a tapered path:
 * it applies the affine map to the stored centerline, scales the stored
 * width, and regenerates the outline — without it the next taper edit would
 * teleport the shape back to its pre-move geometry.
 *
 * @module taper-stroke
 * @license MIT
 */

import { scanNumbers } from './model/matrix.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { BRUSH_ATTR, BRUSH_CONTROLS_ATTR, parseBrushSpec, parseControls, formatBrushSpec, formatControls, brushOutline, validateBrushSpec, validateControls } from './brush-model.ts'
import type { BrushSpec, BrushControl } from './brush-model.ts'
import { buildBrushOutline } from './brush-stroke.ts'
import { warn } from '../common/logger.ts'
import { swapForPath } from './path-utils.ts'
import { getPaperScope, toAbsolutePathData } from './paper-utils.ts'
import { registerGeometryRemap, remapDeterminant } from './geometry-remap-registry.ts'
import type { RemapPoint } from './geometry-remap-registry.ts'
import { registerLiveStage, canAddStage, commitPlan, attrView } from './live-stack.ts'
import type { AttrView } from './live-stack.ts'
import { registerAttrValidator, pathDataValidator } from './drawing-invariants.ts'
import { outlineWithHeads, headMoves, takeHeads } from './width-heads.ts'
import { HEAD_ALIGN_ATTR } from './arrow-align.ts'
import { widthOutline, outlineOptionsOf, OUTLINE_ATTRS } from './width-outline.ts'
import type { OutlineOptions } from './width-outline.ts'
import { parseDashes } from './dash-fit.ts'
import { TAPER_ATTR, TAPER_SOURCE_ATTR, TAPER_STYLE_ATTR, TAPER_DASH_ATTR, WIDTH_PROFILE_ATTR, parseProfile, parseTaper, taperStyleOf, parseTaperDash, formatTaperDash, validateTaperDash, formatProfile, validateProfile, endPercents, isProfile } from './width-profile.ts'
import type { WidthPoint } from './width-profile.ts'
import { movedSwatchLink } from './swatches.ts'

export { TAPER_ATTR, TAPER_SOURCE_ATTR, TAPER_STYLE_ATTR, TAPER_DASH_ATTR } from './width-profile.ts'

/**
 * Quadratic-Bézier width profile through (0,s), (0.5,1), (1,e): full width
 * mid-stroke, the given fractions at the tips. Shared with `brush-stroke.js`,
 * which applies the same tip-taper shape to its nib-based outline.
 * @param t - Position along the stroke, 0–1.
 * @param s - Start-tip width fraction, 0–1.
 * @param e - End-tip width fraction, 0–1.
 */
export const profile = (t: number, s: number, e: number): number => (1 - t) * (1 - t) * s + 2 * t * (1 - t) + t * t * e

const CAP_ANGLES = [30, 60, 90, 120, 150]

/**
 * The closed outline of one open subpath with a tapered width, or null when nothing could be drawn.
 */
const taperSubpath = (sc: paper.PaperScope, child: paper.Path, width: number, s: number, e: number): string | null => {
  const origin = new sc.Point(0, 0) // paper's `rotate` takes its centre; the origin is what it defaults to
  const total = child.length
  const steps = Math.max(48, Math.min(220, Math.round(total / 3)))
  const left: paper.Point[] = []
  const right: paper.Point[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const off = Math.min(total, total * t)
    const p = child.getPointAt(off)
    const n = child.getNormalAt(off)
    if (!p || !n) continue
    const hw = Math.max(0.01, width * profile(t, s, e)) / 2
    left.push(p.add(n.multiply(hw)))
    right.push(p.subtract(n.multiply(hw)))
  }
  if (left.length < 2) return null

  // Round caps at tips that still have width. The sweep sign is chosen so
  // rotating the normal passes through the outward tangent direction.
  const n0 = child.getNormalAt(0)
  const t0 = child.getTangentAt(0)
  const nE = child.getNormalAt(total)
  const sign = n0.rotate(90, origin).subtract(t0).length < n0.rotate(-90, origin).subtract(t0).length ? 1 : -1
  const p0 = child.getPointAt(0)
  const pE = child.getPointAt(total)
  const hw0 = Math.max(0.01, width * profile(0, s, e)) / 2
  const hwE = Math.max(0.01, width * profile(1, s, e)) / 2
  const endCap = e > 0.02
    ? CAP_ANGLES.map((a) => pE.add(nE.multiply(hwE).rotate(sign * a, origin)))
    : []
  const startCap = s > 0.02
    ? CAP_ANGLES.map((a) => p0.add(n0.multiply(-hw0).rotate(sign * a, origin)))
    : []

  const outline = new sc.Path({
    segments: [...left, ...endCap, ...right.reverse(), ...startCap],
    closed: true
  })
  outline.simplify(0.4)
  const out = outline.pathData
  outline.remove()
  return out || null
}

/**
 * Build the filled-outline `d` for a centerline with a tapered width: each of its subpaths gets the profile.
 * @param d - Centerline path data (open subpaths).
 * @param width - Full stroke width.
 * @param startPct - Tip width at the start, % of full (0–100).
 * @param endPct - Tip width at the end, % of full (0–100).
 * @returns Outline path data, or null when not taperable (a closed subpath, no length, no width).
 */
export const buildTaperOutline = (d: string, width: number, startPct: number, endPct: number): string | null => {
  const sc = getPaperScope()
  const compound = new sc.CompoundPath(d)
  try {
    const subpaths = ((compound.children?.length ? compound.children : [compound]) as paper.Path[]).filter((p) => p.length)
    if (!subpaths.length || subpaths.some((p) => p.closed) || !(width > 0)) return null
    const s = Math.max(0, Math.min(1, startPct / 100))
    const e = Math.max(0, Math.min(1, endPct / 100))
    const outlines = subpaths.map((p) => taperSubpath(sc, p, width, s, e))
    return outlines.every(Boolean) ? outlines.join(' ') : null
  } catch (err) {
    warn('Taper outline failed', err, 'taper-stroke')
    return null
  } finally {
    compound.remove()
  }
}

/**
 * The attributes of a brush stroke, ready to become an element: the outline as its `d`, filled with `paint`, and the
 * centerline, the width and paint, the brush and what the pen did along the stroke, which regenerate it.
 * @param centerlineD the stroke's centerline (one open subpath, absolute)
 * @returns null when there is no line to brush
 */
export const brushStrokeAttrs = (
  centerlineD: string, spec: BrushSpec, controls: Array<{ t: number } & BrushControl> | null, paint: string
): Record<string, string> | null => {
  const outline = brushOutline(centerlineD, spec, controls, buildBrushOutline)
  if (!outline) return null
  const attrs: Record<string, string> = {
    d: outline,
    fill: paint,
    stroke: 'none',
    'fill-rule': 'nonzero',
    [TAPER_SOURCE_ATTR]: centerlineD,
    [TAPER_STYLE_ATTR]: `${spec.size}|${paint}`,
    [BRUSH_ATTR]: formatBrushSpec(spec)
  }
  if (controls) attrs[BRUSH_CONTROLS_ATTR] = formatControls(controls)
  return attrs
}

/** The caps, joins and dashes a width outline takes from the element's attributes. */
const outlineOptions = (elem: AttrView): OutlineOptions => outlineOptionsOf((name) => elem.getAttribute(name), parseTaperDash(elem.getAttribute(TAPER_DASH_ATTR)))

/**
 * The outline of `elem`'s stored centerline: from its brush when it is a brush stroke, else from its width profile when it has one, else from its taper.
 * @param srcD the centerline
 * @param width the full stroke width
 */
const strokeOutline = (elem: AttrView, srcD: string, width: number): string | null => {
  const brush = parseBrushSpec(elem.getAttribute(BRUSH_ATTR))
  if (brush) return brushOutline(srcD, brush, parseControls(elem.getAttribute(BRUSH_CONTROLS_ATTR)), buildBrushOutline)
  const profile = parseProfile(elem.getAttribute(WIDTH_PROFILE_ATTR))
  if (profile) return widthOutline(srcD, width, profile, outlineOptions(elem))
  const [start = 100, end = 0] = (elem.getAttribute(TAPER_ATTR) || '').split(',').map(Number)
  return buildTaperOutline(srcD, width, start, end)
}

/** `strokeOutline` with the stroke's arrowheads (`width-heads.ts`). */
const outlineOf = (elem: AttrView, srcD: string, width: number): string | null =>
  outlineWithHeads(elem, srcD, width, (d) => strokeOutline(elem, d, width))

/**
 * Called from `remapElement` (coords.js) when a transform is baked into a
 * tapered path: apply the affine map to the stored centerline, scale the
 * stored width, regenerate the outline `d`.
 * @param remap - `(x, y) → {x, y}` from remapElement.
 */
export const remapTaperSource = (
  elem: Element, remap: RemapPoint, _scalew: unknown, _scaleh: unknown, svgCanvas: SvgCanvas
): void => {
  const src = elem.getAttribute(TAPER_SOURCE_ATTR)
  const style = elem.getAttribute(TAPER_STYLE_ATTR)
  if (!src || !style) return
  const sc = getPaperScope()
  // Probe the affine map to rebuild it as a paper Matrix.
  const o = remap(0, 0)
  const px = remap(1, 0)
  const py = remap(0, 1)
  const matrix = new sc.Matrix(px.x - o.x, px.y - o.y, py.x - o.x, py.y - o.y, o.x, o.y)
  const compound = new sc.CompoundPath(src)
  compound.transform(matrix)
  const newSrc = compound.pathData
  compound.remove()
  if (!newSrc) return

  const sep = style.indexOf('|')
  const det = remapDeterminant(remap)
  const width = (parseFloat(style.slice(0, sep)) || 1) * Math.sqrt(Math.abs(det))
  const paint = style.slice(sep + 1)
  // Normalize before storing: this source is also restored verbatim onto
  // `d` by removeTaperStroke, so it needs to be node-edit-safe too, not
  // just the outline below (see toAbsolutePathData's doc comment).
  const absSrc = toAbsolutePathData(newSrc, svgCanvas)
  elem.setAttribute(TAPER_SOURCE_ATTR, absSrc)
  elem.setAttribute(TAPER_STYLE_ATTR, `${Math.round(width * 1e4) / 1e4}|${paint}`)
  // the dashes keep their proportion to the width they were made for
  const factor = width / (parseFloat(style.slice(0, sep)) || 1)
  const dash = parseTaperDash(elem.getAttribute(TAPER_DASH_ATTR))
  if (dash && Number.isFinite(factor) && factor > 0) {
    elem.setAttribute(TAPER_DASH_ATTR, formatTaperDash({ array: dash.array.map((v) => v * factor), offset: dash.offset * factor }))
    const nominal = parseDashes(elem.getAttribute('se:dash-fit'))
    if (nominal) elem.setAttribute('se:dash-fit', nominal.map((v) => Math.round(v * factor * 1e5) / 1e5).join(','))
  }
  // a mirror puts the left side of the direction of travel on the right
  const profile = det < 0 ? parseProfile(elem.getAttribute(WIDTH_PROFILE_ATTR)) : null
  if (profile) elem.setAttribute(WIDTH_PROFILE_ATTR, formatProfile(profile.map(([t, left, right]): WidthPoint => [t, right, left])))
  // a brush stroke's size is its own: it follows the width the remap scaled, and its nib turns (or mirrors) with the shape
  const brush = parseBrushSpec(elem.getAttribute(BRUSH_ATTR))
  if (brush) {
    const rad = brush.angle * Math.PI / 180
    const tip = remap(Math.cos(rad), Math.sin(rad))
    const angle = Math.atan2(tip.y - o.y, tip.x - o.x) * 180 / Math.PI
    elem.setAttribute(BRUSH_ATTR, formatBrushSpec({ ...brush, angle: Math.round(angle * 1e4) / 1e4, ...(det < 0 ? { angleVar: { ...brush.angleVar, amount: -brush.angleVar.amount } } : {}), size: Math.round(width * 1e4) / 1e4 }))
  }
  const outline = outlineOf(elem, absSrc, width)
  if (outline) elem.setAttribute('d', elem.hasAttribute(WIDTH_PROFILE_ATTR) || elem.hasAttribute(BRUSH_ATTR) ? outline : toAbsolutePathData(outline, svgCanvas))
}

/**
 * The width stage of the live stack (live-stack.js): the outline of the stage's input as a centerline. The width and
 * paint are the ones `se:taper-style` recorded. A legacy taper's outline is made absolute when a canvas is given.
 */
registerLiveStage({
  id: 'width',
  order: 30,
  srcAttr: TAPER_SOURCE_ATTR,
  attrs: [TAPER_SOURCE_ATTR, TAPER_ATTR, TAPER_STYLE_ATTR, TAPER_DASH_ATTR, WIDTH_PROFILE_ATTR, BRUSH_ATTR, BRUSH_CONTROLS_ATTR],
  run: (view, inputD, canvas) => {
    const style = view.getAttribute(TAPER_STYLE_ATTR)
    if (!style) return null
    const outline = outlineOf(view, inputD, parseFloat(style) || 1)
    if (!outline) return null
    return view.hasAttribute(WIDTH_PROFILE_ATTR) || view.hasAttribute(BRUSH_ATTR) || !canvas ? outline : toAbsolutePathData(outline, canvas as SvgCanvas)
  }
})

/** The members `taper-stroke.ts` gives its canvas. */
export interface TaperStrokeApi {
  /** Whether a width profile can be put on the element (a stroked line, polyline or path, open or closed). */
  canWidthStroke(elem: Element | null): boolean
  /** The element's (default: the selection's) width profile as `[t, left, right]` points, or null. */
  getWidthProfile(elem?: Element): Array<[number, number, number]> | null
  /** A line or polyline as an equivalent path, in place, without history (inside a transaction). */
  widthStrokeAsPath(elem: Element): Element
  /**
   * Draw a path with a width profile from its stored centerline, without history; false if nothing could be drawn.
   * `keepTips`: the points go on from a three-point taper the stroke has, so its round tips stay.
   */
  drawWidthProfile(elem: Element, points: Array<[number, number, number]>, keepTips?: boolean): boolean
  /** Draw a width stroke again after its arrowheads changed, writing `attrs` with it; no history. */
  redrawWidthStroke(elem: Element, attrs?: Record<string, string | null>): boolean
  /**
   * Write a cap, join or miter limit on a width-profiled stroke together with the outline it shapes; false for any
   * other element or attribute. No history.
   */
  reshapeWidthStroke(elem: Element, attr: string, value: string): boolean
  /** Draw a width stroke at a new stroke width; false for any other element. No history. */
  resizeWidthStroke(elem: Element, width: number): boolean
  /** Give the selected strokes a width profile as one undo step; returns the elements that took it. */
  applyWidthProfile(points: WidthPoint[]): Element[]
  applyTaperStroke(opts?: { start?: number, end?: number }): void
  removeTaperStroke(): void
  getTaperParams(): { start: number, end: number } | null
  canTaperStroke(elem: Element): boolean
  /** The brush of a brush stroke (the selection's first by default), or null for any other element. */
  getBrushSpec(elem?: Element): BrushSpec | null
  /** Re-brush the selected brush strokes (those among `elems`) with these settings, one undo step; returns the strokes changed. */
  setBrushSpec(changes: Partial<BrushSpec>, elems?: Element[]): Element[]
}

export const createTaperStroke = (canvas: SvgCanvas): TaperStrokeApi => {
  const svgCanvas = canvas

  /** A stroke that becomes a width stroke is painted by the outline's `fill`: its palette link goes there. */
  const widthSwatch = (elem: Element): Record<string, string | null> =>
    elem.hasAttribute(TAPER_SOURCE_ATTR) ? {} : movedSwatchLink((name) => elem.getAttribute(name), 'stroke', 'fill')

  registerGeometryRemap(TAPER_SOURCE_ATTR, remapTaperSource)
  registerAttrValidator(TAPER_SOURCE_ATTR, pathDataValidator)
  registerAttrValidator(TAPER_ATTR, (value) => {
    const parts = value.split(',').map(Number)
    return parts.length === 2 && parts.every(Number.isFinite) ? true : 'is not "start,end"'
  })
  registerAttrValidator(WIDTH_PROFILE_ATTR, validateProfile)
  registerAttrValidator(TAPER_DASH_ATTR, validateTaperDash)
  registerAttrValidator(BRUSH_ATTR, validateBrushSpec)
  registerAttrValidator(BRUSH_CONTROLS_ATTR, validateControls)
  registerAttrValidator(TAPER_STYLE_ATTR, (value) => (/^[\d.]+\|.+$/.test(value) && parseFloat(value) > 0 ? true : 'is not "width|paint" with a width above nothing'))

  /**
   * Whether the taper tool applies to this element right now: an already
   * tapered path, or an open stroked line/polyline/path without a fill.
   */
  const canTaperStroke = (elem: Element | null | undefined): boolean => {
    if (!elem) return false
    if (!canAddStage(elem, 'width')) return false // live-stack.js: a width stroke shares an element with effects or corners only
    if (elem.hasAttribute(BRUSH_ATTR)) return false // a brush stroke's width is its brush's
    if (elem.hasAttribute(TAPER_SOURCE_ATTR)) return true
    if (!['line', 'polyline', 'path'].includes(elem.tagName)) return false
    if ((elem.getAttribute('stroke') || 'none') === 'none') return false
    if (elem.tagName !== 'line' && (elem.getAttribute('fill') || 'none') !== 'none') return false
    if (elem.tagName === 'path' && /z/i.test(elem.getAttribute('d') || '')) return false // a closed piece has no tips
    return true
  }

  /**
   * Read the current taper profile off the selection for popover seeding.
   */
  const getTaperParams = (): { start: number, end: number } | null => {
    const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    const raw = elem?.getAttribute(TAPER_ATTR)
    if (!raw) return null
    const [start, end] = raw.split(',').map(Number)
    return { start: start ?? 100, end: end ?? 0 }
  }

  /** The path data of a line or polyline, from its real ends when arrowhead alignment trimmed them. */
  const straightData = (elem: Element): string => {
    let pts: Array<{ x: number, y: number }> | null = svgCanvas.getArrowSourcePoints(elem)
    if (!pts && elem.tagName === 'line') {
      pts = [{ x: Number(elem.getAttribute('x1')), y: Number(elem.getAttribute('y1')) }, { x: Number(elem.getAttribute('x2')), y: Number(elem.getAttribute('y2')) }]
    } else if (!pts) {
      const c = scanNumbers(elem.getAttribute('points') || '').values
      pts = []
      for (let i = 0; i + 1 < c.length; i += 2) pts.push({ x: c[i], y: c[i + 1] })
    }
    return pts.map((p: { x: number, y: number }, i: number) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')
  }

  /**
   * A line or polyline as the equivalent `<path>` (keeping its id and attributes), in place and without
   * history: for use inside an open transaction. Any path is returned as it is.
   */
  const asPath = (elem: Element): Element => {
    if (elem.tagName === 'path') return elem
    return swapForPath(elem, straightData(elem), ['se:arrow-pts', 'se:arrow-trim'])
  }

  /**
   * Apply (or re-apply) a taper to the selected stroked path as one undo
   * step. Lines/polylines become a `<path>` with the same id in the same step.
   * @param params - Tip widths, % of full.
   */
  const applyTaperStroke = ({ start = 100, end = 0 }: { start?: number, end?: number } = {}): Element | null => {
    let [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    if (!elem || !canTaperStroke(elem)) return null
    const style = taperStyleOf(elem)
    const width = (style ? style.width : parseFloat(elem.getAttribute('stroke-width') ?? '')) || 1
    const paint = style ? style.paint : elem.getAttribute('stroke')
    const opacity = style ? style.opacity ?? null : elem.getAttribute('stroke-opacity')
    const srcD = elem.getAttribute(TAPER_SOURCE_ATTR) ||
      (elem.tagName === 'path' ? elem.getAttribute('se:arrow-d') || elem.getAttribute('d') as string : straightData(elem))
    // drawn before anything is touched: a stroke that cannot be tapered is left exactly as it was
    const draw = (el: Element) => outlineWithHeads(attrView(el, takeHeads(el) as Record<string, string>), srcD, width, (d) => buildTaperOutline(d, width, start, end))
    if (!buildTaperOutline(srcD, width, start, end)) {
      warn('Selection is not taperable (needs open stroked subpaths with a length)', null, 'taper-stroke')
      return null
    }
    // line / polyline → equivalent <path> (they can't hold an outline `d`).
    const swapped = elem.tagName !== 'path'
    elem = asPath(elem)
    const heads = takeHeads(elem)
    const outline = draw(elem) as string
    // the three-point taper draws no dashes: a profile's go back to the stroke, where Remove finds them
    const dash = elem.hasAttribute(WIDTH_PROFILE_ATTR) ? parseTaperDash(elem.getAttribute(TAPER_DASH_ATTR)) : null

    const tapered = {
      ...heads,
      ...widthSwatch(elem),
      [WIDTH_PROFILE_ATTR]: null, // the sliders replace a width profile
      [TAPER_DASH_ATTR]: null,
      ...(dash ? { 'stroke-dasharray': dash.array.join(','), 'stroke-dashoffset': dash.offset ? String(dash.offset) : null } : {}),
      d: toAbsolutePathData(outline, svgCanvas),
      fill: paint as string,
      'fill-opacity': opacity,
      stroke: 'none',
      'stroke-opacity': null,
      [TAPER_ATTR]: `${start},${end}`,
      [TAPER_SOURCE_ATTR]: srcD,
      [TAPER_STYLE_ATTR]: `${width}|${paint}`
    }
    // A path that was one all along is edited on the model; the line / polyline swapped for a path above goes in the same step
    if (!swapped && svgCanvas.setElementAttributes('Taper stroke', elem, tapered)) {
      svgCanvas.selectOnly([elem], true)
      return elem
    }
    commitPlan(elem, { attrs: tapered, d: null })
    svgCanvas.undoMgr.record('Taper stroke')
    svgCanvas.selectOnly([elem], true)
    return elem
  }

  /**
   * Restore the original stroked centerline, removing the taper.
   */
  const removeTaperStroke = (): Element | null => {
    const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
    const srcD = elem?.getAttribute(TAPER_SOURCE_ATTR)
    const style = elem ? taperStyleOf(elem) : null
    if (!elem || !srcD || !style) return null
    const width = style.width || 1
    const paint = style.paint

    const dash = parseTaperDash(elem.getAttribute(TAPER_DASH_ATTR))
    const align = elem.getAttribute(HEAD_ALIGN_ATTR)
    const restored: Record<string, string | null> = {
      ...headMoves(elem, false),
      ...movedSwatchLink((name) => elem.getAttribute(name), 'fill', 'stroke'),
      [HEAD_ALIGN_ATTR]: null,
      [TAPER_DASH_ATTR]: null,
      ...(dash ? { 'stroke-dasharray': dash.array.join(','), 'stroke-dashoffset': dash.offset ? String(dash.offset) : null } : {}),
      [WIDTH_PROFILE_ATTR]: null,
      [BRUSH_ATTR]: null,
      [BRUSH_CONTROLS_ATTR]: null,
      d: srcD,
      fill: 'none',
      'fill-opacity': null,
      stroke: paint,
      'stroke-opacity': style.opacity ?? null,
      'stroke-width': String(width),
      [TAPER_ATTR]: null,
      [TAPER_SOURCE_ATTR]: null,
      [TAPER_STYLE_ATTR]: null
    }
    if (align) {
      // the heads go back on the line, which is trimmed under them again, in the same step
      svgCanvas.transact('Remove taper', () => {
        commitPlan(elem, { attrs: restored, d: null })
        svgCanvas.setArrowAlign(elem, align as 'tip' | 'extend')
      })
    } else if (!svgCanvas.setElementAttributes('Remove taper', elem, restored)) {
      commitPlan(elem, { attrs: restored, d: null })
      svgCanvas.undoMgr.record('Remove taper')
    }
    svgCanvas.selectOnly([elem], true)
    return elem
  }

  // ---- width profiles ------------------------------------------------------

  /**
   * Whether a width profile can be put on this element now: an already profiled or tapered stroke, or a stroked
   * line, polyline or path without a fill. Unlike the taper, a closed path is fine.
   */
  const canWidthStroke = (elem: Element | null | undefined): boolean => {
    if (!elem) return false
    if (!canAddStage(elem, 'width')) return false // live-stack.js
    if (elem.hasAttribute(BRUSH_ATTR)) return false // a brush stroke's width is its brush's
    if (elem.hasAttribute(TAPER_SOURCE_ATTR)) return true
    if (!['line', 'polyline', 'path'].includes(elem.tagName)) return false
    if ((elem.getAttribute('stroke') || 'none') === 'none') return false
    return elem.tagName === 'line' || (elem.getAttribute('fill') || 'none') === 'none'
  }

  /**
   * The width profile of an element (the selection's by default), or null for a plain or only-tapered stroke.
   */
  const getWidthProfile = (elem: Element | undefined = svgCanvas.getSelectedElements().filter(Boolean)[0]): WidthPoint[] | null =>
    parseProfile(elem?.getAttribute(WIDTH_PROFILE_ATTR))

  /**
   * Draw `elem` (a path that can take a width profile) with the profile, regenerating the outline from its stored
   * centerline. Records no history: use it inside `transact` or a tool gesture.
   * @param keepTips edit of a stroke that only has a three-point taper: its tips are round whatever `stroke-linecap` says, so say so
   * @returns false when nothing could be drawn (no width, no centerline).
   */
  const drawWidthProfile = (elem: Element, points: WidthPoint[], keepTips = false): boolean => {
    if (!isProfile(points)) return false
    const style = taperStyleOf(elem)
    const width = (style ? style.width : parseFloat(elem.getAttribute('stroke-width') ?? '')) || 1
    const paint = style ? style.paint : elem.getAttribute('stroke')
    const opacity = style ? style.opacity ?? null : elem.getAttribute('stroke-opacity')
    // the centerline is the real, untrimmed one
    const srcD = (elem.getAttribute(TAPER_SOURCE_ATTR) || elem.getAttribute('se:arrow-d') || elem.getAttribute('d')) as string
    const heads = takeHeads(elem)
    // A stroke that was dashed keeps its dashes: they move into the outline's source, as the stroke's width and paint do.
    // A three-point taper leaves them on the element (it cannot draw them); a border's dashes are the border's own.
    const dormant = !elem.hasAttribute(WIDTH_PROFILE_ATTR) && (!elem.hasAttribute(TAPER_SOURCE_ATTR) || (elem.getAttribute('stroke') || 'none') === 'none')
    const dashed = dormant ? parseDashes(elem.getAttribute('stroke-dasharray')) : null
    if (dashed?.some((v) => v > 0)) {
      elem.setAttribute(TAPER_DASH_ATTR, formatTaperDash({ array: dashed, offset: parseFloat(elem.getAttribute('stroke-dashoffset') ?? '') || 0 }))
      elem.removeAttribute('stroke-dasharray')
      elem.removeAttribute('stroke-dashoffset')
    }
    const taper = keepTips && !elem.hasAttribute(WIDTH_PROFILE_ATTR) ? parseTaper(elem.getAttribute(TAPER_ATTR)) : null
    // the taper draws a round tip on an end wider than 2% (`buildTaperOutline`)
    const tips: Record<string, string> = taper && Math.max(taper.start, taper.end) > 2 ? { 'stroke-linecap': 'round' } : {}
    const view = attrView(elem, { ...tips, ...heads } as Record<string, string>)
    const outline = outlineWithHeads(view, srcD, width, (d) => widthOutline(d, width, points, outlineOptions(view)))
    if (!outline) return false
    commitPlan(elem, {
      attrs: {
        ...heads,
        ...tips,
        ...widthSwatch(elem),
        fill: paint as string,
        'fill-opacity': opacity,
        stroke: 'none',
        'stroke-opacity': null,
        [WIDTH_PROFILE_ATTR]: formatProfile(points),
        [TAPER_ATTR]: endPercents(points).join(','),
        [TAPER_SOURCE_ATTR]: srcD,
        [TAPER_STYLE_ATTR]: `${width}|${paint}`
      },
      d: outline
    })
    return true
  }

  /**
   * Give the selected strokes a width profile as one undo step (lines and polylines become paths).
   * @returns the elements that took it.
   */
  const applyWidthProfile = (points: WidthPoint[]): Element[] => {
    const targets = svgCanvas.getSelectedElements().filter(canWidthStroke)
    if (!targets.length || !isProfile(points)) return []
    const done: Element[] = []
    svgCanvas.transact('Width profile', () => {
      for (const t of targets) {
        const el = asPath(t)
        if (drawWidthProfile(el, points)) done.push(el)
      }
    })
    if (done.length) {
      svgCanvas.selectOnly(done, true)
    }
    return done
  }

  /** Draw a width stroke again after its heads changed (no history). */
  const redrawWidthStroke = (elem: Element, attrs: Record<string, string | null> = {}): boolean => {
    const view = attrView(elem, attrs)
    const srcD = view.getAttribute(TAPER_SOURCE_ATTR)
    const style = taperStyleOf(view)
    const outline = srcD && style ? outlineOf(view, srcD, style.width) : null
    if (outline) commitPlan(elem, { attrs, d: outline })
    return !!outline
  }

  // Written apart, the two leave `d` stale: the next selection of a stacked element reads that as an edit and drops its
  // stages. VectorCraft cannot get there, as it computes the outline from the stroke's caps and joins when it paints it.
  const reshapeWidthStroke = (elem: Element, attr: string, value: string): boolean =>
    OUTLINE_ATTRS.includes(attr) && elem.hasAttribute(WIDTH_PROFILE_ATTR) && redrawWidthStroke(elem, { [attr]: value })

  /** Draw a width stroke (profile, taper or brush) at a new stroke width, which its points are factors of; no history. */
  const resizeWidthStroke = (elem: Element, width: number): boolean => {
    const style = taperStyleOf(elem)
    if (!style || !(width > 0)) return false
    const brush = parseBrushSpec(elem.getAttribute(BRUSH_ATTR))
    return redrawWidthStroke(elem, {
      [TAPER_STYLE_ATTR]: `${width}|${style.paint}`,
      ...(brush ? { [BRUSH_ATTR]: formatBrushSpec({ ...brush, size: width }) } : {})
    })
  }

  const getBrushSpec = (elem: Element | undefined = svgCanvas.getSelectedElements().filter(Boolean)[0]): BrushSpec | null =>
    elem ? parseBrushSpec(elem.getAttribute(BRUSH_ATTR)) : null

  /** Write a brush's outline from the centerline the element keeps (no history). */
  const rebrush = (elem: Element, spec: BrushSpec): boolean => {
    const srcD = elem.getAttribute(TAPER_SOURCE_ATTR)
    const style = taperStyleOf(elem)
    if (!srcD || !style) return false
    const outline = brushOutline(srcD, spec, parseControls(elem.getAttribute(BRUSH_CONTROLS_ATTR)), buildBrushOutline)
    if (!outline) return false
    elem.setAttribute(BRUSH_ATTR, formatBrushSpec(spec))
    elem.setAttribute(TAPER_STYLE_ATTR, `${spec.size}|${style.paint}`)
    elem.setAttribute('d', outline)
    return true
  }

  const setBrushSpec = (changes: Partial<BrushSpec>, elems: Element[] = svgCanvas.getSelectedElements().filter(Boolean)): Element[] => {
    const targets = elems.filter((el) => el.hasAttribute(BRUSH_ATTR))
    const done: Element[] = []
    if (!targets.length) return done
    svgCanvas.transact('Brush stroke', () => {
      for (const el of targets) {
        const was = parseBrushSpec(el.getAttribute(BRUSH_ATTR))
        if (was && rebrush(el, { ...was, ...changes })) done.push(el)
      }
    })
    if (done.length) svgCanvas.call('changed', done)
    return done
  }

  return {
    getBrushSpec,
    setBrushSpec,
    canWidthStroke,
    getWidthProfile,
    widthStrokeAsPath: asPath,
    redrawWidthStroke,
    reshapeWidthStroke,
    resizeWidthStroke,
    drawWidthProfile,
    applyWidthProfile,
    applyTaperStroke,
    removeTaperStroke,
    getTaperParams,
    canTaperStroke
  }
}
