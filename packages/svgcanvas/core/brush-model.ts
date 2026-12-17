/**
 * Live brush strokes: the data and the geometry behind a stroke drawn with the Brush tool.
 *
 * A brush stroke is a width-stage element of the live stack (`taper-stroke.ts`): its **centerline** is `se:taper-d`, the
 * stroke's width and paint are `se:taper-style`, and its outline (`d`, a filled path) is regenerated from them. What makes it a
 * brush stroke is `se:nib`, the brush's spec (`BrushSpec`: kind, size, nib, tapers, variations), and `se:nib-c`, what the
 * pen did along the stroke (pressure, tilt, bearing by fraction of its length). Because both are kept, the stroke can be
 * re-nibbed, resized or released into a plain stroke after it was drawn: it is never baked.
 *
 * Three kinds, one outline each (a single `<path>` any viewer renders): **calligraphic** (an elliptical nib swept along the
 * centerline, `brush-stroke.ts`), **scatter** (dots spread along it) and **bristle** (many thin strands with ragged ends).
 * Angle, roundness and size may each vary with the pen's pressure, tilt or bearing, or randomly (smooth noise from the
 * spec's `seed`, so a regenerated stroke is the same stroke).
 *
 * Ported in part from VectorCraft (https://github.com/storytold/vectorcraft), `crates/brush/src/lib.rs`
 * (`Calligraphic`, `Scatter`, `Bristle`, `Variation`), MIT OR Apache-2.0.
 *
 * @module brush-model
 * @license MIT
 */

import type { Pt } from './anchor-path.ts'
import { centerline, pointAt } from './width-outline.ts'
import type { Centerline } from './width-outline.ts'

export const BRUSH_ATTR = 'se:nib'
export const BRUSH_CONTROLS_ATTR = 'se:nib-c'

export type BrushKind = 'calligraphic' | 'scatter' | 'bristle'
export const BRUSH_KINDS: readonly BrushKind[] = ['calligraphic', 'scatter', 'bristle']

/** What a value follows along the stroke. `pressure` / `tilt` / `bearing` read the pen; a mouse gives none of them. */
export type VariationMode = 'fixed' | 'random' | 'pressure' | 'tilt' | 'bearing'
export const VARIATION_MODES: readonly VariationMode[] = ['fixed', 'pressure', 'tilt', 'bearing', 'random']

export interface Variation {
  mode: VariationMode
  /** how far the value moves: percent of the size taken off at the lightest touch (size), degrees (angle), percent points (roundness) */
  amount: number
}

export interface BrushSpec {
  kind: BrushKind
  /** the full width of the stroke */
  size: number
  /** nib angle, degrees counter-clockwise from horizontal */
  angle: number
  /** nib minor / major axis, percent (100 = round) */
  roundness: number
  /** tip widths as percent of full (0-100) */
  taperStart: number
  taperEnd: number
  sizeVar: Variation
  angleVar: Variation
  roundVar: Variation
  /** scatter: gap between dots, percent of the size */
  spacing: number
  /** scatter: how far dots stray sideways, percent of the size */
  scatter: number
  /** bristle: how many strands, percent (1-100) */
  density: number
  /** bristle: strand length, percent (25-300): shorter leaves ragged ends everywhere, longer lets them start and stop unevenly */
  length: number
  /** randomness; the same seed gives the same stroke */
  seed: number
}

export const DEFAULT_BRUSH: BrushSpec = {
  kind: 'calligraphic',
  size: 6,
  angle: 45,
  roundness: 100,
  taperStart: 100,
  taperEnd: 100,
  // a pen pressed lightly draws 35% as wide as one pressed fully: how the brush has always followed pressure
  sizeVar: { mode: 'pressure', amount: 65 },
  angleVar: { mode: 'fixed', amount: 0 },
  roundVar: { mode: 'fixed', amount: 0 },
  spacing: 60,
  scatter: 40,
  density: 60,
  length: 100,
  seed: 1
}

