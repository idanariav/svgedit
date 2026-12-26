/**
 * Colour: the one place the editor parses a CSS colour, converts between colour spaces, measures the difference between two colours and
 * checks contrast. Recolor, palette links, the picker, Color Shift, the eyedropper and the palette generator all read colour through
 * here, so a value that one of them accepts is a value all of them accept.
 *
 * The spaces and the parser are culori's (a drawing only ever holds sRGB, as SVG has no other model). What is ours is the policy on top:
 * - a parsed colour is `{ r, g, b, a }` with r, g, b in 0–255 and a in 0..1 (the shape Color Shift always used);
 * - a colour outside sRGB (`oklch(0.9 0.4 150)`) is mapped into it by reducing chroma at fixed lightness and hue, never by clipping channels;
 * - `parseOpaque` is the "is this a plain colour" test used to decide whether Recolor or a palette link owns a paint.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/{css,oklab,wcag}.rs`, MIT OR Apache-2.0.
 * @module color
 * @license MIT
 */

import {
  useMode, parse, converter, clampChroma, differenceCiede2000, formatHex,
  modeRgb, modeHsl, modeHwb, modeOklab, modeOklch, modeLab, modeLch, modeLab65,
  modeLrgb, modeP3, modeA98, modeProphoto, modeRec2020, modeXyz50, modeXyz65, useParser,
  parseHex, parseNamed, parseRgb, parseHsl, parseHwb, parseTransparent, parseOklab, parseOklch, parseLab, parseLch
} from 'culori/fn'

// culori's tree-shakeable entry: only the spaces and syntaxes the editor reads are registered (it ships no types, see legacy-jsdoc-types.d.ts)
// the second line of modes is what `color()` names: srgb-linear, display-p3, a98-rgb, prophoto-rgb, rec2020, xyz-d50 and xyz
for (const m of [modeRgb, modeHsl, modeHwb, modeOklab, modeOklch, modeLab, modeLch, modeLab65,
  modeLrgb, modeP3, modeA98, modeProphoto, modeRec2020, modeXyz50, modeXyz65]) useMode(m)
for (const p of [parseHex, parseNamed, parseRgb, parseHsl, parseHwb, parseTransparent, parseOklab, parseOklch, parseLab, parseLch]) useParser(p)

/** A culori colour: `mode` names the space, the rest are its channels */
interface Color { mode: string, alpha?: number }

/** r, g, b in 0–255 */
export type Rgb = [number, number, number]
/** r, g, b in 0–255, a in 0..1 */
export interface Rgba { r: number, g: number, b: number, a: number }
/** OKLCH: l 0..1, c about 0..0.4, h degrees */
export interface Oklch { l: number, c: number, h: number }

const toRgbMode = converter('rgb')
const toOklchMode = converter('oklch')
const toLab65 = converter('lab65')
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
const byte = (v: number): number => clamp(Math.round(v), 0, 255)

const EPS = 0.0005
/** Whether an sRGB colour (channels 0..1) is inside the gamut, give or take the rounding of a round trip */
const inGamut = (c: { r: number, g: number, b: number }): boolean => [c.r, c.g, c.b].every((x) => x >= -EPS && x <= 1 + EPS)

/** A culori colour in sRGB: out-of-gamut colours lose chroma at their own lightness and hue. */
const intoSrgb = (c: Color): { r: number, g: number, b: number, alpha?: number } => {
  // CSS clamps an rgb() channel outside 0..255 and reads a `none` one as 0; only the wider spaces need gamut mapping
  if (c.mode === 'rgb') {
    const { r, g, b } = c as unknown as { r: number, g: number, b: number }
    return { r: clamp(r ?? 0, 0, 1), g: clamp(g ?? 0, 0, 1), b: clamp(b ?? 0, 0, 1), alpha: c.alpha }
  }
  // CSS clamps hsl's saturation and lightness to 0..100% too
  if (c.mode === 'hsl') {
    const { s, l } = c as unknown as { s?: number, l?: number }
    c = { ...c, s: clamp(s ?? 0, 0, 1), l: clamp(l ?? 0, 0, 1) } as Color
  }
  const rgb = toRgbMode(c)
  if (inGamut(rgb)) return rgb
  const mapped = clampChroma(toOklchMode(c), 'oklch')
  return toRgbMode(mapped)
}

