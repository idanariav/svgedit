/**
 * Width profiles: the data behind variable-width strokes (the Width tool and the presets).
 *
 * A profile is a list of width points `[t, left, right]`: `t` is the fraction (0–1) of the path's length
 * and `left` / `right` are the factors of the stroke's width on each side of the path (travelling along the
 * path, y down: `left` is the side on the left of the direction of travel). The width between points is
 * linear. Two points at the same `t` make a discontinuous point: the width steps there.
 *
 * Stored as `se:width-profile="t:l:r;t:l:r;…"` on a stroke drawn as an outline (see taper-stroke.js, which
 * owns the centerline and the outline). Ported from VectorCraft
 * (https://github.com/storytold/vectorcraft), `crates/doc/src/appearance.rs` (`WidthProfile`), MIT OR Apache-2.0.
 *
 * @module width-profile
 * @license MIT
 */

export const WIDTH_PROFILE_ATTR = 'se:width-profile'

// The tapered-stroke attributes live here, with the rest of the DOM-free width-stroke code, so a module that only
// needs a name or a parser (dash-fit.js, the document model) does not import taper-stroke.js and paper.js with it.
/** `se:taper="start,end"`: the widths, in percent of the stroke width, at the two ends. */
export const TAPER_ATTR = 'se:taper'
/** `se:taper-d`: the centerline the outline was made from. */
export const TAPER_SOURCE_ATTR = 'se:taper-d'
/** `se:taper-style="width|paint"`: the stroke width and paint the outline stands for. */
export const TAPER_STYLE_ATTR = 'se:taper-style'

/** Parses an `se:taper` value; null when it is not `start,end`. */
export const parseTaper = (str: string | null): { start: number, end: number } | null => {
  const parts = String(str ?? '').split(',').map(Number)
  return parts.length === 2 && parts.every(Number.isFinite) ? { start: parts[0], end: parts[1] } : null
}

/**
 * `se:taper-dash="a,b,…|offset"`: the dashes of the stroke a width profile stands for (the element is a filled outline, so
 * its own `stroke-dasharray` is not what draws them). Lengths alternate dash and gap; an odd count repeats, as in SVG.
 */
export const TAPER_DASH_ATTR = 'se:taper-dash'

/** A dash pattern: `array` alternates dash and gap lengths (an odd count repeats, as in SVG); `offset` starts that far into it. */
export interface DashSpec {
  array: number[]
  offset: number
}

/** Parses an `se:taper-dash` value; null when it is not a dash list (at least one length above nothing) and an offset. */
export const parseTaperDash = (str: string | null | undefined): DashSpec | null => {
  const m = /^([^|]+)\|(.+)$/.exec(str ?? '')
  if (!m) return null
  const array = m[1].split(',').map((v) => (v.trim() === '' ? Number.NaN : Number(v)))
  const offset = Number(m[2])
  return array.length && array.every((v) => Number.isFinite(v) && v >= 0) && array.some((v) => v > 0) && Number.isFinite(offset) ? { array, offset } : null
}

const roundDash = (n: number): number => Math.round(n * 1e5) / 1e5

export const formatTaperDash = (spec: DashSpec): string => `${spec.array.map(roundDash).join(',')}|${roundDash(spec.offset)}`

/** Validator for `registerAttrValidator`. */
export const validateTaperDash = (value: string): true | string => (parseTaperDash(value) ? true : 'is not "a,b,…|offset" (lengths, one above nothing)')

/** Parses an `se:taper-style` value; null when it is not `width|paint`. */
export const parseTaperStyle = (str: string | null | undefined): { width: number, paint: string } | null => {
  const m = /^([\d.]+)\|(.+)$/.exec(str ?? '')
  return m && Number.isFinite(Number(m[1])) ? { width: Number(m[1]), paint: m[2] } : null
}

/**
 * The stroke a width-stage outline stands for. The width is what `se:taper-style` recorded; the paint and its opacity are
 * what the outline is filled with **now** (`fill`, `fill-opacity`), since a recolour writes those and knows nothing of the
 * style. The recorded paint is only the fallback for an outline with no fill. A stroke tapered before the opacity moved to
 * `fill-opacity` still has it on `stroke-opacity`, unless the outline was given a border of its own, which then owns it.
 * Every reader of the paint goes through here.
 */
export const taperStyleOf = (el: { getAttribute: (name: string) => string | null }): { width: number, paint: string, opacity?: string } | null => {
  const style = parseTaperStyle(el.getAttribute(TAPER_STYLE_ATTR))
  if (!style) return null
  const fill = el.getAttribute('fill')
  const bordered = (el.getAttribute('stroke') || 'none') !== 'none'
  const opacity = el.getAttribute('fill-opacity') ?? (bordered ? null : el.getAttribute('stroke-opacity'))
  return { width: style.width, paint: fill && fill !== 'none' ? fill : style.paint, ...(opacity === null ? {} : { opacity }) }
}

/** Points this close in `t` are at the same place (the two sides of a discontinuous point). */
export const SAME_T = 1e-6

