/**
 * Path simplification / smoothing, on the corner-keeping Bézier fit in
 * `path-fit.js` (sharp turns stay corners; tolerances are distances in user
 * units).
 *
 *  - `simplifyFreehand(element, fidelity)` — replaces the freehand pencil
 *    polyline with a fitted-cubic `<path>` (used by the fhpath commit in
 *    event.js instead of the legacy every-3-points smoothing).
 *  - `previewSmoothPath(strength)` / `commitSmoothPath()` / `cancelSmoothPath()`
 *    — non-destructive smoothing of the selected paths for the
 *    `se-smooth-path-settings` popover: refits each run of a path between
 *    its corners with as few cubics as fit within the tolerance. The targets
 *    are every selected path and every path inside a selected plain group
 *    (`smoothTargets`); a path with live geometry (corners, effects, width) is
 *    smoothed at its root source and its stack rebuilt (`planStack`), so the
 *    live stage stays. `strength` (0-1) always re-fits from the shapes as they
 *    were when the popover opened, not from the live (possibly already-smoothed)
 *    geometry — repeated adjustments within one session cannot compound.
 *
 * @module path-simplify
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { warn } from '../common/logger.ts'
import { parseAnchors, anchorsToD } from './anchor-path.ts'
import { activeStages, planStack } from './live-stack.ts'
import { isExpandableGroup, isPanelObject, hasLockMark, isObjectHidden } from './object-state.ts'
import { simplifyWith, fitFreehand } from './path-fit.ts'
import { findPenEnd, extendWith, endDirection, localD } from './pen-continue.ts'
import type { PenEnd } from './pen-continue.ts'

// The pencil's default fidelity: the most the committed curve may stray from
// the drawn stroke, in user units (about 2 px at 100% zoom).
const DEFAULT_FIDELITY = 2
// Strength (0-1, from the "Smooth Path" popover) maps linearly onto this
// tolerance range, in user units.
const MIN_TOLERANCE = 0.5
const MAX_TOLERANCE = 10
const DEFAULT_STRENGTH = 0.4
// Turns sharper than this stay corners when smoothing an existing path.
const SMOOTH_CORNER_ANGLE = 30
// A pencil press this close (screen px) to an end of the selected open path carries that path on.
const CONTINUE_REACH = 6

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

/** What a Smooth Path preview did: how many paths it refit and their anchors before and after. */
export interface SmoothStats {
  paths: number
  before: number
  after: number
}

// Exported for direct unit testing — pure math, no paper.js dependency.
export const strengthToTolerance = (strength: number): number =>
  MIN_TOLERANCE + Math.max(0, Math.min(1, strength)) * (MAX_TOLERANCE - MIN_TOLERANCE)

/** The members `path-simplify.ts` gives its canvas. */
export interface PathSimplifyApi {
  pencilEnd(x: number, y: number): PenEnd | null
  continueFreehand(polyline: Element, end: PenEnd, fidelity?: number): Element
  simplifyFreehand(element: Element, fidelity?: number): Element
  // Path tools
  /** Whether Smooth Path has anything to work on in these elements (`smoothTargets`). */
  canSmoothPaths(elems: Array<Element | null | undefined>): boolean
  previewSmoothPath(strength?: number): SmoothStats | null
  commitSmoothPath(): void
  cancelSmoothPath(): void
  simplifyPathD(d: string, tolerance?: number): string | null
}

