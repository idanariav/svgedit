/**
 * Path simplification / smoothing, on the corner-keeping Bézier fit in
 * `path-fit.js` (sharp turns stay corners; tolerances are distances in user
 * units), and on the Curvature rule (`curvature-spline.ts`) for the mode that keeps every anchor.
 *
 *  - `previewSmoothPath(strength, mode)` / `commitSmoothPath()` / `cancelSmoothPath()`
 *    — non-destructive smoothing of the selected paths for the
 *    `se-smooth-path-settings` popover: refits each run of a path between
 *    its corners with as few cubics as fit within the tolerance. The targets
 *    are every selected path and every path inside a selected plain group
 *    (`smoothTargets`); a path with live geometry (corners, effects, width) is
 *    smoothed at its root source and its stack rebuilt (`planStack`), so the
 *    live stage stays. `mode` `'refit'` (the default) drops spare anchors; `'round'` keeps every anchor in place and only
 *    curves the path through them (`smoothThroughAnchors`; the strength is how sharp a turn still gets rounded). A
 *    preview is never written to the drawing (the paths are hidden and throwaway clones show the result), so
 *    repeated adjustments cannot compound and the commit works from the paths as they are then.
 *
 * @module path-simplify
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { warn } from '../common/logger.ts'
import { parseAnchors, anchorsToD } from './anchor-path.ts'
import { activeStages, planStack } from './live-stack.ts'
import { isExpandableGroup, isPanelObject, hasLockMark, isObjectHidden } from './object-state.ts'
import { simplifyWith } from './path-fit.ts'
import { smoothThroughAnchors } from './curvature-spline.ts'
import { findPenEnd } from './pen-continue.ts'
import { showStandIns } from './preview-stand-in.ts'
import type { PenEnd } from './pen-continue.ts'

// Strength (0-1, from the "Smooth Path" popover) maps linearly onto this
// tolerance range, in user units.
const MIN_TOLERANCE = 0.5
const MAX_TOLERANCE = 10
const DEFAULT_STRENGTH = 0.4
// Turns sharper than this stay corners when smoothing an existing path.
const SMOOTH_CORNER_ANGLE = 30
// A pencil press this close (screen px) to an end of the selected open path carries that path on.
const CONTINUE_REACH = 6

// Round mode: strength (0-1) maps linearly onto the largest turn, in degrees, that still gets rounded; a sharper corner stays.
const MIN_ROUND_TURN = 30
const MAX_ROUND_TURN = 150

// A path whose geometry another feature derives and checks, outside the live stack (arrowhead alignment): not smoothed.
const FOREIGN_SOURCE_ATTRS = ['se:arrow-d']

/** The geometry Smooth Path refits on a path: the live stack's root source, else `d`. */
const sourceAttr = (elem: Element): string => activeStages(elem)[0]?.srcAttr ?? 'd'

/** The number of anchors in path data. */
export const countAnchors = (d: string | null): number => {
  let n = 0
  for (const sp of d ? parseAnchors(d) : []) n += sp.anchors.length
  return n
}

/**
 * The paths Smooth Path works on for a selection: each selected `<path>`, and the paths inside a selected plain group
 * (not a blend's, art brush's or repeat's generated parts), skipping locked, hidden and generated ones (a repeat copy,
 * a Draw Inside outline) and paths whose geometry is derived outside the live stack.
 */
export const smoothTargets = (elems: Array<Element | null | undefined>): Element[] => {
  const out: Element[] = []
  const visit = (el: Element): void => {
    if (!isPanelObject(el) || hasLockMark(el) || isObjectHidden(el)) return
    if (el.tagName === 'path') {
      if (!FOREIGN_SOURCE_ATTRS.some((a) => el.hasAttribute(a)) && el.getAttribute(sourceAttr(el))) out.push(el)
    } else if (isExpandableGroup(el)) {
      for (const child of Array.from(el.children)) visit(child)
    }
  }
  for (const el of elems) if (el) visit(el)
  return out
}

/** What Smooth Path does: refit with fewer anchors, or keep every anchor and curve through them. */
export type SmoothMode = 'refit' | 'round'

