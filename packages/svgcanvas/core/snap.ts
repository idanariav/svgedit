/**
 * The snap service (`svgCanvas.snap`): the one door every gesture goes through to snap. It reads the settings, keeps the
 * targets for the gesture (collected once, in content space, dropped when the gesture ends or the drawing changes), runs the
 * engine (snap-engine.ts) and hands the marks to the overlay (`showSnapOverlay`). A move, a resize, a turn and a drawn point
 * differ only in the call; what "snapping is off" means (the master switch, the grid, whole pixels, Cmd / Ctrl held) is
 * decided here, once, by `mode(op)`.
 *
 * Grid snapping and pixel snapping replace smart guides while on, as VectorCraft's do: the grid is a setting of its own
 * (`gridSnapping`), pixels a snap option (`pixelSnapping`).
 * @module snap
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { PROPORTION_PULL, snapMoveProportions } from './proportions.ts'
import { snapAngle, snapMoveBox, snapMovePixel, snapPoint, snapPointPixel, snapScale, snapScalePixel } from './snap-engine.ts'
import type { Axis, PointResult, ScaleInput } from './snap-engine.ts'
import type { SnapMark } from './snap-overlay.ts'
import { readSnapSettings } from './snap-settings.ts'
import type { SnapSettings } from './snap-settings.ts'
import { collectSnapTargets } from './snap-targets.ts'
import type { Box, Pt, SnapTargets } from './snap-targets.ts'

/** What a snap serves: the point a tool places, a box being moved, a box being scaled. */
export type SnapOp = 'draw' | 'move' | 'scale'
/** What snaps for an op right now: nothing, whole pixels, the grid (the caller's own `snapToGrid`), or smart guides. */
export type SnapMode = 'off' | 'pixel' | 'grid' | 'smart'

export interface TargetOptions {
  /** objects left out: what is being moved, resized or drawn */
  exclude?: readonly Element[]
}

export interface MoveOptions extends TargetOptions {
  /** a Shift lock: the drag runs along this axis only */
  axis?: Axis | null
  /** the point of the selection the press took hold of (an anchor or the centre), if any: it snaps instead of the box */
  grab?: Pt | null
  /** the grab is the centre point: it takes points only, never lines */
  grabIsCentre?: boolean
}

export interface PointOptions extends TargetOptions {
  /** where the line being drawn leaves from (construction angles, perpendicular, tangent) */
  from?: Pt | null
  axis?: Axis | null
  /** points only, no lines (a grab by the centre) */
  pointsOnly?: boolean
}

export interface SnapApi {
  settings (): SnapSettings
  /** the pull distance in content units (screen pixels divided by the zoom) */
  tolerance (): number
  /** what snaps for `op` now */
  mode (op: SnapOp): SnapMode
  /** the targets for this gesture (cached until `end()`, or until the drawing changes) */
  targets (opts?: TargetOptions): SnapTargets
  /** Snap the move of `box` by `(dx, dy)`: the delta to use, with its guides drawn. */
  move (box: Box, dx: number, dy: number, opts?: MoveOptions): { dx: number, dy: number }
  /** Snap the factors of a scale; the geometry is the caller's (`edgesX`, `edgesY`, `boxAt`). */
  scale (input: Omit<ScaleInput, 'tol'>, opts?: TargetOptions): { sx: number, sy: number }
  /** Snap a turn (degrees) of an object about `center`; `axesOnly`: the turn is a change (a group's), so only the axes count. */
  turn (angle: number, center: Pt, opts?: TargetOptions & { axesOnly?: boolean }): number
  /** Snap a point a tool places or a selection is grabbed by; the guides are drawn. */
  point (pt: Pt, opts?: PointOptions): PointResult
  /** Draw `marks` (`null` clears). */
  show (marks: readonly SnapMark[] | null): void
  /** The gesture is over: forget its targets (the caller clears the overlay itself). */
  end (): void
}

type Host = Pick<SvgCanvas,
  'getCurConfig' | 'getZoom' | 'getSvgContent' | 'getStrokedBBoxDefaultVisible' | 'getResolution' | 'getGuides' | 'undoMgr' |
  'getCurrentDrawing' | 'getCurrentMode' | 'getCurrentGroup' | 'showSnapOverlay' | 'showSnapGuides' | 'call'>

/** Angles pull by this many degrees per tolerance pixel. */
const DEGREES_PER_PIXEL = 0.35

