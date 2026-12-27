/**
 * PaintModel.ts — pure data-transformation layer for the color picker.
 * No DOM side effects; all functions are pure utilities.
 */

import Paint from '@svgedit/svgcanvas/core/paint.ts'
import { hsbToRgb, rgbToHsb, parseCss, toHex } from '@svgedit/svgcanvas/core/color.ts'
import { readStops } from '@svgedit/svgcanvas/core/gradient-edit.ts'
import { readPattern, buildPattern, clampPattern, DEFAULT_PATTERN, type PatternParams } from '@svgedit/svgcanvas/core/pattern-paint.ts'

/** `color` is hex without `#`, `position` and `alpha` 0-100 */
export type GradientStop = { color: string, position: number, alpha: number }

export interface PaintState {
  tab: 'solid' | 'linear' | 'radial' | 'pattern'
  /** pattern: the settings the tile is made from */
  pattern?: PatternParams
  /** solid: the colour, hex without `#` */
  hex?: string
  /** solid: wins over `hex` when set */
  solidColor?: string
  /** 0-100 */
  alpha?: number
  /** gradient: how the stops are edited */
  mode?: 'two' | 'multi' | 'mono'
  stops?: GradientStop[]
  /** gradient, mono mode */
  monoColor?: string | null
  /** gradient, mono mode: what the second stop is (`'white'`, `'black'`, else fade) */
  monoMode?: string
  /** `'pad'`, `'reflect'` or `'repeat'` */
  spreadMethod?: string
  /** degrees; linear: the dial, radial: the rotation */
  angle?: number
  /** radial centre, 0-1 */
  cx?: number
  cy?: number
  /** radial focal point, 0-1 */
  fx?: number
  fy?: number
  /** radial radius, percent */
  r?: number
  /** radial squash, percent (100 = circle) */
  ellip?: number
  /** radial: the focal point follows the centre */
  matchCenter?: boolean
  /** gradient: the loaded element the controls edit; what no control changed is kept as it has it */
  source?: SVGGradientElement
}
/** What the colour dialog edits: one shape for its three tabs, with the fields of the tab in use set. */

/** a tab of the colour dialog (solid / linear / radial) */
export type PaintPanel = HTMLDivElement & { getPaintState(): PaintState, setFromPaint(p: Paint): void, setFromHex(hex: string): void }

/** the gradient stop bar and its stop list */
export type StopBarElement = HTMLDivElement & { getStops(): GradientStop[], setStops(stops: GradientStop[]): void, getSelectedIndex(): number, setSelectedStop(idx: number, colorHex: string, alpha?: number): void, setMode(mode: 'two' | 'mono' | 'multi'): void }

// ─── Color math ─────────────────────────────────────────────────────────────

/**
 * @param h 0-360
 * @param s 0-100
 * @param v 0-100
 */
export function hsvToRgb (h: number, s: number, v: number) {
  const [r, g, b] = hsbToRgb(h, s / 100, v / 100)
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b) }
}

/**
 * @param r 0-255
 * @param g 0-255
 * @param b 0-255
 */
export function rgbToHsv (r: number, g: number, b: number) {
  const [h, s, v] = rgbToHsb([r, g, b])
  return { h: Math.round(h), s: Math.round(s * 100), v: Math.round(v * 100) }
}

/** Hex string (without #) → { r, g, b } */
export function hexToRgb (hex: string) {
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16)
  }
}

/** Hex string (without #) → { h, s, v } */
export function hexToHsv (hex: string) {
  const { r, g, b } = hexToRgb(hex)
  return rgbToHsv(r, g, b)
}

