/**
 * The drag-drawn shapes as registered tools (`core/tool-registry.ts`): line, rect, square, circle, ellipse, frame, image and
 * the two freehand shapes (fhrect, fhellipse). Each draws a preview in the drawing (`data-se-ephemeral`, so it shows with
 * its real paint and stacking) and hands it to the registry on release, which makes it part of the drawing in one step.
 *
 * The gesture events (`gestureStarted` / `gestureMoved` / `gestureReleased`) are announced here too: the connector binds a
 * drawn line to the shapes under its ends before the line is kept.
 * @module shape-tools
 * @license MIT
 */
import type SvgCanvas from '../svgcanvas.ts'
import type { SVGElementJSON } from '../svgcanvas.ts'
import type { ToolContext, ToolDef, ToolEvent } from './tool-registry.ts'
import type { GestureMovedPayload, GestureReleasedPayload, GestureStartedPayload } from './extension-hooks.ts'
import { assignAttributes, preventClickDefault, setHref } from './dom-utils.ts'
import { snapToAngle } from './math.ts'
import { NS } from './namespaces.ts'

interface Point { x: number, y: number }

/** What differs between the shapes: the preview a press draws, how a drag sizes it and what a release keeps. */
interface ShapeKind {
  /** the element the step creates, for its undo label */
  tag: string
  press: (ev: ToolEvent) => Element
  drag: (shape: Element, ev: ToolEvent) => void
  /** a click places it: it takes its size later, so its release does not ask for a drag */
  placedByClick?: boolean
  /** a shape defined by its box: drawn on the active perspective plane */
  boxShape?: boolean
  /** the element to keep, or null for a drag that drew nothing */
  release: (preview: Element) => Element | null
}

/**
 * Cubic B-spline point used to smooth the freehand shapes' trail as it is drawn.
 */
const getBsplinePoint = (svgCanvas: SvgCanvas, t: number): Point => {
  const p = [
    { x: svgCanvas.getControllPoint2('x'), y: svgCanvas.getControllPoint2('y') },
    { x: svgCanvas.getControllPoint1('x'), y: svgCanvas.getControllPoint1('y') },
    { x: svgCanvas.getStart('x'), y: svgCanvas.getStart('y') },
    { x: svgCanvas.getEnd('x'), y: svgCanvas.getEnd('y') }
  ]
  const m = [
    [-1, 3, -3, 1],
    [3, -6, 3, 0],
    [-3, 0, 3, 0],
    [1, 4, 1, 0]
  ]
  const weight = (i: number) => m[0][i] * t * t * t + m[1][i] * t * t + m[2][i] * t + m[3][i]
  return p.reduce((sum, at, i) => ({ x: sum.x + at.x * weight(i) / 6, y: sum.y + at.y * weight(i) / 6 }), { x: 0, y: 0 })
}