export const createSnap = (canvas: Host): SnapApi => {
  let cache: { key: string, targets: SnapTargets } | null = null
  /** The `snapTruncated` event went out for the drawing as it is: it comes again only after a collection that fits. */
  let reportedTruncation = false

  const settings = (): SnapSettings => readSnapSettings(canvas.getCurConfig())
  const tolerance = (): number => settings().tolerance / (canvas.getZoom() || 1)

  /** What changes the drawing under a gesture that is not itself an undo step (a new shape in the current layer). */
  const revision = (): string => [
    canvas.undoMgr?.getUndoStackSize?.(), canvas.undoMgr?.getRedoStackSize?.(),
    canvas.getCurrentDrawing?.()?.getCurrentLayer?.()?.childElementCount
  ].join('|')

  const targets = (opts: TargetOptions = {}): SnapTargets => {
    const s = settings()
    const exclude = (opts.exclude ?? []).filter(Boolean) as Element[]
    const enter = canvas.getCurrentGroup?.() ?? null
    const key = [exclude.map((el) => el.id || el.tagName).join(','), s.paths, s.bounds, enter?.id ?? '', revision()].join('#')
    if (cache && cache.key === key) return cache.targets
    const collected = collectSnapTargets(canvas, { exclude, segments: s.paths, bounds: s.bounds, enter })
    cache = { key, targets: collected }
    // a very large drawing outgrows the budgets (snap-targets.ts): the oldest, deepest art is not snapped to; say so once
    if (collected.truncated && !reportedTruncation) canvas.call?.('snapTruncated')
    reportedTruncation = collected.truncated
    return collected
  }

  const show = (marks: readonly SnapMark[] | null): void => {
    canvas.showSnapOverlay?.(marks && marks.length ? marks : null)
  }

  const mode = (op: SnapOp): SnapMode => {
    const s = settings()
    const config = canvas.getCurConfig()
    if (config.gridSnapping) return 'grid'
    if (op === 'draw' ? s.pixel.draw : op === 'move' ? s.pixel.move : s.pixel.scale) return 'pixel'
    return s.enabled ? 'smart' : 'off'
  }

  const move: SnapApi['move'] = (box, dx, dy, opts = {}) => {
    const kind = mode('move')
    let axis = opts.axis ?? null
    // Wireframe view's proportion lines come first, and an axis one of them takes is held: nothing after may move the box
    // off the line its guide shows. What is left snaps as ever.
    if (canvas.getCurConfig().wireframeSnapping) {
      const held = snapMoveProportions(box, dx, dy, canvas.getResolution(), PROPORTION_PULL / (canvas.getZoom() || 1), axis)
      canvas.showSnapGuides?.(held)
      ;({ dx, dy } = held)
      const x = !held.x && axis !== 'y'
      const y = !held.y && axis !== 'x'
      if ((held.x || held.y) && !x && !y) {
        show(null)
        return { dx, dy }
      }
      if (held.x) axis = 'y'
      if (held.y) axis = 'x'
    }
    if (kind === 'pixel') {
      show(null)
      return snapMovePixel(box, dx, dy, axis)
    }
    if (kind !== 'smart') return { dx, dy }
    const s = settings()
    const tol = tolerance()
    const t = targets(opts)
    // A drag that took hold of an anchor or the centre point snaps that point (the box edges serve a drag that took hold of nothing).
    if (opts.grab) {
      const at = { x: opts.grab.x + dx, y: opts.grab.y + dy }
      const hit = snapPoint(t, s, { pt: at, tol, axis, pointsOnly: opts.grabIsCentre })
      if (hit.how) {
        show(hit.marks)
        return { dx: dx + (hit.x - at.x), dy: dy + (hit.y - at.y) }
      }
    }
    const r = snapMoveBox(t, s, { box, dx, dy, tol, axis })
    show(r.marks)
    return { dx: r.dx, dy: r.dy }
  }

  const scale: SnapApi['scale'] = (input, opts = {}) => {
    const kind = mode('scale')
    if (kind === 'pixel') {
      show(null)
      return snapScalePixel(input)
    }
    if (kind !== 'smart') return { sx: input.sx, sy: input.sy }
    const r = snapScale(targets(opts), settings(), { ...input, tol: tolerance() })
    show(r.marks)
    return { sx: r.sx, sy: r.sy }
  }

  const turn: SnapApi['turn'] = (angle, center, opts = {}) => {
    const s = settings()
    if (!s.enabled || canvas.getCurConfig().gridSnapping) return angle
    const t = targets(opts)
    const r = snapAngle(opts.axesOnly ? { ...t, angles: [] } : t, s, angle, Math.max(1, s.tolerance * DEGREES_PER_PIXEL), center)
    show(r.marks)
    return r.angle
  }

  const point: SnapApi['point'] = (pt, opts = {}) => {
    const kind = mode('draw')
    if (kind === 'pixel') {
      const at = snapPointPixel(pt)
      show(null)
      return { x: at.x, y: at.y, how: null, point: null, xLine: null, yLine: null, marks: [] }
    }
    if (kind !== 'smart') return { x: pt.x, y: pt.y, how: null, point: null, xLine: null, yLine: null, marks: [] }
    const r = snapPoint(targets(opts), settings(), { pt, tol: tolerance(), from: opts.from, axis: opts.axis, pointsOnly: opts.pointsOnly })
    show(r.marks)
    return r
  }

  return { settings, tolerance, mode, targets, move, scale, turn, point, show, end: () => { cache = null } }
}
