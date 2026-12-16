/**
 * Selection mode (`select`/`multiselect`) mouse handlers, extracted from the
 * `select`/`multiselect` cases of `event.js`'s mouseDown/mouseMove/mouseUp
 * switches. This is the highest-traffic mode family: drag-move with
 * proportion/smart-guide snapping, rubber-band multiselect, and the mouseUp
 * property-capture + transform-consolidation tail shared (via fallthrough in
 * the original switch) by `resize` and `multiselect` as well as `select`
 * itself.
 *
 * A press in select mode begins a gesture on the gesture session (core/gesture-session.ts, roadmap R9): a `move` on an
 * element (its state, `MoveState`, on it) or a `marquee` on empty canvas (`MarqueeState`), each with one transaction for its
 * undo step (a click commits nothing); `event.ts` commits it after the release body. Escape, a mode switch, a new press, a
 * lost focus or a context menu roll it back with its selection, and the state goes with it.
 * @module event-select
 * @license MIT
 */
import { assignAttributes, consolidateRotationFirst, consolidateTransformList, getRotationAngle, normalTransform, restoreTransformAttr } from './dom-utils.ts'
import { getTransformList, hasMatrixTransform, transformListToTransform } from './math.ts'
import { proportionLines } from './proportions.ts'
import { collectSnapTargets, collectPointTargets, snapMovingBBox, findEqualSpacing, snapPoint } from './smart-guides.ts'
import { findGrab, snappingSuspended } from './grab-snap.ts'
import { getAlignBoxOf } from './align-box.ts'
import { toCurrentGroupLocalDelta } from './event-group-context.ts'
import { isDrag } from './pointer-intent.ts'
import { dragReadsRightward, marqueeEncloses, marqueeSelection, normalizeMarqueeMode } from './hit.ts'
import { hidesRotation, rotationFirst } from './rotation-first.ts'
import * as hstry from './history.js'
import { parseMatrix } from './model/matrix.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBox } from '../svgcanvas.ts'
import type { Gesture } from './gesture-session.ts'
import type { DragEntry } from './model-commands.ts'
import type { SnapTarget, DrawSnapTargets, Pt } from './smart-guides.ts'

const { BatchCommand, ChangeElementCommand } = hstry

/** What a drag of the selection keeps from its press to its release. */
export interface MoveState {
  /** Alt was down at the press: the drag clones the selection once it passes the click / drag threshold */
  clone: boolean
  /** what the release selects if the press never became a drag (the topmost element a covered selection was preferred
   * over, or the clicked member of a multi-selection; event.ts mouseDown) */
  clickSelect: Element | null
  /** the first movement has happened: the start transforms are taken and the dummy translates are in (or the plan decided) */
  begun: boolean
  /** each dragged element's transform before the drag (what its undo goes back to) */
  startTransforms: Map<Element, string> | null
  /** a drag shown through the model (core/model-commands.ts `dragPlan`): what each element's transform amounts to */
  plan: Map<Element, DragEntry> | null
  /** the selection's box at the first movement: what proportion and smart snapping test */
  startBBox: BBox | null
  /** the pointer has moved past the click / drag threshold */
  moved: boolean
  /** the delta transformAgain repeats once the drag is committed */
  pending: { dx: number, dy: number } | null
  /** what smart snapping snaps to, collected at its first use */
  snapTargets: SnapTarget[] | null
  /** the point the press took the selection by (an anchor or the centre), `null` when it took hold of nothing in particular, `undefined` before the drag begins (core/grab-snap.ts) */
  grab?: Pt | null
  /** what the grabbed point snaps to (anchors, box points and lines, guides, the page), collected at its first use */
  pointTargets?: DrawSnapTargets | null
  /** Cmd / Ctrl was already down at the press: it is part of the gesture, not a request to lift snapping */
  modAtPress?: boolean
}

/** What a rubber-band selection keeps from its press to its release. */
export interface MarqueeState {
  /** the band has spanned more than the click / drag threshold */
  moved: boolean
  /** what was selected when the press went down: a Shift marquee flips what it takes against it, any other starts clean */
  base: Element[]
  /** Shift at the press: the objects the band takes leave the selection if they were in it, else join it */
  toggle: boolean
  /** the E key was pressed an odd number of times during the drag: the rule the mode gives is reversed (core/hit.ts) */
  inverted: boolean
  /** the drag reads left to right on screen (it keeps its last reading inside the dead zone at the press) */
  rightward: boolean
  /** where the press went down on screen, for the drag direction */
  startClientX: number
}

