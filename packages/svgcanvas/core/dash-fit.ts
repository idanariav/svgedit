/**
 * Fitted dashes: stretch or squeeze a dash pattern so a whole number of periods fits the
 * stroke's length, with a dash centred on both ends of an open path.
 *
 * A run without corners (an open path or line, a circle, an ellipse, a smooth closed path) is
 * fitted as one: a periodic `stroke-dasharray` plus a `stroke-dashoffset`. A shape with corners
 * (a rectangle, a polygon, a polyline, a path with sharp turns) is fitted side by side: every
 * run between two corners gets its own whole number of periods, with a dash centred on each
 * corner (one dash bent round it, so the join is drawn) and on the ends of an open stroke. One
 * `stroke-dasharray` still serves the element: it lists the dashes of the whole outline, one
 * after another, which adds up to the length of the stroke (so it is not periodic, and can be
 * long for a long outline; `MAX_DASH_ENTRIES` caps it).
 *
 * The user's pattern is kept in `se:dash-fit` (comma-separated, as typed), so fitting again, or
 * turning the fit off, starts from it and fits never compound. `stroke-dasharray` and
 * `stroke-dashoffset` hold the fitted result. A `stroke-dashoffset` the element had before it was
 * fitted is kept in `se:dash-fit-offset` and comes back when the fit is turned off.
 *
 * A stroke with a width profile (`se:width-profile`) is a filled outline whose dashes are `se:taper-dash` (`width-profile.ts`), so
 * that is where its fit is written and read, from its centerline (`se:taper-d`), and the outline is drawn again from it.
 *
 * The fit follows the shape: when an edit changes the element's geometry, the next `documentChanged` refits it as part of that
 * same change (`snapshotHistory.derive`, no step of its own), so an undo brings the old shape and the old fit back together.
 *
 * Dash fitting after VectorCraft (https://github.com/storytold/vectorcraft),
 * `crates/effects/src/stroke/dash.rs`, MIT OR Apache-2.0 (its `align_corners`, for one run).
 *
 * @module dash-fit
 * @license MIT
 */

import { scanNumbers } from './model/matrix.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { registerAttrValidator } from './drawing-invariants.ts'
import { setAttrsById } from './model/edit.ts'
import type { DocumentChangedDetail } from './document-changes.ts'
import { parseAnchors, segCubic, segmentCount, cubicLength, polyline, CLOSE_TOL } from './anchor-path.ts'
import type { Pt, SubPath } from './anchor-path.ts'
import { startTangent, endTangent } from './bezier-fit.ts'
import { TAPER_ATTR, TAPER_SOURCE_ATTR, TAPER_STYLE_ATTR, TAPER_DASH_ATTR, WIDTH_PROFILE_ATTR, parseProfile, parseTaperStyle, parseTaperDash, formatTaperDash } from './width-profile.ts'
import type { DashSpec } from './width-profile.ts'
import { centerline, widthOutline, outlineOptionsOf } from './width-outline.ts'

export const DASH_FIT_ATTR = 'se:dash-fit'
/** `se:dash-fit-offset`: the `stroke-dashoffset` the element had before its dashes were fitted. */
export const DASH_FIT_OFFSET_ATTR = 'se:dash-fit-offset'

/** A fitted entry that differs from a fresh fit by less than this (units) is left alone. */
const DRIFT = 0.01

/** A turn of more than this many degrees where two segments meet is a corner. */
const CORNER_DEG = 3

/** The most entries a fitted `stroke-dasharray` may have (every dash and every gap is one). */
export const MAX_DASH_ENTRIES = 4000

const round5 = (n: number): number => Math.round(n * 100000) / 100000

/**
 * @param text a `stroke-dasharray` or `se:dash-fit` value
 * @returns the lengths, at least one, none negative; null for `none` or anything unreadable
 */