/** What the pen did at one point of the stroke; absent for what the device does not sense. */
export interface BrushControl {
  /** 0-1 */
  pressure?: number
  /** 0 lying flat, 1 upright */
  tilt?: number
  /** degrees, the direction the pen leans */
  bearing?: number
}

/** A centerline sample with what the pen did there. */
export interface BrushPoint extends Pt, BrushControl {}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Width along a stroke at fraction `t`, 0-1: a quadratic through (0, s), (0.5, 1), (1, e), so 1,1 is a plain stroke, 1,0 a
 * classic brush taper and 0,0 a spindle. The same curve as `taper-stroke.ts`, here so a pure module can use it.
 */
export const taperProfile = (t: number, s: number, e: number): number => (1 - t) * (1 - t) * s + 2 * t * (1 - t) + t * t * e
const round = (n: number, places = 3): number => Math.round(n * 10 ** places) / 10 ** places

// ---- the tool's flat parameters <-> the spec -----------------------------------------------------------------------------------------

/**
 * The brush tool's settings as the options bar and the saved slots hold them (flat, `thickness` for the size, percent for
 * opacity-free numbers), in the spec's terms. Missing or unusable fields take the defaults, so a slot saved before a field
 * existed still loads.
 */
export const toSpec = (params: Record<string, unknown>): BrushSpec => {
  const num = (k: string, fallback: number): number => (Number.isFinite(Number(params[k])) && params[k] !== null && params[k] !== '' ? Number(params[k]) : fallback)
  const mode = (k: string, fallback: VariationMode): VariationMode => ((VARIATION_MODES as readonly string[]).includes(String(params[k])) ? params[k] as VariationMode : fallback)
  const kind = (BRUSH_KINDS as readonly string[]).includes(String(params.kind)) ? params.kind as BrushKind : DEFAULT_BRUSH.kind
  const d = DEFAULT_BRUSH
  return {
    kind,
    size: Math.max(0.1, num('thickness', d.size)),
    angle: num('angle', d.angle),
    roundness: clamp(num('roundness', d.roundness), 0, 100),
    taperStart: clamp(num('taperStart', d.taperStart), 0, 100),
    taperEnd: clamp(num('taperEnd', d.taperEnd), 0, 100),
    sizeVar: { mode: mode('sizeMode', d.sizeVar.mode), amount: clamp(num('sizeAmount', d.sizeVar.amount), 0, 100) },
    angleVar: { mode: mode('angleMode', d.angleVar.mode), amount: clamp(num('angleAmount', d.angleVar.amount), 0, 180) },
    roundVar: { mode: mode('roundMode', d.roundVar.mode), amount: clamp(num('roundAmount', d.roundVar.amount), 0, 100) },
    spacing: clamp(num('spacing', d.spacing), 5, 400),
    scatter: clamp(num('scatter', d.scatter), 0, 300),
    density: clamp(num('density', d.density), 1, 100),
    length: clamp(num('length', d.length), 25, 300),
    seed: Math.floor(num('seed', d.seed))
  }
}

/** The spec as the tool's flat parameters (the reverse of `toSpec`). */
export const paramsOf = (spec: BrushSpec): Record<string, number | string> => ({
  kind: spec.kind,
  thickness: spec.size,
  angle: spec.angle,
  roundness: spec.roundness,
  taperStart: spec.taperStart,
  taperEnd: spec.taperEnd,
  sizeMode: spec.sizeVar.mode,
  sizeAmount: spec.sizeVar.amount,
  angleMode: spec.angleVar.mode,
  angleAmount: spec.angleVar.amount,
  roundMode: spec.roundVar.mode,
  roundAmount: spec.roundVar.amount,
  spacing: spec.spacing,
  scatter: spec.scatter,
  density: spec.density,
  length: spec.length
})

// ---- the spec as an attribute --------------------------------------------------------------------------------------------------

