/**
 * The Pen tool (mode `path`), a registered tool (`tool-registry.ts`) over the pure draft in `pen-draft.ts`.
 *
 * A path is built over several presses. Each press is its own gesture (the registry opens its transaction and takes it back
 * when nothing changed), the draft between presses is the tool's session. The drawing in progress is a half-opacity
 * preview path with its anchors, handles and rubber band, all tool overlays outside `#svgcontent` (never saved, never in an
 * undo step: the drawing is not touched until the path is finished); the finishing press, Enter, or leaving the tool turns
 * the draft into the real path as ONE undo step.
 *
 * Interaction (VectorCraft's Pen, `crates/tools/src/pen.rs`, adapted):
 * - click: a corner anchor. Press-drag: a smooth one with symmetric handles. **Alt** while dragging freezes the incoming
 *   handle (only the outgoing one follows), **Space** moves the anchor with its handles, **Shift** constrains the angle.
 * - press the **first** anchor: closes the path (a drag shapes the closing curve). Press the **last** anchor: retracts its
 *   outgoing handle (a drag pulls a new one out); with no handle to retract, a click there ends the path open. A
 *   **double-click** or **Enter** ends it open too, and so do Escape and switching tools.
 * - **Alt** over a handle end / an anchor / a segment: the Anchor Point tool's gestures (move a handle alone, pull
 *   symmetric handles out, click a smooth anchor to make it a corner, drag a segment to bend it), on the path being drawn
 *   and on the selected path (one undo step each; the path is edited live inside the gesture).
 * - **Undo** (or Delete) while drawing takes back the last point, redo puts it back; the drawing's history is not touched
 *   until the path is finished.
 * - a drag that pulls a handle shows its length and angle beside it.
 * - **Shift**-press on the end of another open path: carries that path on, or (while drawing) joins the two.
 * - with a path selected and nothing being drawn, a click on one of its anchors deletes it and a click on a segment adds
 *   one there (Shift starts a new path instead).
 *
 * @module pen-tool
 * @license MIT
 */

import { NS } from './namespaces.ts'
import { assignAttributes } from './dom-utils.ts'
import { anchorsToD, hasOut } from './anchor-path.ts'
import { insertAnchor, removeAnchor } from './path-edit.ts'
import { nearestOnPath } from './path-cut.ts'
import { measureSegment, trimNumber } from './measure.ts'
import { removeIds } from './model/edit.ts'
import { findPenEnd, continuationD, drawnSubpath, joinDrawn, localD, mapPt } from './pen-continue.ts'
import { selectedPathTarget, drawingContainer } from './selected-path.ts'
import type { PathTarget } from './selected-path.ts'
import {
  pressStart, pressPlace, pressClose, pressRetract, pickConvert, pickReshape, dragPress, releaseClick, releaseDrag,
  constrain, draftD, rubberBandD, handleLines, pulledHandle
} from './pen-draft.ts'
import type { PenPress, PenMods } from './pen-draft.ts'
import type { PenEnd, Mat } from './pen-continue.ts'
import type { Anchor, Pt, SubPath } from './anchor-path.ts'
import type { ToolContext, ToolDef, ToolEvent } from './tool-registry.ts'
import type SvgCanvas from '../svgcanvas.ts'

/** Screen pixels within which a press picks an end, an anchor or a handle. */
const REACH_PX = 6
const PREVIEW_ID = 'pen_preview'
const INK = '#22C'

type Hint = 'close' | 'convert' | 'reshape' | 'join' | 'continue' | 'add' | 'delete'

/** What a press decided to do when its release comes (a finish switches modes, which a gesture in progress must not see). */
type OnRelease = 'none' | 'finish-open' | 'join'

const svgEl = (name: string, attrs: Record<string, string | number>): SVGElement => {
  const el = document.createElementNS(NS.SVG, name) as SVGElement
  assignAttributes(el, attrs)
  return el
}

