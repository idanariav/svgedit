/**
 * The Curvature tool (mode `curvature`), a registered tool (`tool-registry.ts`) over the pure draft in `curvature-draft.ts`
 * and the rule in `curvature-spline.ts`.
 *
 * **Drawing.** Each click adds a point and the path curves smoothly through all of them (each stretch of three points follows
 * the circle through them, so a point only ever changes the two segments beside it). The drawing in progress is a half-opacity
 * preview with its points and a rubber band, all tool overlays outside `#svgcontent` (never saved, never in an undo step); the
 * finishing press, Enter, a double-click or leaving the tool turns the draft into the real path as ONE undo step.
 * - click: a smooth point; **Alt**-click: a corner point; **Shift**-click: a smooth stop (a hollow dot), which later points
 *   don't re-curve the segment into. Click the first point (three or more placed): closes the path.
 * - drag a placed point: moves it. **Alt**-click a point (a tap on touch): flips it smooth ⇄ corner.
 * - **Backspace** / **Delete**: takes the last touched point out again. **Undo** takes back the last point and redo puts it
 *   back (the drawing's history is not touched until the path is finished). **Enter** or a **double-click**: ends the path open.
 *
 * **Editing.** With one plain path selected (and nothing being drawn) the tool edits it, whatever tool drew it, keeping its
 * shape except where it is edited. Its points show.
 * - a click on a point makes it the current point, a drag moves it (re-curving only the two segments at it), **Alt**-click or
 *   a double-click flips smooth ⇄ corner; an **Alt**-click on an end of an open path makes it current without changing it.
 * - a click on a segment adds a smooth point there without changing the shape (a drag moves it at once).
 * - while the current point is an end of an open path, clicks go on from it (the old segments keep their shape); a click on
 *   the path's other end closes it. **Backspace** removes the current point, the curve following the remaining points.
 * - **Shift** held at the press draws a new path instead of editing the selected one; **Escape** drops the current point.
 *
 * Ported from VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/draw2/curvature.rs`, MIT OR Apache-2.0.
 *
 * @module curvature-tool
 * @license MIT
 */

import { NS } from './namespaces.ts'
import { assignAttributes } from './dom-utils.ts'
import { anchorsToD, isSmooth } from './anchor-path.ts'
import { nearestOnPath } from './path-cut.ts'
import { selectedPathTarget } from './selected-path.ts'
import type { PathTarget } from './selected-path.ts'
import {
  curvatureMove, curvatureInsert, curvatureRemove, curvatureExtend, curvatureClose, curvatureToggle, curvesLikeSmooth
} from './curvature-spline.ts'
import type { EndCurve } from './curvature-spline.ts'
import {
  emptyDraft, addPoint, movePoint, togglePoint, closeDraft, removeCurrent, hitPoint, draftSubPath, rubberBand
} from './curvature-draft.ts'
import type { CurvatureDraft } from './curvature-draft.ts'
import type { Pt, SubPath } from './anchor-path.ts'
import type { ToolContext, ToolDef, ToolEvent, ToolOption } from './tool-registry.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** Screen pixels within which a press picks a point or a segment. */
const REACH_PX = 8
const PREVIEW_ID = 'curvature_preview'
const INK = '#22C'
const SMOOTH_INK = '#06f'
const CORNER_INK = '#e00'

/** What the host decides for the tool (its stored preferences and translated labels). */
export interface CurvatureHost {
  /** whether the curve to the pointer shows between clicks */
  rubberBand: () => boolean
  setRubberBand: (on: boolean) => void
  /** the options bar's label and tooltip, already translated */
  rubberBandLabel: () => { label: string, title: string }
}

type Hint = 'close' | 'convert' | 'continue' | 'add' | 'grab'

/** What a press decided to do when its release comes (a finish switches modes, which a gesture in progress must not see). */
type OnRelease = 'none' | 'finish-open'

const svgEl = (name: string, attrs: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(NS.SVG, name) as SVGElement
  assignAttributes(el, attrs)
  return el
}

const clone = (subs: SubPath[]): SubPath[] => subs.map((sp) => ({
  closed: sp.closed,
  anchors: sp.anchors.map((a) => ({ p: { ...a.p }, hIn: { ...a.hIn }, hOut: { ...a.hOut } }))
}))

/** The current point of a selected path: which anchor of which subpath. */
interface Cur { el: Element, si: number, ai: number }

/** The end an open path goes on from. */
interface End { si: number, start: boolean, n: number, p: Pt, other: Pt }

