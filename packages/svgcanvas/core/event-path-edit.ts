/**
 * Path drawing/editing mode (`path`/`pathedit`) mouse handlers, extracted
 * from the `path`/`pathedit` case of `event.js`'s mouseDown/mouseMove/mouseUp
 * switches. Mostly thin delegates onto `svgCanvas.pathActions`, plus the
 * grid-snap/rubber-band bookkeeping that precedes the
 * mouseMove delegate call.
 *
 * A node or control-point drag in `pathedit` is a gesture on the gesture session (core/gesture-session.ts, roadmap R9): the
 * press begins it once `pathActions` has armed the drag, with one transaction for its undo step; the release commits it;
 * Escape, a mode switch, a new press, a lost focus or a context menu roll it back.
 * @module event-path-edit
 * @license MIT
 */
import { createDragIntent } from './pointer-intent.ts'
import type { DragIntent } from './pointer-intent.ts'
import { assignAttributes } from './dom-utils.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { Gesture } from './gesture-session.ts'

const KIND = 'pathNode'

/**
 * Reentrant init: each SvgCanvas instance gets its own copy of these
 * handlers, closed over its own `svgCanvas`.
 */
export const init = (canvas: SvgCanvas): {
  down: (evt: MouseEvent, ctx: { mouseTarget: Element, zoom: number }) => void
  move: (evt: MouseEvent, ctx: { x: number, y: number, realX: number, realY: number, zoom: number }) => void
  upPathEdit: (evt: MouseEvent) => void
} => {
  const svgCanvas = canvas

  /** The node drag in progress, or null. */
  const current = (): Gesture | null => {
    const g = svgCanvas.activeGesture()
    return g?.kind === KIND ? g : null
  }

  const down = (evt: MouseEvent, ctx: { mouseTarget: Element, zoom: number }): void => {
    const { mouseTarget, zoom } = ctx
    svgCanvas.setStartX(svgCanvas.getStartX() * zoom)
    svgCanvas.setStartY(svgCanvas.getStartY() * zoom)
    const editing = svgCanvas.getCurrentMode() === 'pathedit'
    svgCanvas.pathActions.mouseDown(evt, mouseTarget, svgCanvas.getStartX(), svgCanvas.getStartY())
    svgCanvas.setStarted(true)
    // The press armed a node or control-point drag (it only selected nodes, which is not the drawing): the drag is a gesture
    if (editing && svgCanvas.getPathObj()?.dragging) {
      svgCanvas.beginGesture(KIND, {
        // screen pixels, before any grid snapping: the same hand at any zoom or grid
        state: { intent: createDragIntent(evt.clientX, evt.clientY) },
        label: 'Move path point(s)',
        onCancel: () => {
          svgCanvas.pathActions.endDrag()
          svgCanvas.setStarted(false)
        }
      })
    }
  }

  const move = (evt: MouseEvent, ctx: { x: number, y: number, realX: number, realY: number, zoom: number }): void => {
    // a node or handle press that has not travelled is still a click (core/pointer-intent.ts)
    const drag = current()
    if (drag && !(drag.state as { intent: DragIntent }).intent.update(evt.clientX, evt.clientY)) return
    const { zoom } = ctx
    let { x, y, realX, realY } = ctx
    x *= zoom
    y *= zoom
    if (svgCanvas.getCurConfig().gridSnapping) {
      // this path works in zoomed units; a perspective plane is in document units
      const onPlane = svgCanvas.perspective?.snapPoint(x / zoom, y / zoom)
      ;({ x, y } = onPlane ? { x: onPlane.x * zoom, y: onPlane.y * zoom } : svgCanvas.snapPointToGrid(x, y))
      const sp = svgCanvas.snapPointToGrid(svgCanvas.getStartX(), svgCanvas.getStartY())
      svgCanvas.setStartX(sp.x)
      svgCanvas.setStartY(sp.y)
    }
    if (svgCanvas.getRubberBox()?.getAttribute('display') !== 'none') {
      realX *= zoom
      realY *= zoom
      assignAttributes(svgCanvas.requireRubberBox(), {
        x: Math.min(svgCanvas.getRStartX() * zoom, realX),
        y: Math.min(svgCanvas.getRStartY() * zoom, realY),
        width: Math.abs(realX - svgCanvas.getRStartX() * zoom),
        height: Math.abs(realY - svgCanvas.getRStartY() * zoom)
      }, 100)
    }
    svgCanvas.pathActions.mouseMove(x, y, evt.shiftKey)
  }

  const upPathEdit = (evt: MouseEvent): void => {
    // detached while pathActions ends the drag (it may switch modes), committed after: its step is the gesture's
    const gesture = current()
    gesture?.detach()
    try {
      svgCanvas.pathActions.mouseUp(evt)
    } catch (err) {
      gesture?.cancel('error')
      throw err
    }
    gesture?.commit()
  }

  return { down, move, upPathEdit }
}