const NUM_KEYS = ['size', 'angle', 'roundness', 'taperStart', 'taperEnd', 'spacing', 'scatter', 'density', 'length', 'seed'] as const

const formatVar = (v: Variation): string => `${v.mode}:${round(v.amount)}`
const parseVar = (s: string | undefined, fallback: Variation): Variation | null => {
  if (s === undefined) return fallback
  const [mode, amount] = s.split(':')
  const n = Number(amount)
  return (VARIATION_MODES as readonly string[]).includes(mode) && Number.isFinite(n) ? { mode: mode as VariationMode, amount: n } : null
}

/** `se:nib` value: `kind=calligraphic;size=6;angle=45;…;sizeVar=pressure:65`. */
export const formatBrushSpec = (spec: BrushSpec): string =>
  [`kind=${spec.kind}`, ...NUM_KEYS.map((k) => `${k}=${round(spec[k])}`),
    `sizeVar=${formatVar(spec.sizeVar)}`, `angleVar=${formatVar(spec.angleVar)}`, `roundVar=${formatVar(spec.roundVar)}`].join(';')

/** The spec of an `se:nib` value (missing fields take the defaults); null when it is not one. */
export const parseBrushSpec = (str: string | null | undefined): BrushSpec | null => {
  if (!str) return null
  const fields = new Map(str.split(';').map((p) => { const i = p.indexOf('='); return [p.slice(0, i), p.slice(i + 1)] as const }))
  const kind = fields.get('kind') ?? ''
  if (!(BRUSH_KINDS as readonly string[]).includes(kind)) return null
  const spec: BrushSpec = { ...DEFAULT_BRUSH, kind: kind as BrushKind }
  for (const k of NUM_KEYS) {
    const raw = fields.get(k)
    if (raw === undefined) continue
    const n = Number(raw)
    if (!Number.isFinite(n)) return null
    spec[k] = n
  }
  const sizeVar = parseVar(fields.get('sizeVar'), DEFAULT_BRUSH.sizeVar)
  const angleVar = parseVar(fields.get('angleVar'), DEFAULT_BRUSH.angleVar)
  const roundVar = parseVar(fields.get('roundVar'), DEFAULT_BRUSH.roundVar)
  if (!sizeVar || !angleVar || !roundVar || !(spec.size > 0)) return null
  return { ...spec, sizeVar, angleVar, roundVar }
}

/** `se:nib-c` value: `t:pressure:tilt:bearing;…` (t = fraction of the stroke's length, `-` for what is missing). */
export const formatControls = (controls: Array<{ t: number } & BrushControl>): string =>
  controls.map((c) => [round(c.t, 4), ...[c.pressure, c.tilt, c.bearing].map((v) => (v === undefined ? '-' : String(round(v))))].join(':')).join(';')

export const parseControls = (str: string | null | undefined): Array<{ t: number } & BrushControl> | null => {
  if (!str) return null
  const out: Array<{ t: number } & BrushControl> = []
  for (const part of str.split(';')) {
    const f = part.split(':')
    if (f.length !== 4) return null
    const [t, p, tilt, b] = f.map((x) => (x === '-' ? undefined : Number(x)))
    if (t === undefined || !Number.isFinite(t) || [p, tilt, b].some((v) => v !== undefined && !Number.isFinite(v))) return null
    out.push({ t, pressure: p, tilt, bearing: b })
  }
  return out.length ? out : null
}

/** Validator for `registerAttrValidator`. */
export const validateBrushSpec = (value: string): true | string => (parseBrushSpec(value) ? true : 'is not a brush spec (kind=…;size=…)')
export const validateControls = (value: string): true | string => (parseControls(value) ? true : 'is not "t:pressure:tilt:bearing;…"')

// ---- variations -----------------------------------------------------------------------------------------------------------------

