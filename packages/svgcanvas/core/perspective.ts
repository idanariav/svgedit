/**
 * The drawing's perspective grid on the canvas (`svgCanvas.perspective`): the grid is drawing data, one attribute on
 * the root (`se:persp-grid`, written as an undo step), while whether it shows and which plane is active are the
 * session's view state. A shape on a plane is its flat source under the `plane` live effect (`distort.ts`),
 * marked `se:plane="left|right|ground"`. The maths is `perspective-grid.ts`, the on-canvas editor `ext-perspective`.
 *
 * @module perspective
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import { registerAttrValidator } from './drawing-invariants.ts'
import { anchorBBox, parseAnchors } from './anchor-path.ts'
import { distortFrame, paramsFromCorners } from './distort.ts'
import { computeFxD } from './live-effects.ts'
import { applyMatrix, invert } from './gradient-edit.ts'
import type { Matrix } from './gradient-edit.ts'
import { getMatrixToContent } from './math.ts'
import { setAttr } from './model/node.ts'
import { fromCurrentGroupLocalPoint, isCreateInCurrentGroup, toCurrentGroupLocalPoint } from './event-group-context.ts'
import { getPathDFromElement } from './path-utils.ts'
import {
  PLANES, checkGrid, drawnMap, formatGrid, parseGrid, snapOnPlane
} from './perspective-grid.ts'
import type { PerspectiveGrid, Plane, PointMap, Pt } from './perspective-grid.ts'

export const GRID_ATTR = 'se:persp-grid'
export const PLANE_ATTR = 'se:plane'
/** The live effect that shows a shape on its plane (`distort.ts`). */
export const PLANE_EFFECT = 'plane'

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

export interface Perspective {
  /** the drawing's grid, null when it has none */
  getGrid(): PerspectiveGrid | null
  /** Replace (null: remove) the grid as one undo step; false when nothing changed. */
  setGrid(grid: PerspectiveGrid | null, label?: string): boolean
  /** Write the grid inside the caller's transaction or gesture. */
  writeGrid(grid: PerspectiveGrid | null): void
  isVisible(): boolean
  setVisible(visible: boolean): void
  /** the plane chosen for new shapes (`none` after a load) */
  getPlane(): Plane | 'none'
  setPlane(plane: Plane | 'none'): void
  /** the plane shapes are drawn on right now: null while there is no grid, it is hidden or no plane is chosen */
  activePlane(): Plane | null
  /** `(x, y)`, in the space tool events come in, on the active plane's nearest gridline intersection; null to leave it to the square grid */
  snapPoint(x: number, y: number): Pt | null
  /** What `el`, a box shape being drawn, looks like on the active plane: path data in its own space, null when it cannot go there */
  previewD(el: Element): string | null
  /**
   * Put the newly drawn box shape `el` on the active plane, inside the caller's transaction. Returns the element
   * that stands for it then (`el` itself when no plane is active or it takes no effects), null when the shape
   * reaches beyond the horizon.
   */
  placeDrawn(el: Element): Element | null
}