export const parseDashes = (text: string | null | undefined): number[] | null => {
  if (!text || /^\s*none\s*$/i.test(text)) return null
  const nums = text.trim().split(/[\s,]+/).map(Number)
  if (!nums.length || nums.some((n) => !Number.isFinite(n) || n < 0)) return null
  return nums
}

/**
 * Validator for `se:dash-fit` (see `drawing-invariants.ts`).
 */
export const validateDashFit = (value: string): true | string => {
  const nums = parseDashes(value)
  if (!nums) return 'is not a list of dash lengths'
  return nums.some((n) => n > 0) ? true : 'has no dash length'
}

/** Validator for `se:dash-fit-offset`. */
export const validateDashFitOffset = (value: string): true | string => (Number.isFinite(Number(value)) && value.trim() !== '' ? true : 'is not a number')

/**
 * Fit a dash pattern to a stroke.
 * @param pattern the pattern as the user wrote it (an odd count repeats, as in SVG)
 * @param length the stroke's length
 * @param closed a closed curve has no ends to centre a dash on
 * @returns `array` is a whole number of periods long in total; null when the pattern or the length is empty
 */
export const fitDashes = (pattern: number[], length: number, closed: boolean): { array: number[], offset: number } | null => {
  const base = pattern.length % 2 ? [...pattern, ...pattern] : pattern
  const period = base.reduce((a, b) => a + b, 0)
  if (!(period > 0) || !(length > 0)) return null
  const periods = Math.max(1, Math.round(length / period))
  const scale = length / (periods * period)
  const array = base.map((v) => round5(v * scale))
  // Start the stroke halfway through the first dash, so it is centred there and, a whole number of
  // periods later, on the last end too.
  return { array, offset: closed ? 0 : round5(array[0] / 2) }
}

/** A stroke drawn as a width-profiled outline: its dashes are `se:taper-dash`, and its centerline `se:taper-d`. */
const isProfiled = (elem: Element): boolean => elem.hasAttribute(WIDTH_PROFILE_ATTR) && elem.hasAttribute(TAPER_SOURCE_ATTR)

/** The dashes an element draws now: its `stroke-dasharray` and `stroke-dashoffset`, or for a width-profiled stroke its `se:taper-dash`. */
const dashesOf = (elem: Element): { array: number[] | null, offset: number } => {
  if (isProfiled(elem)) {
    const d = parseTaperDash(elem.getAttribute(TAPER_DASH_ATTR))
    return { array: d?.array ?? null, offset: d?.offset ?? 0 }
  }
  return { array: parseDashes(elem.getAttribute('stroke-dasharray')), offset: parseFloat(elem.getAttribute('stroke-dashoffset') ?? '') || 0 }
}

/** The pattern a fit starts from: the one the user chose (`se:dash-fit`), else the dashes the element has. */
const nominalOf = (elem: Element): number[] | null => parseDashes(elem.getAttribute(DASH_FIT_ATTR)) ?? dashesOf(elem).array

/**
 * The first subpath of a shape as anchors, for the shapes whose corners can be fitted; null for the others.
 * @returns null: not one of them, more than one piece, or a rounded rect
 */
const outlineOf = (elem: Element): SubPath | null => {
  if (isProfiled(elem)) {
    const centre = parseAnchors(elem.getAttribute(TAPER_SOURCE_ATTR) || '', CLOSE_TOL)
    return centre.length === 1 ? centre[0] : null
  }
  const num = (name: string): number => parseFloat(elem.getAttribute(name) ?? '') || 0
  switch (elem.tagName.toLowerCase()) {
    case 'path': {
      const subpaths = parseAnchors(elem.getAttribute('d') || '', CLOSE_TOL)
      return subpaths.length === 1 ? subpaths[0] : null
    }
    case 'line':
      return polyline([{ x: num('x1'), y: num('y1') }, { x: num('x2'), y: num('y2') }], false)
    case 'polyline':
    case 'polygon': {
      const nums = scanNumbers(elem.getAttribute('points') ?? '').values
      if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null
      const pts: Pt[] = []
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push({ x: nums[i], y: nums[i + 1] })
      return polyline(pts, elem.tagName.toLowerCase() === 'polygon')
    }
    case 'rect': {
      if (num('rx') || num('ry')) return null // rounded: smooth, fitted as one run
      const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')]
      // The way a browser strokes a rect: clockwise from the top left corner.
      return polyline([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], true)
    }
    default:
      return null
  }
}