/** The end the last click on a selected path placed, while it still is that end: going on from it, it curves through its neighbours. */
interface Placed { el: Element, si: number, start: boolean, n: number, corner: boolean }

/** A press on a point of the path being drawn. */
interface DrawnPress { index: number, from: Pt, dragged: boolean }

/** A press on the selected path whose point follows the pointer. */
interface EditPress {
  t: PathTarget
  /** the path as it was when the point was grabbed: each move re-derives from it, so a long drag never drifts */
  base: SubPath[]
  si: number
  ai: number
  label: string
  /** the path as parsed at the press, to tell a changed release from an unchanged one */
  d0: string
  dragged: boolean
}

/** Register the Curvature tool as the tool of mode `curvature`. */
export const registerCurvatureTool = (canvas: SvgCanvas, host: CurvatureHost): void => {
  const svgCanvas = canvas

  // ---- the session ---------------------------------------------------------------------------------------------------

  /** The path being drawn (in the space the tool's events come in), or null between paths. */
  let draft: CurvatureDraft | null = null
  /** The draft as it was before the press in progress: Escape mid-press takes that press back. */
  let draftBefore: CurvatureDraft | null = null
  /** The points undo took off the draft, for redo to put back (a new press forgets them). */
  let undone: CurvatureDraft['points'] = []
  let drawnPress: DrawnPress | null = null
  let editPress: EditPress | null = null
  let onRelease: OnRelease = 'none'
  let hover: Pt | null = null
  /** The point a touch tap flipped, so the second tap of a double-tap (finish) can take that back. */
  let toggledIndex = -1
  let cur: Cur | null = null
  let placed: Placed | null = null

  const zoom = (): number => svgCanvas.getZoom()
  const reach = (): number => REACH_PX / zoom()
  const px = (n: number): number => n / zoom()
  /** Editing a selected path is on unless the preference that also governs the Pen's auto add / delete is off. */
  const editOn = (): boolean => svgCanvas.getCurConfig().penAutoEdit !== false
  const selectedTarget = (): PathTarget | null => (editOn() ? selectedPathTarget(svgCanvas, REACH_PX) : null)

  // ---- the selected path: points, the current one, the end it goes on from ------------------------------------------------

  /** The current point if it is still on the selected path `t`. */
  const currentOn = (t: PathTarget): Cur | null => {
    if (!cur || cur.el !== t.sel || !t.subs[cur.si]?.anchors[cur.ai]) return null
    return cur
  }

  const isEndAt = (sp: SubPath, ai: number): boolean => !sp.closed && (ai === 0 || ai + 1 === sp.anchors.length)

  /** The current point while it is an end of an open subpath. */
  const currentEnd = (t: PathTarget): End | null => {
    const c = currentOn(t)
    if (!c) return null
    const sp = t.subs[c.si]
    const n = sp.anchors.length
    if (!isEndAt(sp, c.ai) || n < 2) return null
    const start = c.ai === 0
    const [first, last] = [sp.anchors[0].p, sp.anchors[n - 1].p]
    return { si: c.si, start, n, p: start ? first : last, other: start ? last : first }
  }

  /** How the end bends into the next segment: as it was placed (smooth or a corner), else it keeps its curve. */
  const howFor = (t: PathTarget, e: End): EndCurve => {
    if (placed && placed.el === t.sel && placed.si === e.si && placed.start === e.start && placed.n === e.n) {
      return placed.corner ? 'corner' : 'smooth'
    }
    return 'keep'
  }

  const nearAnchor = (t: PathTarget, local: Pt): { si: number, ai: number } | null => {
    let best: { si: number, ai: number } | null = null
    let bestD = t.tol
    t.subs.forEach((sp, si) => sp.anchors.forEach((a, ai) => {
      const d = Math.hypot(a.p.x - local.x, a.p.y - local.y)
      if (d <= bestD) {
        best = { si, ai }
        bestD = d
      }
    }))
    return best
  }

  const writePath = (t: PathTarget, subs: SubPath[], label: string): void => {
    svgCanvas.setElementAttributes(label, t.sel, { d: anchorsToD(subs) })
  }

  // ---- drawing the session ----------------------------------------------------------------------------------------------------

  /** The path as it will be drawn: the current style at half opacity, in the space the draft is in. */
  const previewPath = (d: string): Element | null => {
    const el = svgCanvas.buildElementFromJson({ element: 'path', curStyles: true, attr: { id: PREVIEW_ID, d } })
    if (el) assignAttributes(el, { 'pointer-events': 'none' })
    return el
  }

  const dot = (ctx: ToolContext, p: Pt, corner: boolean, isCurrent: boolean, stop = false): void => {
    ctx.addOverlay(svgEl('circle', {
      cx: p.x,
      cy: p.y,
      r: px(isCurrent ? 5 : 3.5),
      fill: corner ? CORNER_INK : stop ? '#fff' : SMOOTH_INK,
      stroke: stop && !corner ? SMOOTH_INK : '#fff',
      'stroke-width': px(stop && !corner ? 2 : 1)
    }), 'drawing')
  }

  const ring = (ctx: ToolContext, p: Pt): void => {
    ctx.addOverlay(svgEl('circle', { id: 'curvature_hint_ring', cx: p.x, cy: p.y, r: px(8), fill: 'none', stroke: INK, 'stroke-width': px(1.5) }), 'drawing')
  }

  const band = (ctx: ToolContext, sp: SubPath | null): void => {
    if (!sp || !host.rubberBand()) return
    ctx.addOverlay(svgEl('path', { id: 'curvature_band', d: anchorsToD([sp]), fill: 'none', stroke: INK, 'stroke-width': px(1), 'pointer-events': 'none' }), 'drawing')
  }

  /** The segment a click would add from the end `e` of the selected path: its last segment and the one to the pointer. */
  const tailBand = (t: PathTarget, e: End, to: Pt): SubPath => {
    const sp = t.subs[e.si]
    const n = sp.anchors.length
    const copy = clone([sp])[0]
    // work on the whole subpath, show only the end and the new segment: the near anchors are enough for the shape
    const near: SubPath = { closed: false, anchors: e.start ? copy.anchors.slice(0, 2).reverse().map((a) => ({ p: a.p, hIn: a.hOut, hOut: a.hIn })) : copy.anchors.slice(Math.max(0, n - 2)) }
    curvatureExtend(near, false, to, howFor(t, e), false)
    return near
  }

  /** The nodes of the selected path (in the tool's space), the current one filled. */
  const showNodes = (ctx: ToolContext, t: PathTarget): void => {
    const c = currentOn(t)
    t.subs.forEach((sp, si) => sp.anchors.forEach((a, ai) => {
      const corner = isEndAt(sp, ai) ? !curvesLikeSmooth(sp, ai) : !isSmooth(a)
      dot(ctx, t.fromLocal(a.p), corner, Boolean(c && c.si === si && c.ai === ai))
    }))
  }

  const render = (ctx: ToolContext): void => {
    ctx.clearOverlays()
    if (!draft) {
      const t = selectedTarget()
      if (!t) return
      showNodes(ctx, t)
      const e = currentEnd(t)
      if (e && hover && !editPress) band(ctx, tailBand(t, e, t.toLocal(hover)))
      return
    }
    const sub = draftSubPath(draft)
    if (sub) {
      const d = anchorsToD([sub])
      const shown = previewPath(d)
      if (shown) ctx.addOverlay(shown, 'drawing')
      // the curve stays visible when the style has no outline
      ctx.addOverlay(svgEl('path', { d, fill: 'none', stroke: INK, 'stroke-width': px(1), 'stroke-opacity': 0.6, 'pointer-events': 'none' }), 'drawing')
    }
    if (hover && !drawnPress) band(ctx, rubberBand(draft, hover))
    draft.points.forEach((q, i) => dot(ctx, q.p, q.corner, i === draft!.current, q.stop))
    if (hover && !drawnPress && !draft.closed && draft.points.length >= 3 && Math.hypot(hover.x - draft.points[0].p.x, hover.y - draft.points[0].p.y) <= reach()) {
      ring(ctx, draft.points[0].p)
    }
  }

  // ---- finishing -------------------------------------------------------------------------------------------------------------------

  /** Forget the session: the cursor is the tool's own, the overlays go. */
  const clearSession = (ctx?: ToolContext): void => {
    draft = null
    draftBefore = null
    undone = []
    drawnPress = null
    editPress = null
    onRelease = 'none'
    hover = null
    toggledIndex = -1
    cur = null
    placed = null
    svgCanvas.setCursorHint(null)
    ctx?.clearOverlays()
  }

  /** Write the draft into the drawing (inside an open transaction): the new path. Nothing for fewer than two points. */
  const writeDraft = (): Element | null => {
    const sub = draft && draftSubPath(draft)
    if (!sub) return null
    return svgCanvas.insertElementFromJson({
      element: 'path',
      curStyles: true,
      attr: { d: anchorsToD([sub]), opacity: String(svgCanvas.getStyle().opacity) }
    })
  }

  /** End the path with the key (Enter) or by leaving the tool: its own undo step, outside any gesture. */
  const finishOutsideGesture = (ctx: ToolContext, leaving: boolean): void => {
    if (!draft) return
    if (drawnPress) draft = draftBefore ?? draft
    let elem: Element | null = null
    const tx = svgCanvas.beginTransaction('Draw curvature path')
    try {
      elem = writeDraft()
      tx.commit()
    } catch (err) {
      tx.cancel()
      throw err
    }
    clearSession(ctx)
    if (!elem) return
    if (leaving) svgCanvas.call('elementInserted', [elem])
    else svgCanvas.finishCreatedElement(elem, undefined, { keepOpacity: true })
  }

  // ---- the press ---------------------------------------------------------------------------------------------------------------

  /** Where a press lands in the selected path's own space: snapped (`ev.x`) for a point that moves or is placed. */
  const placeAt = (t: PathTarget, ev: ToolEvent): Pt => t.toLocal({ x: ev.x, y: ev.y })

  const finishEdit = (ctx: ToolContext, t: PathTarget, subs: SubPath[], label: string): void => {
    ctx.relabel(label)
    writePath(t, subs, label)
    svgCanvas.call('changed', [t.sel])
  }

  /**
   * A press on the selected path with nothing being drawn: on the other end of the open path going on it closes it, on a point
   * it picks it up (a click makes it current), on a segment it adds a point, and anywhere while an end is current the path
   * goes on. Shift, or a press on nothing of the path, draws a new one.
   * @returns whether the press was taken
   */
  const pressSelected = (ctx: ToolContext, ev: ToolEvent): boolean => {
    const t = selectedTarget()
    if (!t || ev.mods.shift) return false
    const local = t.toLocal({ x: ev.rawX, y: ev.rawY })
    const end = currentEnd(t)
    const subs = clone(t.subs)
    // the other end of the open path going on closes it (Alt there makes that end current instead, below)
    if (end && !ev.mods.alt && end.n >= 3 && Math.hypot(local.x - end.other.x, local.y - end.other.y) <= t.tol) {
      curvatureClose(subs[end.si], end.start, howFor(t, end))
      placed = null
      cur = null
      finishEdit(ctx, t, subs, 'Close path')
      return true
    }
    const hit = nearAnchor(t, local)
    if (hit) {
      cur = { el: t.sel, si: hit.si, ai: hit.ai }
      const sp = subs[hit.si]
      const flip = ev.event.detail >= 2 || (ev.mods.alt && !isEndAt(sp, hit.ai))
      if (flip) {
        if (curvatureToggle(sp, hit.ai)) finishEdit(ctx, t, subs, 'Convert point')
        return true
      }
      if (ev.mods.alt) return true // an end: current now, the next click goes on from it
      editPress = { t, base: clone(t.subs), si: hit.si, ai: hit.ai, label: 'Move point', d0: anchorsToD(t.subs), dragged: false }
      return true
    }
    if (end) {
      const at = placeAt(t, ev)
      const how = howFor(t, end)
      curvatureExtend(subs[end.si], end.start, at, how, ev.mods.alt)
      placed = { el: t.sel, si: end.si, start: end.start, n: end.n + 1, corner: ev.mods.alt }
      cur = { el: t.sel, si: end.si, ai: end.start ? 0 : end.n }
      finishEdit(ctx, t, subs, 'Add point')
      return true
    }
    const spot = nearestOnPath(t.subs, local, t.tol)
    if (spot) {
      const ai = curvatureInsert(subs[spot.sub], spot.seg, spot.t)
      if (ai === null) return false
      cur = { el: t.sel, si: spot.sub, ai }
      finishEdit(ctx, t, subs, 'Add point')
      // a drag moves the new point at once
      editPress = { t: { ...t, subs: clone(subs) }, base: clone(subs), si: spot.sub, ai, label: 'Add point', d0: anchorsToD(subs), dragged: false }
      return true
    }
    // a press on nothing of the path: the current point goes, and a new path starts
    cur = null
    return false
  }

  const begin = (ctx: ToolContext, ev: ToolEvent): void => {
    const p = { x: ev.x, y: ev.y }
    const raw = { x: ev.rawX, y: ev.rawY }
    onRelease = 'none'
    editPress = null
    drawnPress = null
    draftBefore = draft
    undone = []

    if (!draft) {
      if (pressSelected(ctx, ev)) return
      draft = addPoint(emptyDraft(), p, ev.mods.alt)
      return
    }

    // a double-click ends the path open (its first click just placed or flipped a point at this very spot)
    if (ev.event.detail >= 2) {
      if (toggledIndex >= 0) draft = togglePoint(draft, toggledIndex)
      toggledIndex = -1
      onRelease = 'finish-open'
      return
    }
    toggledIndex = -1

    const hit = hitPoint(draft, raw, reach())
    if (hit >= 0) {
      // grabbed: a drag moves it, a click on the first closes, an Alt-click (a tap on touch) flips it
      drawnPress = { index: hit, from: draft.points[hit].p, dragged: false }
      draft = { ...draft, current: hit }
      return
    }
    draft = addPoint(draft, p, ev.mods.alt, ev.mods.shift)
  }

  // ---- taking points back --------------------------------------------------------------------------------------------------

  /**
   * Undo takes the last point off the draft and redo puts it back; the undo of a one-point draft lets it go, so the next one
   * is the drawing's. A press under way keeps its point.
   */
  const stepDraft = (ctx: ToolContext, redo: boolean): void => {
    if (!draft || drawnPress || onRelease !== 'none') return
    if (redo) {
      const back = undone.pop()
      if (!back) return
      draft = { ...draft, points: [...draft.points, back], current: null }
    } else if (draft.points.length > 1) {
      undone.push(draft.points[draft.points.length - 1])
      draft = removeCurrent({ ...draft, current: null })
    } else {
      clearSession(ctx)
      return
    }
    draftBefore = draft
    toggledIndex = -1
    render(ctx)
  }

  // ---- hints ---------------------------------------------------------------------------------------------------------------------

  const hintAt = (ctx: ToolContext, ev: ToolEvent): Hint | null => {
    const raw = { x: ev.rawX, y: ev.rawY }
    if (draft) {
      const hit = hitPoint(draft, raw, reach())
      if (hit < 0) return null
      if (hit === 0 && !draft.closed && draft.points.length >= 3 && !ev.mods.alt) return 'close'
      return ev.mods.alt ? 'convert' : 'grab'
    }
    const t = selectedTarget()
    if (!t || ev.mods.shift) return null
    const local = t.toLocal(raw)
    const end = currentEnd(t)
    if (end && !ev.mods.alt && end.n >= 3 && Math.hypot(local.x - end.other.x, local.y - end.other.y) <= t.tol) return 'close'
    const hit = nearAnchor(t, local)
    if (hit) {
      if (isEndAt(t.subs[hit.si], hit.ai)) {
        ring(ctx, t.fromLocal(t.subs[hit.si].anchors[hit.ai].p))
        return ev.mods.alt ? 'continue' : 'grab'
      }
      return ev.mods.alt ? 'convert' : 'grab'
    }
    if (end) return null
    return nearestOnPath(t.subs, local, t.tol) ? 'add' : null
  }

  // ---- the tool --------------------------------------------------------------------------------------------------------------------

  const options = (): ToolOption[] => {
    const { label, title } = host.rubberBandLabel()
    return [{ id: 'rubberBand', type: 'checkbox', label, title, value: host.rubberBand(), detail: true }]
  }

  const tool: ToolDef = {
    id: 'curvature',
    undoLabel: 'Draw curvature path',
    wantsHover: true, // the rubber band follows the pointer between presses
    snap: true, // points, the tentative segment and dragged points snap to other objects
    keepOverlays: true, // the draft stays up between presses; the tool redraws and clears it itself
    keepOpacity: true, // the new path takes the style's opacity through its own attributes
    snapFrom: () => {
      if (draft) return draft.points.length ? draft.points[draft.points.length - 1].p : null
      const t = selectedTarget()
      const e = t && currentEnd(t)
      return t && e ? t.fromLocal(e.p) : null
    },
    options,
    setOption: (id, value) => {
      if (id === 'rubberBand') host.setRubberBand(Boolean(value))
    },

    activate (ctx) {
      clearSession(ctx)
    },

    // The registry calls this when its canvas leaves the tool; outside a gesture, so the finish is its own undo step, and the
    // user stays in the tool they picked.
    // a draft belongs to the drawing it was placed on: gone with it, never written
    discard (ctx) {
      clearSession(ctx)
    },

    deactivate (ctx) {
      finishOutsideGesture(ctx, true)
      clearSession(ctx)
    },

    pointerDown (ctx, ev) {
      begin(ctx, ev)
      render(ctx)
    },

    pointerMove (ctx, ev) {
      if (editPress) {
        const e = editPress
        if (!e.dragged) {
          if (!ev.dragging) return // the click-or-drag test every press uses (core/pointer-intent.ts)
          e.dragged = true
        }
        const subs = clone(e.base)
        curvatureMove(subs[e.si], e.ai, placeAt(e.t, ev))
        writePath(e.t, subs, e.label)
        e.t = { ...e.t, subs }
        render(ctx)
        return
      }
      if (drawnPress && draft) {
        const dp = drawnPress
        if (!dp.dragged) {
          if (!ev.dragging) return
          dp.dragged = true
        }
        draft = movePoint(draft, dp.index, { x: ev.x, y: ev.y })
        render(ctx)
        return
      }
      // no button down: a hover
      if (!svgCanvas.activeGesture()) {
        hover = { x: ev.x, y: ev.y }
        render(ctx)
        // the ring marks a point a press would use; the cursor says what the press would do
        svgCanvas.setCursorHint(hintAt(ctx, ev))
      }
    },

    pointerUp (ctx, ev) {
      if (editPress) {
        const e = editPress
        editPress = null
        if (e.dragged || anchorsToD(e.t.subs) !== e.d0) {
          ctx.relabel(e.label)
          svgCanvas.call('changed', [e.t.sel])
        }
        render(ctx)
        return undefined
      }
      let elem: Element | null = null
      let finished = false
      // a double-click, however the browser numbers the press: its second release is counted too
      if (draft && onRelease !== 'finish-open' && ev.event.detail >= 2 && !drawnPress?.dragged) {
        if (toggledIndex >= 0) draft = togglePoint(draft, toggledIndex)
        toggledIndex = -1
        onRelease = 'finish-open'
      }
      if (draft && onRelease === 'finish-open') {
        finished = true
      } else if (draft && drawnPress) {
        const dp = drawnPress
        if (!dp.dragged) {
          const touch = ev.pen?.pointerType === 'touch'
          if (dp.index === 0 && !draft.closed && draft.points.length >= 3 && !ev.mods.alt) {
            // a click on the first point closes the path and ends it
            draft = closeDraft(draft)
            finished = true
          } else if (ev.mods.alt || touch) {
            draft = togglePoint(draft, dp.index)
            toggledIndex = touch ? dp.index : -1
          }
        }
      }
      if (finished) elem = writeDraft()
      drawnPress = null
      onRelease = 'none'
      if (!finished) {
        draftBefore = draft
        render(ctx)
        return undefined
      }
      clearSession(ctx)
      // the registry makes the new path's `created` its own (selection, mode, announce)
      return elem ? { created: elem } : undefined
    },

    holdsDraft: () => Boolean(draft),
    stepDraft,

    keyDown (ctx, ev) {
      if (ev.key === 'Enter' && draft) {
        finishOutsideGesture(ctx, false)
        return true
      }
      const remove = ev.key === 'Backspace' || ev.key === 'Delete'
      if (remove && draft && !drawnPress) {
        if (draft.points.length <= 1) return false
        draft = removeCurrent(draft)
        draftBefore = draft
        toggledIndex = -1
        render(ctx)
        return true
      }
      if (remove && !draft && !editPress) {
        const t = selectedTarget()
        const c = t && currentOn(t)
        if (!t || !c || t.subs[c.si].anchors.length < 3) return false
        const subs = clone(t.subs)
        curvatureRemove(subs[c.si], c.ai)
        svgCanvas.transact('Delete point', () => writePath(t, subs, 'Delete point'))
        cur = null
        placed = null
        svgCanvas.call('changed', [t.sel])
        render(ctx)
        return true
      }
      return false
    },

    cancel (ctx) {
      // Escape, a stray press or a mode switch took the press back (the transaction rolled its changes back): so goes its part
      // of the draft
      if (draft) draft = draftBefore
      drawnPress = null
      editPress = null
      onRelease = 'none'
      if (draft) render(ctx)
      else {
        // the current point goes with the escape; the selection and its nodes stay
        cur = null
        placed = null
        render(ctx)
      }
    }
  }

  svgCanvas.registerTool(tool)
}