/** The drag data the shared release body bakes from: the move gesture's, or the resize gesture's. */
export interface DragBake {
  startTransforms: Map<Element, string> | null
  plan: Map<Element, DragEntry> | null
  /** a resize: the press became a drag (a grip pressed without one has nothing to bake) */
  dragging?: boolean
}

interface DownContext {
  mouseTarget: Element
  svgRoot: SVGSVGElement
  rightClick: boolean
  selectedElements: Element[]
  zoom: number
  /** what the release selects if the press does not become a drag (event.ts) */
  clickSelect: Element | null
}
interface MoveContext { selectedElements: Element[], selected: Element | null, x: number, y: number, zoom: number, svgRoot: SVGSVGElement }
interface MultiselectContext { selectedElements: Element[], realX: number, realY: number, zoom: number }
interface UpContext {
  selectedElements: Element[]
  operationMode: string
  pendingMove: { dx: number, dy: number } | null | undefined
  tempJustSelected: Element | null
  /** the press moved far enough to count as a drag */
  moved: boolean
  /** what a press that did not move selects (`MoveState.clickSelect`) */
  clickSelect: Element | null
  /** what the release bakes (the gesture's start transforms and model plan), or null */
  drag: DragBake | null
}

/**
 * Whether an element's transform turns or skews it (a `rotate()` item, or a matrix whose result is not axis-aligned): such a
 * list must not be collapsed into one matrix for recalculateDimensions, which bakes a lone matrix into the geometry and reads
 * its cos / sin as a scale. A translation in front (the drag's) does not change the answer.
 */
const turnsOrSkews = (el: Element): boolean => {
  if (getRotationAngle(el)) return true
  const m = transformListToTransform(getTransformList(el)).matrix
  return Math.abs(m.b) > 1e-9 || Math.abs(m.c) > 1e-9
}

// update the dummy transform in our transform list
// to be a translate. We need to check if there was a transformation
// to avoid loosing it
const updateTransformList = (svgRoot: SVGSVGElement, element: Element, dx: number, dy: number): void => {
  const xform = svgRoot.createSVGTransform()
  xform.setTranslate(dx, dy)
  const tlist = getTransformList(element)
  if (!tlist) { return }
  if (tlist.numberOfItems) {
    const firstItem = tlist.getItem(0)
    if (firstItem.type === 2) { // SVG_TRANSFORM_TRANSLATE = 2
      tlist.replaceItem(xform, 0)
    } else {
      tlist.insertItemBefore(xform, 0)
    }
  } else {
    tlist.appendItem(xform)
  }
}

/**
 * Reentrant init: each SvgCanvas instance gets its own copy of these
 * handlers, closed over its own `svgCanvas`.
 */