/**
 * Where a subpath has corners, and how long it is.
 * @returns `cuts`: the arc length of each corner from the start of the
 *   path (a closed path's start counts, at 0, when it is a corner; an open path's ends never do)
 */
export const outlineCorners = (sp: SubPath): { total: number, closed: boolean, cuts: number[] } => {
  const n = segmentCount(sp)
  const cum = [0]
  for (let i = 0; i < n; i++) cum.push(cum[i] + cubicLength(segCubic(sp, i)))
  const cuts: number[] = []
  for (let i = sp.closed ? 0 : 1; i < n; i++) {
    const before = endTangent(segCubic(sp, (i + n - 1) % n))
    const after = startTangent(segCubic(sp, i % n))
    const turn = Math.acos(Math.max(-1, Math.min(1, before.x * after.x + before.y * after.y))) * 180 / Math.PI
    if (turn > CORNER_DEG) cuts.push(cum[i])
  }
  return { total: cum[n], closed: sp.closed, cuts }
}

/**
 * The stretches (as arc lengths from `s`) that a pattern paints along one run `s`..`e`: a whole number of periods, the
 * run starting and ending half way through the first dash.
 * @param base the pattern, an even count
 */
const runDashes = (base: number[], s: number, e: number): Array<[number, number]> => {
  const length = e - s
  const period = base.reduce((a, b) => a + b, 0)
  const periods = Math.max(1, Math.round(length / period))
  const scale = length / (periods * period)
  const arr = base.map((v) => v * scale)
  const from = arr[0] / 2
  const out: Array<[number, number]> = []
  let pos = 0
  for (let k = 0; k <= periods && pos < from + length; k++) {
    for (let j = 0; j < arr.length; j++) {
      const a = Math.max(pos, from)
      const b = Math.min(pos + arr[j], from + length)
      if (j % 2 === 0 && b > a + 1e-9) out.push([a - from + s, b - from + s])
      pos += arr[j]
    }
  }
  return out
}

/**
 * Fit a dash pattern to an outline with corners, run by run (see the module comment).
 * @param pattern the pattern as the user wrote it (an odd count repeats, as in SVG)
 * @param total the stroke's length
 * @param cuts the arc length of each corner (`outlineCorners`), at least one
 * @returns an even number of entries that add up to `total`; null when the pattern or the length is empty
 */
export const fitDashesCornered = (
  pattern: number[], total: number, closed: boolean, cuts: number[]
): { array: number[], offset: number } | null => {
  const base = pattern.length % 2 ? [...pattern, ...pattern] : pattern
  if (!(base.reduce((a, b) => a + b, 0) > 0) || !(total > 0) || !cuts.length) return null
  // A closed outline is walked from its first corner, so the dash round that corner is one piece (below).
  const origin = closed ? cuts[0] : 0
  const bounds = closed ? [0, ...cuts.slice(1).map((c) => c - origin), total] : [0, ...cuts, total]
  let on: Array<[number, number]> = []
  for (let i = 0; i + 1 < bounds.length; i++) {
    for (const [a, b] of runDashes(base, bounds[i], bounds[i + 1])) {
      const last = on[on.length - 1]
      // The end of one run and the start of the next meet at their corner: one dash.
      if (last && a - last[1] < 1e-6) last[1] = b
      else on.push([a, b])
    }
  }
  let offset = 0
  if (closed) {
    const head = on[0]
    const tail = on[on.length - 1]
    // The dash round the first corner is split by the start of the frame: join its two parts at the front.
    if (on.length > 1 && head[0] < 1e-6 && tail[1] > total - 1e-6) {
      const lead = tail[1] - tail[0]
      on = [[0, head[1] + lead], ...on.slice(1, -1).map(([a, b]): [number, number] => [a + lead, b + lead])]
      offset = lead
    }
    // Where the path's own start lies in that frame.
    offset = (offset + (total - origin)) % total
  }
  const array: number[] = []
  let pos = 0
  for (const [a, b] of on) {
    const gap = a - pos
    if (array.length) array.push(round5(gap))
    else if (gap > 1e-9) array.push(0, round5(gap)) // starts with a gap: an empty dash first
    array.push(round5(b - a))
    pos = b
  }
  array.push(round5(Math.max(0, total - pos))) // a gap (maybe empty) last: an odd count would repeat the other way round
  if (array.length % 2) array.unshift(0)
  return { array, offset: round5(offset) }
}

