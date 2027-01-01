/**
 * The Pencil (mode `fhpath`): a registered tool (`tool-registry.ts`) drawing a freehand stroke, fitted to as few cubics as
 * stay within the stroke's fidelity (`path-fit.ts`).
 *
 * What a press does (VectorCraft's Pencil, `crates/tools/src/draw2/gesture.rs`, adapted):
 *  - **draw**: the fitted curve is previewed live while you draw (Live curve fitting off previews the raw polyline and fits on
 *    release), the pointer is low-pass filtered (the stabiliser), every position the browser coalesced is used, and a
 *    pen's pressure is kept: a stroke pressed unevenly becomes a variable-width stroke.
 *  - start on an end of the selected open path: the stroke **carries that path on** (one step); ending on its other end, or
 *    on an end of another selected open path, closes or joins it.
 *  - start on the selected path away from its ends and end on it again: the stretch between is **redrawn**.
 *  - **Shift** at the press: a straight line in 45° steps. **Alt** at the press: the Smooth brush over the selected paths
 *    (Alt to Smooth Tool, an option), else a straight line at any angle. **Alt** at the release, or ending within
 *    "close within" of the start, closes the stroke.
 *
 * The settings are read at each press (`PencilSettings`), so an options bar or the preferences change them live. This module
 * knows nothing of where they are stored or of translated labels: `src/editor/pencilTool.ts` adds those.
 *
 * @module pencil-tool
 * @license MIT
 */

import { parseAnchors, anchorsToD, CLOSE_TOL } from './anchor-path.ts'
import type { Pt, SubPath } from './anchor-path.ts'
import { fitFreehand } from './path-fit.ts'
import { joinSubpaths, joinEnds } from './path-edit.ts'
import { nearestOnPath, isCuttable } from './path-cut.ts'
import type { CutSpot } from './path-cut.ts'
import { findPenEnd, endDirection, extendWith, localD, ownMatrix, inverseOf, mapPt } from './pen-continue.ts'
import type { PenEnd, Mat } from './pen-continue.ts'
import { createStabiliser, createStrokeSampler, constrainStep, redrawSection, pressureProfile } from './freehand-stroke.ts'
import type { StrokePoint } from './freehand-stroke.ts'
import { createSmoothBrush, isSmoothable } from './smooth-brush.ts'
import { removeIds } from './model/edit.ts'
import { assignAttributes } from './dom-utils.ts'
import type { ToolContext, ToolDef, ToolEvent } from './tool-registry.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** The Pencil's settings, read at every press. Distances are screen pixels (they feel the same at any zoom). */
export interface PencilSettings {
  /** the most the committed curve may stray from the stroke */
  fidelity: number
  /** 0-0.95: how much the pencil trails the pointer to damp tremor */
  stabilization: number
  /** preview the fitted curve while drawing (off: the raw polyline, fitted on release) */
  liveFit: boolean
  /** a new stroke takes the current fill (off: no fill) */
  fill: boolean
  /** the new stroke is selected afterwards (off: nothing is, and the Pencil stays armed) */
  keepSelected: boolean
  /** a stroke ending this close to its start closes */
  closeWithin: number
  /** a stroke starting this close to the selected path (away from its ends) redraws that part; 0 turns it off */
  editWithin: number
  /** Alt at the press smooths the selected paths instead of drawing */
  altSmooth: boolean
  /** a pen's pressure makes the stroke variable in width */
  pressure: boolean
  /** the Smooth brush's radius and tolerance (shared with the Smooth tool) */
  smoothRadius: number
  smoothTolerance: number
  /** 0 to 100: how far the brush blurs a part along its length before refitting it */
  smoothSmoothness: number
}

export const DEFAULT_PENCIL: PencilSettings = {
  fidelity: 2,
  stabilization: 0.3,
  liveFit: true,
  fill: false,
  keepSelected: true,
  closeWithin: 8,
  editWithin: 12,
  altSmooth: true,
  pressure: true,
  smoothRadius: 18,
  smoothTolerance: 2.5,
  smoothSmoothness: 50
}

