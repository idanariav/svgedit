/**
 * Snapping while drawing: the point a drawing tool places (the corner of a rectangle, a line's end, a pen anchor, a polygon's
 * centre) snaps through the canvas's snap service (`svgCanvas.snap`, core/snap.ts): to other objects' anchors, box corners /
 * midpoints / centres and edge lines, ruler guides and the page, to the construction angles from the point a line leaves
 * (`from`), to perpendicular and tangent points and to outlines when Snap to Path is on, or to whole pixels. The guides are
 * drawn by ext-smart-guides.
 *
 * One entry point, `svgCanvas.drawSnap.snapDrawPoint(x, y)`, called from the pointer prelude in `event.ts` (the built-in
 * drawing modes) and from the tool registry (tools that opt in with `snap: true`), so every drawing tool gets the same
 * behaviour. Grid snapping wins when it is on (the callers snap to the grid before they get here), as in VectorCraft.
 *
 * Inside a group being edited the point arrives in the group's local space: it is snapped in content space and brought back.
 *
 * Hover: with no button down the same snap shows where a press would land (the ring / guide lines of the gesture), through
 * `svgCanvas.drawSnap.hoverDrawSnap`. It clears on leaving the canvas or the snapping modes.
 *
 * @module draw-snap
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { fromCurrentGroupLocalPoint, isCreateInCurrentGroup, toCurrentGroupLocalPoint } from './event-group-context.ts'

/** The built-in modes in which a press or drag places a point. The pencil (`fhpath`) is free-hand, so it never snaps. */
const DRAW_SNAP_MODES = new Set([
  'text', 'line', 'foreignObject', 'frame', 'square', 'rect', 'image', 'circle', 'ellipse', 'fhellipse', 'fhrect', 'path'
])

export const isDrawSnapMode = (mode: string): boolean => DRAW_SNAP_MODES.has(mode)

interface Point { x: number, y: number }

/** What the service reads from its canvas. */
type Host = Pick<SvgCanvas, 'getCurConfig' | 'getCurrentMode' | 'getCurrentGroup' | 'snap' | 'showSnapOverlay'>

/**
 * `tool`: the caller is a registered tool that opted in (any mode);
 * `exclude`: objects not to snap to (the one being drawn);
 * `from`: where the line being drawn leaves from, in the same space as the point (construction angles, perpendicular, tangent).
 */
export interface DrawSnapOptions {
  tool?: boolean
  exclude?: Element[]
  from?: Point | null
}

/** The snapping-while-drawing service of one canvas (`svgCanvas.drawSnap`). */
export interface DrawSnap {
  /** The snapped point (document units), with its guides drawn, or the input when nothing applies. */
  snapDrawPoint (x: number, y: number, opts?: DrawSnapOptions): Point
  /**
   * The pointer moves over the canvas with no button down: show where a press would snap.
   * Nothing is recorded; the press snaps again on its own.
   */
  hoverDrawSnap (x: number, y: number, opts?: DrawSnapOptions): Point
  /** Forget the hover's targets and take its guides off the canvas. */
  clearDrawHover (): void
  /** End of a gesture: forget the targets (the drawing has changed); the caller clears the overlay itself. */
  clearDrawSnap (): void
}

export const createDrawSnap = (svgCanvas: Host): DrawSnap => {
  /** Whether the overlay currently shows a hover's guides (so only a hover clears them). */
  let hovering = false

  /** Whether a point placed now snaps at all. */
  const snapsHere = (opts: DrawSnapOptions): boolean => {
    if (!opts.tool && !DRAW_SNAP_MODES.has(svgCanvas.getCurrentMode())) return false
    const kind = svgCanvas.snap.mode('draw')
    return kind === 'smart' || kind === 'pixel' // the grid snaps in the callers, before they get here
  }

  /** Snap `pt`, which is in the group's local space inside a group being edited, in content space. */
  const snapAt = (pt: Point, opts: DrawSnapOptions): Point => {
    const local = isCreateInCurrentGroup(svgCanvas)
    const toContent = (p: Point): Point => (local ? fromCurrentGroupLocalPoint(svgCanvas, p.x, p.y) : p)
    const r = svgCanvas.snap.point(toContent(pt), { exclude: opts.exclude, from: opts.from ? toContent(opts.from) : null })
    if (!r.how && svgCanvas.snap.mode('draw') !== 'pixel') return pt
    return local ? toCurrentGroupLocalPoint(svgCanvas, r.x, r.y) : { x: r.x, y: r.y }
  }

  const snapDrawPoint: DrawSnap['snapDrawPoint'] = (x, y, opts = {}) => {
    if (!snapsHere(opts)) return { x, y }
    hovering = false // a press or drag takes the overlay over from the hover
    return snapAt({ x, y }, opts)
  }

  const clearDrawHover: DrawSnap['clearDrawHover'] = () => {
    if (hovering) {
      hovering = false
      svgCanvas.showSnapOverlay?.(null)
    }
  }

  const hoverDrawSnap: DrawSnap['hoverDrawSnap'] = (x, y, opts = {}) => {
    if (!snapsHere(opts)) { clearDrawHover(); return { x, y } }
    const snapped = snapAt({ x, y }, opts)
    hovering = true
    return snapped
  }

  const clearDrawSnap: DrawSnap['clearDrawSnap'] = () => {
    svgCanvas.snap.end()
    hovering = false // the caller clears the overlay itself
  }

  return { snapDrawPoint, hoverDrawSnap, clearDrawHover, clearDrawSnap }
}