/** What a Smooth Path preview did: how many paths it refit and their anchors before and after. */
export interface SmoothStats {
  paths: number
  before: number
  after: number
}

// Exported for direct unit testing — pure math, no paper.js dependency.
export const strengthToTolerance = (strength: number): number =>
  MIN_TOLERANCE + Math.max(0, Math.min(1, strength)) * (MAX_TOLERANCE - MIN_TOLERANCE)

export const strengthToRoundTurn = (strength: number): number =>
  MIN_ROUND_TURN + Math.max(0, Math.min(1, strength)) * (MAX_ROUND_TURN - MIN_ROUND_TURN)

/** The members `path-simplify.ts` gives its canvas. */
export interface PathSimplifyApi {
  pencilEnd(x: number, y: number): PenEnd | null
  // Path tools
  /** Whether Smooth Path has anything to work on in these elements (`smoothTargets`). */
  canSmoothPaths(elems: Array<Element | null | undefined>): boolean
  previewSmoothPath(strength?: number, mode?: SmoothMode): SmoothStats | null
  commitSmoothPath(): void
  cancelSmoothPath(): void
  simplifyPathD(d: string, tolerance?: number): string | null
}

export const createPathSimplify = (canvas: SvgCanvas): PathSimplifyApi => {
  const svgCanvas = canvas

  /**
   * Smooth one path's `d` (local space; transforms untouched): refit each run
   * between its corners with as few cubics as fit within `tolerance`.
   * @param tolerance - Largest distance, in user units, the result may stray from `d`.
   * @returns The smoothed `d`, or null when nothing usable.
   */
  const smoothPathD = (d: string, tolerance: number): string | null => {
    const subpaths = parseAnchors(d).filter((sp) => sp.anchors.length > 0)
    if (!subpaths.length) return null
    return anchorsToD(simplifyWith(subpaths, { tolerance, cornerAngleDeg: SMOOTH_CORNER_ANGLE }))
  }

  /** Round one path's `d`: every anchor stays where it is, the path curves through them (corners beyond `maxTurnDeg` stay). */
  const roundPathD = (d: string, maxTurnDeg: number): string | null => {
    const subpaths = parseAnchors(d).filter((sp) => sp.anchors.length > 0)
    if (!subpaths.length) return null
    for (const sp of subpaths) smoothThroughAnchors(sp, maxTurnDeg)
    return anchorsToD(subpaths)
  }

  // Non-destructive smoothing session for the se-smooth-path-settings popover. A preview is never written to the
  // drawing: each target is hidden by a mark on the interaction sheet (roadmap R11) and a throwaway clone after it
  // shows the result. So a save, a delete, an undo or a nudge made while the popover is open sees the path as it is,
  // nothing is announced as changed, and there is nothing to take back. (VectorCraft keeps a live preview out of the
  // document the same way: `crates/engine/src/interaction.rs`, MIT OR Apache-2.0.)
  interface Session {
    strength: number
    mode: SmoothMode
    targets: Element[]
    /** takes the stand-ins off the screen */
    clear: () => void
  }
  let session: Session | null = null
  const PREVIEW_MARK = 'smooth-path-source'

  /** The attributes smoothing `elem` writes (the source, a live stack's mirrors, `d`), or null. */
  const smoothed = (elem: Element, strength: number, mode: SmoothMode): Record<string, string | null> | null => {
    const attr = sourceAttr(elem)
    const source = elem.getAttribute(attr) as string
    try {
      const d = mode === 'round' ? roundPathD(source, strengthToRoundTurn(strength)) : smoothPathD(source, strengthToTolerance(strength))
      if (!d) return null
      if (attr === 'd') return { d }
      const plan = planStack(elem, { [attr]: d }, svgCanvas)
      return plan?.d ? { ...plan.attrs, d: plan.d } : null
    } catch (err) {
      warn('Smooth path failed', err, 'path-simplify')
      return null
    }
  }

  const write = (elem: Element, attrs: Record<string, string | null>): void => {
    for (const [name, value] of Object.entries(attrs)) {
      if (value == null) elem.removeAttribute(name)
      else elem.setAttribute(name, value)
    }
  }

  /** Take the preview off the screen and hand back its session, now over. */
  const endPreview = (): Session | null => {
    const s = session
    session = null
    s?.clear()
    return s
  }

  /** The targets still there to be smoothed (one may have been deleted, locked or hidden since). */
  const liveTargets = (targets: Element[]): Element[] => smoothTargets(targets.filter((el) => el.isConnected))

  const show = (targets: Element[], strength: number, mode: SmoothMode): SmoothStats => {
    const stats: SmoothStats = { paths: 0, before: 0, after: 0 }
    const entries: Array<[Element, Record<string, string | null>]> = []
    for (const elem of liveTargets(targets)) {
      const attrs = smoothed(elem, strength, mode)
      if (!attrs) continue
      entries.push([elem, attrs])
      stats.paths++
      stats.before += countAnchors(elem.getAttribute(sourceAttr(elem)))
      stats.after += countAnchors(attrs[sourceAttr(elem)] ?? null)
    }
    // changed or removed under the preview (an undo, a nudge, a delete): shown again from what is there now
    const clear = showStandIns(svgCanvas.interactionStyle, PREVIEW_MARK, entries, () => { show(targets, strength, mode) })
    session = { strength, mode, targets, clear }
    return stats
  }

  /**
   * Live-preview smoothing the selected paths at the given strength, without
   * touching the drawing. Safe to call on every strength-slider tick.
   * @param strength - 0 (barely-there cleanup) to 1 (aggressive).
   * @param mode - `'refit'` (fewer anchors) or `'round'` (the same anchors, curved through).
   * @returns How many paths were refit and their anchors before and after; null when there is nothing to smooth.
   */
  const previewSmoothPath = (strength = DEFAULT_STRENGTH, mode: SmoothMode = 'refit'): SmoothStats | null => {
    endPreview()
    const targets = smoothTargets(svgCanvas.getSelectedElements().filter(Boolean))
    if (!targets.length) {
      warn('Smooth requires a selected path', null, 'path-simplify')
      return null
    }
    return show(targets, strength, mode)
  }

  /**
   * Apply the previewed strength to the previewed paths, as they are now, in one
   * undoable change, then end the session.
   */
  const commitSmoothPath = (): void => {
    const s = endPreview()
    if (!s) return
    const changed: Array<[Element, Record<string, string | null>]> = []
    for (const elem of liveTargets(s.targets)) {
      const attrs = smoothed(elem, s.strength, s.mode)
      if (attrs && Object.entries(attrs).some(([name, value]) => elem.getAttribute(name) !== value)) changed.push([elem, attrs])
    }
    if (!changed.length) return
    svgCanvas.transact(changed.length > 1 ? 'Smooth paths' : 'Smooth path', () => {
      for (const [elem, attrs] of changed) write(elem, attrs)
    })
    for (const sel of svgCanvas.getSelectedElements().filter(Boolean)) svgCanvas.selectorManager.requestSelector(sel).resize()
    svgCanvas.call('changed', changed.map(([elem]) => elem))
  }

  /** Discard the current preview (used when the popover is dismissed without applying). */
  const cancelSmoothPath = (): void => {
    endPreview()
  }

  /**
   * The end of a selected open path a pencil press at (x, y) would carry on, if any: a plain, single-subpath open
   * path selected in the current layer or entered group, pressed within `CONTINUE_REACH`.
   */
  const pencilEnd = (x: number, y: number): PenEnd | null => {
    const here = svgCanvas.getCurrentGroup() || svgCanvas.getCurrentDrawing().getCurrentLayer()
    const selected = svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el) && el.parentNode === here)
    return findPenEnd({ children: selected }, x, y, CONTINUE_REACH / (svgCanvas.getZoom() || 1))
  }

  // Reusable one-shot refit for any tool holding a raw `d` (e.g. puppet-warp's
  // dense warped polylines): flatten curves to samples, then fit optimal cubic
  // béziers. Returns absolute path data, or null when nothing usable.

  return {
    pencilEnd,
    canSmoothPaths: (elems) => smoothTargets(elems).length > 0,
    previewSmoothPath,
    commitSmoothPath,
    cancelSmoothPath,
    simplifyPathD: smoothPathD
  }
}
