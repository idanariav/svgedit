/**
 * Rotate mode (`rotate`) mouse handlers, extracted from the `rotate` case of
 * `event.js`'s mouseDown/mouseMove/mouseUp switches. Covers both
 * single-element rotate and the multi-element rigid group rotate
 * (`rotateGroup`).
 *
 * A rotation is a gesture on the gesture session (core/gesture-session.ts, roadmap R9): the press begins it, with its state
 * (`RotateState`) on it and one transaction for its undo step; the release commits it; Escape, a mode switch, a new press, a
 * lost focus or a context menu roll it back, and the state goes with it.
 * @module event-rotate
 * @license MIT
 */
import { requireBBox } from './bbox-utils.ts'
import { transformPoint, getMatrix, getMatrixToContent, getTransformList, transformListToTransform, matrixMultiply } from './math.ts'
import { leadingAngle, rotationFirst } from './rotation-first.ts'
import { restoreTransformAttr, getRotationAngle, normalTransform, contentCentre } from './dom-utils.ts'
import { isDrag } from './pointer-intent.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { BBox } from '../svgcanvas.ts'
import type { Gesture } from './gesture-session.ts'

/** What a turn of several keeps of one element from the press. */
interface GroupStart {
  matrix: SVGMatrix
  /** the attribute as it was: what a drag out and back writes again */
  transform: string | null
  /** the turn it shows, which the turn of the selection adds to (and which reads a mirrored matrix the right way round) */
  turn: number
  /** the centre of its own box, where its rotate() is centred (undefined where it cannot be measured) */
  centre: { x: number, y: number } | undefined
}

/** What a rotation keeps from its press to its release. */
interface RotateState {
  /** the elements being turned */
  elems: Element[]
  /** what each element's transform was, to put back when the rotation is stated on the model */
  startTransforms: Map<Element, string>
  /** a selection of several turns rigidly about the centre of their union box */
  group: { center: { x: number, y: number }, bbox: BBox, start: Map<Element, GroupStart> } | null
  /** the pointer's angle about the turn's centre at the press (the turn follows the pointer from there, not from 0) */
  pressAngle: number | null
  /** the press point, to measure `pressAngle` from */
  press: { x: number, y: number } | null
  /** a single element's rotation at the press */
  startAngle: number
  /** the rotation shown through the model (core/model-commands.ts `rotationPlan`) */
  plan: { id: string, cx: number, cy: number } | null
  /** the plan was decided (it may be null: the DOM is turned instead) */
  planned: boolean
  /** the press has become a drag (core/pointer-intent.ts): before, the handle turns nothing, and a release turns nothing */
  dragging: boolean
}

const KIND = 'rotate'

/**
 * The transform of an element of a selection turned by `angle` about the union centre: the group rotation on top of the
 * matrix it had at the press, written rotation-first (core/rotation-first.ts), so each element's own selection box, handle
 * and resize read the turn it shows. Folded into one matrix() the turn was hidden from them, and a resize sheared the shape.
 */
const turnedTransform = (start: GroupStart, rotation: SVGMatrix, angle: number): string | null => {
  if (!angle) return start.transform
  const m = matrixMultiply(rotation, start.matrix)
  if (!start.centre) return `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].join(' ')})`
  return rotationFirst(m, start.centre, start.turn + angle) || null
}

/**
 * Rotate a multi-element selection rigidly about its union center by `angle`
 * degrees (absolute, measured from drag start). Each element gets the group
 * rotation matrix R(angle, cx, cy) pre-multiplied onto the matrix it had when
 * the drag began, so the relative layout is
 * preserved and no shape is individually re-centered. Mirrors resizeGroup.
 */
const rotateGroup = (svgCanvas: SvgCanvas, state: RotateState, angle: number): void => {
  const group = state.group as NonNullable<RotateState['group']>
  const { x: cx, y: cy } = group.center
  const rot = svgCanvas.getSvgRoot().createSVGTransform()
  rot.setRotate(angle, cx, cy)
  const values = new Map([...group.start].map(([elem, start]) => [elem, turnedTransform(start, rot.matrix, angle)]))

  // the model shows each angle; an element without an id cannot be addressed there, so the DOM is turned instead
  if (state.elems.every((el) => el.id)) {
    svgCanvas.previewTransforms(values)
  } else {
    for (const [elem, value] of values) restoreTransformAttr(elem, value ?? '')
  }
  for (const elem of values.keys()) svgCanvas.selectorManager.requestSelector(elem).resize()

  // rotate the group box + grips rigidly about the union center
  svgCanvas.selectorManager.showGroupSelector(group.bbox, angle)
  svgCanvas.call('transition', svgCanvas.getSelectedElements())
}