/**
 * Why the element cannot have its dashes fitted.
 * @returns null when it can
 */
export const dashFitIssue = (elem: Element): string | null => {
  const tag = elem?.tagName?.toLowerCase()
  if (!['path', 'line', 'polyline', 'polygon', 'rect', 'circle', 'ellipse'].includes(tag)) {
    return 'Fitting dashes works on a line, a path, a polyline, a polygon, a rectangle, a circle or an ellipse'
  }
  if (elem.hasAttribute(TAPER_ATTR) && !isProfiled(elem)) return 'A three-point taper has no dashes: give it a width profile instead'
  const outline = outlineOf(elem)
  if (tag === 'path' && !outline) return 'Fitting dashes needs a path of one piece'
  if ((tag === 'polyline' || tag === 'polygon') && !outline) return 'Fitting dashes needs a polyline or polygon with at least two points'
  const pattern = nominalOf(elem)
  if (!pattern) return 'Pick a dash pattern first'
  if (outline) {
    const { total, closed, cuts } = outlineCorners(outline)
    const fit = cuts.length ? fitDashesCornered(pattern, total, closed, cuts) : null
    if (fit && fit.array.length > MAX_DASH_ENTRIES) return 'Too many dashes to fit round the corners: use a longer pattern'
  }
  return null
}

/** What fitting `pattern` to `elem` as it is now gives: the dashes and the offset. Null when it cannot be fitted (an empty pattern or length). */
const fitOf = (elem: Element, pattern: number[]): { array: number[], offset: number } | null => {
  // Corners: one fit per run, as an explicit list of the outline's dashes.
  const outline = outlineOf(elem)
  const corners = outline ? outlineCorners(outline) : null
  if (corners?.cuts.length) return fitDashesCornered(pattern, corners.total, corners.closed, corners.cuts)
  // A width-profiled stroke is measured on its centerline: its own path is the outline.
  // (the way the outline walks it: flattened as finely as the outline is, so the dashes end where the fit says)
  if (corners && isProfiled(elem)) return fitDashes(pattern, centerline(elem.getAttribute(TAPER_SOURCE_ATTR) ?? '', 0.1)?.total ?? corners.total, corners.closed)
  const measure = (elem as Partial<SVGGeometryElement>).getTotalLength
  if (typeof measure !== 'function') return null
  const length = measure.call(elem)
  const closed = ['circle', 'ellipse', 'rect', 'polygon'].includes(elem.tagName) ||
    (elem.tagName === 'path' && Boolean(parseAnchors(elem.getAttribute('d') || '', CLOSE_TOL)[0]?.closed))
  return fitDashes(pattern, length, closed)
}

/** Whether the dashes written on `elem` differ from a fresh fit of its pattern by more than a rounding error. */
const isStale = (elem: Element, fit: { array: number[], offset: number }): boolean => {
  const { array: have, offset } = dashesOf(elem)
  if (!have || have.length !== fit.array.length) return true
  if (have.some((v, i) => Math.abs(v - fit.array[i]) > DRIFT)) return true
  return Math.abs(offset - fit.offset) > DRIFT
}