export const createPerspective = (canvas: SvgCanvas): Perspective => {
  const svgCanvas = canvas
  registerAttrValidator(GRID_ATTR, (value) => (parseGrid(value) ? true : 'is not a usable perspective grid'))
  registerAttrValidator(PLANE_ATTR, (value) => ((PLANES as string[]).includes(value) ? true : 'is not left, right or ground'))

  // the view state belongs to the drawing on screen: a load starts over
  let view: { content: Element | null, visible: boolean, plane: Plane | 'none' } = { content: null, visible: true, plane: 'none' }
  const state = () => {
    const content = svgCanvas.getSvgContent()
    if (view.content !== content) view = { content, visible: true, plane: 'none' }
    return view
  }
  const announce = () => { svgCanvas.call('perspectiveChanged', undefined) }

  const getGrid = (): PerspectiveGrid | null => parseGrid(svgCanvas.getSvgContent().getAttribute(GRID_ATTR))

  const writeGrid = (grid: PerspectiveGrid | null): void => {
    if (grid && checkGrid(grid) !== true) return
    svgCanvas.snapshotHistory.edit('Perspective grid', (root) => setAttr(root, GRID_ATTR, grid ? formatGrid(grid) : null))
  }

  const activePlane = (): Plane | null => {
    const { visible, plane } = state()
    return visible && plane !== 'none' && getGrid() ? plane : null
  }

  /** `el`'s own coordinates to document units; a loose element (a preview in the tool overlay) stands in the entered group. */
  const matrixOf = (el: Element): Matrix => {
    if (svgCanvas.getSvgContent().contains(el)) return getMatrixToContent(el)
    const group = isCreateInCurrentGroup(svgCanvas) ? svgCanvas.getCurrentGroup() : null
    return group ? getMatrixToContent(group) : IDENTITY
  }

  /** The corners (unit box of `d`'s source) that show the flat shape of source `d` on `plane`. */
  const cornersOn = (el: Element, d: string, grid: PerspectiveGrid, plane: Plane): Record<string, number> | null => {
    const subpaths = parseAnchors(d)
    if (!subpaths.length) return null
    const { x, y, w, h } = distortFrame(anchorBBox(subpaths))
    const m = matrixOf(el)
    const back = invert(m)
    const flat = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }].map((p) => applyMatrix(m, p))
    const xs = flat.map((p) => p.x)
    const ys = flat.map((p) => p.y)
    const box = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
    const map: PointMap | null = drawnMap(grid, plane, box)
    if (!map || !back) return null
    const corners: Pt[] = []
    for (const p of flat) {
      const q = map(p)
      if (!q) return null
      const local = applyMatrix(back, q)
      corners.push({ x: (local.x - x) / w, y: (local.y - y) / h })
    }
    return paramsFromCorners(corners)
  }

  return {
    getGrid,
    writeGrid,
    setGrid: (grid, label = 'Perspective grid') => {
      const before = svgCanvas.getSvgContent().getAttribute(GRID_ATTR)
      if (before === (grid ? formatGrid(grid) : null) || (grid && checkGrid(grid) !== true)) return false
      // a new grid is there to be drawn on
      if (!before && grid) Object.assign(state(), { visible: true, plane: 'left' })
      svgCanvas.transact(label, () => writeGrid(grid))
      announce()
      return true
    },
    isVisible: () => state().visible,
    setVisible: (visible) => {
      state().visible = visible
      announce()
    },
    getPlane: () => state().plane,
    setPlane: (plane) => {
      state().plane = plane
      announce()
    },
    activePlane,
    snapPoint: (x, y) => {
      const plane = activePlane()
      const grid = plane && getGrid()
      if (!plane || !grid) return null
      const local = isCreateInCurrentGroup(svgCanvas)
      const at = local ? fromCurrentGroupLocalPoint(svgCanvas, x, y) : { x, y }
      const to = snapOnPlane(grid, plane, at)
      return to && local ? toCurrentGroupLocalPoint(svgCanvas, to.x, to.y) : to
    },
    previewD: (el) => {
      const plane = activePlane()
      const grid = plane && getGrid()
      const d = getPathDFromElement(el)
      if (!plane || !grid || !d) return null
      const params = cornersOn(el, d, grid, plane)
      return params && computeFxD(d, [{ name: PLANE_EFFECT, params }])
    },
    placeDrawn: (el) => {
      const plane = activePlane()
      const grid = plane && getGrid()
      const d = grid && svgCanvas.canApplyLiveEffect(el) ? getPathDFromElement(el) : null
      if (!plane || !grid || !d) return el
      const params = cornersOn(el, d, grid, plane)
      const placed = params && svgCanvas.applyLiveEffectsTo(el, [{ name: PLANE_EFFECT, params }])
      if (placed) svgCanvas.setElementAttributes('Perspective plane', placed, { [PLANE_ATTR]: plane })
      return placed ?? null
    }
  }
}