// ---- parsing ----------------------------------------------------------------------------------

/**
 * A CSS colour (hex of 3, 4, 6 or 8 digits, `rgb()`, `hsl()`, `hwb()`, `oklch()`, `lab()`, `color()`, the named colours and
 * `transparent`, names in any case), or null for anything that is not a colour (`none`, `url(#g)`, `currentColor`, words that name
 * nothing).
 */
export const parseCss = (value: string | null | undefined): Rgba | null => {
  // CSS names and units are ASCII case-insensitive; culori's are not
  const s = (value ?? '').trim().toLowerCase()
  if (!s) return null
  const parsed = parse(s)
  if (!parsed) return null
  const rgb = intoSrgb(parsed)
  return { r: byte(rgb.r * 255), g: byte(rgb.g * 255), b: byte(rgb.b * 255), a: clamp(rgb.alpha ?? 1, 0, 1) }
}

/** A plain opaque colour as RGB, or null for anything else (none, url(), currentColor, a colour with alpha below 1, …). */
export const parseOpaque = (value: string | null | undefined): Rgb | null => {
  const c = parseCss(value)
  return c && c.a >= 1 ? [c.r, c.g, c.b] : null
}

/** `#rrggbb` from channels in 0–255 (rounded and clamped) */
export const toHex = (c: readonly number[]): string => '#' + [c[0], c[1], c[2]].map((x) => byte(x).toString(16).padStart(2, '0')).join('')

/** `#rrggbb` of a plain opaque colour in any CSS syntax, else null */
export const normalizeOpaque = (value: string | null | undefined): string | null => {
  const c = parseOpaque(value)
  return c ? toHex(c) : null
}

/** `#rrggbb`, or `#rrggbbaa` when `a` is below 1 */
export const toHexAlpha = ({ r, g, b, a }: Rgba): string => toHex([r, g, b]) + (a < 1 ? byte(a * 255).toString(16).padStart(2, '0') : '')

// ---- conversions ------------------------------------------------------------------------------

/** @returns hue in degrees, saturation and brightness 0..1 */
export const rgbToHsb = ([r, g, b]: readonly number[]): [number, number, number] => {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
  }
  return [h * 60, max === 0 ? 0 : d / max, max / 255]
}

/** @param h degrees @param s 0..1 @param v 0..1 */
export const hsbToRgb = (h: number, s: number, v: number): Rgb => {
  const hh = (((h % 360) + 360) % 360) / 60
  const c = v * s
  const x = c * (1 - Math.abs((hh % 2) - 1))
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.min(5, Math.floor(hh))]
  const m = v - c
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255]
}

/** @returns hue in degrees, saturation and lightness 0..1 */
export const rgbToHsl = ([r, g, b]: readonly number[]): [number, number, number] => {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255]
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === rr ? (gg - bb) / d + (gg < bb ? 6 : 0) : max === gg ? (bb - rr) / d + 2 : (rr - gg) / d + 4
  return [h * 60, s, l]
}

/** @param h degrees @param s 0..1 @param l 0..1 */
export const hslToRgb = (h: number, s: number, l: number): Rgb => {
  const ss = clamp(s, 0, 1)
  const ll = clamp(l, 0, 1)
  const a = ss * Math.min(ll, 1 - ll)
  const f = (n: number): number => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12
    return (ll - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255
  }
  return [f(0), f(8), f(4)]
}

/** @returns CIE L*a*b* (D65) */
export const rgbToLab = (c: readonly number[]): [number, number, number] => {
  const lab = toLab65({ mode: 'rgb', r: c[0] / 255, g: c[1] / 255, b: c[2] / 255 })
  return [lab.l, lab.a, lab.b]
}