export const createPathSimplify = (canvas: SvgCanvas): PathSimplifyApi => {
  const svgCanvas = canvas

  /**
   * Fit smooth cubic curves through a freehand polyline's points (sharp turns
   * of the pen stay corners) and swap it for a `<path>`. Mirrors the contract
   * of pathActions.smoothPolylineIntoPath: reuses the polyline's id so
   * addSVGElementsFromJson replaces it in place.
   * @param element - The `<polyline>` created by the fhpath tool.
   * @param fidelity - Largest distance, in user units, the curve may stray from the stroke.
   * @returns The new `<path>` (or the original element on failure).
   */
  const simplifyFreehand = (element: Element, fidelity = DEFAULT_FIDELITY): Element => {
    try {
      const { points } = element as SVGPolylineElement
      const n = points.numberOfItems
      if (n < 2) return element

      const stroke: Array<{ x: number, y: number }> = []
      for (let i = 0; i < n; i++) {
        const pt = points.getItem(i)
        stroke.push({ x: pt.x, y: pt.y })
      }
      const fitted = fitFreehand(stroke, Number.isFinite(fidelity) && fidelity > 0 ? fidelity : DEFAULT_FIDELITY, { closeLoops: true })
      if (fitted.anchors.length < 2) return element

      return svgCanvas.addSVGElementsFromJson({
        element: 'path',
        curStyles: true,
        attr: {
          id: svgCanvas.getId(),
          d: anchorsToD([fitted]),
          fill: 'none',
          'data-freehand': '1',
          'data-se-ephemeral': '' // taken into the drawing on release (event.ts `commitDrawn`)
        }
      })
    } catch (err) {
      warn('Pencil simplify failed; keeping legacy smoothing', err, 'path-simplify')
      return svgCanvas.pathActions.smoothPolylineIntoPath(element)
    }
  }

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

  // Non-destructive smoothing session for the se-smooth-path-settings popover. `targets` are fixed when the
  // session starts (the selection then); `original` holds, per element, every attribute a preview has written,
  // as it was before (null = absent), so a cancel puts each back and a commit can replay the change as one step;
  // `sources` is each target's geometry as of the start, so every strength re-fits from it and never compounds.
  interface Session {
    key: string
    targets: Element[]
    sources: Map<Element, string>
    original: Map<Element, Record<string, string | null>>
    last: Map<Element, Record<string, string | null>>
  }
  let session: Session | null = null

  const write = (elem: Element, attrs: Record<string, string | null>): void => {
    for (const [name, value] of Object.entries(attrs)) {
      if (value == null) elem.removeAttribute(name)
      else elem.setAttribute(name, value)
    }
  }

  const restore = (s: Session): void => {
    for (const [elem, attrs] of s.original) write(elem, attrs)
  }

  const refreshSelection = (s: Session): void => {
    for (const sel of svgCanvas.getSelectedElements().filter(Boolean)) svgCanvas.selectorManager.requestSelector(sel).resize()
    // a preview is not a change of the drawing (nothing announces it), so the panels are told here
    svgCanvas.call('changed', s.targets)
  }

  const selectionKey = (elems: Element[]): string => elems.map((el) => el.id || el.tagName).join(' ')

  /** The attributes smoothing `elem` at `tolerance` writes (the source, a live stack's mirrors, `d`), or null. */
  const smoothed = (elem: Element, source: string, tolerance: number): Record<string, string | null> | null => {
    const d = smoothPathD(source, tolerance)
    if (!d) return null
    const attr = sourceAttr(elem)
    if (attr === 'd') return { d }
    const plan = planStack(elem, { [attr]: d }, svgCanvas)
    return plan?.d ? { ...plan.attrs, d: plan.d } : null
  }

  /**
   * Live-preview smoothing the selected paths at the given strength, without
   * recording undo history. Safe to call on every strength-slider tick.
   * @param strength - 0 (barely-there cleanup) to 1 (aggressive).
   * @returns How many paths were refit and their anchors before and after; null when there is nothing to smooth.
   */
  const previewSmoothPath = (strength = DEFAULT_STRENGTH): SmoothStats | null => {
    const selected = svgCanvas.getSelectedElements().filter(Boolean)
    const key = selectionKey(selected)
    if (session && session.key !== key) {
      restore(session)
      session = null
    }
    if (!session) {
      const targets = smoothTargets(selected)
      if (!targets.length) {
        warn('Smooth requires a selected path', null, 'path-simplify')
        return null
      }
      session = { key, targets, sources: new Map(targets.map((el) => [el, el.getAttribute(sourceAttr(el)) as string])), original: new Map(), last: new Map() }
    }
    const s = session
    const tolerance = strengthToTolerance(strength)
    const stats: SmoothStats = { paths: 0, before: 0, after: 0 }
    for (const elem of s.targets) {
      const source = s.sources.get(elem) as string
      let attrs: Record<string, string | null> | null
      try {
        attrs = smoothed(elem, source, tolerance)
      } catch (err) {
        warn('Smooth path preview failed', err, 'path-simplify')
        attrs = null
      }
      if (!attrs) continue
      const original = s.original.get(elem) ?? {}
      for (const name of Object.keys(attrs)) if (!(name in original)) original[name] = elem.getAttribute(name)
      s.original.set(elem, original)
      s.last.set(elem, attrs)
      write(elem, attrs)
      stats.paths++
      stats.before += countAnchors(source)
      stats.after += countAnchors(attrs[sourceAttr(elem)] ?? null)
    }
    refreshSelection(s)
    return stats
  }

  /**
   * Commit the current preview as one undoable change (the shapes as the
   * session found them -> the last previewed result), then end the session.
   */
  const commitSmoothPath = (): void => {
    const s = session
    session = null
    if (!s || !s.last.size) return
    const changed = [...s.last].filter(([elem, attrs]) => Object.entries(attrs).some(([name, value]) => (s.original.get(elem) as Record<string, string | null>)[name] !== value))
    restore(s)
    if (!changed.length) return
    svgCanvas.transact(changed.length > 1 ? 'Smooth paths' : 'Smooth path', () => {
      for (const [elem, attrs] of changed) write(elem, attrs)
    })
    refreshSelection(s)
  }

  /**
   * Discard the current preview, restoring the paths as the session found
   * them, with no undo step recorded (used when the popover is dismissed
   * without applying).
   */
  const cancelSmoothPath = (): void => {
    const s = session
    session = null
    if (!s) return
    restore(s)
    refreshSelection(s)
  }

  /**
   * The end of the selected open path a pencil press at (x, y) would carry on, if any: exactly one plain,
   * untransformed, single-subpath open path selected in the current layer, pressed within `CONTINUE_REACH`.
   */
  const pencilEnd = (x: number, y: number): PenEnd | null => {
    const selected = svgCanvas.getSelectedElements().filter(Boolean)
    if (selected.length !== 1) return null
    if (selected[0].parentNode !== (svgCanvas.getCurrentGroup() || svgCanvas.getCurrentDrawing().getCurrentLayer())) return null
    return findPenEnd({ children: [selected[0]] }, x, y, CONTINUE_REACH / (svgCanvas.getZoom() || 1))
  }

  /**
   * Finish a pencil stroke that started on `end` by adding it to that path (one undo step) instead of
   * creating a new element. The stroke's `<polyline>` is thrown away; a stroke that ends near the path's
   * other end closes the path.
   * @param polyline - The `<polyline>` created by the fhpath tool; its first point is `end.point`.
   * @param fidelity - As for `simplifyFreehand`.
   * @returns The continued path.
   */
  const continueFreehand = (polyline: Element, end: PenEnd, fidelity = DEFAULT_FIDELITY): Element => {
    const { points } = polyline as SVGPolylineElement
    const stroke: Array<{ x: number, y: number }> = []
    for (let i = 0; i < points.numberOfItems; i++) stroke.push({ x: points.getItem(i).x, y: points.getItem(i).y })
    svgCanvas.getCurrentDrawing().releaseId(svgCanvas.getId())
    polyline.remove()
    const tolerance = Number.isFinite(fidelity) && fidelity > 0 ? fidelity : DEFAULT_FIDELITY
    const fitted = fitFreehand(stroke, tolerance, { startDirection: endDirection(end) })
    if (fitted.anchors.length >= 2) {
      const closeTol = Math.max(4 * tolerance, CONTINUE_REACH / (svgCanvas.getZoom() || 1))
      const d = localD(end.elem, extendWith(end, fitted, closeTol))
      if (d !== null) svgCanvas.transact('Continue path', () => end.elem.setAttribute('d', d))
    }
    if (!svgCanvas.getToolLocked()) {
      svgCanvas.setMode('select')
      svgCanvas.selectOnly([end.elem], true)
    }
    svgCanvas.call('changed', [end.elem])
    return end.elem
  }

  // Reusable one-shot refit for any tool holding a raw `d` (e.g. puppet-warp's
  // dense warped polylines): flatten curves to samples, then fit optimal cubic
  // béziers. Returns absolute path data, or null when nothing usable.

  return {
    pencilEnd,
    continueFreehand,
    simplifyFreehand,
    canSmoothPaths: (elems) => smoothTargets(elems).length > 0,
    previewSmoothPath,
    commitSmoothPath,
    cancelSmoothPath,
    simplifyPathD: smoothPathD
  }
}