const hash = (seed: number, i: number): number => {
  let h = (Math.imul(Math.floor(seed) | 0, 374761393) + Math.imul(i | 0, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
/** Smooth value noise in 0-1: the same `seed` and `x` always give the same number. */
export const noise01 = (seed: number, x: number): number => {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return hash(seed, i) * (1 - u) + hash(seed, i + 1) * u
}

/**
 * What a variation reads at a point: 0-1, or undefined when the pen gave nothing (the value then stays as it is).
 * @param along distance along the stroke, in units of the brush size, for the random mode's noise
 */
export const controlValue = (mode: VariationMode, pt: BrushControl, seed: number, along: number): number | undefined => {
  switch (mode) {
    case 'pressure': return pt.pressure
    case 'tilt': return pt.tilt
    case 'bearing': return pt.bearing === undefined ? undefined : 0.5 + pt.bearing / 360
    case 'random': return noise01(seed, along)
    default: return undefined
  }
}

/** The nib's size factor (0-1) at a point: 1 at full pressure (and for a device that senses none). */
export const sizeFactor = (spec: BrushSpec, pt: BrushControl, along: number): number => {
  const c = controlValue(spec.sizeVar.mode, pt, spec.seed, along)
  return c === undefined ? 1 : 1 - clamp(spec.sizeVar.amount, 0, 100) / 100 * (1 - clamp(c, 0, 1))
}
/** The nib angle (degrees) at a point. */
export const angleAt = (spec: BrushSpec, pt: BrushControl, along: number): number => {
  const c = controlValue(spec.angleVar.mode, pt, spec.seed + 101, along)
  return spec.angle + (c === undefined ? 0 : spec.angleVar.amount * (2 * clamp(c, 0, 1) - 1))
}
/** The nib roundness (0-100) at a point. */
export const roundnessAt = (spec: BrushSpec, pt: BrushControl, along: number): number => {
  const c = controlValue(spec.roundVar.mode, pt, spec.seed + 202, along)
  return clamp(spec.roundness + (c === undefined ? 0 : spec.roundVar.amount * (2 * clamp(c, 0, 1) - 1)), 0, 100)
}

// ---- sampling the centerline ------------------------------------------------------------------------------------------------------

/** A control at `t`, interpolated between the stored ones. */
const controlAt = (controls: Array<{ t: number } & BrushControl> | null, t: number): BrushControl => {
  if (!controls?.length) return {}
  if (t <= controls[0].t) return controls[0]
  for (let i = 1; i < controls.length; i++) {
    const a = controls[i - 1]
    const b = controls[i]
    if (t <= b.t) {
      const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0
      const mix = (x?: number, y?: number): number | undefined => (x === undefined || y === undefined ? x ?? y : x + (y - x) * u)
      return { pressure: mix(a.pressure, b.pressure), tilt: mix(a.tilt, b.tilt), bearing: mix(a.bearing, b.bearing) }
    }
  }
  return controls[controls.length - 1]
}

/** Points of the centerline about `step` apart (at least `min`, at most `max` of them), each with the pen's controls there. */
export const samplePoints = (c: Centerline, controls: Array<{ t: number } & BrushControl> | null, step: number, min = 12, max = 700): BrushPoint[] => {
  const n = clamp(Math.ceil(c.total / Math.max(step, 0.05)), min, max)
  const out: BrushPoint[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    out.push({ ...pointAt(c, t).p, ...controlAt(controls, t) })
  }
  return out
}

/** The pen's controls along a stroke's points, as the `t` profile `se:nib-c` stores (thinned to at most `max` entries); null when the pen gave none. */
export const controlsOf = (points: Array<Pt & BrushControl>, max = 32): Array<{ t: number } & BrushControl> | null => {
  if (!points.some((p) => p.pressure !== undefined || p.tilt !== undefined || p.bearing !== undefined)) return null
  const cum = [0]
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  const total = cum[cum.length - 1]
  if (!(total > 0)) return null
  const n = Math.min(max, points.length)
  const out: Array<{ t: number } & BrushControl> = []
  let j = 0
  for (let k = 0; k < n; k++) {
    const target = (k / (n - 1)) * total
    while (j < cum.length - 2 && cum[j + 1] < target) j++
    const span = cum[j + 1] - cum[j]
    const u = span > 0 ? clamp((target - cum[j]) / span, 0, 1) : 0
    const a = points[j]
    const b = points[j + 1]
    const mix = (x?: number, y?: number): number | undefined => (x === undefined || y === undefined ? x ?? y : x + (y - x) * u)
    out.push({ t: round(target / total, 4), pressure: mix(a.pressure, b.pressure), tilt: mix(a.tilt, b.tilt), bearing: mix(a.bearing, b.bearing) })
  }
  return out
}

// ---- the other two kinds ---------------------------------------------------------------------------------------------------------------

const f = (n: number): string => String(round(n, 2))
const ring = (pts: Pt[]): string => `M${pts.map((p) => `${f(p.x)},${f(p.y)}`).join(' L')} Z`
const unit = (a: Pt): Pt => {
  const l = Math.hypot(a.x, a.y)
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 1, y: 0 }
}
const tangentAt = (pts: Pt[], i: number): Pt => unit({ x: pts[Math.min(pts.length - 1, i + 1)].x - pts[Math.max(0, i - 1)].x, y: pts[Math.min(pts.length - 1, i + 1)].y - pts[Math.max(0, i - 1)].y })

/** The cumulative arc length of `pts`. */
const cumulative = (pts: Pt[]): number[] => {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  return cum
}

/** The sample at distance `s` along `pts` (their cumulative lengths `cum`), with its controls and tangent. */
const alongAt = (pts: BrushPoint[], cum: number[], s: number): { p: BrushPoint, tan: Pt, index: number } => {
  let i = 0
  while (i < cum.length - 2 && cum[i + 1] < s) i++
  const span = cum[i + 1] - cum[i]
  const u = span > 0 ? clamp((s - cum[i]) / span, 0, 1) : 0
  const a = pts[i]
  const b = pts[i + 1]
  const mix = (x?: number, y?: number): number | undefined => (x === undefined || y === undefined ? x ?? y : x + (y - x) * u)
  return {
    p: { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, pressure: mix(a.pressure, b.pressure), tilt: mix(a.tilt, b.tilt), bearing: mix(a.bearing, b.bearing) },
    tan: tangentAt(pts, i),
    index: i
  }
}

/** Most dots or strands a stroke makes: a very long stroke on a tiny brush stays a drawing, not a hang. */
const MAX_DOTS = 5000

/** Scatter: dots (the nib's ellipse) spread along the stroke, sized by the variations and the tapers. */
export const buildScatter = (pts: BrushPoint[], spec: BrushSpec): string => {
  const cum = cumulative(pts)
  const total = cum[cum.length - 1]
  if (!(total > 0)) return ''
  const sFrac = clamp(spec.taperStart, 0, 100) / 100
  const eFrac = clamp(spec.taperEnd, 0, 100) / 100
  const step = Math.max(spec.size * clamp(spec.spacing, 5, 400) / 100, total / MAX_DOTS, 0.3)
  const rings: string[] = []
  let k = 0
  for (let s = 0; s <= total + 1e-9; s += step, k++) {
    const { p, tan } = alongAt(pts, cum, Math.min(s, total))
    const t = s / total
    const hw = Math.max(0.05, (spec.size / 2) * sizeFactor(spec, p, s / (spec.size * 2)) * taperProfile(t, sFrac, eFrac) * (0.7 + 0.3 * hash(spec.seed + 7, k)))
    const normal = { x: -tan.y, y: tan.x }
    const spread = (hash(spec.seed + 13, k) * 2 - 1) * (clamp(spec.scatter, 0, 300) / 100) * spec.size / 2
    const cx = p.x + normal.x * spread
    const cy = p.y + normal.y * spread
    const a = (angleAt(spec, p, s / (spec.size * 2)) * Math.PI) / 180
    const r = clamp(roundnessAt(spec, p, s / (spec.size * 2)), 4, 100) / 100
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const dot: Pt[] = []
    for (let j = 0; j < 12; j++) {
      const th = (j / 12) * Math.PI * 2
      const ex = Math.cos(th) * hw
      const ey = Math.sin(th) * hw * r
      dot.push({ x: cx + ex * ca - ey * sa, y: cy + ex * sa + ey * ca })
    }
    rings.push(ring(dot))
  }
  return rings.join(' ')
}

/** Bristle: many thin strands across the stroke's width, each starting and stopping a little differently. */
export const buildBristles = (pts: BrushPoint[], spec: BrushSpec): string => {
  const cum = cumulative(pts)
  const total = cum[cum.length - 1]
  if (!(total > 0)) return ''
  const count = Math.max(2, Math.round(2 + clamp(spec.density, 1, 100) * 0.22))
  const sFrac = clamp(spec.taperStart, 0, 100) / 100
  const eFrac = clamp(spec.taperEnd, 0, 100) / 100
  const strandW = Math.max(0.15, (spec.size / count) * 1.5)
  const lengthPct = clamp(spec.length, 25, 300)
  const shrink = lengthPct < 100 ? (100 - lengthPct) / 100 * 0.35 : 0
  const ragged = lengthPct > 100 ? Math.min(0.3, (lengthPct - 100) / 200 * 0.3) : 0.04
  const steps = clamp(Math.ceil(total / Math.max(1, strandW * 2)), 8, 220)
  const rings: string[] = []
  for (let i = 0; i < count; i++) {
    const lane = -1 + (2 * (i + 0.5)) / count + (hash(spec.seed + 31, i) - 0.5) * (1 / count)
    const from = shrink + hash(spec.seed + 47, i) * ragged
    const to = 1 - shrink - hash(spec.seed + 59, i) * ragged
    if (to - from < 0.02) continue
    const left: Pt[] = []
    const right: Pt[] = []
    for (let k = 0; k <= steps; k++) {
      const t = from + ((to - from) * k) / steps
      const { p, tan } = alongAt(pts, cum, t * total)
      const half = (spec.size / 2) * sizeFactor(spec, p, (t * total) / (spec.size * 2)) * taperProfile(t, sFrac, eFrac)
      const normal = { x: -tan.y, y: tan.x }
      const cx = p.x + normal.x * lane * half
      const cy = p.y + normal.y * lane * half
      const w = Math.max(0.05, strandW * (0.6 + 0.4 * hash(spec.seed + 71, i))) / 2
      left.push({ x: cx + normal.x * w, y: cy + normal.y * w })
      right.push({ x: cx - normal.x * w, y: cy - normal.y * w })
    }
    rings.push(ring([...left, ...right.reverse()]))
  }
  return rings.join(' ')
}

/** The outline of one kind of brush for already-sampled points; the calligraphic one lives in `brush-stroke.ts`. */
export const outlineKinds = { scatter: buildScatter, bristle: buildBristles }

/**
 * The centerline `d` (one open subpath) as the outline of a stroke of this brush, for the calligraphic kind through `nib`.
 * @param nib `brush-stroke.ts` `buildBrushOutline`, passed in so this module needs no paper.js
 * @returns the outline path data, or null when there is no line to follow
 */
export const brushOutline = (
  d: string, spec: BrushSpec, controls: Array<{ t: number } & BrushControl> | null,
  nib: (pts: BrushPoint[], spec: BrushSpec) => string
): string | null => {
  const c = centerline(d, 0.15)
  if (!c) return null
  const step = Math.max(spec.size * 0.25, 0.5)
  const pts = samplePoints(c, controls, step)
  const out = spec.kind === 'calligraphic' ? nib(pts, spec) : outlineKinds[spec.kind](pts, spec)
  return out || null
}