/** The members `dash-fit.ts` gives its canvas. */
export interface DashFitApi {
  /** Whether dashes are fitted on every one of the elements (default: the selection). */
  isDashFitted(elems?: Element[]): boolean
  /** Why the element cannot have its dashes fitted, or null. */
  dashFitIssue(elem: Element): string | null
  /** Fit the dashes of the elements (or turn the fit off) as one undo step; returns how many changed. */
  setDashFit(on: boolean, elems?: Element[]): number
  /** Choose a dash pattern for the selection (fitted elements are fitted again); false when nothing is fitted. */
  setDashPattern(value: string): boolean
}

export const createDashFit = (canvas: SvgCanvas): DashFitApi => {
  const svgCanvas = canvas
  registerAttrValidator(DASH_FIT_ATTR, validateDashFit)
  registerAttrValidator(DASH_FIT_OFFSET_ATTR, validateDashFitOffset)

  /**
   * Put dashes on an element: its own attributes, or for a width-profiled stroke its `se:taper-dash`, with the outline drawn
   * again from it. Null is solid.
   */
  const setDashes = (elem: Element, dashes: DashSpec | null): void => {
    if (isProfiled(elem)) {
      if (dashes) elem.setAttribute(TAPER_DASH_ATTR, formatTaperDash(dashes))
      else elem.removeAttribute(TAPER_DASH_ATTR)
      const profile = parseProfile(elem.getAttribute(WIDTH_PROFILE_ATTR))
      if (profile) svgCanvas.drawWidthProfile(elem, profile)
      return
    }
    if (dashes) elem.setAttribute('stroke-dasharray', dashes.array.join(','))
    else elem.removeAttribute('stroke-dasharray')
    if (dashes?.offset) elem.setAttribute('stroke-dashoffset', String(dashes.offset))
    else elem.removeAttribute('stroke-dashoffset')
  }

  /**
   * Write the fit of `pattern` onto `elem`.
   * @returns false (nothing written) when the pattern or the length is empty
   */
  const applyFit = (elem: Element, pattern: number[]): boolean => {
    const fit = fitOf(elem, pattern)
    if (!fit) return false
    // The offset the element had before it was fitted comes back when the fit goes.
    const before = dashesOf(elem).offset
    if (!elem.hasAttribute(DASH_FIT_ATTR) && before) elem.setAttribute(DASH_FIT_OFFSET_ATTR, String(before))
    elem.setAttribute(DASH_FIT_ATTR, pattern.join(','))
    setDashes(elem, fit)
    return true
  }

  /** Put the user's own pattern back (`pattern`: a dash list as typed, or null for solid). */
  const clearFit = (elem: Element, pattern: string | null): void => {
    const offset = parseFloat(elem.getAttribute(DASH_FIT_OFFSET_ATTR) ?? '') || 0
    elem.removeAttribute(DASH_FIT_OFFSET_ATTR)
    elem.removeAttribute(DASH_FIT_ATTR)
    const array = parseDashes(pattern)
    if (isProfiled(elem)) {
      setDashes(elem, array?.some((v) => v > 0) ? { array, offset } : null)
      return
    }
    if (pattern) elem.setAttribute('stroke-dasharray', pattern)
    else elem.removeAttribute('stroke-dasharray')
    if (offset) elem.setAttribute('stroke-dashoffset', String(offset))
    else elem.removeAttribute('stroke-dashoffset')
  }

  /** The attributes a fresh fit changes on a fitted element, as the model writes them. */
  const refitSet = (el: Element, fit: DashSpec): Record<string, string | null> => {
    if (!isProfiled(el)) return { 'stroke-dasharray': fit.array.join(','), 'stroke-dashoffset': fit.offset ? String(fit.offset) : null }
    const profile = parseProfile(el.getAttribute(WIDTH_PROFILE_ATTR))
    const style = parseTaperStyle(el.getAttribute(TAPER_STYLE_ATTR))
    const outline = profile && style
      ? widthOutline(el.getAttribute(TAPER_SOURCE_ATTR) ?? '', style.width, profile, outlineOptionsOf((n) => el.getAttribute(n), fit))
      : null
    return outline ? { [TAPER_DASH_ATTR]: formatTaperDash(fit), d: outline } : {}
  }

  /**
   * Refit the elements whose geometry an edit changed, as part of that edit. An element that cannot be fitted any more
   * (a path that became several pieces) keeps what it has.
   */
  const follow = (elems: Element[]): void => {
    const todo: Array<{ id: string, set: Record<string, string | null> }> = []
    for (const el of elems) {
      if (!el.isConnected || !el.id || !el.hasAttribute(DASH_FIT_ATTR)) continue
      const pattern = parseDashes(el.getAttribute(DASH_FIT_ATTR))
      const fit = pattern && dashFitIssue(el) === null ? fitOf(el, pattern) : null
      if (!fit || !isStale(el, fit)) continue
      const set = refitSet(el, fit)
      if (Object.keys(set).length) todo.push({ id: el.id, set })
    }
    if (!todo.length) return
    svgCanvas.snapshotHistory.derive((root) => todo.reduce((r, t) => setAttrsById(r, t.id, t.set), root))
  }
  svgCanvas.bind('documentChanged', (_win: Window, detail: DocumentChangedDetail) => {
    if (detail?.cause !== 'history') follow(detail?.elems ?? [])
  })

  /**
   * Whether dashes are fitted on every one of the elements (default: the selection).
   */

  /**
   * Fit the dashes of the elements (or turn the fit off), as one undo step. Elements that cannot be
   * fitted are left alone. Elements default to the selection.
   * @returns how many elements changed
   */

  /**
   * Choose a dash pattern for the selection. Fitted elements take it as their new pattern and are
   * fitted again; the rest get it as a plain `stroke-dasharray`. One undo step.
   * @param value a `stroke-dasharray` value, `none` for solid
   * @returns false when nothing is fitted (the caller sets the attribute as usual)
   */

  return {
    isDashFitted: (elems = svgCanvas.getSelectedElements()) => {
      const list = elems.filter(Boolean)
      return list.length > 0 && list.every((el) => el.hasAttribute(DASH_FIT_ATTR))
    },
    dashFitIssue,
    setDashFit: (on, elems = svgCanvas.getSelectedElements()) => {
      const list = elems.filter(Boolean).filter((el) => (on ? dashFitIssue(el) === null : el.hasAttribute(DASH_FIT_ATTR)))
      if (!list.length) return 0
      let changed = 0
      svgCanvas.transact(on ? 'Fit dashes' : 'Unfit dashes', () => {
        for (const el of list) {
          const nominal = nominalOf(el)
          if (on) {
            if (nominal && applyFit(el, nominal)) changed++
          } else {
            clearFit(el, el.getAttribute(DASH_FIT_ATTR))
            changed++
          }
        }
      })
      return changed
    },
    setDashPattern: (value) => {
      const list = svgCanvas.getSelectedElements().filter(Boolean)
      if (!list.some((el: Element) => el.hasAttribute(DASH_FIT_ATTR) || isProfiled(el))) return false
      const pattern = parseDashes(value)
      svgCanvas.transact('Change dash', () => {
        for (const el of list) {
          if (!el.hasAttribute(DASH_FIT_ATTR)) {
            // a width-profiled stroke's dashes are in its outline's source, not on a stroke it does not have
            if (isProfiled(el)) setDashes(el, pattern?.some((v) => v > 0) ? { array: pattern, offset: 0 } : null)
            else el.setAttribute('stroke-dasharray', value)
          } else if (!pattern || !applyFit(el, pattern)) {
            clearFit(el, pattern ? value : null)
            if (!pattern && !isProfiled(el)) el.setAttribute('stroke-dasharray', value)
          }
        }
      })
      return true
    }
  }
}