/** `[t, left, right]` */
export type WidthPoint = [number, number, number]

/** The built-in profiles, in menu order. The plain stroke is "no profile". */
export const PRESETS: ReadonlyArray<{ id: string, label: string, points: ReadonlyArray<WidthPoint> }> = [
  { id: 'lens', label: 'Lens', points: [[0, 0, 0], [0.5, 1, 1], [1, 0, 0]] },
  { id: 'taperStart', label: 'Taper start', points: [[0, 0, 0], [1, 1, 1]] },
  { id: 'taperEnd', label: 'Taper end', points: [[0, 1, 1], [1, 0, 0]] },
  // Full width at both ends, pinched to a quarter in the middle.
  { id: 'pinch', label: 'Pinch', points: [[0, 1, 1], [0.5, 0.25, 0.25], [1, 1, 1]] },
  // A round head a fifth of the way along, then a long taper to the end.
  { id: 'teardrop', label: 'Teardrop', points: [[0, 0, 0], [0.2, 1, 1], [1, 0, 0]] },
  // Two swells between narrow necks.
  { id: 'wave', label: 'Wave', points: [[0, 0.3, 0.3], [0.25, 1, 1], [0.5, 0.3, 0.3], [0.75, 1, 1], [1, 0.3, 0.3]] }
]

const num = (n: number) => Math.round(n * 1e5) / 1e5

/** Whether the points form a profile: at least two, `t` in 0–1 and not going back, widths finite and not negative. */
export const isProfile = (points: WidthPoint[]): boolean => Array.isArray(points) && points.length >= 2 &&
  points.every(([t, l, r], i) => [t, l, r].every(Number.isFinite) && t >= 0 && t <= 1 && l >= 0 && r >= 0 &&
    (i === 0 || t >= points[i - 1][0]))

/** Parses an `se:width-profile` value; null when it is not a profile. */
export const parseProfile = (str: string | null | undefined): WidthPoint[] | null => {
  if (!str) return null
  const points = str.split(';').map((p) => p.split(':').map(Number))
  return points.every((p) => p.length === 3) && isProfile(points as WidthPoint[]) ? points as WidthPoint[] : null
}

export const formatProfile = (points: WidthPoint[]): string => points.map((p) => p.map(num).join(':')).join(';')

/** Validator for `registerAttrValidator`. */
export const validateProfile = (value: string): true | string => (parseProfile(value) ? true : 'is not "t:left:right;…" (t rising, 0–1)')

/**
 * A three-point taper (`se:taper`) as width points: what the stroke draws now, for an editor of width points to start from.
 * The taper is a quadratic curve through the two ends; four straight pieces stay within 4% of the width of it.
 * @returns null for no taper
 */
export const taperProfile = (taper: { start: number, end: number } | null): WidthPoint[] | null => {
  if (!taper) return null
  const s = Math.max(0, Math.min(1, taper.start / 100))
  const e = Math.max(0, Math.min(1, taper.end / 100))
  return [0, 0.25, 0.5, 0.75, 1].map((t): WidthPoint => {
    const w = num((1 - t) * (1 - t) * s + 2 * t * (1 - t) + t * t * e)
    return [t, w, w]
  })
}

/** The (left, right) factors at `t`, linear between points. */
export const profileAt = (points: ReadonlyArray<WidthPoint>, t: number): [number, number] => {
  if (!points.length) return [1, 1]
  if (t <= points[0][0]) return [points[0][1], points[0][2]]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (t <= b[0]) {
      const u = (t - a[0]) / Math.max(b[0] - a[0], 1e-9)
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]
    }
  }
  const last = points[points.length - 1]
  return [last[1], last[2]]
}

/**
 * The (left, right) factors just before and just after `t`: they differ only at a discontinuous point
 * (two points at `t`).
 */
export const profileAround = (points: ReadonlyArray<WidthPoint>, t: number): [[number, number], [number, number]] => {
  const i = points.findIndex((p) => Math.abs(p[0] - t) <= SAME_T)
  if (i >= 0) {
    let j = i
    while (j + 1 < points.length && Math.abs(points[j + 1][0] - points[i][0]) <= 1e-9) j++
    if (j > i) return [[points[i][1], points[i][2]], [points[j][1], points[j][2]]]
  }
  const v = profileAt(points, t)
  return [v, v]
}

/** The id of the preset these points are: `'uniform'` for the plain stroke (null), a preset id or `'custom'`. */
export const presetId = (points: ReadonlyArray<WidthPoint> | null): string => {
  if (!points) return 'uniform'
  const same = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]): boolean => a.length === b.length && a.every((p, i) => p.every((v, k) => Math.abs(v - b[i][k]) < 1e-6))
  return PRESETS.find((p) => same(p.points, points))?.id ?? 'custom'
}

/** A copy of the preset's points. */
export const presetPoints = (id: string): WidthPoint[] | null => PRESETS.find((p) => p.id === id)?.points.map((p): WidthPoint => [...p]) ?? null

/**
 * The profile with a width point set at `t`: an existing point there (within `SAME_T`) is changed, else one
 * is added in order.
 */