/** @returns OKLCH of an sRGB colour (an achromatic colour has hue 0) */
export const rgbToOklch = (c: readonly number[]): Oklch => {
  const o = toOklchMode({ mode: 'rgb', r: c[0] / 255, g: c[1] / 255, b: c[2] / 255 })
  return { l: o.l, c: o.c, h: o.h ?? 0 }
}

/** The sRGB colour of an OKLCH one, and whether chroma had to be reduced to fit (lightness and hue are kept). */
export const oklchToRgb = ({ l, c, h }: Oklch): { rgb: Rgb, clamped: boolean } => {
  const target = { mode: 'oklch' as const, l: clamp(l, 0, 1), c: Math.max(0, c), h }
  const direct = toRgbMode(target)
  const clamped = !inGamut(direct)
  const rgb = clamped ? toRgbMode(clampChroma(target, 'oklch')) : direct
  return { rgb: [byte(rgb.r * 255), byte(rgb.g * 255), byte(rgb.b * 255)], clamped }
}

/** The largest chroma that is still sRGB at lightness `l` and hue `h` */
export const maxChroma = (l: number, h: number): number => clampChroma({ mode: 'oklch', l, c: 0.4, h }, 'oklch').c

/** `oklch(L C H)` */
export const oklchString = ({ l, c, h }: Oklch): string => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${Number.isFinite(h) ? h.toFixed(1) : '0'})`

/** `#rrggbb` of any culori colour (a gamut-mapped one when it is outside sRGB) */
export const culoriToHex = (c: Color): string => formatHex(intoSrgb(c))

// ---- difference and contrast -------------------------------------------------------------------

const deltaE = differenceCiede2000()

/** CIEDE2000 distance between two sRGB colours: about 1 is just noticeable, above 10 is plainly different. */
export const deltaE2000 = (a: readonly number[], b: readonly number[]): number =>
  deltaE({ mode: 'rgb', r: a[0] / 255, g: a[1] / 255, b: a[2] / 255 }, { mode: 'rgb', r: b[0] / 255, g: b[1] / 255, b: b[2] / 255 })

/** The colour of `colors` nearest to `c` by CIEDE2000, or null for an empty list. */
export const nearestColor = <T extends readonly number[]>(c: readonly number[], colors: readonly T[]): T | null => {
  let best: T | null = null
  let bestD = Infinity
  for (const x of colors) {
    const d = deltaE2000(c, x)
    if (d < bestD) { best = x; bestD = d }
  }
  return best
}