export const init = (canvas: SvgCanvas): {
  down: (evt: MouseEvent, ctx: DownContext) => void
  move: (evt: MouseEvent, ctx: MoveContext) => void
  multiselectMove: (evt: MouseEvent, ctx: MultiselectContext) => void
  up: (evt: MouseEvent, ctx: UpContext) => void
  /** The drag of the selection in progress, or null. */
  currentMove: () => Gesture<MoveState> | null
  /** The rubber-band selection in progress, or null. */
  currentMarquee: () => Gesture<MarqueeState> | null
  /** The E key during a marquee: swap the rule it takes by (touching / enclosed); false when no marquee is under way. */
  invertMarquee: () => boolean
} => {
  const svgCanvas = canvas

  const currentMove = (): Gesture<MoveState> | null => {
    const g = svgCanvas.activeGesture()
    return g?.kind === 'move' ? g as Gesture<MoveState> : null
  }
  const currentMarquee = (): Gesture<MarqueeState> | null => {
    const g = svgCanvas.activeGesture()
    return g?.kind === 'marquee' ? g as Gesture<MarqueeState> : null
  }

  /** Restate a transform list that hides its turn (a `rotate()` behind other items, a turn inside a matrix) as
   * `rotate(angle cx cy)` then the rest. An element without an id stays as it is. */
  const restateTurnFirst = (el: Element): void => {
    const tlist = getTransformList(el)
    const box = (el as SVGGraphicsElement).getBBox?.()
    if (!tlist || !box || !hidesRotation([...Array(tlist.numberOfItems).keys()].map((i) => tlist.getItem(i)))) return
    const value = rotationFirst(transformListToTransform(tlist).matrix,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 }, getRotationAngle(el))
    svgCanvas.setElementsAttributes('position', [{ el, attrs: { transform: value || null } }])
  }

  /**
   * Put the selection where the band says: what the band takes under the rule in force (the mode, the E key, the drag's
   * direction), flipped against the selection at the press when Shift began it. The band says which rule it is (`data-rule`).
   */
  const applyMarquee = (state: MarqueeState): void => {
    const enclosed = marqueeEncloses(normalizeMarqueeMode(svgCanvas.getCurConfig().marqueeMode), state.inverted, state.rightward)
    svgCanvas.getRubberBox()?.setAttribute('data-rule', enclosed ? 'enclose' : 'touch')
    const taken = svgCanvas.getIntersectionList(undefined, { enclosed }) ?? []
    const want = new Set(marqueeSelection(state.base, taken, state.toggle))
    const have = svgCanvas.getSelectedElements().filter((el): el is Element => Boolean(el))
    const drop = have.filter((el) => !want.has(el))
    const add = [...want].filter((el) => !have.includes(el))
    if (drop.length) svgCanvas.removeFromSelection(drop)
    if (add.length) svgCanvas.addToSelection(add)
  }

  /** The E key during a drag: the band takes what the other rule would (touching or enclosed). */
  const invertMarquee = (): boolean => {
    const gesture = currentMarquee()
    if (!gesture) return false
    gesture.state.inverted = !gesture.state.inverted
    if (gesture.state.moved) applyMarquee(gesture.state)
    return true
  }

  /** The rubber band goes when its gesture ends (released or rolled back). */
  const hideRubberBand = (): void => {
    const box = svgCanvas.getRubberBox()
    if (!box) return
    box.setAttribute('display', 'none')
    svgCanvas.setCurBBoxes([])
  }

  /** The guides a drag shows, and the selection boxes, go back with a rolled-back gesture. */
  const clearDragOverlays = (): void => {
    svgCanvas.showSnapGuides?.(null)
    svgCanvas.showSmartGuides?.(null)
    svgCanvas.dragLiveMoveDelta = undefined
  }

  const down = (evt: MouseEvent, ctx: DownContext): void => {
    const { mouseTarget, svgRoot, rightClick, selectedElements, zoom, clickSelect } = ctx
    svgCanvas.setStarted(true)
    svgCanvas.setCurrentResizeMode('none')
    if (rightClick) { svgCanvas.setStarted(false) }

    // The gesture begins before the press changes the selection, so a roll-back puts the selection back too. A right-click
    // is not a gesture: it keeps the selection for the context menu.
    if (!rightClick && mouseTarget !== svgRoot) {
      const state: MoveState = {
        // Alt-drag duplicates: only armed here, the clone happens in move() once the drag passes the threshold
        clone: evt.altKey,
        clickSelect,
        begun: false,
        startTransforms: null,
        plan: null,
        startBBox: null,
        moved: false,
        pending: null,
        snapTargets: null,
        modAtPress: evt.metaKey || evt.ctrlKey
      }
      svgCanvas.beginGesture<MoveState>('move', {
        state,
        label: 'position',
        onCancel: () => {
          clearDragOverlays()
          svgCanvas.setStarted(false)
          svgCanvas.setJustSelected(null) // the release that reads it is not coming
          svgCanvas.setCurrentMode('select')
          for (const el of svgCanvas.getSelectedElements()) if (el) svgCanvas.selectorManager.requestSelector(el).resize()
          svgCanvas.updateGroupSelector()
        }
      })
    } else if (!rightClick) {
      svgCanvas.beginGesture<MarqueeState>('marquee', {
        state: {
          moved: false,
          base: evt.shiftKey ? selectedElements.filter((el): el is Element => Boolean(el)) : [],
          toggle: evt.shiftKey,
          inverted: false,
          rightward: false,
          startClientX: evt.clientX
        },
        label: 'select',
        onCancel: () => {
          svgCanvas.setStarted(false)
          hideRubberBand()
          svgCanvas.setCurrentMode('select')
        }
      })
    }

    if (mouseTarget !== svgRoot) {
      // On right-click with an existing selection, keep that selection so the
      // context menu acts on the already-selected element(s) instead of
      // grabbing whatever unselected element happens to be under the cursor.
      const keepSelectionForRightClick =
        rightClick && selectedElements.filter(Boolean).length > 0
      // if this element is not yet selected, clear selection and select it
      if (!selectedElements.includes(mouseTarget) && !keepSelectionForRightClick) {
        // only clear selection if shift is not pressed (otherwise, add
        // element to selection)
        if (!evt.shiftKey) {
          // No need to do the call here as it will be done on addToSelection
          svgCanvas.clearSelection(true)
        }
        svgCanvas.addToSelection([mouseTarget])
        svgCanvas.setJustSelected(mouseTarget)
        svgCanvas.pathActions.clear()
      }
      // else if it's a path, go into pathedit mode in mouseup

      // Note: Dummy transform insertion moved to mouseMove to avoid triggering
      // recalculateDimensions on simple clicks. The dummy transform is only needed
      // when actually starting a drag operation.
    } else if (!rightClick) {
      // A Shift marquee keeps the selection it started from (it flips what it takes against it)
      if (!evt.shiftKey) svgCanvas.clearSelection()
      // Clicking empty canvas deselects, same as clicking a different element
      // above (which does call this). Without it, pathActions' double-click
      // arming state (#currentPath) keeps pointing at whatever path was
      // selected before this click — a later click on an unrelated path can
      // then match it by stale identity and jump straight into that unrelated
      // path's node-edit mode instead of arming for a real double-click.
      svgCanvas.pathActions.clear()
      svgCanvas.setCurrentMode('multiselect')
      if (!svgCanvas.getRubberBox()) {
        svgCanvas.setRubberBox(svgCanvas.selectorManager.getRubberBandBox())
      }
      svgCanvas.setRStartX(svgCanvas.getRStartX() * zoom)
      svgCanvas.setRStartY(svgCanvas.getRStartY() * zoom)

      assignAttributes(svgCanvas.requireRubberBox(), {
        x: svgCanvas.getRStartX(),
        y: svgCanvas.getRStartY(),
        width: 0,
        height: 0,
        display: 'inline'
      }, 100)
    }
  }

  const move = (evt: MouseEvent, ctx: MoveContext): void => {
    const gesture = currentMove()
    if (!gesture) return
    const { state } = gesture
    const { selectedElements, selected, zoom, svgRoot } = ctx
    const { x, y } = ctx
    // Alt-drag-to-duplicate: only clone once the press is a drag
    // (core/pointer-intent.ts), the test used below to gate an ordinary drag actually moving the
    // selection -- not on the mere first mousemove tick after an alt+
    // mousedown, and not at mousedown itself. event.js's mouseDownEventImpl
    // only arms the intent (`MoveState.clone`); cloning unconditionally
    // right there used to stamp an invisible duplicate (offset 0,0, sitting
    // exactly on top of the original) on a plain alt+click that never
    // actually dragged, or on any mousedown where the browser/OS misreports
    // a stale altKey:true. Checked before the dummy-transform insertion below
    // so a clone that never happens doesn't leave a stray no-op transform
    // stacked on the original; while armed and still under threshold this
    // returns early every tick, touching nothing.
    if (state.clone && selectedElements.length > 0) {
      if (!isDrag((x - svgCanvas.getStartX()) * zoom, (y - svgCanvas.getStartY()) * zoom)) {
        return
      }
      state.clone = false
      // the clone and its move are one step: the gesture's
      gesture.relabel('Clone Elements')
      svgCanvas.cloneSelectedElements(0, 0)
      return
    }

    // The selection moves only once the press is a drag (core/pointer-intent.ts: DRAG_PX screen px from where it went
    // down, at any zoom), so selecting does not nudge it: until then nothing is touched, not even the drag's set-up below
    // (a press that never becomes a drag leaves the drawing as it was). Measured from the press, before snapping and the
    // Shift lock shift the delta.
    state.moved ||= isDrag((x - svgCanvas.getStartX()) * zoom, (y - svgCanvas.getStartY()) * zoom)
    if (!state.moved) return

    // Insert dummy transform on the drag's first move, not on click.
    // This avoids creating multiple transforms that trigger unwanted flattening.
    if (!state.begun && selectedElements.length > 0) {
      // Store original transforms BEFORE adding the drag transform (for undo)
      state.startTransforms = new Map()
      state.plan = svgCanvas.dragPlan(selectedElements.filter(Boolean), true)
      for (const selectedElement of selectedElements) {
        if (!selectedElement) { continue }
        // Capture the transform attribute before we modify it. The drag's translate goes in front of one matrix, unless
        // that matrix would turn or skew: the release bakes the move with recalculateDimensions, which reads a lone matrix's
        // cos / sin as a scale (a text's turn dropped, its font size shrunk). A turned list is restated rotation-first
        // instead (core/rotation-first.ts), the form recalculateDimensions moves a turned shape in; as the rotate gesture
        // does, on the model, in the gesture's step.
        if (!state.plan) {
          if (turnsOrSkews(selectedElement)) restateTurnFirst(selectedElement)
          else consolidateTransformList(selectedElement)
        }
        state.startTransforms.set(selectedElement, selectedElement.getAttribute('transform') || '')
        if (state.plan) continue // shown through the model: no transform is put on the element
        const slist = getTransformList(selectedElement)
        if (!slist) { continue }
        if (slist.numberOfItems) {
          slist.insertItemBefore(svgRoot.createSVGTransform(), 0)
        } else {
          slist.appendItem(svgRoot.createSVGTransform())
        }
      }
      state.begun = true
      // Snapshot the selection bbox at drag start so proportion snapping can
      // test edge/center positions against the candidate (post-delta) bbox.
      // (a group with an alignment box snaps by that child, core/align-box.ts)
      state.startBBox = getAlignBoxOf(svgCanvas, selectedElements.filter(Boolean))
      // What the press took the selection by, if it took hold of an anchor or the centre point (core/grab-snap.ts)
      const bb = state.startBBox
      state.grab = findGrab(selectedElements.filter(Boolean), { x: svgCanvas.getRStartX(), y: svgCanvas.getRStartY() },
        bb ? { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 } : null, 8 / zoom)
    }
    // we temporarily use a translate on the element(s) being dragged
    // this transform is removed upon mousing up and the element is
    // relocated to the new location
    if (selected) {
      let dx = x - svgCanvas.getStartX()
      let dy = y - svgCanvas.getStartY()
      if (svgCanvas.getCurConfig().gridSnapping) {
        ({ x: dx, y: dy } = svgCanvas.snapPointToGrid(dx, dy))
      }
      // Wireframe proportion snapping: align the moving selection's edges or
      // center to the canvas proportion lines (x = w·f, y = h·f). On a match,
      // ask the markers extension to draw a guide line in the marker's color.
      if (svgCanvas.getCurConfig().wireframeSnapping && state.startBBox) {
        const res = svgCanvas.getResolution()
        const tol = 8 / zoom // ~8 screen px
        const bb = state.startBBox
        const snapAxis = (lines: Array<{ pos: number, color: string }>, refs: number[]): { delta: number, pos: number, color: string } | null => {
          let best: { delta: number, pos: number, color: string } | null = null
          for (const ln of lines) {
            for (const r of refs) {
              const d = ln.pos - r
              if (Math.abs(d) <= tol && (best === null || Math.abs(d) < Math.abs(best.delta))) {
                best = { delta: d, pos: ln.pos, color: ln.color }
              }
            }
          }
          return best
        }
        const sx = snapAxis(proportionLines(res.w), [bb.x + dx, bb.x + dx + bb.width / 2, bb.x + dx + bb.width])
        const sy = snapAxis(proportionLines(res.h), [bb.y + dy, bb.y + dy + bb.height / 2, bb.y + dy + bb.height])
        if (sx) dx += sx.delta
        if (sy) dy += sy.delta
        svgCanvas.showSnapGuides?.({ x: sx, y: sy })
      }
      // Snapping lifts while Cmd / Ctrl is held, if it went down after the press (so a Cmd-drag that began with the key down
      // keeps snapping, and a held key never changes what a drag began as).
      const snapOn = svgCanvas.getCurConfig().smartSnapping !== false && !svgCanvas.getCurrentGroup() &&
        !snappingSuspended(evt, Boolean(state.modAtPress))
      // A drag that took hold of an anchor or the centre snaps that point onto other objects' anchors, box points and
      // lines, ruler guides and the page; the box-edge guides below serve a drag that took hold of nothing. (Skipped with
      // grid snapping on: the grid decides, as it does for drawing.)
      let grabbed = false
      if (snapOn && state.grab && !svgCanvas.getCurConfig().gridSnapping) {
        state.pointTargets ??= collectPointTargets(svgCanvas, selectedElements)
        const at = { x: state.grab.x + dx, y: state.grab.y + dy }
        const hit = snapPoint(at, state.pointTargets, 8 / zoom)
        // a grab by the centre takes only a point (an anchor or a box point): its lines would drown the edge guides every drag has
        const byCentre = Boolean(state.startBBox) && state.grab.x === state.startBBox!.x + state.startBBox!.width / 2 && state.grab.y === state.startBBox!.y + state.startBBox!.height / 2
        if (hit.point || (!byCentre && (hit.xLine || hit.yLine))) {
          grabbed = true
          dx += hit.x - at.x
          dy += hit.y - at.y
          svgCanvas.showDrawGuides?.({ at: { x: hit.x, y: hit.y }, ...hit })
        }
      }
      // Smart object-to-object snapping: align the moving selection's
      // edges/centers to other elements' edges/centers (or the page), and
      // snap to the midpoint between its two nearest neighbors (equal
      // spacing). Skipped inside a group context — bboxes of children of a
      // transformed group are not in content space.
      if (snapOn && !grabbed && state.startBBox) {
        state.snapTargets ??= collectSnapTargets(svgCanvas, selectedElements)
        const tol = 8 / zoom // ~8 screen px
        const bb = state.startBBox
        const snap = snapMovingBBox(bb, dx, dy, state.snapTargets, tol)
        const spacing = findEqualSpacing(bb, dx, dy, state.snapTargets, tol)
        // Per-axis precedence: same-kind alignment (edge↔edge/center↔center)
        // > equal spacing > mixed alignment (edge↔center).
        const useSpacingX = spacing.x && !(snap.x?.same)
        const useSpacingY = spacing.y && !(snap.y?.same)
        if (useSpacingX) { dx += (spacing.x as { delta: number }).delta } else if (snap.x) { dx += snap.x.delta }
        if (useSpacingY) { dy += (spacing.y as { delta: number }).delta } else if (snap.y) { dy += snap.y.delta }
        svgCanvas.showSmartGuides?.({
          x: useSpacingX ? null : snap.x,
          y: useSpacingY ? null : snap.y,
          spacingX: useSpacingX ? spacing.x : null,
          spacingY: useSpacingY ? spacing.y : null,
          moving: { x: bb.x + dx, y: bb.y + dy, width: bb.width, height: bb.height }
        })
      } else if (!grabbed) {
        // nothing snaps (lifted, off, or inside a group): no guide stays up from an earlier move
        svgCanvas.showSmartGuides?.(null)
      }
      // Shift locks movement to the dominant axis (match Excalidraw)
      if (evt.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) { dy = 0 } else { dx = 0 }
      }

      // Inside a transformed group the children's translate lives in the
      // group's local space, so map the content-space delta accordingly
      // (no-op at top level). Fixes child dragging too far in a scaled/
      // rotated group.
      const { dx: ldx, dy: ldy } = toCurrentGroupLocalDelta(svgCanvas, dx, dy)
      // Candidate delta for transformAgain — committed in mouseUp.
      state.pending = { dx, dy }
      const { plan } = state
      if (plan) svgCanvas.previewDrag(plan, ldx, ldy)
      selectedElements.forEach((el) => {
        if (el) {
          if (!plan) updateTransformList(svgRoot, el, ldx, ldy)
          // update our internal bbox that we're tracking while dragging
          svgCanvas.selectorManager.requestSelector(el).resize()
        }
      })
      // Live readout for the position panels (attributes stay untouched
      // until mouseup's recalculateDimensions, so panels need this delta
      // to show the in-progress position instead of the pre-drag value).
      svgCanvas.dragLiveMoveDelta = plan ? { dx: 0, dy: 0 } : { dx: ldx, dy: ldy } // a model preview has moved the attributes already
      svgCanvas.call('transition', selectedElements)
    }
  }

  const multiselectMove = (evt: MouseEvent, ctx: MultiselectContext): void => {
    const gesture = currentMarquee()
    if (!gesture) return
    const { zoom } = ctx
    let { realX, realY } = ctx
    realX *= zoom
    realY *= zoom
    assignAttributes(svgCanvas.requireRubberBox(), {
      x: Math.min(svgCanvas.getRStartX(), realX),
      y: Math.min(svgCanvas.getRStartY(), realY),
      width: Math.abs(realX - svgCanvas.getRStartX()),
      height: Math.abs(realY - svgCanvas.getRStartY())
    }, 100)

    // A press on empty canvas that jitters a pixel or two is a click (deselect), not a marquee: the band selects nothing until
    // the press is a drag (core/pointer-intent.ts), as a drag of the selection does. realX / realY and rStart are screen px here.
    gesture.state.moved ||= isDrag(realX - svgCanvas.getRStartX(), realY - svgCanvas.getRStartY())
    if (!gesture.state.moved) return

    gesture.state.rightward = dragReadsRightward(gesture.state.startClientX, evt.clientX, gesture.state.rightward)
    applyMarquee(gesture.state)
  }

  // Handles the mouseUp fallthrough shared by 'resize', 'multiselect' and
  // 'select': resize/multiselect run a small cleanup snippet then fall into
  // this same shared body (mirroring the original switch's intentional
  // fallthrough). Always returns without a result — the orchestrator's
  // mouseUpEvent returns immediately after calling this, skipping the
  // ext_mouseUp/keep-discard epilogue, exactly as the original switch did.
  const up = (evt: MouseEvent, ctx: UpContext): void => {
    const { selectedElements, operationMode, pendingMove, tempJustSelected, moved, clickSelect, drag } = ctx
    const mode = svgCanvas.getCurrentMode()
    // an Alt-drag stretch: it applies the stretch (in the resize gesture's step), nothing is left to bake below
    const stretched = mode === 'resize' && svgCanvas.stretch.isActive()
    if (stretched) {
      svgCanvas.stretch.commit()
    }
    const wasMarquee = mode === 'multiselect'
    if (mode === 'resize' || mode === 'multiselect') {
      hideRubberBand()
      svgCanvas.setCurrentMode('select')
    }
    // A click (no drag) on the element above a covered selection, or on one member of a multi-selection, selects just that
    // element: the selection was kept at the press only so that a drag would move it.
    if (operationMode === 'select' && !moved && clickSelect?.isConnected && !evt.shiftKey) {
      svgCanvas.pathActions.clear()
      svgCanvas.selectOnly([clickSelect], true)
      // arm the double-click into node edit, as a first click on a path does
      if (clickSelect.nodeName === 'path') svgCanvas.pathActions.select(clickSelect)
      return
    }
    if (selectedElements[0]) {
      // if we only have one selected element
      if (!selectedElements[1]) {
        // set our current stroke/fill properties to the element's
        const selected = selectedElements[0]
        switch (selected.tagName) {
          case 'g':
          case 'use':
          case 'image':
          case 'foreignObject':
            break
          case 'text':
            svgCanvas.setCurText('font_size', selected.getAttribute('font-size'))
            svgCanvas.setCurText('font_family', selected.getAttribute('font-family'))
          // fallthrough
          default:
            svgCanvas.setCurProperties('fill', selected.getAttribute('fill'))
            svgCanvas.setCurProperties('fill_opacity', selected.getAttribute('fill-opacity'))
            svgCanvas.setCurProperties('stroke', selected.getAttribute('stroke'))
            svgCanvas.setCurProperties('stroke_opacity', selected.getAttribute('stroke-opacity'))
            // A missing attribute means the SVG initial value of 1 (cleanupElement
            // strips it at that value) — not null, which downstream consumers of
            // getStrokeWidth() would otherwise treat as 0.
            svgCanvas.setCurProperties('stroke_width', selected.getAttribute('stroke-width') ?? 1)
            svgCanvas.setCurProperties('stroke_dasharray', selected.getAttribute('stroke-dasharray'))
            svgCanvas.setCurProperties('stroke_linejoin', selected.getAttribute('stroke-linejoin'))
            svgCanvas.setCurProperties('stroke_linecap', selected.getAttribute('stroke-linecap'))
        }
        svgCanvas.selectorManager.requestSelector(selected).showGrips(true)
      }
      // if it was being dragged/resized
      // (a rubber-band drag moves nothing: baking there would push a spurious "position" undo step; nor does a press on a
      // shape that never became a drag, however the pointer wobbled: move() set nothing up for it to bake)
      const dragged = operationMode === 'resize' ? Boolean(drag?.dragging) : moved
      if (stretched) {
        // committed above
      } else if (!wasMarquee && dragged) {
        // Only recalculate dimensions after actual dragging/resizing to avoid
        // unwanted transform flattening on simple clicks

        // Create a single batch command for all moved elements
        const batchCmd = new BatchCommand('position')
        // A drag of plain shapes that only carry a translation is stated on the model (one step); anything else bakes below
        const before = new Map<Element, string>()
        for (const elem of selectedElements) if (elem) before.set(elem, drag?.startTransforms?.get(elem) ?? '')
        const bakedByModel = before.size > 0 && svgCanvas.bakeDrag(before, restoreTransformAttr, drag?.plan ?? null)

        selectedElements.forEach((elem) => {
          if (bakedByModel) return
          if (!elem) return

          const tlist = getTransformList(elem)
          if (!tlist || tlist.numberOfItems === 0) return

          // Get the transform from BEFORE the drag started
          const oldTransform = drag?.startTransforms?.get(elem) || ''

          // Check if the first transform is a translate (the drag transform we added)
          const firstTransform = tlist.getItem(0)
          const hasDragTranslate = firstTransform.type === 2 // SVG_TRANSFORM_TRANSLATE

          // For groups, we always consolidate the transforms (recalculateDimensions returns null for groups)
          const isGroup = elem.tagName === 'g' || elem.tagName === 'a'

          // Groups keep the drag or resize on the <g> (recalculateDimensions returns null for them), in the editor's normal
          // form: a turned group's resize once stayed `rotate(a, old centre) translate scale translate`, and the next turn,
          // which centres the rotate() on the content, threw the group elsewhere.
          if (isGroup) {
            const hint = getRotationAngle(elem)
            if (hasDragTranslate) consolidateTransformList(elem, { groups: true })
            const value = normalTransform(elem, hint)
            if (value !== null) restoreTransformAttr(elem, value)
            if ((elem.getAttribute('transform') || '') !== oldTransform) {
              batchCmd.addSubCommand(new ChangeElementCommand(elem, { transform: oldTransform }))
            }
            return
          }

          // A resize of what keeps a matrix (a flipped turned shape, a clipped one, a <use>: the resize's matrix path) bakes
          // nothing into its attributes: its new placement is the whole list folded to `rotate() matrix()`, exactly.
          // recalculateDimensions re-centred the turn with a compensation that is not exact under a mirror: the anchor slid.
          if (operationMode === 'resize' && hasMatrixTransform(tlist)) {
            consolidateRotationFirst(elem)
            if ((elem.getAttribute('transform') || '') !== oldTransform) {
              batchCmd.addSubCommand(new ChangeElementCommand(elem, { transform: oldTransform }))
            }
            return
          }

          // A non-group element whose transform list still holds the existing transform plus the drag translate (2+ items):
          // one matrix, so recalculateDimensions bakes the move into the geometry below (else path-edit draws the node grips
          // from the un-translated path). Not for a resize (its [translate, scale, translate] must reach recalculateDimensions
          // to scale real attributes), nor with a rotation (collapsed into a matrix, recalculateDimensions would read
          // cos / sin as a scale: a font size × |cos 90°| ≈ 0). Only what the placement policy cannot place gets here.
          if (operationMode !== 'resize' && tlist.numberOfItems > 1 && hasDragTranslate && !turnsOrSkews(elem)) {
            consolidateTransformList(elem)
          }

          // For non-group elements, bake the transform into geometry via recalculateDimensions, with this element's own
          // pre-drag transform (each selected element has its own: a multi-select drag once gave every element the clicked one's).
          // A bake that folds the element's pre-gesture transform into its geometry (a move, a group resize) keeps its stroke's
          // look: recalculateDimensions scales the stroke by this, in the same undo command. Only when the start is known.
          const was = drag?.startTransforms?.has(elem) ? parseMatrix(oldTransform) : null
          const bakeStrokeScale = was ? Math.sqrt(Math.abs(was[0] * was[3] - was[1] * was[2])) : null
          const cmd = svgCanvas.recalculateDimensions(elem, { startTransform: oldTransform, bakeStrokeScale })
          // what recalculateDimensions keeps as a list (a clipped or masked shape, a <use>) ends in normal form too
          const value = normalTransform(elem)
          if (value !== null) restoreTransformAttr(elem, value)
          if (cmd) {
            batchCmd.addSubCommand(cmd)
          } else {
            // recalculateDimensions returned null
            // Check if the transform actually changed and record it manually
            const newTransform = elem.getAttribute('transform') || ''
            if (newTransform !== oldTransform) {
              batchCmd.addSubCommand(new ChangeElementCommand(elem, { transform: oldTransform }))
            }
          }
        })

        if (!batchCmd.isEmpty()) {
          // A committed drag-move is the repeatable delta for transformAgain.
          if (pendingMove && operationMode !== 'resize') {
            svgCanvas.lastMoveDelta = pendingMove
          }
          svgCanvas.addCommandToHistory(batchCmd)
          // A move/resize bakes the new position/scale into real attributes
          // (x/y, width/height, font-size, …) via recalculateDimensions.
          // Fire 'changed' so the context panel reflects those new values
          // instead of the pre-drag ones.
        }

        const len = selectedElements.length
        for (let i = 0; i < len; ++i) {
          if (!selectedElements[i]) { break }
          svgCanvas.selectorManager.requestSelector(selectedElements[i]).resize()
        }
        // refresh the group box around the (now consolidated) multi-selection
        svgCanvas.updateGroupSelector()
        // no change in position/size, so maybe we should move to pathedit
      } else {
        const t = evt.target
        // Shift-click on an already-selected element removes it from the
        // selection. evt.target may be a child of a selected <g> (or the path
        // interior), so resolve up to the selected element actually under the
        // pointer. This takes priority over path-edit entry so a shift-click
        // always deselects rather than diving into a single selected path.
        const shiftHit = evt.shiftKey &&
          selectedElements.find((s) => s && (s === t || s.contains(t as Node | null)))
        if (shiftHit && tempJustSelected !== shiftHit) {
          svgCanvas.removeFromSelection([shiftHit])
        } else if (!evt.shiftKey && selectedElements[0].nodeName === 'path' && !selectedElements[1]) {
          // if it was a path
          svgCanvas.pathActions.select(selectedElements[0])
        }
      } // no change in mouse position
    }
  }

  return { down, move, multiselectMove, up, currentMove, currentMarquee, invertMarquee }
}