/** Screen pixels within which a press picks an end of the selected path (the Pen's reach, `pen-tool.ts`). */
const END_REACH_PX = 6
const PREVIEW_ID = 'pencil_preview'
/** A live fit that takes longer than this (ms) is skipped on the next moves, so a long stroke never lags the hand. */
const FIT_BUDGET_MS = 6

type Kind = 'draw' | 'line' | 'smooth'

/** The selected path a stroke redraws part of: its subpath in the drawing's space. */
interface RedrawTarget { elem: Element, sub: SubPath, m: Mat | null, spot: CutSpot }

interface Session {
  kind: Kind
  settings: PencilSettings
  stab: ReturnType<typeof createStabiliser>
  sampler: ReturnType<typeof createStrokeSampler>
  /** the end of the selected path this stroke carries on */
  end: PenEnd | null
  redraw: RedrawTarget | null
  /** the stroke's first point; a line's start */
  origin: Pt
  /** a line's other end so far */
  lineEnd: Pt
  lineConstrained: boolean
  /** the last client position the smooth brush saw */
  lastClient: { x: number, y: number } | null
  preview: Element | null
  fitSlow: boolean
}

const polylineD = (pts: Pt[]): string => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ')

const mapSub = (sp: SubPath, m: Mat): SubPath => ({
  closed: sp.closed,
  anchors: sp.anchors.map((a) => ({ p: mapPt(m, a.p), hIn: mapPt(m, a.hIn), hOut: mapPt(m, a.hOut) }))
})

/**
 * Build the Pencil's tool definition (without an options bar: the editor adds one).
 * @param settings read at each press
 */