/** { r, g, b } → hex string (without #) */
export function rgbToHex (r: number, g: number, b: number) {
  return [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('')
}

/** { h, s, v } → hex string (without #) */
export function hsvToHex (h: number, s: number, v: number) {
  const { r, g, b } = hsvToRgb(h, s, v)
  return [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('')
}

/**
 * The stops mirrored about the middle of the bar (position → 100 − position), colours kept with their stop, in position order.
 * Stops that sit at the same position keep their visual order, so a hard edge stays a hard edge.
 */
export function reverseStops (stops: GradientStop[]): GradientStop[] {
  const sorted = [...stops].sort((a, b) => a.position - b.position)
  return sorted.reverse().map((s) => ({ ...s, position: 100 - s.position }))
}

/** The stops spaced evenly from 0 to 100, in their order along the bar (one stop sits at 0). */
export function distributeStops (stops: GradientStop[]): GradientStop[] {
  const sorted = [...stops].sort((a, b) => a.position - b.position)
  const last = sorted.length - 1
  return sorted.map((s, i) => ({ ...s, position: last > 0 ? Math.round(i * 1000 / last) / 10 : 0 }))
}

/** alpha 0-100 → 2-char hex (e.g. 100→'ff', 50→'80', 0→'00') */
export function alphaToHex (alpha: number) {
  return Math.round((alpha / 100) * 255).toString(16).padStart(2, '0')
}

/** Blend two hex colors (without #) by fraction t 0-1 (0 = a, 1 = b) */
function blendHex (a: string, b: string, t: number) {
  const ra = parseInt(a.slice(0, 2), 16)
  const ga = parseInt(a.slice(2, 4), 16)
  const ba = parseInt(a.slice(4, 6), 16)
  const rb = parseInt(b.slice(0, 2), 16)
  const gb = parseInt(b.slice(2, 4), 16)
  const bb = parseInt(b.slice(4, 6), 16)
  const r = Math.round(ra + (rb - ra) * t)
  const g = Math.round(ga + (gb - ga) * t)
  const bl = Math.round(ba + (bb - ba) * t)
  return [r, g, bl].map(x => x.toString(16).padStart(2, '0')).join('')
}

/**
 * Interpolate a new stop color at `position` (0-100) from existing sorted stops.
 * @param stops sorted by position
 * @param position 0-100
 */
export function interpolateStopColor (stops: { color: string, position: number, alpha: number }[], position: number) {
  if (!stops.length) return '808080'
  if (position <= stops[0].position) return stops[0].color
  if (position >= stops[stops.length - 1].position) return stops[stops.length - 1].color
  for (let i = 0; i < stops.length - 1; i++) {
    const s0 = stops[i]; const s1 = stops[i + 1]
    if (position >= s0.position && position <= s1.position) {
      const span = s1.position - s0.position
      const t = span === 0 ? 0 : (position - s0.position) / span
      return blendHex(s0.color, s1.color, t)
    }
  }
  return stops[stops.length - 1].color
}

// ─── Gradient geometry ───────────────────────────────────────────────────────

/**
 * Convert dial angle (0=up, clockwise) to SVG gradient x1/y1/x2/y2 (0-1 range).
 * The dial direction points to where the first stop sits, so the first stop
 * (top of the stop list) renders at the top of the shape at 0°.
 */
export function angleToCoords (angleDeg: number) {
  const a = angleDeg * (Math.PI / 180)
  return {
    x1: (0.5 + Math.sin(a) * 0.5).toFixed(4),
    y1: (0.5 - Math.cos(a) * 0.5).toFixed(4),
    x2: (0.5 - Math.sin(a) * 0.5).toFixed(4),
    y2: (0.5 + Math.cos(a) * 0.5).toFixed(4)
  }
}

/**
 * Convert SVG x1/y1/x2/y2 back to dial angle in degrees.
 * Inverse of {@link angleToCoords}.
 */
export function coordsToAngle ({ x1, y1, x2, y2 }: { x1: string | number, y1: string | number, x2: string | number, y2: string | number }) {
  const dx = parseFloat(String(x1)) - parseFloat(String(x2))
  const dy = parseFloat(String(y2)) - parseFloat(String(y1))
  let angle = Math.atan2(dx, dy) * (180 / Math.PI)
  if (angle < 0) angle += 360
  return Math.round(angle)
}

// ─── Stop extraction from SVG gradient element ───────────────────────────────

/** A bounding-box gradient coordinate, spelled as a number or a percentage */
function fraction (value: string | null, fallback: number) {
  const n = parseFloat(value ?? '')
  if (!Number.isFinite(n)) return fallback
  return value?.trim().endsWith('%') ? n / 100 : n
}

/** Whether the stops are still the pair mono mode makes of the first one (the Gradient tool may have edited them since) */
function isMono (stops: GradientStop[], monoMode: string) {
  const [first, second] = stops
  if (stops.length !== 2 || first.position !== 0 || second.position !== 100) return false
  if (monoMode === 'white') return second.color === 'ffffff' && second.alpha === 100
  if (monoMode === 'black') return second.color === '000000' && second.alpha === 100
  return second.color === first.color && second.alpha === 0
}

/**
 * The gradient's stops as the dialog edits them. A loaded drawing spells them in any way SVG allows (percent offsets, named,
 * short or `rgb()` colours), so they are read by the gradient tool's reader and the CSS colour parser, not by pattern.
 */
function extractStops (el: SVGGradientElement): GradientStop[] {
  return readStops(el, el).map(({ offset, color, opacity }) => {
    // a value that names no colour paints black
    const c = parseCss(color) ?? { r: 0, g: 0, b: 0, a: 1 }
    return { color: toHex([c.r, c.g, c.b]).slice(1), position: Math.round(offset * 10000) / 100, alpha: Math.round(opacity * c.a * 100) }
  })
}

// ─── Paint → dialog state ────────────────────────────────────────────────────

/**
 * Convert a Paint object to internal dialog state.
 * @param paint nothing reads as the default solid colour
 */
export function paintToState (paint: Paint | null | undefined): PaintState {
  if (!paint || paint.type === 'none' || paint.type === 'solidColor') {
    const hex = (paint?.solidColor && paint.solidColor !== 'none')
      ? paint.solidColor
      : '2962ff'
    return {
      tab: 'solid',
      hex,
      alpha: paint?.alpha ?? 100
    }
  }

  if (paint.type === 'pattern') {
    return { tab: 'pattern', pattern: clampPattern(readPattern(paint.pattern) ?? DEFAULT_PATTERN), alpha: paint.alpha ?? 100 }
  }

  const isLinear = paint.type === 'linearGradient'
  const el = isLinear ? paint.linearGradient : paint.radialGradient
  if (!el) {
    return { tab: 'solid', hex: '2962ff', alpha: 100 }
  }

  const stops = extractStops(el)
  // one stop paints flat in its colour; none paints nothing, so there is no colour to keep
  const safeStops = stops.length >= 2
    ? stops
    : [
        { color: stops[0]?.color ?? '000000', position: 0, alpha: stops[0]?.alpha ?? 100 },
        { color: stops[0]?.color ?? 'ffffff', position: 100, alpha: stops[0]?.alpha ?? 100 }
      ]

  const monoColor = el.getAttribute('data-monocolor')
  const monoMode = el.getAttribute('data-monomode') || 'white'
  const hasMonoData = !!monoColor && isMono(safeStops, monoMode)
  const mode = hasMonoData ? 'mono' : (safeStops.length > 2 ? 'multi' : 'two')

  const spreadMethod = el.getAttribute('spreadMethod') || 'pad'
  const alpha = paint.alpha ?? 100

  if (isLinear) {
    const x1 = fraction(el.getAttribute('x1'), 0)
    const y1 = fraction(el.getAttribute('y1'), 0)
    const x2 = fraction(el.getAttribute('x2'), 1)
    const y2 = fraction(el.getAttribute('y2'), 0)
    const angle = coordsToAngle({ x1, y1, x2, y2 })
    return {
      tab: 'linear',
      mode,
      stops: safeStops,
      angle,
      spreadMethod,
      alpha,
      source: el,
      ...(hasMonoData ? { monoColor, monoMode } : {})
    }
  } else {
    // radial
    // user-space lengths are not fractions of the box: the controls start centred, and only replace them when moved
    const read = (name: string, fallback: number) =>
      el.getAttribute('gradientUnits') === 'userSpaceOnUse' ? fallback : fraction(el.getAttribute(name), fallback)
    const cx = read('cx', 0.5)
    const cy = read('cy', 0.5)
    const fx = read('fx', cx)
    const fy = read('fy', cy)
    const r = read('r', 0.5)
    const ellip = parseFloat(el.getAttribute('data-ellip') ?? '1')
    const angle = parseFloat(el.getAttribute('data-angle') ?? '0')
    const matchCenter = fx === cx && fy === cy
    return {
      tab: 'radial',
      mode,
      stops: safeStops,
      cx,
      cy,
      fx,
      fy,
      r: Math.round(r * 100),
      ellip: Math.round(ellip * 100),
      angle: Math.round(angle),
      spreadMethod,
      alpha,
      matchCenter,
      source: el,
      ...(hasMonoData ? { monoColor, monoMode } : {})
    }
  }
}

// ─── Dialog state → Paint ────────────────────────────────────────────────────

const SVG_NS = 'http://www.w3.org/2000/svg'

/**
 * Build a `<stop>` SVG element
 * @param color hex without `#`
 * @param position 0-100
 * @param alpha 0-100
 */
function makeStop (doc: Document, color: string, position: number, alpha: number) {
  const stop = doc.createElementNS(SVG_NS, 'stop')
  stop.setAttribute('offset', (position / 100).toFixed(4))
  stop.setAttribute('style', `stop-color:#${color};stop-opacity:${(alpha / 100).toFixed(4)}`)
  return stop
}

/** Convert dialog state to a Paint object. */
export function stateToPaint (state: PaintState) {
  if (state.tab === 'solid') {
    return new Paint({ solidColor: state.solidColor || state.hex, alpha: state.alpha })
  }

  if (state.tab === 'pattern') {
    return new Paint({ pattern: buildPattern(document, state.pattern ?? DEFAULT_PATTERN), alpha: state.alpha ?? 100 })
  }

  const isLinear = state.tab === 'linear'
  const el = state.source?.localName === `${state.tab}Gradient`
    ? editGradient(state.source, state)
    : buildGradient(state)

  if (isLinear) {
    return new Paint({ linearGradient: (el as SVGLinearGradientElement), alpha: state.alpha ?? 100 })
  } else {
    return new Paint({ radialGradient: (el as SVGRadialGradientElement), alpha: state.alpha ?? 100 })
  }
}

/** The gradient element the controls alone describe */
function buildGradient (state: PaintState) {
  const doc = document
  const isLinear = state.tab === 'linear'
  const tag = isLinear ? 'linearGradient' : 'radialGradient'
  const el = doc.createElementNS(SVG_NS, tag) as SVGGradientElement

  // Geometry
  if (isLinear) {
    const coords = angleToCoords(state.angle ?? 0)
    el.setAttribute('x1', coords.x1)
    el.setAttribute('y1', coords.y1)
    el.setAttribute('x2', coords.x2)
    el.setAttribute('y2', coords.y2)
    el.setAttribute('gradientUnits', 'objectBoundingBox')
  } else {
    const cx = (state.cx ?? 0.5).toFixed(4)
    const cy = (state.cy ?? 0.5).toFixed(4)
    const fx = state.matchCenter ? cx : (state.fx ?? state.cx ?? 0.5).toFixed(4)
    const fy = state.matchCenter ? cy : (state.fy ?? state.cy ?? 0.5).toFixed(4)
    const r = ((state.r ?? 50) / 100).toFixed(4)
    el.setAttribute('cx', cx)
    el.setAttribute('cy', cy)
    el.setAttribute('fx', fx)
    el.setAttribute('fy', fy)
    el.setAttribute('r', r)
    el.setAttribute('gradientUnits', 'objectBoundingBox')
    if (state.ellip !== undefined && state.ellip !== 100) {
      el.setAttribute('data-ellip', (state.ellip / 100).toFixed(4))
    }
    if (state.angle) {
      el.setAttribute('data-angle', String(state.angle))
    }
  }

  el.setAttribute('spreadMethod', state.spreadMethod || 'pad')

  // Stops
  let stops = state.stops || [
    { color: '000000', position: 0, alpha: 100 },
    { color: 'ffffff', position: 100, alpha: 100 }
  ]

  // In mono mode, auto-generate the second stop
  if (state.mode === 'mono') {
    const firstStop = stops[0] || { color: '000000', position: 0, alpha: 100 }
    const monoMode = state.monoMode || 'white'
    let secondColor; let secondAlpha = 100
    if (monoMode === 'white') { secondColor = 'ffffff' } else if (monoMode === 'black') { secondColor = '000000' } else { secondColor = firstStop.color; secondAlpha = 0 }
    stops = [
      { color: firstStop.color, position: 0, alpha: firstStop.alpha },
      { color: secondColor, position: 100, alpha: secondAlpha }
    ]
    el.setAttribute('data-monocolor', firstStop.color)
    el.setAttribute('data-monomode', monoMode)
  }

  for (const stop of stops) {
    el.appendChild(makeStop(doc, stop.color, stop.position, stop.alpha))
  }
  return el
}

/**
 * The loaded gradient with only what a control changed: what the controls describe now is compared with what they described
 * when it was opened, so placement, transforms, colour interpolation and stop spellings the dialog has no control for stay.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/gradient.rs` and
 * `crates/tools/src/params.rs` (a gradient's stops and its placement are separate, and an edit changes one of them),
 * MIT OR Apache-2.0.
 */
function editGradient (source: SVGGradientElement, state: PaintState) {
  const type = `${state.tab}Gradient` as 'linearGradient' | 'radialGradient'
  const opened = buildGradient(paintToState({ type, [type]: source, alpha: 100 } as unknown as Paint))
  const now = buildGradient(state)
  const el = source.cloneNode(true) as SVGGradientElement

  const changed = (name: string) => opened.getAttribute(name) !== now.getAttribute(name)
  const take = (name: string) => {
    const value = now.getAttribute(name)
    if (value === null) el.removeAttribute(name)
    else el.setAttribute(name, value)
  }

  // the geometry: a linear vector is one thing; a radial's points and its radius are two, unless its units have to change
  const groups = state.tab === 'linear' ? [['x1', 'y1', 'x2', 'y2']] : [['cx', 'cy', 'fx', 'fy'], ['r']]
  const moved = groups.filter((names) => names.some(changed))
  if (moved.length) {
    const userSpace = source.getAttribute('gradientUnits') === 'userSpaceOnUse'
    ;(userSpace ? groups : moved).flat().forEach(take)
    take('gradientUnits')
    // a new direction is stated on the box, so a transform of the old vector no longer applies
    if (userSpace || state.tab === 'linear') el.removeAttribute('gradientTransform')
  }

  for (const name of ['spreadMethod', 'data-ellip', 'data-angle', 'data-monocolor', 'data-monomode']) {
    if (changed(name)) take(name)
  }

  const stopsOf = (grad: Element) => [...grad.querySelectorAll('stop')]
  const spelled = (grad: Element) => stopsOf(grad).map((s) => `${s.getAttribute('offset')} ${s.getAttribute('style')}`).join()
  if (spelled(opened) !== spelled(now)) {
    stopsOf(el).forEach((s) => s.remove())
    el.append(...stopsOf(now))
  }
  return el
}