export const withPoint = (points: ReadonlyArray<WidthPoint>, t: number, left: number, right: number): WidthPoint[] => {
  const out = points.map((p): WidthPoint => [...p])
  const i = out.findIndex((p) => Math.abs(p[0] - t) <= SAME_T)
  if (i >= 0) {
    out[i] = [out[i][0], Math.max(0, left), Math.max(0, right)]
    return out
  }
  const at = out.findIndex((p) => p[0] > t)
  const point: WidthPoint = [t, Math.max(0, left), Math.max(0, right)]
  if (at < 0) out.push(point)
  else out.splice(at, 0, point)
  return out
}

/**
 * The profile without the point at `index`. A profile keeps at least two points: removing one of two
 * gives the profile back unchanged.
 */
export const withoutPoint = (points: ReadonlyArray<WidthPoint>, index: number): WidthPoint[] => {
  const out = points.map((p): WidthPoint => [...p])
  if (out.length > 2 && index >= 0 && index < out.length) out.splice(index, 1)
  return out
}

/** The profile with the point at `index` moved to `t`, kept between its neighbours. */
export const movedPoint = (points: ReadonlyArray<WidthPoint>, index: number, t: number): WidthPoint[] => {
  const out = points.map((p): WidthPoint => [...p])
  if (index < 0 || index >= out.length) return out
  const lo = index > 0 ? out[index - 1][0] + SAME_T * 10 : 0
  const hi = index < out.length - 1 ? out[index + 1][0] - SAME_T * 10 : 1
  out[index][0] = Math.min(Math.max(t, lo), Math.max(lo, hi))
  return out
}

/**
 * The "taper" a profile amounts to at each end, in percent of the full width (the mean of its two sides):
 * what `se:taper` records so that code that only asks "is this stroke tapered" keeps working.
 */
export const endPercents = (points: ReadonlyArray<WidthPoint>): [number, number] => {
  const mean = (p: number[]) => Math.round(((p[1] + p[2]) / 2) * 100)
  return [mean(points[0]), mean(points[points.length - 1])]
}

/** Scales one side width `v` as a neighbour of a point that went from `from` to `to`: in proportion, or by the same amount from nothing. */
const scaleSide = (v: number, from: number, to: number): number => Math.max(0, from > 1e-9 ? (v * to) / from : v + to - from)

/**
 * Adjust Adjoining Width Points: the nearest point before and the nearest point after point `index` (not counting the other half of a
 * discontinuous point at the same place) change in proportion to the point's change from `from` to `to`, side by side.
 * Ported from VectorCraft (`adjust_adjoining`, crates/engine/src/cmd/distortcmds.rs), MIT OR Apache-2.0.
 */
export const adjustAdjoining = (points: ReadonlyArray<WidthPoint>, index: number, from: WidthPoint, to: WidthPoint): WidthPoint[] => {
  const out = points.map((p): WidthPoint => [...p])
  const here = points[index]?.[0]
  if (here === undefined) return out
  const apart = (j: number): boolean => Math.abs(out[j][0] - here) > SAME_T
  let before = index - 1
  while (before >= 0 && !apart(before)) before--
  let after = index + 1
  while (after < out.length && !apart(after)) after++
  for (const j of [before, after]) {
    if (j < 0 || j >= out.length) continue
    out[j] = [out[j][0], scaleSide(out[j][1], from[1], to[1]), scaleSide(out[j][2], from[2], to[2])]
  }
  return out
}

/** What the numeric editor changes in a width point: its place `t` (0–1), a side or both at once (`total`: the sides scaled to a sum). */
export interface PointChange {
  t?: number
  left?: number
  right?: number
  total?: number
}

/**
 * The profile with point `index` edited: a side width replaces that side (both sides with `linked`), a total scales the two sides
 * to it (equal halves from nothing), a place moves the point between its neighbours. With `adjoining` the nearest points before and
 * after change in proportion. Widths are factors of the stroke width, as in the profile.
 */
export const editPoint = (points: ReadonlyArray<WidthPoint>, index: number, change: PointChange, options: { linked?: boolean, adjoining?: boolean } = {}): WidthPoint[] => {
  if (index < 0 || index >= points.length) return points.map((p): WidthPoint => [...p])
  const from = points[index]
  let left = from[1]
  let right = from[2]
  const ok = (v: number | undefined): v is number => v !== undefined && Number.isFinite(v)
  if (ok(change.total)) {
    const sum = left + right
    ;[left, right] = sum > 1e-9 ? [(left / sum) * change.total, (right / sum) * change.total] : [change.total / 2, change.total / 2]
  }
  if (ok(change.left)) {
    left = change.left
    if (options.linked) right = change.left
  }
  if (ok(change.right)) {
    right = change.right
    if (options.linked) left = change.right
  }
  let out = ok(change.t) ? movedPoint(points, index, change.t) : points.map((p): WidthPoint => [...p])
  out[index] = [out[index][0], Math.max(0, left), Math.max(0, right)]
  if (options.adjoining) out = adjustAdjoining(out, index, from, out[index])
  return out
}