/** Register the Pen as the tool of mode `path`. */
export const registerPenTool = (canvas: SvgCanvas): void => {
  const svgCanvas = canvas

  // ---- the session ---------------------------------------------------------------------------------------------------

  /** The path being drawn (in the space the tool's events come in), or null between paths. */
  let draft: SubPath | null = null
  /** The draft as it was before the press in progress: Escape mid-press takes that press back. */
  let draftBefore: SubPath | null = null
  /** What the press in progress picked. */
  let press: PenPress | null = null
  /** the pointer of the last hover: snapped, and where it really is */
  let pointed: { at: Pt, raw: Pt } | null = null
  let lastPointer: Pt = { x: 0, y: 0 }
  let onRelease: OnRelease = 'none'
  /** The press on the last anchor found nothing to retract: a click (no drag) ends the path there, as it always has */
  let endsOnClick = false
  let joinEnd: PenEnd | null = null
  /** The existing path the draft carries on: hidden while the draft stands in for it. */
  let continued: PenEnd | null = null
  /** The carried-on path's data as the Pen found it. */
  let continuedD: string | null = null
  /** The points undo took off the draft, for redo to put back (a new press forgets them). */
  let undone: Anchor[] = []
  let space = false
  let hover: Pt | null = null
  /** The press in progress has become a drag (its handle readout shows). */
  let dragged = false

  /**
   * An Alt gesture on the SELECTED path (no draft): the path is rewritten live inside the gesture's transaction, so Escape
   * takes it back and the release leaves one step. Points go through `toLocal` into the path's own space.
   */
  interface Editing {
    sel: Element
    subs: SubPath[]
    si: number
    press: PenPress
    /** the path as parsed, to tell an unchanged release from a change */
    d0: string
    label: string
    m: Mat | null
    toLocal: (p: Pt) => Pt
    last: Pt
  }
  let editing: Editing | null = null

  const zoom = (): number => svgCanvas.getZoom()
  const reach = (): number => REACH_PX / zoom()
  const container = (): Element | null => drawingContainer(svgCanvas)

  const mods = (ev: ToolEvent): PenMods => ({ shift: ev.mods.shift, alt: ev.mods.alt, space })
  const near = (a: Pt, b: Pt, tol = reach()): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= tol

  // ---- the open ends of other paths ------------------------------------------------------------------------------------

  const endAt = (p: Pt): PenEnd | null => {
    const carried = carriedElem()
    return findPenEnd(container(), p.x, p.y, reach(), carried ? [carried] : [])
  }

  /**
   * The carried-on path as the drawing holds it now. Null when there is none, or when a step from outside the Pen (Delete
   * from a menu, a History jump, a flip) removed or rewrote it: the drawing then leaves it alone and becomes its own path.
   * Looked up by id, and by its data too: a deleted path's id can be handed to the next new object.
   */
  const carriedElem = (): Element | null => {
    const el = continued ? svgCanvas.getElement(continued.elem.id) : null
    return el && el.getAttribute('d') === continuedD ? el : null
  }

  // ---- drawing the draft -------------------------------------------------------------------------------------------------

  /** The path as it will be drawn: the current style at half opacity, in the space the draft is in. */
  const previewPath = (d: string): Element | null => {
    const el = svgCanvas.buildElementFromJson({ element: 'path', curStyles: true, attr: { id: PREVIEW_ID, d } })
    if (el) assignAttributes(el, { 'pointer-events': 'none' })
    return el
  }

  /** Show the draft, its handles, the rubber band to `hover` and the ring on the anchor a press would close on. */
  const render = (ctx: ToolContext): void => {
    ctx.clearOverlays()
    if (!draft) {
      // an Alt gesture on the selected path: its nodes follow the drag, with the handle's readout
      if (editing) {
        const sp = editing.subs[editing.si]
        showNodes(ctx, editing.subs, editing.m)
        if (dragged) readout(ctx, sp, editing.press, editing.m)
      }
      return
    }
    const shown = previewPath(draftD(draft))
    if (shown) ctx.addOverlay(shown, 'drawing')
    const z = zoom()
    const px = (n: number): number => n / z
    const last = draft.anchors[draft.anchors.length - 1]
    // the segment a click would add
    if (hover && !press) {
      ctx.addOverlay(svgEl('path', { d: rubberBandD(draft, hover), fill: 'none', stroke: INK, 'stroke-width': px(1) }), 'drawing')
    }
    for (const [a, h] of handleLines(draft)) {
      // handles of the anchor being placed and of the last one show; the older ones stay out of the way
      if (a !== last.p && !(press && press.kind === 'handle')) continue
      ctx.addOverlay(svgEl('line', { x1: a.x, y1: a.y, x2: h.x, y2: h.y, stroke: INK, 'stroke-width': px(1) }), 'drawing')
      ctx.addOverlay(svgEl('circle', { cx: h.x, cy: h.y, r: px(3.5), fill: '#fff', stroke: INK, 'stroke-width': px(1) }), 'drawing')
    }
    draft.anchors.forEach((a, i) => {
      const isLast = i === draft!.anchors.length - 1
      const s = px(5)
      ctx.addOverlay(svgEl('rect', {
        x: a.p.x - s / 2, y: a.p.y - s / 2, width: s, height: s, fill: isLast ? INK : '#fff', stroke: INK, 'stroke-width': px(1)
      }), 'drawing')
    })
    const first = draft.anchors[0]
    if (hover && !press && draft.anchors.length > 1 && !draft.closed && near(hover, first.p)) {
      ctx.addOverlay(svgEl('circle', { cx: first.p.x, cy: first.p.y, r: px(7), fill: 'none', stroke: INK, 'stroke-width': px(1.5) }), 'drawing')
    }
    if (press && dragged) readout(ctx, draft, press, null)
  }

  /** The anchors and handles of a path that is not the draft (the selected one), in the space the overlay is drawn in. */
  const showNodes = (ctx: ToolContext, subs: SubPath[], m: Mat | null): void => {
    const z = zoom()
    const to = (p: Pt): Pt => (m ? mapPt(m, p) : p)
    for (const sp of subs) {
      for (const a of sp.anchors) {
        const p = to(a.p)
        for (const h of [a.hIn, a.hOut]) {
          if (h.x === a.p.x && h.y === a.p.y) continue
          const q = to(h)
          ctx.addOverlay(svgEl('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, stroke: INK, 'stroke-width': 1 / z }), 'drawing')
          ctx.addOverlay(svgEl('circle', { cx: q.x, cy: q.y, r: 3.5 / z, fill: '#fff', stroke: INK, 'stroke-width': 1 / z }), 'drawing')
        }
      }
      for (const a of sp.anchors) {
        const p = to(a.p)
        ctx.addOverlay(svgEl('rect', { x: p.x - 2.5 / z, y: p.y - 2.5 / z, width: 5 / z, height: 5 / z, fill: '#fff', stroke: INK, 'stroke-width': 1 / z }), 'drawing')
      }
    }
  }

  /** The length and angle of the handle a drag is pulling, beside its end (in the document's unit). */
  const readout = (ctx: ToolContext, sp: SubPath, pr: PenPress, m: Mat | null): void => {
    if (svgCanvas.getCurConfig().penReadout === false) return
    const pulled = pulledHandle(sp, pr)
    if (!pulled) return
    const unit = svgCanvas.getCurConfig().baseUnit || 'px'
    const toUnit = (v: number): number => (unit === 'px' ? v : Number(svgCanvas.convertUnit(v, unit)))
    const meas = measureSegment(pulled[0], pulled[1])
    const text = `${trimNumber(toUnit(meas.distance))} ${unit} · ${trimNumber(meas.angle, 1)}°`
    const z = zoom()
    const end = m ? mapPt(m, pulled[1]) : pulled[1]
    const size = 11 / z
    const w = text.length * size * 0.6 + 10 / z
    const x = end.x + 10 / z
    const y = end.y + 10 / z
    ctx.addOverlay(svgEl('rect', { x, y, width: w, height: size * 1.6, rx: 3 / z, fill: '#ffffff', 'fill-opacity': 0.92, stroke: INK, 'stroke-width': 1 / z }), 'drawing')
    const t = svgEl('text', { id: 'pen_handle_readout', x: x + 5 / z, y: y + size * 1.2, 'font-size': size, 'font-family': 'ui-monospace, Menlo, monospace', fill: '#1B1F24' })
    t.textContent = text
    ctx.addOverlay(t, 'drawing')
  }

  const ring = (ctx: ToolContext, p: Pt): void => {
    ctx.addOverlay(svgEl('circle', { id: 'pen_end_hint', cx: p.x, cy: p.y, r: 7 / zoom(), fill: 'none', stroke: INK, 'stroke-width': 1.5 / zoom() }), 'drawing')
  }

  // ---- finishing -------------------------------------------------------------------------------------------------------

  /** Forget the session: the carried-on path comes back, the cursor is the tool's own, the overlays go. */
  const clearSession = (ctx?: ToolContext): void => {
    draft = null
    draftBefore = null
    press = null
    onRelease = 'none'
    joinEnd = null
    hover = null
    dragged = false
    editing = null
    undone = []
    if (continued) {
      continued = null
      svgCanvas.interactionStyle.refresh()
    }
    svgCanvas.setCursorHint(null)
    ctx?.clearOverlays()
  }

  interface Result { elem: Element | null, created: boolean }

  /**
   * Write the draft into the drawing (inside an open transaction): the new path, or the path it carries on.
   * Nothing for fewer than two anchors.
   */
  const writeDraft = (ctx: ToolContext): Result => {
    const sp = draft
    if (!sp || sp.anchors.length < 2) return { elem: null, created: false }
    // Add Subpath: the loop becomes part of the path whose nodes are being edited
    const target = svgCanvas.pathActions.subpathTarget()
    if (target) {
      const d = localD(target, sp) ?? draftD(sp)
      ctx.relabel('Add subpath')
      svgCanvas.setElementAttributes('Add subpath', target, { d: `${target.getAttribute('d') ?? ''} ${d}`.trim() })
      return { elem: target, created: false }
    }
    // carried on and left with nothing added: the path is as it was
    if (continued && sp.anchors.length <= continued.subpath.anchors.length) return { elem: null, created: false }
    // a path deleted while it was carried on does not take the drawing with it: the whole drawing becomes a path of its own
    const survivor = carriedElem()
    if (survivor) {
      const d = localD(survivor, sp) ?? draftD(sp)
      ctx.relabel('Continue path')
      svgCanvas.setElementAttributes('Continue path', survivor, { d })
      return { elem: survivor, created: false }
    }
    const elem = svgCanvas.insertElementFromJson({
      element: 'path',
      curStyles: true,
      attr: { d: draftD(sp), opacity: String(svgCanvas.getStyle().opacity) }
    })
    return { elem, created: Boolean(elem) }
  }

  /** Give `end`'s path (or the carried-on one) the drawing's geometry joined to it, in one step. */
  const writeJoin = (ctx: ToolContext, end: PenEnd): Result => {
    const drawn = draft && drawnSubpath(draftD(draft))
    if (!drawn) return { elem: null, created: false }
    const carried = carriedElem()
    const { subpath, keepsDrawing } = joinDrawn(drawn, end, Boolean(carried))
    const survivor = keepsDrawing && carried ? carried : end.elem
    const absorbed = keepsDrawing ? [end.elem] : []
    const d = localD(survivor, subpath) ?? anchorsToD([subpath])
    const label = absorbed.length || (carried && survivor !== carried) ? 'Join paths' : 'Continue path'
    ctx.relabel(label)
    svgCanvas.setElementAttributes(label, survivor, { d })
    if (absorbed.length) svgCanvas.snapshotHistory.edit(label, (root) => removeIds(root, absorbed.map((el) => el.id)))
    return { elem: survivor, created: false }
  }

  /** What follows a finished path: it is selected, and the tool goes back to Select unless it is locked. */
  const afterFinish = (ctx: ToolContext, result: Result): void => {
    const { elem } = result
    if (!elem) return
    if (elem === svgCanvas.pathActions.subpathTarget()) {
      // back to editing the path's nodes, the new loop's last anchor selected
      svgCanvas.pathActions.toEditMode(elem)
      svgCanvas.getPathObj()?.selectPt()
      svgCanvas.call('changed', [elem])
      return
    }
    if (result.created) {
      svgCanvas.finishCreatedElement(elem, undefined, { keepOpacity: true })
      return
    }
    if (!svgCanvas.getToolLocked()) {
      svgCanvas.setMode('select')
      svgCanvas.selectOnly([elem], true)
    }
    svgCanvas.call('changed', [elem])
  }

  /** End the path with the key (Enter) or by leaving the tool: its own undo step, outside any gesture. */
  const finishOutsideGesture = (ctx: ToolContext, leaving: boolean): void => {
    if (!draft) return
    // leaving Add Subpath half-way drops the loop, as ever: the path being edited is not the Pen's to extend
    if (leaving && svgCanvas.pathActions.subpathTarget()) {
      clearSession(ctx)
      return
    }
    if (press) draft = draftBefore ?? draft
    let result: Result = { elem: null, created: false }
    // outside a gesture `ctx.relabel` has nothing to rename: the step takes its name from what the write says it did
    const tx = svgCanvas.beginTransaction('Draw path')
    try {
      result = writeDraft({ ...ctx, relabel: (label) => tx.relabel(label) })
      tx.commit()
    } catch (err) {
      tx.cancel()
      throw err
    }
    clearSession(ctx)
    if (leaving) {
      if (result.elem) svgCanvas.call(result.created ? 'elementInserted' : 'changed', [result.elem])
      return
    }
    afterFinish(ctx, result)
  }

  // ---- auto add / delete anchors ---------------------------------------------------------------------------------------------

  /** The selected path when the Pen may edit it (`selected-path.ts`), its points taken into its own space. */
  type Target = PathTarget
  const selectedTarget = (): Target | null => selectedPathTarget(svgCanvas, REACH_PX)

  /** The click edits on the selected path can be turned off (Preferences). */
  const autoEditOn = (): boolean => svgCanvas.getCurConfig().penAutoEdit !== false

  /**
   * A click on a selected path with nothing being drawn: on one of its anchors it deletes it, on a segment it adds one.
   * @returns whether the click was taken
   */
  const autoEdit = (ctx: ToolContext, p: Pt): boolean => {
    const t = autoEditOn() ? selectedTarget() : null
    if (!t) return false
    const local = t.toLocal(p)
    for (const sp of t.subs) {
      const i = sp.anchors.findIndex((a) => near(a.p, local, t.tol))
      if (i < 0) continue
      // a subpath of two anchors would be left with one: the press starts a new path there instead (a shared vertex)
      if (sp.anchors.length < 3 || !removeAnchor(sp, i)) return false
      ctx.relabel('Delete anchor')
      svgCanvas.setElementAttributes('Delete anchor', t.sel, { d: anchorsToD(t.subs) })
      svgCanvas.call('changed', [t.sel])
      return true
    }
    const spot = nearestOnPath(t.subs, local, t.tol)
    if (!spot) return false
    insertAnchor(t.subs[spot.sub], spot.seg, spot.t)
    ctx.relabel('Add anchor')
    svgCanvas.setElementAttributes('Add anchor', t.sel, { d: anchorsToD(t.subs) })
    svgCanvas.call('changed', [t.sel])
    return true
  }

  /** Would a click at `p` (nothing being drawn) add or delete an anchor of the selected path? Same test as `autoEdit`, no change. */
  const autoEditKind = (p: Pt): 'add' | 'delete' | null => {
    const t = autoEditOn() ? selectedTarget() : null
    if (!t) return null
    const local = t.toLocal(p)
    const onAnchor = t.subs.filter((sp) => sp.anchors.some((a) => near(a.p, local, t.tol)))
    if (onAnchor.length) return onAnchor.some((sp) => sp.anchors.length > 2) ? 'delete' : null
    return nearestOnPath(t.subs, local, t.tol) ? 'add' : null
  }

  // ---- Alt on the selected path: the Anchor Point tool ---------------------------------------------------------------------------------

  /** What Alt would grab on the selected path at `raw`: a handle end or an anchor first, then a segment. */
  const pickOnSelected = (t: Target, raw: Pt): { si: number, press: PenPress } | null => {
    const local = t.toLocal(raw)
    for (let si = 0; si < t.subs.length; si++) {
      const press = pickConvert(t.subs[si], local, t.tol)
      if (press) return { si, press }
    }
    for (let si = 0; si < t.subs.length; si++) {
      const press = pickReshape(t.subs[si], local, t.tol)
      if (press) return { si, press }
    }
    return null
  }

  /** Begin an Alt gesture on the selected path. @returns whether Alt had something to grab */
  const startEdit = (ev: ToolEvent): boolean => {
    const t = selectedTarget()
    if (!t) return false
    const picked = pickOnSelected(t, { x: ev.rawX, y: ev.rawY })
    if (!picked) return false
    const here = t.toLocal({ x: ev.x, y: ev.y })
    // a segment bends by how far the pointer goes from where it began, in the one space the drag is measured in
    const press: PenPress = picked.press.kind === 'bend' ? { ...picked.press, from: here } : picked.press
    const label = press.kind === 'bend' ? 'Reshape segment' : press.kind === 'handle' ? 'Move handle' : 'Pull handles'
    editing = { sel: t.sel, subs: t.subs, si: picked.si, press, d0: anchorsToD(t.subs), label, m: t.m, toLocal: t.toLocal, last: here }
    return true
  }

  const writeEdit = (e: Editing): void => {
    svgCanvas.setElementAttributes(e.label, e.sel, { d: anchorsToD(e.subs) })
  }

  // ---- the press ---------------------------------------------------------------------------------------------------------------

  const begin = (ctx: ToolContext, ev: ToolEvent): void => {
    const p = { x: ev.x, y: ev.y }
    const raw = { x: ev.rawX, y: ev.rawY }
    lastPointer = p
    onRelease = 'none'
    endsOnClick = false
    dragged = false
    editing = null
    draftBefore = draft
    undone = []

    if (!draft) {
      const adding = Boolean(svgCanvas.pathActions.subpathTarget())
      // Shift on the end of an open path carries that path on
      const end = ev.mods.shift && !adding ? endAt(raw) : null
      if (end) {
        continued = end
        continuedD = end.elem.getAttribute('d')
        const sp = drawnSubpath(continuationD(end))
        draft = sp
        svgCanvas.interactionStyle.mark('pen-continued', () => {
          const carried = carriedElem()
          return carried ? [carried] : []
        }, 'display: none')
        press = null
        return
      }
      if (ev.mods.alt && !adding && startEdit(ev)) return
      if (!ev.mods.shift && !adding && autoEdit(ctx, raw)) return
      const started = pressStart(p)
      draft = started.draft
      press = started.press
      return
    }

    // a double-click ends the path open (its first click just placed or retracted at this very spot)
    if (ev.event.detail >= 2) {
      onRelease = 'finish-open'
      press = null
      return
    }

    if (ev.mods.alt) {
      const picked = pickConvert(draft, raw, reach())
      if (picked) {
        press = picked
        return
      }
      const bend = pickReshape(draft, raw, reach())
      if (bend) {
        press = bend.kind === 'bend' ? { ...bend, from: p } : bend
        return
      }
    }

    const first = draft.anchors[0]
    const last = draft.anchors[draft.anchors.length - 1]
    const dFirst = draft.anchors.length > 1 ? Math.hypot(raw.x - first.p.x, raw.y - first.p.y) : Infinity
    const dLast = Math.hypot(raw.x - last.p.x, raw.y - last.p.y)
    // the nearest of the two ends wins; where they coincide the first one closes
    if (dFirst <= reach() && dFirst <= dLast) {
      const closing = pressClose(draft)
      if (closing) {
        draft = closing.draft
        press = closing.press
        return
      }
    }
    if (dLast <= reach()) {
      endsOnClick = !hasOut(last)
      const retracted = pressRetract(draft)
      draft = retracted.draft
      press = retracted.press
      return
    }

    // Shift on the end of another open path joins the drawing to it, once the press is released
    const other = ev.mods.shift ? endAt(raw) : null
    if (other) {
      joinEnd = other
      onRelease = 'join'
      press = null
      return
    }

    const at = ev.mods.shift ? constrain(last.p, p) : p
    const placed = pressPlace(draft, at)
    draft = placed.draft
    press = placed.press
    lastPointer = at
  }

  // ---- taking points back --------------------------------------------------------------------------------------------------

  /**
   * Undo takes the last point off the draft and redo puts it back. With nothing of its own left (one anchor, or a carried-on
   * path as it was) the draft is let go, so the next undo is the drawing's. A press under way keeps its point.
   */
  const stepDraft = (ctx: ToolContext, redo: boolean): void => {
    if (!draft || press || onRelease !== 'none') return
    if (redo) {
      const back = undone.pop()
      if (!back) return
      draft = { ...draft, anchors: [...draft.anchors, back] }
    } else if (draft.anchors.length > (continued ? continued.subpath.anchors.length : 1)) {
      undone.push(draft.anchors[draft.anchors.length - 1])
      draft = { ...draft, anchors: draft.anchors.slice(0, -1) }
    } else {
      clearSession(ctx)
      return
    }
    draftBefore = draft
    render(ctx)
  }

  /** Where the rubber band ends: what a press there would place, so Shift turns it as the press turns the anchor. */
  const aimHover = (shift: boolean): void => {
    if (!pointed) return
    const last = draft?.anchors[draft.anchors.length - 1]
    // (an end of another path is joined where it is, as the press does)
    hover = shift && last && !endAt(pointed.raw) ? constrain(last.p, pointed.at) : pointed.at
  }

  // ---- hints ---------------------------------------------------------------------------------------------------------------------

  const hintAt = (ctx: ToolContext, ev: ToolEvent): Hint | null => {
    const raw = { x: ev.rawX, y: ev.rawY }
    if (draft) {
      if (ev.mods.alt) {
        if (pickConvert(draft, raw, reach())) return 'convert'
        if (pickReshape(draft, raw, reach())) return 'reshape'
      }
      const first = draft.anchors[0]
      const last = draft.anchors[draft.anchors.length - 1]
      const dFirst = draft.anchors.length > 1 ? Math.hypot(raw.x - first.p.x, raw.y - first.p.y) : Infinity
      const dLast = Math.hypot(raw.x - last.p.x, raw.y - last.p.y)
      if (dFirst <= reach() && dFirst <= dLast) return 'close'
      if (dLast <= reach()) return 'convert'
      if (ev.mods.shift) {
        const other = endAt(raw)
        if (other) {
          ring(ctx, other.point)
          return 'join'
        }
      }
      return null
    }
    if (svgCanvas.pathActions.subpathTarget()) return null // Add Subpath only draws a new loop
    if (ev.mods.alt) {
      // Alt on the selected path: its nodes show, and the cursor says what a press grabs
      const t = selectedTarget()
      if (t) {
        showNodes(ctx, t.subs, t.m)
        const picked = pickOnSelected(t, raw)
        if (picked) return picked.press.kind === 'bend' ? 'reshape' : 'convert'
      }
      return null
    }
    if (ev.mods.shift) {
      const end = endAt(raw)
      if (end) {
        ring(ctx, end.point)
        return 'continue'
      }
      return null
    }
    return autoEditKind(raw)
  }

  // ---- the tool ----------------------------------------------------------------------------------------------------------------------

  const tool: ToolDef = {
    id: 'path',
    undoLabel: 'Draw path',
    wantsHover: true, // the rubber band follows the pointer between presses
    snap: true, // anchors snap to other objects' anchors, boxes and the page, with guides
    keepOverlays: true, // the draft's handles stay up between presses; the tool redraws and clears them itself
    keepOpacity: true, // the new path takes the style's opacity through its own attributes
    // construction angles run from the draft's last anchor (nothing before the first press)
    snapFrom: () => {
      const last = draft?.anchors[draft.anchors.length - 1]
      return last ? { x: last.p.x, y: last.p.y } : null
    },

    activate (ctx) {
      clearSession(ctx)
      space = false
    },

    // a draft belongs to the drawing it was placed on: gone with it, never written
    discard (ctx) {
      clearSession(ctx)
    },

    deactivate (ctx) {
      finishOutsideGesture(ctx, true)
      clearSession(ctx)
      space = false
    },

    pointerDown (ctx, ev) {
      begin(ctx, ev)
      render(ctx)
    },

    pointerMove (ctx, ev) {
      if (editing) {
        const e = editing
        const here = e.toLocal({ x: ev.x, y: ev.y })
        const from = e.last
        e.last = here
        if (!ev.dragging) return
        dragged = true
        const out = dragPress(e.subs[e.si], e.press, here, from, mods(ev))
        e.subs[e.si] = out.draft
        e.press = out.press
        writeEdit(e)
        render(ctx)
        return
      }
      // no button down: a hover
      if (!press && !svgCanvas.activeGesture()) {
        pointed = { at: { x: ev.x, y: ev.y }, raw: { x: ev.rawX, y: ev.rawY } }
        aimHover(ev.mods.shift)
        render(ctx)
        // the ring marks an end a press would use; the cursor says what the press would do
        svgCanvas.setCursorHint(hintAt(ctx, ev))
        return
      }
      if (!draft || !press) return
      const here = { x: ev.x, y: ev.y }
      const from = lastPointer
      // follows the pointer before the drag starts too, so Space pressed inside the threshold moves the anchor by the next move only
      lastPointer = here
      // a press is a drag only past the threshold every tool's press uses
      if (!ev.dragging) return
      dragged = true
      const out = dragPress(draft, press, here, from, mods(ev))
      draft = out.draft
      press = out.press
      render(ctx)
    },

    pointerUp (ctx, ev) {
      if (editing) {
        const e = editing
        editing = null
        dragged = false
        e.subs[e.si] = ev.dragging ? releaseDrag(e.subs[e.si], e.press) : releaseClick(e.subs[e.si], e.press)
        // a click on a smooth anchor turns it into a corner
        if (!ev.dragging && e.press.kind === 'pull') e.label = 'Convert anchor'
        if (ev.dragging || anchorsToD(e.subs) !== e.d0) {
          ctx.relabel(e.label)
          writeEdit(e)
          svgCanvas.call('changed', [e.sel])
        }
        ctx.clearOverlays()
        return undefined
      }
      dragged = false
      let result: Result | null = null
      if (onRelease === 'join' && joinEnd) {
        result = writeJoin(ctx, joinEnd)
      } else if (onRelease === 'finish-open' || (ev.event.detail >= 2 && draft)) {
        // a double-click, however the browser numbers the press: its second release is counted too
        result = writeDraft(ctx)
      } else if (draft && press) {
        draft = ev.dragging ? releaseDrag(draft, press) : releaseClick(draft, press)
        // a press on the first anchor that closed the path ends it
        if (press.kind === 'close' && draft.closed) result = writeDraft(ctx)
        // a click on a last anchor with no handle to retract ends the path there
        else if (press.kind === 'retract' && endsOnClick && !ev.dragging) result = writeDraft(ctx)
      }
      press = null
      onRelease = 'none'
      endsOnClick = false
      if (!result) {
        draftBefore = draft
        // a one-anchor path whose first press ended in a click shows its anchor; nothing is recorded yet
        render(ctx)
        return
      }
      joinEnd = null
      clearSession(ctx)
      // the registry makes a new path's `created` its own (selection, mode, announce); a carried-on one is selected here
      if (result.created && result.elem) return { created: result.elem }
      if (result.elem) afterFinish(ctx, result)
      return undefined
    },

    holdsDraft: () => Boolean(draft),
    stepDraft,

    keyDown (ctx, ev) {
      // Shift pressed with the pointer at rest turns the rubber band at once (not taken: it is a modifier)
      if (ev.key === 'Shift') {
        if (hover && draft) { aimHover(true); render(ctx) }
        return false
      }
      // as in the Curvature tool: while drawing, Delete takes back a point, never the selected object
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && draft) {
        stepDraft(ctx, false)
        return true
      }
      if (ev.code === 'Space') {
        // Space moves the anchor being placed; with no press under way it stays the pan key
        if (!press) return false
        space = true
        return true
      }
      if (ev.key === 'Enter' && draft) {
        finishOutsideGesture(ctx, false)
        return true
      }
      return false
    },

    keyUp (ctx, ev) {
      if (ev.code === 'Space') space = false
      if (ev.key === 'Shift' && hover && draft) { aimHover(false); render(ctx) }
    },

    blur () {
      space = false
    },

    cancel (ctx) {
      // Escape, a stray press or a mode switch took the press back (the transaction rolled its changes back): so goes its
      // part of the draft
      if (draft) draft = draftBefore
      press = null
      editing = null
      dragged = false
      onRelease = 'none'
      if (draft) render(ctx)
      else clearSession(ctx)
    }
  }

  svgCanvas.registerTool(tool)
}