export const registerShapeTools = (svgCanvas: SvgCanvas): void => {
  /** The preview of the gesture in progress. */
  let preview: Element | null = null
  /** What the press landed on: read at the release, when the pointer is on the preview or past a removed one. */
  let pressed: Element | null = null

  /** A preview element of the shape being drawn: half as opaque as the shape will be, never part of the drawing. */
  const draw = (element: string, attr: SVGElementJSON['attr'], curStyles = true): Element => svgCanvas.addSVGElementsFromJson({
    element,
    curStyles,
    attr: { ...attr, id: svgCanvas.getNextId(element), 'data-se-ephemeral': '' }
  }) as Element
  const faded = (): number => Number(svgCanvas.getStyle().opacity) / 2
  const num = (el: Element, name: string): number => Number(el.getAttribute(name))

  // ---- rect-like: rect, square, frame, image --------------------------------

  /** Size the box from the press to the pointer. Images keep their proportions unless Shift is held, the rest with Shift. */
  const dragBox = (mode: string) => (shape: Element, ev: ToolEvent): void => {
    const startX = svgCanvas.getStartX()
    const startY = svgCanvas.getStartY()
    const keepRatio = mode === 'square' || (mode === 'image' ? !ev.mods.shift : ev.mods.shift)
    let width = Math.abs(ev.x - startX)
    let height = Math.abs(ev.y - startY)
    let x = Math.min(startX, ev.x)
    let y = Math.min(startY, ev.y)
    if (keepRatio) {
      width = height = Math.max(width, height)
      x = startX < ev.x ? startX : startX - width
      y = startY < ev.y ? startY : startY - height
    }
    // on a perspective plane the points already stand on its gridlines: rounding each side would move them off
    if (svgCanvas.getCurConfig().gridSnapping && !svgCanvas.perspective?.activePlane()) {
      [x, y, width, height] = [x, y, width, height].map((v) => svgCanvas.snapToGrid(v))
    }
    assignAttributes(shape, { width, height, x, y }, 1000)
  }
  /** SVG renders nothing with either side zero; in document units, so no minimum: zoomed in, a small box is a real one. */
  const keepSized = (el: Element): Element | null => (num(el, 'width') > 0 && num(el, 'height') > 0 ? el : null)

  const rect = (mode: 'rect' | 'square'): ShapeKind => ({
    tag: 'rect',
    boxShape: true,
    press: (ev) => draw('rect', { x: ev.x, y: ev.y, width: 0, height: 0, opacity: faded() }),
    drag: dragBox(mode),
    release: keepSized
  })

  /**
   * A frame is a plain rect marked with data-frame, an export region: never part of an exported image (stripped in
   * svg-exec.ts). Fixed presentation attributes, so it always looks like a dashed outline.
   */
  const frame: ShapeKind = {
    tag: 'rect',
    press: (ev) => {
      // a name no other frame has: the export dialog lists frames by name
      const frames: Element[] = [...svgCanvas.getSvgContent().querySelectorAll('[data-frame]')]
      const taken = new Set(frames.map((f) => f.querySelector(':scope > title')?.textContent))
      let number = frames.length + 1
      while (taken.has(`Frame ${number}`)) number++
      const el = draw('rect', {
        x: ev.x,
        y: ev.y,
        width: 0,
        height: 0,
        'data-frame': '1',
        fill: 'transparent',
        stroke: '#3b82f6',
        'stroke-dasharray': '6 4',
        'stroke-width': 1.5
      }, false)
      const title = el.ownerDocument.createElementNS(NS.SVG, 'title')
      title.textContent = `Frame ${number}`
      el.append(title)
      return el
    },
    drag: dragBox('frame'),
    release: keepSized
  }

  const image: ShapeKind = {
    tag: 'image',
    press: (ev) => {
      // not `draw`: an image takes none of the current paint
      const el = svgCanvas.addSVGElementsFromJson({
        element: 'image',
        attr: { x: ev.x, y: ev.y, width: 0, height: 0, id: svgCanvas.getNextId('image'), 'data-se-ephemeral': '', opacity: faded() }
      }) as SVGElement
      setHref(el, svgCanvas.getLastGoodImgUrl())
      preventClickDefault(el)
      return el
    },
    drag: dragBox('image'),
    placedByClick: true,
    release: (el) => el // kept at any size: it takes the picture's own dimensions later
  }

  // ---- line, circle, ellipse --------------------------------------------------

  const line: ShapeKind = {
    tag: 'line',
    press: (ev) => {
      const style = svgCanvas.getStyle()
      return draw('line', {
        x1: ev.x,
        y1: ev.y,
        x2: ev.x,
        y2: ev.y,
        stroke: svgCanvas.currentPaint.use('stroke'),
        'stroke-width': Number(style.stroke_width) === 0 ? 1 : style.stroke_width,
        'stroke-dasharray': style.stroke_dasharray,
        'stroke-linejoin': style.stroke_linejoin,
        'stroke-linecap': style.stroke_linecap,
        'stroke-opacity': style.stroke_opacity,
        fill: 'none',
        opacity: faded(),
        style: 'pointer-events:none'
      })
    },
    drag: (shape, ev) => {
      const end = ev.mods.shift ? snapToAngle(svgCanvas.getStartX(), svgCanvas.getStartY(), ev.x, ev.y) : ev
      shape.setAttribute('x2', String(end.x))
      shape.setAttribute('y2', String(end.y))
    },
    release: (el) => (el.getAttribute('x1') !== el.getAttribute('x2') || el.getAttribute('y1') !== el.getAttribute('y2') ? el : null)
  }

  const circle: ShapeKind = {
    tag: 'circle',
    boxShape: true,
    press: (ev) => draw('circle', { cx: ev.x, cy: ev.y, r: 0, opacity: faded() }),
    drag: (shape, ev) => {
      let r = Math.hypot(ev.x - num(shape, 'cx'), ev.y - num(shape, 'cy'))
      if (svgCanvas.getCurConfig().gridSnapping && !svgCanvas.perspective?.activePlane()) r = svgCanvas.snapToGrid(r)
      shape.setAttribute('r', String(r))
    },
    release: (el) => (el.getAttribute('r') !== '0' ? el : null)
  }

  const ellipse: ShapeKind = {
    tag: 'ellipse',
    boxShape: true,
    press: (ev) => draw('ellipse', { cx: ev.x, cy: ev.y, rx: 0, ry: 0, opacity: faded() }),
    drag: (shape, ev) => {
      let centre = { x: num(shape, 'cx'), y: num(shape, 'cy') }
      if (svgCanvas.getCurConfig().gridSnapping) {
        centre = svgCanvas.perspective?.snapPoint(centre.x, centre.y) ?? svgCanvas.snapPointToGrid(centre.x, centre.y)
      }
      shape.setAttribute('rx', String(Math.abs(ev.x - centre.x)))
      shape.setAttribute('ry', String(Math.abs(ev.mods.shift ? ev.x - centre.x : ev.y - centre.y)))
    },
    release: (el) => (num(el, 'rx') && num(el, 'ry') ? el : null)
  }

  // ---- freehand rect / ellipse ------------------------------------------------

  /** A trail is drawn freehand; the release replaces it with the shape of its bounding box. */
  const freehand = (tag: 'rect' | 'ellipse'): ShapeKind => ({
    tag,
    boxShape: true,
    press: (ev) => {
      const { rawX: x, rawY: y } = ev
      svgCanvas.setStart({ x, y })
      svgCanvas.setControllPoint1('x', 0)
      svgCanvas.setControllPoint1('y', 0)
      svgCanvas.setControllPoint2('x', 0)
      svgCanvas.setControllPoint2('y', 0)
      svgCanvas.setDAttr(x + ',' + y + ' ')
      svgCanvas.setFreehand('minx', x)
      svgCanvas.setFreehand('maxx', x)
      svgCanvas.setFreehand('miny', y)
      svgCanvas.setFreehand('maxy', y)
      return draw('polyline', {
        points: svgCanvas.getDAttr() as string,
        fill: 'none',
        opacity: faded(),
        'stroke-linecap': 'round',
        style: 'pointer-events:none'
      })
    },
    drag: (shape, ev) => {
      const { rawX: x, rawY: y } = ev
      svgCanvas.setFreehand('minx', Math.min(x, svgCanvas.getFreehand('minx')))
      svgCanvas.setFreehand('maxx', Math.max(x, svgCanvas.getFreehand('maxx')))
      svgCanvas.setFreehand('miny', Math.min(y, svgCanvas.getFreehand('miny')))
      svgCanvas.setFreehand('maxy', Math.max(y, svgCanvas.getFreehand('maxy')))
      svgCanvas.setEnd('x', x)
      svgCanvas.setEnd('y', y)
      if (svgCanvas.getControllPoint2('x') && svgCanvas.getControllPoint2('y')) {
        for (let i = 0; i < svgCanvas.getStepCount() - 1; i++) {
          const from = getBsplinePoint(svgCanvas, i / svgCanvas.getStepCount())
          const to = getBsplinePoint(svgCanvas, (i + 1) / svgCanvas.getStepCount())
          svgCanvas.setSumDistance(svgCanvas.getSumDistance() + Math.hypot(to.x - from.x, to.y - from.y))
          if (svgCanvas.getSumDistance() > svgCanvas.getThreSholdDist()) {
            svgCanvas.setSumDistance(svgCanvas.getSumDistance() - svgCanvas.getThreSholdDist())
            // Faster than completely re-writing the points attribute.
            const point = svgCanvas.getSvgContent().createSVGPoint()
            point.x = from.x
            point.y = from.y
            ;(shape as SVGPolylineElement).points.appendItem(point)
          }
        }
      }
      svgCanvas.setControllPoint2('x', svgCanvas.getControllPoint1('x'))
      svgCanvas.setControllPoint2('y', svgCanvas.getControllPoint1('y'))
      svgCanvas.setControllPoint1('x', svgCanvas.getStart('x'))
      svgCanvas.setControllPoint1('y', svgCanvas.getStart('y'))
      svgCanvas.setStart({ x: svgCanvas.getEnd('x'), y: svgCanvas.getEnd('y') })
    },
    release: (trail) => {
      const [minX, maxX, minY, maxY] = (['minx', 'maxx', 'miny', 'maxy'] as const).map((k) => svgCanvas.getFreehand(k))
      const width = maxX - minX
      const height = maxY - minY
      if (!(width > 0 && height > 0)) return null
      // the same id, so it takes the trail's place
      const shape = svgCanvas.addSVGElementsFromJson({
        element: tag,
        curStyles: true,
        attr: {
          ...(tag === 'rect'
            ? { x: minX, y: minY, width, height }
            : { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, rx: width / 2, ry: height / 2 }),
          id: trail.id,
          'data-se-ephemeral': ''
        }
      }) as Element
      svgCanvas.call('changed', [shape])
      return shape
    }
  })

  // ---- the tools --------------------------------------------------------------

  /** Drop the preview of a gesture that keeps nothing, and hand its id back. */
  const discard = (el: Element | null): void => {
    if (!el?.hasAttribute('data-se-ephemeral') || !el.isConnected) return
    svgCanvas.getCurrentDrawing().releaseId(el.id)
    el.remove()
  }

  /**
   * The object a click with a drawing tool picks (the press never became a drag): what Select would pick there, so a
   * child of the current layer or entered group, never a locked object; null for empty canvas and the selector's grips.
   */
  const clickTarget = (): Element | null => {
    const el = svgCanvas.getMouseTargetFromNode(pressed)
    return el && el !== svgCanvas.getSvgRoot() && el !== svgCanvas.selectorManager.selectorParentGroup ? el : null
  }

  /** A position of the gesture in canvas pixels, as the gesture events carry it. */
  const onCanvas = (ctx: ToolContext, ev: ToolEvent): Point => {
    const at = ctx.toDocument({ x: ev.rawX, y: ev.rawY })
    return { x: at.x * ctx.zoom, y: at.y * ctx.zoom }
  }

  const toolFor = (id: string, kind: ShapeKind): ToolDef => ({
    id,
    undoLabel: `Create ${kind.tag}`,
    snap: true,
    planeShape: kind.boxShape ? () => preview : undefined,
    // construction angles, perpendicular and tangent snapping measure from a line's start
    snapFrom: id === 'line' ? () => (preview ? { x: svgCanvas.getStartX(), y: svgCanvas.getStartY() } : null) : undefined,

    pointerDown (_ctx, ev) {
      pressed = ev.event.target as Element | null
      preview = kind.press(ev)
      svgCanvas.setStartX(ev.x)
      svgCanvas.setStartY(ev.y)
      svgCanvas.call('gestureStarted', {
        event: ev.event,
        start_x: ev.x,
        start_y: ev.y,
        selectedElements: svgCanvas.getSelectedElements()
      } satisfies GestureStartedPayload)
    },

    pointerMove (ctx, ev) {
      if (!preview) return
      kind.drag(preview, ev)
      const at = onCanvas(ctx, ev)
      svgCanvas.call('gestureMoved', {
        event: ev.event,
        mouse_x: at.x,
        mouse_y: at.y,
        selected: svgCanvas.getSelectedElements()[0]
      } satisfies GestureMovedPayload)
    },

    pointerUp (ctx, ev) {
      if (!preview) return 'cancel'
      const drawn = preview
      // a press that never became a drag is a click (core/pointer-intent.ts): it draws nothing
      const kept = ev.dragging || kind.placedByClick ? kind.release(drawn) : null
      const at = onCanvas(ctx, ev)
      svgCanvas.call('gestureReleased', { event: ev.event, mouse_x: at.x, mouse_y: at.y, element: kept ?? drawn } satisfies GestureReleasedPayload)
      preview = null
      if (!kept) {
        discard(drawn)
        const pick = ev.dragging ? null : clickTarget()
        return pick ? { pick } : 'cancel'
      }
      // an image keeps its tool armed: selecting it in that mode asks for the picture's address
      return { created: kept, stayInTool: id === 'image' || undefined }
    },

    cancel () {
      // by id: a freehand release may already have put its shape where the trail was
      discard((preview && svgCanvas.getElement(preview.id)) ?? null)
      preview = null
    }
  })

  const kinds: Record<string, ShapeKind> = {
    line,
    rect: rect('rect'),
    square: rect('square'),
    circle,
    ellipse,
    frame,
    image,
    fhrect: freehand('rect'),
    fhellipse: freehand('ellipse')
  }
  for (const [id, kind] of Object.entries(kinds)) svgCanvas.registerTool(toolFor(id, kind))
}