export const createPencilTool = (canvas: SvgCanvas, settings: () => PencilSettings): ToolDef => {
  const svgCanvas = canvas
  let session: Session | null = null
  const smoothBrush = createSmoothBrush(() => settings().smoothRadius, () => settings().smoothTolerance, () => settings().smoothSmoothness)

  const zoom = (): number => svgCanvas.getZoom() || 1
  const container = (): Element | null =>
    svgCanvas.getCurrentGroup() || (svgCanvas.getCurrentDrawing().getCurrentLayer() as Element | null)

  /** The selected plain paths that are children of the current layer or entered group. */
  const selectedHere = (): Element[] => {
    const here = container()
    return svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el) && el.parentNode === here)
  }

  // ---- what a press lands on -------------------------------------------------------------------------------------------

  /** The end of a selected open path the press is on, with the other selected paths' ends the stroke may join. */
  const endUnder = (pt: Pt): PenEnd | null => findPenEnd({ children: selectedHere() }, pt.x, pt.y, END_REACH_PX / zoom())

  const redrawUnder = (pt: Pt, reach: number): RedrawTarget | null => {
    if (reach <= 0) return null
    const sel = selectedHere()
    if (sel.length !== 1 || !isCuttable(sel[0])) return null
    const elem = sel[0]
    const [local] = parseAnchors(elem.getAttribute('d') || '', CLOSE_TOL)
    if (!local || parseAnchors(elem.getAttribute('d') || '', CLOSE_TOL).length !== 1) return null
    const m = ownMatrix(elem)
    if (m && !inverseOf(m)) return null
    const sub = m ? mapSub(local, m) : local
    const spot = nearestOnPath([sub], pt, reach)
    return spot ? { elem, sub, m, spot } : null
  }

  // ---- the preview ------------------------------------------------------------------------------------------------------

  const showPreview = (ctx: ToolContext, s: Session, d: string): void => {
    if (!s.preview) {
      s.preview = svgCanvas.buildElementFromJson({
        element: 'path',
        curStyles: true,
        attr: { id: PREVIEW_ID, d, fill: s.settings.fill ? svgCanvas.currentPaint.use('fill') : 'none', 'stroke-linecap': 'round', opacity: 0.6 }
      })
      if (!s.preview) return
      assignAttributes(s.preview, { 'pointer-events': 'none' })
      ctx.addOverlay(s.preview, 'drawing')
    }
    s.preview.setAttribute('d', d)
  }

  /** The stroke so far as the path it would become (or the raw polyline when live fitting is off or too slow right now). */
  const strokeD = (s: Session, pts: StrokePoint[], final: boolean): string => {
    if (pts.length < 2) return pts.length ? `M${pts[0].x} ${pts[0].y}` : ''
    if (!final && (!s.settings.liveFit || s.fitSlow)) return polylineD(pts)
    const t0 = performance.now()
    const fitted = fitFreehand(pts, s.settings.fidelity / zoom(), { startDirection: s.end ? endDirection(s.end) : null })
    const took = performance.now() - t0
    s.fitSlow = took > FIT_BUDGET_MS
    return fitted.anchors.length >= 2 ? anchorsToD([fitted]) : polylineD(pts)
  }

  // ---- finishing --------------------------------------------------------------------------------------------------------

  /** Fit the whole stroke: closed when it ends within `closeWithin` of its start (Alt at the release closes it by force). */
  const fitStroke = (s: Session, pts: StrokePoint[], forceClose: boolean): SubPath => {
    const tol = s.settings.fidelity / zoom()
    const first = pts[0]
    const last = pts[pts.length - 1]
    const near = Math.hypot(first.x - last.x, first.y - last.y) <= s.settings.closeWithin / zoom()
    // a stroke ending on its start lands exactly on it, so the fit closes it (and only an out-and-back line stays open)
    const body = near && !s.end && !s.redraw ? [...pts.slice(0, -1), { ...last, x: first.x, y: first.y }] : pts
    const fitted = fitFreehand(body, tol, { closeLoops: near && !s.end && !s.redraw, startDirection: s.end ? endDirection(s.end) : null })
    if (forceClose && !fitted.closed && !s.end && !s.redraw && fitted.anchors.length > 2) {
      return joinSubpaths([fitted], Number.POSITIVE_INFINITY)[0] ?? fitted
    }
    return fitted
  }

  /** Write `sp` as the new geometry of `elem` (its own `transform` stays), one step: the gesture's. */
  const writePath = (ctx: ToolContext, label: string, elem: Element, sp: SubPath): boolean => {
    const d = localD(elem, sp)
    if (d === null) return false
    ctx.relabel(label)
    svgCanvas.setElementAttributes(label, elem, { d })
    return true
  }

  /** The open end of a selected path (other than `skip`) that `p` lands on, to join the stroke to. */
  const joinTarget = (p: Pt, skip: Element, reach: number): PenEnd | null =>
    findPenEnd({ children: selectedHere() }, p.x, p.y, reach, [skip])

  /** Carry `end`'s path on with the stroke; the stroke may close it on its own other end, or join another selected path. */
  const continuePath = (ctx: ToolContext, s: Session, end: PenEnd, stroke: SubPath): Element | null => {
    const tol = Math.max(4 * (s.settings.fidelity / zoom()), s.settings.closeWithin / zoom())
    let result = extendWith(end, stroke, tol)
    let label = 'Continue path'
    let absorbed: Element | null = null
    // the stroke's free end: when it lands on an end of another selected open path the two become one
    if (!result.closed) {
      const free = stroke.anchors[stroke.anchors.length - 1].p
      const other = joinTarget(free, end.elem, tol)
      if (other) {
        const first = result.anchors[0].p
        const last = result.anchors[result.anchors.length - 1].p
        const freeAtEnd = Math.hypot(last.x - free.x, last.y - free.y) <= Math.hypot(first.x - free.x, first.y - free.y)
        // the carried-on path keeps the way it runs: the other one goes before it when the stroke's end is its start
        result = freeAtEnd
          ? joinEnds(result, true, other.subpath, other.atEnd, tol)
          : joinEnds(other.subpath, other.atEnd, result, false, tol)
        absorbed = other.elem
        label = 'Join paths'
      }
    }
    if (!writePath(ctx, label, end.elem, result)) return null
    if (absorbed) svgCanvas.snapshotHistory.edit(label, (root) => removeIds(root, [(absorbed as Element).id]))
    return end.elem
  }

  /** What follows an edit of an existing path: selected, and the tool goes back to Select unless it is locked. */
  const afterEdit = (s: Session, elem: Element): void => {
    if (s.settings.keepSelected && !svgCanvas.getToolLocked()) {
      svgCanvas.setMode('select')
      svgCanvas.selectOnly([elem], true)
    }
    svgCanvas.call('changed', [elem])
  }

  const newPathJson = (s: Session, d: string) => ({
    element: 'path',
    curStyles: true,
    attr: {
      d,
      fill: s.settings.fill ? svgCanvas.currentPaint.use('fill') : 'none',
      'data-freehand': '1'
    }
  })

  /** A new path from the stroke: a variable-width one when a pen's pressure varied along it. */
  const createStroke = (s: Session, pts: StrokePoint[], sp: SubPath): { created: Element } | null => {
    const el = svgCanvas.insertElementFromJson(newPathJson(s, anchorsToD([sp])))
    if (!el) return null
    const profile = s.settings.pressure ? pressureProfile(pts) : null
    // a closed path has no ends to taper, but a profile along it is still a valid width stroke
    if (profile) svgCanvas.drawWidthProfile(el, profile)
    return { created: el }
  }

  const finishDraw = (ctx: ToolContext, s: Session, ev: ToolEvent): ReturnType<NonNullable<ToolDef['pointerUp']>> => {
    const pts = s.sampler.end()
    if (pts.length < 2 || pts.every((p) => p.x === pts[0].x && p.y === pts[0].y)) return 'cancel'

    if (s.redraw) {
      const target = s.redraw
      const end = nearestOnPath([target.sub], pts[pts.length - 1], s.settings.editWithin / zoom())
      // a redraw starts exactly on the path, not where the hand went down beside it
      const pinned = [{ ...pts[0], ...target.spot.point }, ...pts.slice(1)]
      const next = end ? redrawSection(target.sub, fitStroke(s, pinned, false), target.spot, end) : null
      if (next && writePath(ctx, 'Redraw path', target.elem, next)) {
        afterEdit(s, target.elem)
        return undefined
      }
      // the stroke did not end on the path: it is a stroke of its own, from where the hand went down
      s.redraw = null
    }
    const stroke = fitStroke(s, pts, ev.mods.alt)
    if (stroke.anchors.length < 2) return 'cancel'
    if (s.end) {
      const el = continuePath(ctx, s, s.end, stroke)
      if (el) {
        afterEdit(s, el)
        return undefined
      }
    }
    const made = createStroke(s, pts, stroke)
    if (!made) return 'cancel'
    return { ...made, select: s.settings.keepSelected, stayInTool: !s.settings.keepSelected }
  }

  const finishLine = (s: Session): ReturnType<NonNullable<ToolDef['pointerUp']>> => {
    if (Math.hypot(s.lineEnd.x - s.origin.x, s.lineEnd.y - s.origin.y) < 1e-6) return 'cancel'
    const el = svgCanvas.insertElementFromJson(newPathJson(s, `M${s.origin.x} ${s.origin.y} L${s.lineEnd.x} ${s.lineEnd.y}`))
    return el ? { created: el, select: s.settings.keepSelected, stayInTool: !s.settings.keepSelected } : 'cancel'
  }

  const finishSmooth = (ev: ToolEvent): ReturnType<NonNullable<ToolDef['pointerUp']>> => {
    const s = session as Session
    const here = { x: ev.screenX, y: ev.screenY }
    if (s.lastClient) smoothBrush.step(s.lastClient, here)
    const touched = smoothBrush.touched()
    smoothBrush.end()
    if (!touched.length) return 'cancel'
    const selected = svgCanvas.getSelectedElements()
    for (const el of touched) if (selected.includes(el)) svgCanvas.selectorManager.requestSelector(el).resize()
    return undefined
  }

  // ---- hover -------------------------------------------------------------------------------------------------------------

  /** A ring marks the open end the next stroke would carry on (screen coordinates through the path actions). */
  const hover = (ev: ToolEvent): void => {
    const pt = svgCanvas.frames.drawingPoint(ev.screenX, ev.screenY)
    if (pt) svgCanvas.pathActions.hover(pt.x * zoom(), pt.y * zoom())
  }

  // ---- the tool --------------------------------------------------------------------------------------------------------------

  const reset = (): void => {
    session = null
    smoothBrush.end()
  }

  return {
    id: 'fhpath',
    undoLabel: 'Pencil stroke',
    wantsHover: true,
    keepOpacity: false,

    deactivate (ctx) {
      reset()
      svgCanvas.pathActions.hover(null, null)
      ctx.clearOverlays()
    },

    pointerDown (ctx, ev) {
      svgCanvas.pathActions.hover(null, null)
      const cfg = settings()
      const origin = { x: ev.rawX, y: ev.rawY }
      const smoothable = svgCanvas.getSelectedElements().filter(isSmoothable)
      const s: Session = {
        kind: 'draw',
        settings: cfg,
        stab: createStabiliser(cfg.stabilization),
        sampler: createStrokeSampler(Math.max(cfg.fidelity * 0.3, 0.3) / zoom()),
        end: null,
        redraw: null,
        origin,
        lineEnd: origin,
        lineConstrained: false,
        lastClient: null,
        preview: null,
        fitSlow: false
      }
      session = s
      if (ev.mods.alt && cfg.altSmooth && smoothable.length) {
        s.kind = 'smooth'
        smoothBrush.begin(smoothable)
        s.lastClient = { x: ev.screenX, y: ev.screenY }
        smoothBrush.step(s.lastClient, s.lastClient)
        return
      }
      if (ev.mods.shift || ev.mods.alt) {
        s.kind = 'line'
        s.lineConstrained = ev.mods.shift
        return
      }
      s.end = endUnder(origin)
      if (!s.end) s.redraw = redrawUnder(origin, cfg.editWithin / zoom())
      // a stroke carrying a path on starts exactly on it (one that may redraw is pinned at the release, once that is known)
      const start = s.end ? s.end.point : origin
      const first = s.stab.push({ ...start, pressure: ev.samples[0]?.pressure, tiltX: ev.samples[0]?.tiltX, tiltY: ev.samples[0]?.tiltY })
      s.sampler.add(first)
      showPreview(ctx, s, `M${start.x} ${start.y}`)
    },

    pointerMove (ctx, ev) {
      const s = session
      if (!s) {
        hover(ev)
        return
      }
      if (s.kind === 'smooth') {
        const here = { x: ev.screenX, y: ev.screenY }
        if (s.lastClient) smoothBrush.step(s.lastClient, here)
        s.lastClient = here
        return
      }
      if (s.kind === 'line') {
        const to = { x: ev.rawX, y: ev.rawY }
        s.lineEnd = s.lineConstrained ? constrainStep(s.origin, to, 45) : to
        showPreview(ctx, s, `M${s.origin.x} ${s.origin.y} L${s.lineEnd.x} ${s.lineEnd.y}`)
        return
      }
      for (const sample of ev.samples) {
        s.sampler.add(s.stab.push({ x: sample.rawX, y: sample.rawY, pressure: sample.pressure, tiltX: sample.tiltX, tiltY: sample.tiltY }))
      }
      showPreview(ctx, s, strokeD(s, s.sampler.points(), false))
    },

    pointerUp (ctx, ev) {
      const s = session
      if (!s) return 'cancel'
      try {
        if (s.kind === 'smooth') return finishSmooth(ev)
        // a press that never became a drag draws nothing (core/pointer-intent.ts): beside the selected path it would
        // otherwise carry it on, or leave a stub from it to the pointer
        if (!ev.dragging) return 'cancel'
        if (s.kind === 'line') {
          const to = { x: ev.rawX, y: ev.rawY }
          s.lineEnd = s.lineConstrained ? constrainStep(s.origin, to, 45) : to
          return finishLine(s)
        }
        // the stroke ends where the hand did: the stabiliser's lag would otherwise leave the last stretch off
        s.sampler.add({ x: ev.rawX, y: ev.rawY, pressure: ev.samples[ev.samples.length - 1]?.pressure })
        return finishDraw(ctx, s, ev)
      } finally {
        reset()
      }
    },

    cancel () {
      reset()
    }
  }
}