/** WCAG 2 relative luminance of an sRGB colour, 0..1 */
export const luminance = (c: readonly number[]): number => {
  const [r, g, b] = [c[0], c[1], c[2]].map((x) => {
    const v = x / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2 contrast ratio between two opaque colours, 1..21 */
export const contrastRatio = (a: readonly number[], b: readonly number[]): number => {
  const [la, lb] = [luminance(a), luminance(b)]
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** `fg` at `alpha` (0..1) over an opaque `bg` */
export const over = (fg: readonly number[], alpha: number, bg: readonly number[]): Rgb =>
  [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha)) as Rgb

/** What the colour is for, which sets the ratio it needs (WCAG 2.2: 1.4.3, 1.4.6, 1.4.11). */
export type ContrastCategory = 'normalText' | 'largeText' | 'graphics'

export const CONTRAST_CATEGORIES: readonly { id: ContrastCategory, label: string, aa: number, aaa: number | null }[] = Object.freeze([
  { id: 'normalText', label: 'Normal text', aa: 4.5, aaa: 7 },
  { id: 'largeText', label: 'Large text', aa: 3, aaa: 4.5 },
  { id: 'graphics', label: 'Graphics', aa: 3, aaa: null }
])

/** Whether `ratio` meets AA, and AAA where the category has that level (`null` otherwise). */
export const contrastLevels = (ratio: number, category: ContrastCategory): { aa: boolean, aaa: boolean | null } => {
  const cat = CONTRAST_CATEGORIES.find((c) => c.id === category) ?? CONTRAST_CATEGORIES[0]
  return { aa: ratio >= cat.aa, aaa: cat.aaa === null ? null : ratio >= cat.aaa }
}

/** `4.5` → "4.5:1" (rounded down, so "4.49" never reads as a pass) */
export const ratioText = (ratio: number): string => `${(Math.floor(ratio * 100 + 1e-9) / 100).toFixed(2).replace(/\.?0+$/, '')}:1`

/**
 * The colour of the same hue and chroma, nearest in lightness to `c`, whose contrast with `bg` is at least `minimum`; `c` itself when it
 * already passes, null when no lightness does (a mid-gray background asking for 7:1, say).
 */
export const closestPassing = (c: readonly number[], bg: readonly number[], minimum: number): Rgb | null => {
  if (contrastRatio(c, bg) >= minimum) return [c[0], c[1], c[2]]
  const o = rgbToOklch(c)
  const STEP = 0.002
  for (let d = STEP; d <= 1; d += STEP) {
    for (const l of [o.l - d, o.l + d]) {
      if (l < 0 || l > 1) continue
      const { rgb } = oklchToRgb({ l, c: o.c, h: o.h })
      if (contrastRatio(rgb, bg) >= minimum) return rgb
    }
  }
  return null
}

// ---- shades and tints -------------------------------------------------------------------------

/**
 * `count` colours of the same hue and chroma as `c` from dark to light (OKLCH lightness 0.25 to 0.95, so the steps look even), with `c`
 * itself standing in for the step nearest its own lightness. Chroma that does not fit at a lightness is reduced there.
 */
export const shadesAndTints = (c: readonly number[], count = 7): Rgb[] => {
  const o = rgbToOklch(c)
  const steps = Array.from({ length: count }, (_, i) => 0.25 + (0.7 * i) / Math.max(1, count - 1))
  const nearest = steps.reduce((best, l, i) => (Math.abs(l - o.l) < Math.abs(steps[best] - o.l) ? i : best), 0)
  return steps.map((l, i) => (i === nearest ? [c[0], c[1], c[2]] as Rgb : oklchToRgb({ l, c: o.c, h: o.h }).rgb))
}

// ---- colour-vision simulation ---------------------------------------------------------------------

export type VisionMode = 'protanopia' | 'deuteranopia' | 'tritanopia' | 'achromatopsia'

export const VISION_MODES: readonly { id: VisionMode, label: string }[] = Object.freeze([
  { id: 'protanopia', label: 'Protanopia (no red cones)' },
  { id: 'deuteranopia', label: 'Deuteranopia (no green cones)' },
  { id: 'tritanopia', label: 'Tritanopia (no blue cones)' },
  { id: 'achromatopsia', label: 'Achromatopsia (no color)' }
])

/**
 * What a person with each kind of colour blindness sees: a 3×3 matrix (row-major) on linear RGB. The three dichromacies are
 * Machado, Oliveira & Fernandes (2009) at full severity; achromatopsia is the luminance of each pixel.
 */
export const VISION_MATRICES: Readonly<Record<VisionMode, readonly number[]>> = Object.freeze({
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  achromatopsia: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722]
})

const toLinear = (x: number): number => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const fromLinear = (x: number): number => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)

/** An sRGB colour as `mode` shows it */
export const simulateVision = (c: readonly number[], mode: VisionMode): Rgb => {
  const lin = [c[0], c[1], c[2]].map((x) => toLinear(clamp(x, 0, 255) / 255))
  const m = VISION_MATRICES[mode]
  return [0, 1, 2].map((row) => byte(fromLinear(clamp(m[row * 3] * lin[0] + m[row * 3 + 1] * lin[1] + m[row * 3 + 2] * lin[2], 0, 1)) * 255)) as Rgb
}