/**
 * Reentrant init: each SvgCanvas instance gets its own copy of these
 * handlers, closed over its own `svgCanvas`.
 */
export const init = (canvas: SvgCanvas): {
  down: (evt: MouseEvent, ctx: { selectedElements: Element[], x?: number, y?: number }) => void
  move: (evt: MouseEvent, ctx: { selected: Element, x: number, y: number, selectedElements: Element[] }) => void
  up: (evt: MouseEvent, ctx: { selectedElements: Element[] }) => void
} => {
  const svgCanvas = canvas

  /** The rotation in progress, or null. */
  const current = (): Gesture<RotateState> | null => {
    const g = svgCanvas.activeGesture()
    return g?.kind === KIND ? g as Gesture<RotateState> : null
  }

  /** The selection boxes and grips follow the elements (after the release, or after a roll-back put them back). */
  const refreshSelectors = (state: RotateState): void => {
    svgCanvas.selectorManager.resizeSelectors(state.elems)
    if (state.group) svgCanvas.updateGroupSelector()
  }

  /**
   * (`x`, `y`), in `elem`'s parent space, as a document point: where the pointer is read and the snap label is drawn. The
   * two differ inside a moved group being edited.
   */
  const inDocument = (elem: Element | undefined, x: number, y: number): { x: number, y: number } =>
    elem?.parentElement ? transformPoint(x, y, getMatrixToContent(elem.parentElement)) : { x, y }

  /** The pointer's angle about (`cx`, `cy`), in degrees, 0 straight up and clockwise, as the rotate handle reads it. */
  const pointerAngle = (cx: number, cy: number, x: number, y: number): number =>
    ((Math.atan2(cy - y, cx - x) * (180 / Math.PI)) - 90) % 360

  /** How the group around `elem` turns and mirrors what is inside it: the angle it adds, and which way round. */
  const frameTurn = (elem: Element | undefined): { turn: number, sense: 1 | -1 } => {
    const m = elem?.parentElement ? getMatrixToContent(elem.parentElement) : null
    return m ? { turn: Math.atan2(m.b, m.a) * (180 / Math.PI), sense: m.a * m.d - m.b * m.c < 0 ? -1 : 1 } : { turn: 0, sense: 1 }
  }

  /** An angle in (-180, 180]. */
  const wrap = (deg: number): number => {
    let out = deg % 360
    if (out <= -180) out += 360
    if (out > 180) out -= 360
    return out
  }

  const down = (_evt: MouseEvent, ctx: { selectedElements: Element[], x?: number, y?: number }): void => {
    const elems = ctx.selectedElements.filter(Boolean)
    let group: RotateState['group'] = null
    // multi-selection: each element's start matrix + the union center, so a move turns the whole selection rigidly
    if (elems.length > 1) {
      const bbox = svgCanvas.getStrokedBBoxDefaultVisible(elems) ?? { x: 0, y: 0, width: 0, height: 0 } // detached selection
      group = {
        center: { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 },
        bbox,
        start: new Map(elems.map((elem) => {
          const matrix = transformListToTransform(getTransformList(elem)).matrix
          return [elem, { matrix, transform: elem.getAttribute('transform'), turn: leadingAngle(matrix, getRotationAngle(elem)), centre: contentCentre(elem) }]
        }))
      }
    }
    const state: RotateState = {
      elems,
      startTransforms: new Map(elems.map((el) => [el, el.getAttribute('transform') || ''])),
      group,
      pressAngle: null,
      press: ctx.x === undefined || ctx.y === undefined ? null : { x: ctx.x, y: ctx.y },
      startAngle: 0,
      plan: null,
      planned: false,
      dragging: false
    }
    svgCanvas.beginGesture<RotateState>(KIND, {
      state,
      label: 'Rotate',
      onCancel: () => {
        svgCanvas.showSnapOverlay?.(null)
        svgCanvas.snap.end()
        svgCanvas.setStarted(false)
        svgCanvas.setCurrentMode('select')
        refreshSelectors(state)
      }
    })
    // A transform out of the editor's normal form (a turn folded into a matrix or behind other items, or a rotate() off the
    // content's centre: drawings saved before the flip, the ungroup and the resize release wrote rotation-first) is restated
    // inside the gesture's step, so the handle turns the shape about its centre from the angle it shows
    if (elems.length === 1) {
      const [elem] = elems
      const value = normalTransform(elem)
      if (value !== null) {
        // stated on the model (the gesture's transaction takes it into the turn's step); an element without an id stays as it is
        if (svgCanvas.setElementsAttributes('Rotate', [{ el: elem, attrs: { transform: value || null } }])) {
          svgCanvas.selectorManager.requestSelector(elem).resize()
        }
      }
      state.startAngle = getRotationAngle(elem)
    }
    svgCanvas.setStarted(true)
  }

  const move = (evt: MouseEvent, ctx: { selected: Element, x: number, y: number, selectedElements: Element[] }): void => {
    const gesture = current()
    if (!gesture) return
    const { state } = gesture
    const { selected, x, y, selectedElements } = ctx
    // a press on the handle turns nothing until it is a drag (a wobble under DRAG_PX would turn the shape a hair)
    if (!state.dragging) {
      const zoom = svgCanvas.getZoom()
      state.dragging = !state.press || isDrag((x - state.press.x) * zoom, (y - state.press.y) * zoom)
      if (!state.dragging) return
    }
    // multi-selection: rotate the whole group rigidly about the union center
    if (state.group) {
      const { x: cx, y: cy } = inDocument(state.elems[0], state.group.center.x, state.group.center.y)
      state.pressAngle ??= state.press ? pointerAngle(cx, cy, state.press.x, state.press.y) : 0
      let angle = wrap((pointerAngle(cx, cy, x, y) - state.pressAngle) * frameTurn(state.elems[0]).sense)
      if (evt.shiftKey) { angle = Math.round(angle / 15) * 15 } else { angle = svgCanvas.snap.turn(angle, { x: cx, y: cy }, { exclude: state.elems, axesOnly: true }) }
      rotateGroup(svgCanvas, state, angle < -180 ? (360 + angle) : angle)
      return
    }
    const box = requireBBox(selected)
    let cx = box.x + box.width / 2
    let cy = box.y + box.height / 2
    const m = getMatrix(selected)
    const center = transformPoint(cx, cy, m)
    ;({ x: cx, y: cy } = inDocument(selected, center.x, center.y))
    // the turn follows the pointer from where it was pressed: a handle not exactly above the centre (a press beside its
    // middle, a box of a skewed shape) must not snap the shape to the pointer's absolute angle
    state.pressAngle ??= state.press ? pointerAngle(cx, cy, state.press.x, state.press.y) : state.startAngle
    const frame = frameTurn(selected)
    let angle = wrap(state.startAngle + wrap(pointerAngle(cx, cy, x, y) - state.pressAngle) * frame.sense)
    // snapped and labelled as it is seen: inside a turned or mirrored group the shape's own angle is another number
    let seen = wrap(frame.turn + angle * frame.sense)
    if (evt.shiftKey) { // restrict rotations to nice angles (WRS)
      const snap = 15
      seen = Math.round(seen / snap) * snap
    } else {
      // smart snapping: the axes and the turns of the other objects, with the angle shown (core/snap.ts)
      seen = svgCanvas.snap.turn(seen, { x: cx, y: cy }, { exclude: state.elems })
    }
    angle = wrap((seen - frame.turn) * frame.sense)

    const turn = angle < -180 ? (360 + angle) : angle
    // A plain shape is turned in front of the renderer: the model shows each angle and the element is not edited by the gesture
    if (!state.planned && state.elems.length === 1) {
      state.plan = svgCanvas.rotationPlan(selected)
      state.planned = true
    }
    if (state.plan) {
      svgCanvas.previewRotation(state.plan, turn)
    } else {
      svgCanvas.setRotationAngle(turn, true)
    }
    svgCanvas.call('transition', selectedElements)
  }

  const up = (_evt: MouseEvent, _ctx: { selectedElements: Element[] }): void => {
    svgCanvas.setCurrentMode('select')
    const gesture = current()
    if (!gesture) return
    const { state } = gesture
    // a press that never became a drag is a click: it rolls back (a transform the press restated included), no step
    if (!state.dragging) {
      gesture.cancel('click')
      return
    }
    if ((state.plan || state.group) && svgCanvas.snapshotHistory.previewing) {
      // The renderer has been showing the rotation: that is the step
      svgCanvas.snapshotHistory.endPreview('Rotate')
    } else {
      // The rotation is stated on the model; an element it cannot state (no id) stays as the DOM has it, which the
      // transaction records just the same
      svgCanvas.commitTransforms('Rotate', state.startTransforms, restoreTransformAttr)
    }
    // perform recalculation to weed out any stray identity transforms that might get stuck (a group rotate has written
    // each element rotation-first already: recalculateDimensions would try to decompose it)
    if (!state.group) svgCanvas.recalculateAllSelectedDimensions()
    gesture.commit()
    refreshSelectors(state)
  }

  return { down, move, up }
}
