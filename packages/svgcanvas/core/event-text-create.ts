/**
 * The Text tool's press that makes a new text: point text where it was clicked, area text when the press was dragged into a
 * box. The other shapes are registered tools (`shape-tools.ts`); text stays in `event.ts`'s mode switch because the same
 * press can also edit a text or put one on a path. The press runs on the gesture session (`gesture-session.ts`): every way
 * out before its release takes the new text back.
 * @module event-text-create
 * @license MIT
 */
import { assignAttributes } from './dom-utils.ts'
import { areaAttrsForBox, writeAreaAttrs, TEXT_LINE_HEIGHT } from './text-rows.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { StyleProps } from './canvas-state.ts'
import { isDrag } from './pointer-intent.ts'
import { fromCurrentGroupLocalPoint } from './event-group-context.ts'
import type { Gesture } from './gesture-session.ts'

interface DownContext { x: number, y: number, curShape: StyleProps }
interface MoveContext { x: number, y: number }

/**
 * Reentrant init: each SvgCanvas instance gets its own copy of these
 * handlers, closed over its own `svgCanvas`.
 */
export const init = (canvas: SvgCanvas): {
  down: (evt: MouseEvent, ctx: DownContext) => void
  move: (evt: MouseEvent, ctx: MoveContext) => void
  up: () => { element: Element, gesture: Gesture | null }
} => {
  const svgCanvas = canvas
  // The press has been dragged into a box: it makes area text instead of point text.
  let textBoxDrag = false
  let textBoxEnd = { x: 0, y: 0 }
  // where the pointer went down, on screen: the snapped points jump a grid step on a wobble
  let pressedAt = { x: 0, y: 0 }

  const hideBox = (): void => { svgCanvas.getRubberBox()?.setAttribute('display', 'none') }

  const down = (evt: MouseEvent, ctx: DownContext): void => {
    const { x, y, curShape } = ctx
    textBoxDrag = false
    pressedAt = { x: evt.clientX, y: evt.clientY }
    svgCanvas.beginGesture('text', {
      state: null,
      label: 'Create text',
      onCancel: () => {
        textBoxDrag = false
        hideBox()
        svgCanvas.setStarted(false)
      }
    })
    svgCanvas.setStarted(true)
    /* const newText = */ svgCanvas.addSVGElementsFromJson({
      element: 'text',
      curStyles: true,
      attr: {
        x,
        y,
        id: svgCanvas.getNextId('text'),
        fill: svgCanvas.getCurText('fill') as string,
        'stroke-width': svgCanvas.getCurText('stroke_width') as string | number,
        'font-size': svgCanvas.getCurText('font_size') as string | number,
        'font-family': svgCanvas.getCurText('font_family') as string,
        'text-anchor': 'middle',
        'xml:space': 'preserve',
        opacity: curShape.opacity
      }
    })
  }

  const move = (evt: MouseEvent, ctx: MoveContext): void => {
    const { x, y } = ctx
    // A click places point text where it was pressed; a drag draws the box of an area text.
    const sx = svgCanvas.getStartX()
    const sy = svgCanvas.getStartY()
    const zoom = svgCanvas.getZoom()
    // (a drag the grid keeps on the press's own point has no box to draw)
    if (!textBoxDrag && (!isDrag(evt.clientX - pressedAt.x, evt.clientY - pressedAt.y) || (x === sx && y === sy))) return
    textBoxDrag = true
    textBoxEnd = { x, y }
    if (!svgCanvas.getRubberBox()) {
      svgCanvas.setRubberBox(svgCanvas.selectorManager.getRubberBandBox())
    }
    // the points are in the entered group's space, the box is drawn in the document's
    const corners = [[sx, sy], [x, sy], [x, y], [sx, y]].map(([cx, cy]) => fromCurrentGroupLocalPoint(svgCanvas, cx, cy))
    const xs = corners.map((p) => p.x)
    const ys = corners.map((p) => p.y)
    assignAttributes(svgCanvas.requireRubberBox(), {
      x: Math.min(...xs) * zoom,
      y: Math.min(...ys) * zoom,
      width: (Math.max(...xs) - Math.min(...xs)) * zoom,
      height: (Math.max(...ys) - Math.min(...ys)) * zoom,
      display: 'inline'
    }, 100)
  }

  /** @returns the new text, selected and being edited, and its press's gesture, detached for the caller to commit */
  const up = (): { element: Element, gesture: Gesture | null } => {
    const gesture = svgCanvas.activeGesture()
    gesture?.detach() // starting the edit switches modes, which would otherwise cancel it
    const source = svgCanvas.getElement(svgCanvas.getId()) as Element
    if (textBoxDrag) {
      textBoxDrag = false
      hideBox()
      const size = parseFloat(source.getAttribute('font-size') ?? '') || 16
      const sx = svgCanvas.getStartX()
      const sy = svgCanvas.getStartY()
      const end = textBoxEnd
      const dragged = Math.abs(end.y - sy)
      const box = {
        x: Math.min(sx, end.x),
        y: Math.min(sy, end.y),
        width: Math.max(Math.abs(end.x - sx), size),
        // A box shorter than a row grows with its text instead of fixing the height.
        height: dragged >= size * TEXT_LINE_HEIGHT ? dragged : 0
      }
      writeAreaAttrs(source, { ...areaAttrsForBox(box, 'start', size), 'text-anchor': 'start' })
    }
    // Mark this as a freshly-placed text so lock mode can re-arm the text tool
    svgCanvas.setTextFreshCreate(true)
    svgCanvas.selectOnly([source])
    svgCanvas.textActions.start(source as SVGTextElement)
    return { element: source, gesture }
  }

  return { down, move, up }
}
