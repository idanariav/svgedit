/**
 * Path-drawing and path-editing gestures (the Pen, the node editor's mouse handling, node delete / add / align) and the path-data converters.
 * @module path-actions
 * @license MIT
 *
 * @copyright 2011 Alexis Deveria, 2011 Jeff Schiller
 */

import { NS } from './namespaces.ts'
import { getUnits } from './units.ts'
import {
  transformPoint, snapToAngle, rectsIntersect,
  transformListToTransform, getTransformList
} from './math.ts'
import {
  assignAttributes, restoreAttr
} from './dom-utils.ts'
import { getBBox, requireBBox } from './bbox-utils.ts'
import { collectPathNodeTargets, snapPathNodeToTargets } from './path-node-guides.ts'
import { warn as logWarn } from '../common/logger.ts'
import { EPHEMERAL_ATTR } from './history.js'
import { deleteNodesD, averageNodesD, addAnchorPointsD } from './path-edit.ts'
import { anchorsToD } from './anchor-path.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { PathElement, PathObject, PathSegItem } from './path-types.ts'
import { findPenEnd, continuationD, drawnSubpath, joinDrawn, localD } from './pen-continue.ts'
import type { PenEnd } from './pen-continue.ts'
import type { XY } from './canvas-state.ts'
import { isCreateInCurrentGroup, toCurrentGroupLocalPoint, fromCurrentGroupLocalPoint } from './event-group-context.ts'

/** What a release handler hands back for the caller to keep or drop. */
export interface KeepElement { keep: boolean, element?: Element | null }

export interface NodePoint { x: number, y: number, type: number }

/** A segment as `convertPath` reads it: only the fields its command letter has are set. */
interface ConvertSeg {
  pathSegTypeAsLetter: string
  x?: number
  y?: number
  x1?: number
  y1?: number
  x2?: number
  y2?: number
  r1: number
  r2: number
  angle: number
  largeArcFlag?: boolean
  sweepFlag?: boolean
}

/** The path-drawing and node-editing gestures of one canvas (`svgCanvas.pathActions`). */
export interface PathActionsApi {
  select: (target: Element) => void
  mouseDown: (evt: MouseEvent, target: Element, startX: number, startY: number) => void
  /** `snap` (Shift): a dragged anchor snaps to the other nodes' x / y */
  mouseMove: (mouseX: number, mouseY: number, snap?: boolean) => void
  mouseUp: (evt: MouseEvent, element?: Element | null, mouseX?: number, mouseY?: number) => { keep: boolean, element?: Element | null } | void
  /** A node drag was rolled back (core/gesture-session.ts): forget it, and show the grips where the path now has its nodes. */
  endDrag: () => void
  clear: (keepSelection?: boolean) => void
  canDeleteNodes?: boolean
  closed_subpath?: boolean
  resetOrientation: (path: Element | null) => false | void
  zoomChange: () => void
  getNodePoint: () => NodePoint
  linkControlPoints: (linkPoints: boolean) => void
  clonePathNode: () => void
  deletePathNode: () => void
  averageSelectedNodes: (axis?: 'h' | 'v' | 'both') => void
  addAnchorPoints: () => void
  smoothPolylineIntoPath: (element: Element) => Element
  setSegType: (type: number) => void
  moveNode: (attr: string, newValue: number) => void
  toEditMode: (element: Element) => void
  toSelectMode: (elem?: Element | null) => void
  fixEnd: (elem: Element) => void
  convertPath: (pth: SVGPathElement, toRel: boolean) => string
  opencloseSubPath: () => void
  smoothSelectedNodes: () => void
  addSubPath: (on: boolean) => void
  hover: (mouseX: number | null, mouseY: number | null, mode?: string, shiftKey?: boolean) => void
}

export const createPathActions = (canvas: SvgCanvas): PathActionsApi => {
  const svgCanvas = canvas // per-instance; PathActions + convertPath below close over it
  const { shortFloat } = getUnits(canvas)
  /** Screen pixels within which a press counts as on an open path's end. */
  const PEN_END_REACH = 6
  const END_HINT_ID = 'pen_end_hint'
  /** The `Path` being edited (per instance); its class is built in path-method.ts's `init`. */
  let path = null as unknown as PathObject

  /**
 * Convert a path to one with only absolute or relative values.
 * @todo move to pathActions.js
 * @param pth the path to convert
 * @param toRel true of convert to relative
 */
  const convertPath = (pth: SVGPathElement, toRel: boolean): string => {
    const { pathSegList } = pth as PathElement
    const len = pathSegList.numberOfItems
    // The current point. Written relative, it is the point a reader gets back by adding up the rounded deltas, and each
    // delta is taken from there to the exact point (`ex`, `ey`): rounding each delta on its own let the error pile up along
    // the path (fifty segments ended a closed path 0.13 short of its start, and a live effect read that as an edit).
    let curx = 0; let cury = 0
    let ex = 0; let ey = 0
    let d = ''
    let lastM: number[] | null = null
    let lastME = [0, 0]
    const round = (v: number): number => (toRel ? Number(shortFloat(v)) : v)

    for (let i = 0; i < len; ++i) {
      const seg = pathSegList.getItem(i) as unknown as ConvertSeg
      // if these properties are not in the segment, set them to zero
      let x = seg.x || 0
      let y = seg.y || 0
      let x1 = seg.x1 || 0
      let y1 = seg.y1 || 0
      let x2 = seg.x2 || 0
      let y2 = seg.y2 || 0

      // const type = seg.pathSegType;
      // const pathMap = svgCanvas.getPathMap();
      // let letter = pathMap[type][toRel ? 'toLowerCase' : 'toUpperCase']();
      let letter = seg.pathSegTypeAsLetter
      const relIn = letter !== 'z' && letter !== 'Z' && letter === letter.toLowerCase()
      const upper = letter.toUpperCase()
      const end = upper === 'Z'
        ? lastME
        : [upper === 'V' ? ex : (relIn ? ex : 0) + x, upper === 'H' ? ey : (relIn ? ey : 0) + y]
      if (toRel && relIn) {
        // a relative segment is relative to the exact point: make it relative to the reconstructed one
        const dx = ex - curx; const dy = ey - cury
        x += dx; y += dy; x1 += dx; y1 += dy; x2 += dx; y2 += dy
      }
      if (upper === 'M') lastME = end

      switch (letter) {
        case 'z': // z,Z closepath (Z/z)
        case 'Z':
          d += 'z'
          if (lastM) {
            curx = lastM[0]
            cury = lastM[1]
          }
          break
        case 'H': // absolute horizontal line (H)
          x -= curx
          // Fallthrough
        case 'h': // relative horizontal line (h)
          if (toRel) {
            y = ey - cury
            curx += round(x)
            cury += round(y)
            letter = 'l'
          } else {
            y = cury
            x += curx
            curx = x
            letter = 'L'
          }
          // Convert to "line" for easier editing
          d += pathDSegment(letter, [[x, y]])
          break
        case 'V': // absolute vertical line (V)
          y -= cury
          // Fallthrough
        case 'v': // relative vertical line (v)
          if (toRel) {
            x = ex - curx
            curx += round(x)
            cury += round(y)
            letter = 'l'
          } else {
            x = curx
            y += cury
            cury = y
            letter = 'L'
          }
          // Convert to "line" for easier editing
          d += pathDSegment(letter, [[x, y]])
          break
        case 'M': // absolute move (M)
        case 'L': // absolute line (L)
        case 'T': // absolute smooth quad (T)
          x -= curx
          y -= cury
          // Fallthrough
        case 'l': // relative line (l)
        case 'm': // relative move (m)
        case 't': // relative smooth quad (t)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = letter.toLowerCase()
          } else {
            x += curx
            y += cury
            curx = x
            cury = y
            letter = letter.toUpperCase()
          }
          if (letter === 'm' || letter === 'M') { lastM = [curx, cury] }

          d += pathDSegment(letter, [[x, y]])
          break
        case 'C': // absolute cubic (C)
          x -= curx; x1 -= curx; x2 -= curx
          y -= cury; y1 -= cury; y2 -= cury
          // Fallthrough
        case 'c': // relative cubic (c)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 'c'
          } else {
            x += curx; x1 += curx; x2 += curx
            y += cury; y1 += cury; y2 += cury
            curx = x
            cury = y
            letter = 'C'
          }
          d += pathDSegment(letter, [[x1, y1], [x2, y2], [x, y]])
          break
        case 'Q': // absolute quad (Q)
          x -= curx; x1 -= curx
          y -= cury; y1 -= cury
          // Fallthrough
        case 'q': // relative quad (q)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 'q'
          } else {
            x += curx; x1 += curx
            y += cury; y1 += cury
            curx = x
            cury = y
            letter = 'Q'
          }
          d += pathDSegment(letter, [[x1, y1], [x, y]])
          break
        case 'A':
          x -= curx
          y -= cury
          // fallthrough
        case 'a': // relative elliptical arc (a)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 'a'
          } else {
            x += curx
            y += cury
            curx = x
            cury = y
            letter = 'A'
          }
          d += pathDSegment(letter, [[seg.r1, seg.r2]], [
            seg.angle,
            (seg.largeArcFlag ? 1 : 0),
            (seg.sweepFlag ? 1 : 0)
          ], [x, y])
          break
        case 'S': // absolute smooth cubic (S)
          x -= curx; x2 -= curx
          y -= cury; y2 -= cury
          // Fallthrough
        case 's': // relative smooth cubic (s)
          if (toRel) {
            curx += round(x)
            cury += round(y)
            letter = 's'
          } else {
            x += curx; x2 += curx
            y += cury; y2 += cury
            curx = x
            cury = y
            letter = 'S'
          }
          d += pathDSegment(letter, [[x2, y2], [x, y]])
          break
      } // switch on path segment type
      ex = end[0]; ey = end[1]
    } // for each segment
    return d
  }

  /**
 * TODO: refactor callers in `convertPath` to use `getPathDFromSegments` instead of this function.
 * Legacy code refactored from `svgcanvas.pathActions.convertPath`.
 * @param letter path segment command (letter in potentially either case from {@link module:path.pathMap}; see [SVGPathSeg#pathSegTypeAsLetter]{@link https://www.w3.org/TR/SVG/single-page.html#paths-__svg__SVGPathSeg__pathSegTypeAsLetter})
 * @param points x,y points
 * @param morePoints x,y points
 * @param lastPoint x,y point
 */
  const pathDSegment = (letter: string, points: number[][], morePoints?: number[], lastPoint?: number[]): string => {
    const parts = [
      letter + points.map(pnt => shortFloat(pnt)).join(' '),
      morePoints ? morePoints.join(' ') : null,
      lastPoint ? shortFloat(lastPoint) : null
    ].filter(Boolean)
    return parts.join(' ')
  }

  /**
 * Build a new `d` attribute for `path` with every selected node removed and the
 * shape kept: the sub-path stays exactly as continuous/closed as it was
 * (splitting a path open is the cutter tool's job, not delete-node's), and
 * the neighbours keep their handle directions while their facing handles are
 * refitted so one cubic follows the two old segments (two straight segments
 * become one). Several nodes are removed one after another. See
 * `core/path-edit.js` (`removeAnchor`) and `core/bezier-fit.js`.
 * @param pathObj the path being edited
 * @returns the rebuilt `d`, or '' if nothing renderable remains
 */
  const buildReconnectedPathData = (pathObj: PathObject): string => deleteNodesD(pathObj.segs, pathObj.selected_pts)

  /**
* Group: Path edit functions.
* Functions relating to editing path elements.
*/
  class PathActions {
    #subpath = false
    #newPoint: number[] | null = null
    /** where the pointer was (screen px) when the point being placed was pressed */
    #pressClient: [number, number] | null = null
    #firstCtrl: number[] | null = null
    #currentPath: (Element | false) | null = null
    #hasMoved = false
    #downOnPath = false
    // The open path the Pen is carrying on (pressed at one of its ends): hidden while
    // the drawing stands in for it, then given the drawing's geometry on commit.
    #continued: { elem: Element; count: number } | null = null
    // Whether the node-alignment snap (see mouseMove's smartSnapping branch)
    // applied at any point during the drag currently in progress — reset at
    // drag-start, read (and logged) once at drag-end, since the per-mousemove
    // snap decision itself is too high-frequency to log.
    #snappedDuringDrag = false
    /** How far a Shift-snap has put the dragged anchor from the pointer (path units) */
    #snapOffset = { x: 0, y: 0 }

    /**
  * This function converts a polyline (created by the fh_path tool) into
  * a path element and coverts every three line segments into a single bezier
  * curve in an attempt to smooth out the free-hand.
  */
    #smoothPolylineIntoPath = (element: Element): Element => {
      const { points } = element as SVGPolylineElement
      const N = points.numberOfItems
      if (N >= 4) {
      // loop through every 3 points and convert to a cubic bezier curve segment
      //
      // NOTE: this is cheating, it means that every 3 points has the potential to
      // be a corner instead of treating each point in an equal manner. In general,
      // this technique does not look that good.
      //
      // I am open to better ideas!
      //
      // Reading:
      // - http://www.efg2.com/Lab/Graphics/Jean-YvesQueinecBezierCurves.htm
      // - https://www.codeproject.com/KB/graphics/BezierSpline.aspx?msg=2956963
      // - https://www.ian-ko.com/ET_GeoWizards/UserGuide/smooth.htm
      // - https://www.cs.mtu.edu/~shene/COURSES/cs3621/NOTES/spline/Bezier/bezier-der.html
        let curpos = points.getItem(0)
        let prevCtlPt = null
        const parts: string[] = []
        parts.push(`M${curpos.x},${curpos.y} C`)
        let i
        for (i = 1; i <= (N - 4); i += 3) {
          let ct1 = points.getItem(i) as XY
          const ct2 = points.getItem(i + 1)
          const end = points.getItem(i + 2)

          // if the previous segment had a control point, we want to smooth out
          // the control points on both sides
          if (prevCtlPt) {
            const newpts = svgCanvas.smoothControlPoints(prevCtlPt, ct1, curpos)
            if (newpts?.length === 2) {
              const prevArr = parts[parts.length - 1].split(',')
              prevArr[2] = String(newpts[0].x)
              prevArr[3] = String(newpts[0].y)
              parts[parts.length - 1] = prevArr.join(',')
              ct1 = newpts[1]
            }
          }

          parts.push([ct1.x, ct1.y, ct2.x, ct2.y, end.x, end.y].join(','))

          curpos = end
          prevCtlPt = ct2
        }
        // handle remaining line segments
        parts.push('L')
        while (i < N) {
          const pt = points.getItem(i)
          parts.push([pt.x, pt.y].join(','))
          i++
        }
        const d = parts.join(' ')

        element = svgCanvas.addSVGElementsFromJson({
          element: 'path',
          curStyles: true,
          attr: {
            id: svgCanvas.getId(),
            d,
            fill: 'none',
            'data-freehand': '1',
            'data-se-ephemeral': '' // taken into the drawing on release (event.ts `commitDrawn`)
          }
        })
      // No need to call "changed", as this is already done under mouseUp
      }
      return element
    }

    /**
     * The Pen draws in the entered group's space (event.ts maps every press and move there), but its rubber band, grips
     * and handles are an overlay in document units. A point in the drawing's space × zoom, in document units × zoom.
     */
    #toOverlay (x: number, y: number): [number, number] {
      if (!isCreateInCurrentGroup(svgCanvas)) return [x, y]
      const zoom = svgCanvas.getZoom()
      const p = fromCurrentGroupLocalPoint(svgCanvas, x / zoom, y / zoom)
      return [p.x * zoom, p.y * zoom]
    }

    /** The inverse of `#toOverlay`: an overlay point (document units × zoom) in the drawing's space × zoom. */
    #fromOverlay (x: number, y: number): [number, number] {
      if (!isCreateInCurrentGroup(svgCanvas)) return [x, y]
      const zoom = svgCanvas.getZoom()
      const p = toCurrentGroupLocalPoint(svgCanvas, x / zoom, y / zoom)
      return [p.x * zoom, p.y * zoom]
    }

    /**
     * The open path end under (x, y) that the Pen could carry on or join to: ends of
     * the carried-on path itself are not offered (clicking its far end closes it).
     */
    #penEnd (x: number, y: number, drawnPath: Element | null): PenEnd | null {
      const layer = svgCanvas.getCurrentGroup() || svgCanvas.getCurrentDrawing().getCurrentLayer()
      const exclude = [drawnPath, this.#continued?.elem].filter(Boolean) as Element[]
      return findPenEnd(layer, x, y, PEN_END_REACH / svgCanvas.getZoom(), exclude)
    }

    /**
     * Start a drawing that carries on `end`'s path from the pressed end.
     */
    #carryOn (end: PenEnd, stretchy: Element) {
      const zoom = svgCanvas.getZoom()
      this.#newPoint = null
      this.#firstCtrl = null
      const drawn = svgCanvas.addSVGElementsFromJson({
        element: 'path',
        curStyles: true,
        attr: {
          d: continuationD(end),
          id: svgCanvas.getNextId('path'),
          opacity: svgCanvas.getOpacity() / 2,
          [EPHEMERAL_ATTR]: '' // taken into the drawing when it is finished
        }
      })
      svgCanvas.setDrawnPath((drawn as PathElement))
      this.#continued = { elem: end.elem, count: (drawn as PathElement).pathSegList.numberOfItems }
      // The carried-on path is hidden while the drawing stands in for it: by the interaction sheet, not an attribute (an
      // attribute would be part of the drawing, and of the undo state a press takes while the drawing is under way)
      svgCanvas.interactionStyle.mark('pen-continued', () => this.#continued?.elem.isConnected ? [this.#continued.elem] : [], 'display: none')
      const [x, y] = this.#toOverlay(end.point.x * zoom, end.point.y * zoom)
      stretchy.setAttribute('d', `M${x} ${y} ${x} ${y}`)
      svgCanvas.addPointGrip(this.#continued.count - 1, x, y)
    }

    /**
     * Finish the drawing by joining it to `end`'s path.
     */
    #joinTo (end: PenEnd, drawnPath: Element, stretchy: Element) {
      const drawn = drawnSubpath(drawnPath.getAttribute('d') ?? '')
      this.#newPoint = null
      if (!drawn) return
      const { subpath, keepsDrawing } = joinDrawn(drawn, end, !!this.#continued)
      const survivor = keepsDrawing && this.#continued ? this.#continued.elem : end.elem
      svgCanvas.removePath_(svgCanvas.getId())
      stretchy.remove()
      svgCanvas.setDrawnPath(null)
      svgCanvas.setStarted(false)
      this.#commitInto(survivor, anchorsToD([subpath]), keepsDrawing ? [end.elem] : [], drawnPath)
    }

    /**
     * Give `survivor` the finished geometry (path data in the layer's space) (and drop the paths it absorbed) as one
     * undo step, in place of the throwaway drawing.
     */
    #commitInto (survivor: Element, containerD: string, absorbed: Element[], drawnPath: Element) {
      const label = absorbed.length || (this.#continued && survivor !== this.#continued.elem) ? 'Join paths' : 'Continue path'
      svgCanvas.getCurrentDrawing().releaseId(drawnPath.id)
      drawnPath.remove()
      svgCanvas.getElement('path_stretch_line')?.remove()
      this.#restoreContinued()
      for (const grip of svgCanvas.getElement('pathpointgrip_container')?.querySelectorAll('*') ?? []) {
        grip.setAttribute('display', 'none')
      }
      this.#hideEndHint()
      // `containerD` is in the layer's space; the survivor keeps its own transform.
      const sp = drawnSubpath(containerD)
      const d = (sp && localD(survivor, sp)) ?? containerD
      svgCanvas.transact(label, () => {
        survivor.setAttribute('d', d)
        for (const el of absorbed) el.remove()
      })
      if (!svgCanvas.getToolLocked()) {
        svgCanvas.setMode('select')
        svgCanvas.selectOnly([survivor], true)
      }
      svgCanvas.call('changed', [survivor])
    }

    /** Un-hide the path the drawing stood in for. */
    #restoreContinued () {
      if (!this.#continued) return
      this.#continued = null
      svgCanvas.interactionStyle.refresh()
    }

    /**
     * The pointer moved with no button down in `path` or `fhpath` mode (`null` coordinates just hide the ring).
     */
    hover (mouseX: number | null, mouseY: number | null, mode: string = 'path', shiftKey: boolean = false): void {
      // The Pen only carries on / joins with Shift held, so the ring shows only then.
      if (mouseX === null || mouseY === null || (mode === 'path' && !shiftKey)) this.#hideEndHint()
      else this.#showEndHint(mouseX, mouseY, mode)
    }

    /**
     * A ring on the open end the next press would carry on or join to (screen coordinates).
     */
    #showEndHint (mouseX: number, mouseY: number, mode: string = 'path'): void {
      const zoom = svgCanvas.getZoom()
      const at = [mouseX / zoom, mouseY / zoom] as [number, number]
      const end = this.#subpath
        ? null
        : mode === 'fhpath' ? svgCanvas.pencilEnd?.(...at) : this.#penEnd(...at, svgCanvas.getDrawnPath())
      if (!end) {
        this.#hideEndHint()
        return
      }
      // Which cursor says what a press would do: carry the path on, or (the pen, with a drawing under way) join to it.
      svgCanvas.setCursorHint(mode === 'path' && svgCanvas.getDrawnPath() ? 'join' : 'continue')
      let ring = svgCanvas.getElement(END_HINT_ID)
      if (!ring) {
        ring = document.createElementNS(NS.SVG, 'circle')
        assignAttributes(ring, {
          id: END_HINT_ID, r: 7, fill: 'none', stroke: '#22C', 'stroke-width': 1.5, 'pointer-events': 'none'
        })
        const parentGroup = svgCanvas.getElement('selectorParentGroup') as Element
        parentGroup.append(ring)
      }
      // The end is in the space of the layer or entered group the drawing goes into; the ring is in document units.
      const container = svgCanvas.frames.drawingSpace()
      const toDoc = container && svgCanvas.frames.localToDoc(container)
      const shown = toDoc ? new DOMPoint(end.point.x, end.point.y).matrixTransform(toDoc) : end.point
      assignAttributes(ring, { cx: shown.x * zoom, cy: shown.y * zoom, display: 'inline' })
    }

    #hideEndHint () {
      svgCanvas.getElement(END_HINT_ID)?.setAttribute('display', 'none')
      svgCanvas.setCursorHint(null)
    }

    mouseDown (evt: MouseEvent, mouseTarget: Element, startX: number, startY: number): boolean | void {
      let id
      if (svgCanvas.getCurrentMode() === 'path') {
        let mouseX = startX // Was this meant to work with the other `mouseX`? (was defined globally so adding `let` to at least avoid a global)
        let mouseY = startY // Was this meant to work with the other `mouseY`? (was defined globally so adding `let` to at least avoid a global)

        const zoom = svgCanvas.getZoom()
        let x = mouseX / zoom
        let y = mouseY / zoom
        let stretchy = svgCanvas.getElement('path_stretch_line')
        this.#newPoint = [x, y]
        this.#pressClient = [evt.clientX, evt.clientY]
        const rawX = x
        const rawY = y

        if (svgCanvas.getGridSnapping()) {
          const sp = svgCanvas.snapPointToGrid(x, y)
          x = sp.x
          y = sp.y
          mouseX = x * zoom
          mouseY = y * zoom
        }

        if (!stretchy) {
          stretchy = document.createElementNS(NS.SVG, 'path')
          assignAttributes(stretchy, {
            id: 'path_stretch_line',
            stroke: '#22C',
            'stroke-width': '0.5',
            fill: 'none'
          })
          const parentGroup = svgCanvas.getElement('selectorParentGroup') as Element
          parentGroup.append(stretchy)
        }
        stretchy.setAttribute('display', 'inline')

        let keep = null
        let index
        // if pts array is empty, create path element with M at current point
        const drawnPath = svgCanvas.getDrawnPath()
        const end = this.#subpath || !evt.shiftKey ? null : this.#penEnd(rawX, rawY, drawnPath)
        if (!drawnPath && end) {
          this.#carryOn(end, stretchy)
          return undefined
        }
        if (drawnPath && end) {
          this.#joinTo(end, drawnPath, stretchy)
          return undefined
        }
        if (!drawnPath) {
          if (!this.#subpath) {
          // Starting a brand-new path (not extending the currently-tracked
          // one via addSubPath(true)) claims grip indices from 0 again —
          // the same indices path-node grips are cached/reused under
          // elsewhere (see `pathpointgrip_${index}` in path-method.js).
          // Any grip still `display:inline` here is left over from
          // whatever was previously drawn/edited and would otherwise sit
          // orphaned on screen at its old position for the whole time this
          // path is drawn. Hide everything first,
          // mirroring Path#init()'s hide-all-then-reveal-mine guard for
          // entering pathedit mode, which this freehand-draw path lacks.
            const pointGripContainer = svgCanvas.getElement('pathpointgrip_container')
            if (pointGripContainer) {
              Array.prototype.forEach.call(pointGripContainer.querySelectorAll('*'), (el) => {
                el.setAttribute('display', 'none')
              })
            }
          }
          const dAttr = `M${x},${y} `
          /* drawnPath = */ svgCanvas.setDrawnPath((svgCanvas.addSVGElementsFromJson({
            element: 'path',
            curStyles: true,
            attr: {
              d: dAttr,
              id: svgCanvas.getNextId('path'),
              opacity: svgCanvas.getOpacity() / 2,
              // a preview until it is finished (event.ts `commitDrawn`): a press while it is drawn takes no undo state with it
              [EPHEMERAL_ATTR]: ''
            }
          }) as PathElement))
          // set stretchy line to first point
          const [ox, oy] = this.#toOverlay(mouseX, mouseY)
          stretchy.setAttribute('d', `M${ox} ${oy} ${ox} ${oy}`)
          index = this.#subpath ? path.segs.length : 0
          svgCanvas.addPointGrip(index, ox, oy)
        } else {
        // determine if we clicked on an existing point
          const seglist = drawnPath.pathSegList
          let i = seglist.numberOfItems
          const FUZZ = 6 / zoom
          let clickOnPoint = false
          while (i) {
            i--
            // The carried-on path's own points: only its first one (closing the loop) counts.
            if (this.#continued && i >= 1 && i < this.#continued.count) continue
            const item = seglist.getItem(i)
            const px = item.x; const py = item.y
            // found a matching point
            if (x >= (px - FUZZ) && x <= (px + FUZZ) &&
              y >= (py - FUZZ) && y <= (py + FUZZ)
            ) {
              clickOnPoint = true
              break
            }
          }

          // get path element that we are in the process of creating
          id = svgCanvas.getId()

          // Remove previous path object if previously created
          svgCanvas.removePath_(id)

          const newpath = svgCanvas.getElement(id) as Element
          let newseg
          let sSeg
          const len = seglist.numberOfItems
          // if we clicked on an existing point, then we are done this path, commit it
          // (i, i+1) are the x,y that were clicked on
          if (clickOnPoint) {
          // The first point closes the path; any other point finishes it open. A 2-point path closes
          // only along a curved closing edge: a straight one (or a close on the last point, as this
          // once did) makes a shape that runs out and back over itself (M A L B L A Z).
            sSeg = (stretchy as PathElement).pathSegList.getItem(1)
            const closes = i === 0 && (len >= 3 || (len === 2 && sSeg.pathSegType !== 4))
            if (closes) {
            // Create end segment
              const absX = seglist.getItem(0).x
              const absY = seglist.getItem(0).y

              const [c1x, c1y] = sSeg.pathSegType === 4 ? [0, 0] : this.#fromOverlay(sSeg.x1, sSeg.y1)
              newseg = sSeg.pathSegType === 4
                ? drawnPath.createSVGPathSegLinetoAbs(absX, absY)
                : drawnPath.createSVGPathSegCurvetoCubicAbs(absX, absY, c1x / zoom, c1y / zoom, absX, absY)

              const endseg = drawnPath.createSVGPathSegClosePath()
              seglist.appendItem(newseg)
              seglist.appendItem(endseg)
            } else if (len < 2) {
              keep = false
              return keep
            }
            svgCanvas.logDebugEvent?.('path-draw-commit', {
              elemId: drawnPath.id,
              closed: closes,
              clickedIndex: i,
              segCount: seglist.numberOfItems,
              locked: svgCanvas.getToolLocked(),
              d: drawnPath.getAttribute('d')
            })
            stretchy.remove()

            // This will signal to commit the path
            // const element = newpath; // Other event handlers define own `element`, so this was probably not meant to interact with them or one which shares state (as there were none); I therefore adding a missing `var` to avoid a global
            /* drawnPath = */ svgCanvas.setDrawnPath(null)
            svgCanvas.setStarted(false)

            if (this.#continued) {
              this.#commitInto(this.#continued.elem, (newpath.getAttribute('d') as string), [], newpath)
              return false
            }

            if (this.#subpath) {
              if (path.matrix) {
                svgCanvas.remapElement(newpath, {}, path.matrix.inverse())
              }

              const newD = newpath.getAttribute('d')
              const origD = path.elem.getAttribute('d')
              path.elem.setAttribute('d', (origD ?? '') + (newD ?? ''))
              newpath.remove()
              if (path.matrix) {
                svgCanvas.recalcRotatedPath()
              }
              svgCanvas.pathActions.toEditMode(path.elem)
              path.selectPt()
              return false
            }

            // Committing a top-level path here only clears `drawnPath` — the
            // grips this draw left `display:inline` in the shared
            // pathpointgrip_container aren't hidden until later, in the
            // mouseup handler (event.js), which calls `getPath_(element).show
            // (false)` *only* when the tool isn't locked; in "draw multiple"
            // (lock) mode it just re-arms the path tool and skips that call
            // entirely, so this path's nodes stay lit until the *next* path's
            // first click hides them via the guard above — or, if the user
            // does anything else first (switch tools, save, select), they
            // never get hidden at all. Even outside lock mode, mouseup fires
            // as a separate event after this mousedown, so any snapshot/redraw
            // in that gap sees this path's nodes with no path considered
            // "current" to own them. Hiding them here, synchronously, closes
            // both gaps regardless of tool-lock state or mouseup timing.
            svgCanvas.getPath_((newpath as SVGPathElement)).show(false)
          // else, create a new point, update path element
          } else {
          // Checks if current target or parents are #svgcontent
            if (!(svgCanvas.getContainer() !== svgCanvas.getMouseTarget(evt) && svgCanvas.getContainer().contains(
              svgCanvas.getMouseTarget(evt)
            ))) {
            // Clicked outside canvas, so don't make point
              return false
            }

            const num = drawnPath.pathSegList.numberOfItems
            const last = drawnPath.pathSegList.getItem(num - 1)
            const lastx = last.x; const lasty = last.y

            if (evt.shiftKey) {
              const xya = snapToAngle(lastx, lasty, x, y);
              ({ x, y } = xya)
            }

            // Use the segment defined by stretchy
            // (the stretchy line is in overlay units: its handles back in the drawing's space)
            sSeg = (stretchy as PathElement).pathSegList.getItem(1)
            const curve = sSeg.pathSegType !== 4
            const [h1x, h1y] = curve ? this.#fromOverlay(sSeg.x1, sSeg.y1) : [0, 0]
            const [h2x, h2y] = curve ? this.#fromOverlay(sSeg.x2, sSeg.y2) : [0, 0]
            newseg = !curve
              ? drawnPath.createSVGPathSegLinetoAbs(svgCanvas.round(x), svgCanvas.round(y))
              : drawnPath.createSVGPathSegCurvetoCubicAbs(
                svgCanvas.round(x),
                svgCanvas.round(y),
                h1x / zoom,
                h1y / zoom,
                h2x / zoom,
                h2y / zoom
              )

            drawnPath.pathSegList.appendItem(newseg)

            ;[x, y] = this.#toOverlay(x * zoom, y * zoom)

            // set stretchy line to latest point
            stretchy.setAttribute('d', ['M', x, y, x, y].join(' '))
            index = num
            if (this.#subpath) { index += path.segs.length }
            svgCanvas.addPointGrip(index, x, y)
          }
        // keep = true;
        }

        return undefined
      }

      // TODO: Make sure currentPath isn't null at this point
      if (!path) { return undefined }

      path.storeD();

      ({ id } = (evt.target as Element))
      this.#downOnPath = false
      let curPt
      if (id.startsWith('pathpointgrip_')) {
      // Select this point
        curPt = path.cur_pt = Number.parseInt(id.slice(14))
        path.dragging = [startX, startY]
        this.#snappedDuringDrag = false
        this.#snapOffset = { x: 0, y: 0 }
        const seg = path.segs[curPt]

        // only clear selection if shift is not pressed (otherwise, add
        // node to selection)
        if (!evt.shiftKey) {
          if (path.selected_pts.length <= 1 || !seg.selected) {
            path.clearSelection()
          }
          path.addPtsToSelection(curPt)
        } else if (seg.selected) {
          path.removePtFromSelection(curPt)
        } else {
          path.addPtsToSelection(curPt)
        }
        svgCanvas.logDebugEvent?.('path-node-select', {
          elemId: path.elem.id, index: curPt, kind: 'point', shiftKey: evt.shiftKey
        })
      } else if (id.startsWith('ctrlpointgrip_')) {
        path.dragging = [startX, startY]
        this.#snappedDuringDrag = false
        this.#snapOffset = { x: 0, y: 0 }

        const parts = id.split('_')[1].split('c')
        curPt = Number(parts[0])
        const ctrlNum = Number(parts[1])
        path.selectPt(curPt, ctrlNum)
        svgCanvas.logDebugEvent?.('path-node-select', {
          elemId: path.elem.id, index: curPt, kind: 'ctrl', ctrlNum, shiftKey: evt.shiftKey
        })
      } else if (mouseTarget === path.elem || evt.target === path.elem) {
      // Clicked the path's own stroke (between grips), not a grip. The stroke
      // runs right under the control handles, so a near-miss here must NOT
      // marquee-select, reselect a neighbouring node, or exit edit mode —
      // only the node/handle grips themselves change the selection.
        this.#downOnPath = true
        return undefined
      }

      // Start selection box
      if (!path.dragging) {
        let rubberBox = svgCanvas.getRubberBox()
        if (!rubberBox) {
          rubberBox = (svgCanvas.setRubberBox(
            svgCanvas.selectorManager.getRubberBandBox()
          ) as Element)
        }
        const zoom = svgCanvas.getZoom()
        assignAttributes(rubberBox, {
          x: startX * zoom,
          y: startY * zoom,
          width: 0,
          height: 0,
          display: 'inline'
        }, 100)
      }
      return undefined
    }

    mouseMove (mouseX: number, mouseY: number, snap: boolean = false): void {
      const zoom = svgCanvas.getZoom()
      this.#hasMoved = true
      const drawnPath = svgCanvas.getDrawnPath()
      if (svgCanvas.getCurrentMode() === 'path') {
        if (!drawnPath) { return }
        const seglist = drawnPath.pathSegList
        const index = seglist.numberOfItems - 1

        if (this.#newPoint) {
        // First point
        // if (!index) { return; }

          // Set control points
          const pointGrip1 = svgCanvas.addCtrlGrip('1c1')
          const pointGrip2 = svgCanvas.addCtrlGrip('0c2')

          // dragging pointGrip1 (the grips and the line are in overlay units, the path in the drawing's space)
          const [g1x, g1y] = this.#toOverlay(mouseX, mouseY)
          pointGrip1.setAttribute('cx', String(g1x))
          pointGrip1.setAttribute('cy', String(g1y))
          pointGrip1.setAttribute('display', 'inline')

          const ptX = this.#newPoint[0]
          const ptY = this.#newPoint[1]

          // set curve
          // const seg = seglist.getItem(index);
          const curX = (mouseX as number) / zoom
          const curY = (mouseY as number) / zoom
          const altX = (ptX + (ptX - curX))
          const altY = (ptY + (ptY - curY))

          const [g2x, g2y] = this.#toOverlay(altX * zoom, altY * zoom)
          pointGrip2.setAttribute('cx', String(g2x))
          pointGrip2.setAttribute('cy', String(g2y))
          pointGrip2.setAttribute('display', 'inline')

          const ctrlLine = svgCanvas.getCtrlLine(1)
          assignAttributes(ctrlLine, {
            x1: g1x,
            y1: g1y,
            x2: g2x,
            y2: g2y,
            display: 'inline'
          })

          if (index === 0) {
            this.#firstCtrl = [mouseX, mouseY]
          } else {
            const last = seglist.getItem(index - 1)
            let lastX = last.x
            let lastY = last.y

            if (last.pathSegType === 6) {
              lastX += (lastX - last.x2)
              lastY += (lastY - last.y2)
            } else if (this.#firstCtrl) {
              lastX = this.#firstCtrl[0] / zoom
              lastY = this.#firstCtrl[1] / zoom
            }
            svgCanvas.replacePathSeg(6, index, [ptX, ptY, lastX, lastY, altX, altY], drawnPath)
          }
        } else {
          const stretchy = svgCanvas.getElement('path_stretch_line')
          if (stretchy) {
            // in overlay units (the path's points are in the drawing's space)
            const [mx, my] = this.#toOverlay(mouseX, mouseY)
            const prev = seglist.getItem(index)
            if (prev.pathSegType === 6) {
              const prevX = prev.x + (prev.x - prev.x2)
              const prevY = prev.y + (prev.y - prev.y2)
              const [px, py] = this.#toOverlay(prevX * zoom, prevY * zoom)
              svgCanvas.replacePathSeg(6, 1, [mx, my, px, py, mx, my], stretchy)
            } else if (this.#firstCtrl) {
              const [fx, fy] = this.#toOverlay(this.#firstCtrl[0], this.#firstCtrl[1])
              svgCanvas.replacePathSeg(6, 1, [mx, my, fx, fy, mx, my], stretchy)
            } else {
              svgCanvas.replacePathSeg(4, 1, [mx, my], stretchy)
            }
          }
        }
        return
      }
      // Mousedown landed on the path's own stroke (not a grip): ignore any
      // drag so it can't marquee-select or reselect a neighbouring node.
      if (this.#downOnPath) { return }

      // if we are dragging a point, let's move it
      if (path.dragging) {
        const pt = svgCanvas.getPointFromGrip({
          x: path.dragging[0],
          y: path.dragging[1]
        }, path)
        const mpt = svgCanvas.getPointFromGrip({
          x: mouseX,
          y: mouseY
        }, path)
        const diffX = mpt.x - pt.x
        const diffY = mpt.y - pt.y
        path.dragging = [mouseX, mouseY]

        if (path.dragctrl) {
          path.moveCtrl(diffX, diffY)
        } else {
        // Node-alignment guides: when the dragged anchor's x/y lines up with
        // another anchor node of the same path, show a guide line (and ring
        // the matched node). Without Shift the cursor stays free -- path nodes
        // are too small a target to fight a hard snap free of -- and the guides
        // follow the `smartSnapping` flag; with Shift the anchor snaps onto the
        // matched line. The pointer's own position (`raw`) is tracked apart
        // from the snapped one (`#snapOffset`), so letting go of Shift, or
        // moving out of reach, puts the node back under the pointer.
          const curSeg = path.segs[path.cur_pt as number]
          let moveX = diffX
          let moveY = diffY
          if ((snap || svgCanvas.getCurConfig().smartSnapping !== false) && curSeg?.item) {
            const exclude = [path.cur_pt as number, ...path.selected_pts]
            const targets = collectPathNodeTargets(path, exclude)
            const tol = 8 / zoom // ~8 screen px
            const raw = { x: curSeg.item.x + diffX - this.#snapOffset.x, y: curSeg.item.y + diffY - this.#snapOffset.y }
            const match = snapPathNodeToTargets(raw.x, raw.y, targets, tol)
            if (match.x || match.y) this.#snappedDuringDrag = true
            const to = snap ? { x: match.x?.pos ?? raw.x, y: match.y?.pos ?? raw.y } : raw
            this.#snapOffset = { x: to.x - raw.x, y: to.y - raw.y }
            moveX = to.x - curSeg.item.x
            moveY = to.y - curSeg.item.y
            svgCanvas.showPathNodeGuides?.({ x: match.x, y: match.y, from: to })
          } else {
            svgCanvas.showPathNodeGuides?.(null)
          }
          path.movePts(moveX, moveY)
        }
      } else {
        path.selected_pts = []
        path.eachSeg(function (_i) {
          const seg = this
          if (!seg.next && !seg.prev) return

          // const {item} = seg;
          const rubberBox = svgCanvas.requireRubberBox()
          const rbb = requireBBox(rubberBox)

          const pt = svgCanvas.getGripPt(seg)
          const ptBb = {
            x: pt.x,
            y: pt.y,
            width: 0,
            height: 0
          }

          const sel = rectsIntersect(rbb, ptBb)

          this.select(sel)
          // Note that addPtsToSelection is not being run
          if (sel) { path.selected_pts.push(seg.index) }
        })
        path.refreshCtrlPtDisplay()
      }
    }

    mouseUp (evt: MouseEvent, element?: Element | null, mouseX?: number, mouseY?: number): KeepElement | void {
      const drawnPath = svgCanvas.getDrawnPath()
      // Create mode
      if (svgCanvas.getCurrentMode() === 'path') {
        if (this.#newPoint && drawnPath) {
        // Decide corner vs. curve from the net mousedown->mouseup
        // displacement, not the raw mousemove stream in between. A quick
        // click can still dispatch a mousemove mid-gesture (hand tremor /
        // trackpad jitter) that pulls a curve handle out; if the pointer
        // settles back near the clicked point before release, that handle
        // must be discarded here — otherwise it stays permanently baked
        // into the segment even though the drag "cancelled itself out",
        // rendering as a spurious self-intersecting notch at the point.
          // Measured by the pointer itself, in screen px: the press's point may have been snapped (to the grid, or to an
          // edge or a node nearby) and the release's not, which at a zoom over 1 read a plain click as a curve drag.
          // Matches the FUZZ tolerance mouseDown uses to detect "clicked on an
          // existing point" (below) — real click imprecision (mouse/trackpad
          // hand tremor) commonly runs several CSS px, well past a stricter
          // 2-3px threshold, which left curves getting committed from plain
          // imprecise clicks (not just quick flick-and-return gestures).
          // Deliberately looser than pointer-intent.ts's DRAG_PX (roadmap R10): a stray curve costs more than a
          // missed one, and it must agree with the press's own point tolerance.
          const DRAG_THRESHOLD = 6
          const [px, py] = this.#pressClient ?? [evt.clientX, evt.clientY]
          if (Math.hypot(evt.clientX - px, evt.clientY - py) < DRAG_THRESHOLD) {
            const seglist = drawnPath.pathSegList
            const index = seglist.numberOfItems - 1
            const last = seglist.getItem(index)
            if (last && last.pathSegType === 6) {
              svgCanvas.replacePathSeg(4, index, [last.x, last.y], drawnPath)
            }
            this.#firstCtrl = null
            svgCanvas.getElement('ctrlpointgrip_1c1')?.setAttribute('display', 'none')
            svgCanvas.getElement('ctrlpointgrip_0c2')?.setAttribute('display', 'none')
            svgCanvas.getCtrlLine(1)?.setAttribute('display', 'none')
          }
        }

        this.#newPoint = null
        if (!drawnPath) {
          element = svgCanvas.getElement(svgCanvas.getId())
          svgCanvas.setStarted(false)
          this.#firstCtrl = null
        }

        return {
          keep: true,
          element
        }
      }

      // Edit mode
      // Mousedown was on the path's own stroke (not a grip): leave the current
      // node selection untouched and stay in edit mode.
      if (this.#downOnPath) {
        this.#downOnPath = false
        this.#hasMoved = false
        return undefined
      }

      const rubberBox = svgCanvas.getRubberBox()
      if (path.dragging) {
        const lastPt = path.cur_pt

        path.dragging = false
        path.dragctrl = false
        path.update()
        svgCanvas.showPathNodeGuides?.(null)

        if (this.#hasMoved) {
          path.endChanges('Move path point(s)', {
            index: lastPt,
            selectedPts: [...path.selected_pts],
            snapped: this.#snappedDuringDrag
          })
        }
        this.#snappedDuringDrag = false

        if (!evt.shiftKey && !this.#hasMoved) {
          path.selectPt(lastPt)
        }
      } else if (rubberBox && rubberBox.getAttribute('display') !== 'none') {
      // Done with multi-node-select
        rubberBox.setAttribute('display', 'none')

        if (Number(rubberBox.getAttribute('width')) <= 2 && Number(rubberBox.getAttribute('height')) <= 2) {
          svgCanvas.pathActions.toSelectMode((evt.target as Element))
        }

      // else, move back to select mode
      } else {
        svgCanvas.pathActions.toSelectMode((evt.target as Element))
      }
      this.#hasMoved = false
      return undefined
    }

    toEditMode (element: Element): void {
      path = svgCanvas.getPath_((element as SVGPathElement))
      // getPath_() caches this wrapper by element id for the session's whole
      // lifetime. If `element`'s `d` changed while some other path was being
      // tracked (e.g. a node was added/removed here, then undone/redone while
      // editing a different path), the cached segs/grips never got refreshed
      // and can silently disagree with the live pathSegList. Rebuilding here,
      // on every (re-)entry into edit mode, keeps it honest regardless of what
      // happened while this path wasn't the tracked one.
      path.init()
      svgCanvas.setCurrentMode('pathedit')
      svgCanvas.clearSelection()
      path.setPathContext()
      path.show(true).update()
      path.oldbbox = getBBox(path.elem)
      this.#subpath = false
      svgCanvas.logDebugEvent?.('pathedit-enter', {
        elemId: path.elem.id, segCount: path.segs.length, d: path.elem.getAttribute('d')
      })
    }

    /**
    * @fires module:svgcanvas.SvgCanvas#event:selected
    */
    toSelectMode (elem?: Element | null): void {
      svgCanvas.logDebugEvent?.('pathedit-exit', {
        elemId: path.elem.id, segCount: path.segs.length, d: path.elem.getAttribute('d')
      })
      const selPath = (elem === path.elem)
      svgCanvas.setCurrentMode('select')
      path.setPathContext()
      path.show(false)
      this.#currentPath = false
      svgCanvas.clearSelection()

      // Node-editing a path inside a group is entered implicitly (the initial
      // double-click drills into the group so the path becomes clickable at
      // all) and this fork hides the layer/group breadcrumb, so the user has no
      // indication they're still "inside" that group once they're done editing
      // nodes. Left alone, `currentGroup` (and the siblings dimmed/disabled by
      // setContext()) stays stuck that way until some unrelated action happens
      // to call leaveContext() — meanwhile any new shape drawn next silently
      // lands inside that stale group instead of the current layer. Release it
      // here, the same way clicking outside the group normally would. Drawing inside a shape is a context the user entered on
      // purpose, and it stays (core/draw-inside.ts).
      if (svgCanvas.getCurrentGroup() && !svgCanvas.drawInside?.active()) {
        svgCanvas.leaveContext()
      }

      if (path.matrix) {
      // Rotated, so may need to re-calculate the center
        svgCanvas.recalcRotatedPath()
      }

      // `elem` is often the raw click target (e.g. `evt.target`), which may be
      // a descendant node rather than the selectable element itself. Resolve it
      // the same way a plain select-mode click would, so clicking a different
      // real element while exiting pathedit selects that element instead of
      // dropping to an empty selection. Resolved once the group above is left,
      // so what is selected is what a click there selects now (the group, not
      // one of its children with no group entered). Returns the svgRoot for
      // background/layer/content clicks, which we treat as "nothing to select".
      const target = !selPath && svgCanvas.getMouseTargetFromNode(elem)
      if (selPath) {
        svgCanvas.call('selected', [path.elem])
        svgCanvas.addToSelection([path.elem], true)
      } else if (target && target !== svgCanvas.getSvgRoot()) {
        svgCanvas.call('selected', [target])
        svgCanvas.addToSelection([target], true)
      }
    }

    addSubPath (on: boolean): void {
      if (on) {
      // Internally we go into "path" mode, but in the UI it will
      // still appear as if in "pathedit" mode.
        svgCanvas.setCurrentMode('path')
        this.#subpath = true
        // A sub-path is drawn to punch a hole (e.g. the counter of a letter
        // "a"/"o"). Under the default nonzero fill-rule that only shows up
        // if the new loop winds opposite the outer one, and when it doesn't,
        // paint-order:stroke (set on every new shape) paints the fill on top
        // of the inner loop's own stroke, hiding it completely. evenodd
        // renders both the hole and its border correctly regardless of which
        // way the user clicks around it.
        if (path.elem.getAttribute('fill-rule') !== 'evenodd') {
          svgCanvas.undoMgr.beginUndoableChange('fill-rule', [path.elem])
          path.elem.setAttribute('fill-rule', 'evenodd')
          svgCanvas.commitUndoableChange(restoreAttr)
        }
      } else {
        svgCanvas.pathActions.clear(true)
        svgCanvas.pathActions.toEditMode(path.elem)
      }
    }

    select (target: Element): void {
      if (this.#currentPath === target) {
        svgCanvas.pathActions.toEditMode(target)
        svgCanvas.setCurrentMode('pathedit')
      // going into pathedit mode
      } else {
        this.#currentPath = target
      }
    }

    endDrag (): void {
      this.#hasMoved = false
      this.#downOnPath = false
      this.#snappedDuringDrag = false
      this.#snapOffset = { x: 0, y: 0 }
      svgCanvas.showPathNodeGuides?.(null)
      if (!path) return
      path.dragging = false
      path.dragctrl = false
      if (!path.elem.isConnected) return
      try {
        path.init().show(true)
      } catch (e) {
        logWarn('svgedit: path.init().show(true) failed after a rolled-back node drag; continuing', e, 'path-actions')
      }
    }

    clear (): void {
      const drawnPath = svgCanvas.getDrawnPath()
      const mode = svgCanvas.getCurrentMode()
      // `path` (the current path-edit session, if any) is set once by
      // toEditMode() and stays set for the rest of the svgCanvas instance's
      // life — it is NOT cleared on leaving pathedit — so its mere presence
      // can't be used to decide whether *this* clear() call is path-related.
      // `path.dragging` is the transient signal: truthy only during/just after
      // an actual node drag.
      const wasDragging = Boolean(path?.dragging)
      this.#currentPath = null
      this.#newPoint = null
      this.#firstCtrl = null
      this.#downOnPath = false
      this.#hasMoved = false
      this.#subpath = false
      this.#restoreContinued()
      this.#hideEndHint()
      if (drawnPath) {
      // Optional-chained: a missing element here must not throw and abort the
      // caller (svgCanvas.setMode() calls this before committing the new
      // mode) — that would leave currentMode stuck on the old (path-drawing)
      // mode while the toolbar already shows a different tool selected.
        svgCanvas.getElement(svgCanvas.getId())?.remove()
        svgCanvas.getElement('path_stretch_line')?.remove()
        const elements = svgCanvas.getElement('pathpointgrip_container')?.querySelectorAll('*') ?? []
        for (const el of elements) {
          el.setAttribute('display', 'none')
        }
        svgCanvas.setDrawnPath(null)
      } else if (mode === 'pathedit') {
      // toSelectMode() can throw (e.g. it dereferences the tracked path
      // session's `.elem` when currentMode says 'pathedit' but that session
      // never got set up — a real mismatch, not just a hypothetical one: it's
      // exactly what happens if the mode is committed without going through
      // toEditMode()). clear() has ~7 call sites across the codebase (every
      // setMode(), svgCanvasToString() i.e. every save, the plain
      // document-clear(), undo, draw.js, and the select-mode mouseup handler)
      // and every one of them assumes clear() itself is a safe no-fail
      // teardown. Guarding here protects all of them — including any future
      // call site — at the source, instead of relying on each caller to
      // separately remember to wrap it (which is how most of the existing
      // call sites ended up unguarded).
        try {
          this.toSelectMode()
        } catch (e) {
          logWarn('svgedit: pathActions.toSelectMode() failed during clear(); continuing', e, 'path-actions')
        }
      } else if (mode === 'path') {
      // A locked path tool (double-click to keep it armed — see
      // LeftPanel.js's lockTool/setToolLocked) re-arms mode 'path' right
      // after committing a path (event.js's toolLocked branch skips
      // getPath_(element).show(false) so the re-arm stays synchronous), so
      // drawnPath is already null here even though mode is still 'path'.
      // If `path` below was never set this session — the common case for a
      // "draw several paths in a row with the pen tool" workflow that never
      // enters node-edit mode — nothing else in this function hides that
      // committed path's point/control grips, and they stay display:inline
      // at their old canvas position indefinitely (every later setMode()/
      // getSvgString() call reaches this same branch and still does nothing).
      // Hide whatever the shared grip container still shows; the next path
      // drawn/edited re-adds only the grips it actually owns.
        const elements = svgCanvas.getElement('pathpointgrip_container')?.querySelectorAll('*') ?? []
        for (const el of elements) {
          el.setAttribute('display', 'none')
        }
      }
      // A session whose element was deleted can only draw ghost grips: drop it.
      if (path && !path.elem.isConnected) path = null as unknown as PathObject
      if (path) {
      // A lost mouseup (e.g. the button released outside the canvas
      // mid-drag) never reaches path-actions' own dragging=false reset, so a
      // node can be left permanently "stuck" following the pointer. Reset it
      // unconditionally whenever a path-edit session exists, regardless of
      // what state the previous interaction left behind.
        path.dragging = false
        path.dragctrl = false
        try {
          path.init().show(false)
        } catch (e) {
          logWarn('svgedit: path.init().show(false) failed during clear(); continuing', e, 'path-actions')
        }
      }
      // Only reset `started` when this clear() call actually corresponds to
      // path-drawing/editing cleanup — a path being committed, a stale 'path'
      // mode left over from addSubPath, or a node stuck mid-drag. clear() is
      // also called on every plain select-mode mousedown for a non-path shape
      // (event-select.js), where `started` was just legitimately set true for
      // the click in progress; resetting it there broke drag/selection for
      // every such shape.
      if (drawnPath || mode === 'path' || mode === 'pathedit' || wasDragging) {
        svgCanvas.setStarted(false)
      }
    }

    resetOrientation (pth: (Element | SVGPathElement) | null): false | void {
      if (pth?.nodeName !== 'path') { return false }
      const tlist = getTransformList(pth) as SVGTransformList
      const m = transformListToTransform(tlist).matrix
      tlist.clear()
      pth.removeAttribute('transform')
      const segList = (pth as PathElement).pathSegList

      // Opera/win/non-EN throws an error here.
      // TODO: Find out why!
      // Presumed fixed in Opera 10.5, so commented out for now

      // try {
      const len = segList.numberOfItems
      // } catch(err) {
      //   const fixed_d = pathActions.convertPath(pth);
      //   pth.setAttribute('d', fixed_d);
      //   segList = (pth as PathElement).pathSegList;
      //   const len = segList.numberOfItems;
      // }
      // let lastX, lastY;
      for (let i = 0; i < len; ++i) {
        const seg = segList.getItem(i)
        const type = seg.pathSegType
        if (type === 1) { continue }
        const pts = []
        for (const n of ['', 1, 2]) {
          const x = seg['x' + n]
          const y = seg['y' + n]
          if (x !== undefined && y !== undefined) {
            const pt = transformPoint(x, y, m)
            pts.push(pt.x, pt.y)
          }
        }
        svgCanvas.replacePathSeg(type, i, pts, pth)
      }

      svgCanvas.reorientGrads(pth, m)
      return undefined
    }

    zoomChange (): void {
      if (svgCanvas.getCurrentMode() === 'pathedit') {
        path.update()
      }
    }

    getNodePoint (): NodePoint {
      const selPt = path.selected_pts.length ? path.selected_pts[0] : 1

      const seg = path.segs[selPt]
      return {
        x: seg.item.x,
        y: seg.item.y,
        type: seg.type
      }
    }

    linkControlPoints (linkPoints: boolean): void {
      svgCanvas.setLinkControlPoints(linkPoints)
    }

    clonePathNode (): void {
      path.storeD()

      const selPts = path.selected_pts
      // const {segs} = path;

      let i = selPts.length
      const nums = []

      while (i--) {
        const pt = selPts[i]
        path.addSeg(pt)

        nums.push(pt + i)
        nums.push(pt + i + 1)
      }
      path.init().addPtsToSelection(nums)

      path.endChanges('Clone path node(s)', { sourceIndexes: [...selPts], newIndexes: nums })
    }

    opencloseSubPath (): void {
      const selPts = path.selected_pts
      // Only allow one selected node for now
      if (selPts.length !== 1) { return }

      const { elem } = path
      const list = (elem as PathElement).pathSegList
      // Like every other pathedit action (move/clone/delete/toggle-seg-type/
      // smooth), bracket the direct pathSegList mutation below with
      // storeD()/endChanges() so an open/close toggle gets a real undo-history
      // entry instead of Ctrl+Z silently undoing whatever came before it.
      path.storeD()
      const beforeD = path.last_d

      // const len = list.numberOfItems;

      const index = selPts[0]

      let openPt: number | boolean | null = null as number | false | null
      let startItem = null as PathSegItem | null

      // Check if subpath is already open
      path.eachSeg(function (i) {
        if (this.type === 2 && i <= index) {
          startItem = this.item
        }
        if (i <= index) return true
        if (this.type === 2) {
        // Found M first, so open
          openPt = i
          return false
        }
        if (this.type === 1) {
        // Found Z first, so closed
          openPt = false
          return false
        }
        return true
      })

      if (openPt === null) {
      // No M or Z found after the selected point: it's in the last
      // sub-path and that sub-path isn't closed yet. Close its last seg.
      // (Must check `=== null`, not falsy — `openPt === false` means
      // "already closed," and treating it the same as "not found" here
      // re-enters the close branch below and appends a redundant L/Z.)
        openPt = path.segs.length - 1
      }

      if (openPt !== false) {
      // Close this path

        // Create a line going to the previous "M"
        const newseg = (elem as PathElement).createSVGPathSegLinetoAbs((startItem as PathSegItem).x, (startItem as PathSegItem).y)

        const closer = (elem as PathElement).createSVGPathSegClosePath()
        if (openPt === path.segs.length - 1) {
          list.appendItem(newseg)
          list.appendItem(closer)
        } else {
          list.insertItemBefore(closer, openPt)
          list.insertItemBefore(newseg, openPt)
        }

        svgCanvas.logDebugEvent?.('path-open-close', {
          elemId: elem.id, index, action: 'close', before: beforeD, after: elem.getAttribute('d')
        })
        path.init().selectPt((openPt as number) + 1)
        path.endChanges('Close subpath', { index })
        return
      }

      // M 1,1 L 2,2 L 3,3 L 1,1 z // open at 2,2
      // M 2,2 L 3,3 L 1,1

      // M 1,1 L 2,2 L 1,1 z M 4,4 L 5,5 L6,6 L 5,5 z
      // M 1,1 L 2,2 L 1,1 z [M 4,4] L 5,5 L(M)6,6 L 5,5 z

      const seg = path.segs[index]

      if (seg.mate) {
        list.removeItem(index) // Removes last "L"
        list.removeItem(index) // Removes the "Z"
        svgCanvas.logDebugEvent?.('path-open-close', {
          elemId: elem.id, index, action: 'open', before: beforeD, after: elem.getAttribute('d')
        })
        path.init().selectPt(index - 1)
        path.endChanges('Open subpath', { index })
        return
      }

      let lastM = 0; let zSeg: number | undefined

      // Find this sub-path's closing point and remove
      for (let i = 0; i < list.numberOfItems; i++) {
        const item = list.getItem(i)

        if (item.pathSegType === 2) {
        // Find the preceding M
          lastM = i
        } else if (i === index) {
        // Remove it
          list.removeItem(lastM)
        // index--;
        } else if (item.pathSegType === 1 && index < i) {
        // Remove the closing seg of this subpath
          zSeg = i - 1
          list.removeItem(i)
          break
        }
      }

      let num = (index - lastM) - 1

      while (num--) {
        list.insertItemBefore(list.getItem(lastM), zSeg as number)
      }

      const pt = list.getItem(lastM)

      // Make this point the new "M"
      svgCanvas.replacePathSeg(2, lastM, [pt.x, pt.y])

      // i = index; // i is local here, so has no effect; what was the intent for this?

      svgCanvas.logDebugEvent?.('path-open-close', {
        elemId: elem.id, index, action: 'open', before: beforeD, after: elem.getAttribute('d')
      })
      path.init().selectPt(0)
      path.endChanges('Open subpath', { index })
    }

    /**
  * Removes the selected node(s) and reconnects their neighbors directly,
  * keeping the path exactly as closed/continuous as it was. Splitting a path
  * open is the cutter tool's job, not delete-node's.
  */
    deletePathNode (): void {
      if (!svgCanvas.pathActions.canDeleteNodes) { return }
      path.storeD()
      const deletedIndexes = [...path.selected_pts]

      const newD = buildReconnectedPathData(path)

      // Nothing renderable left (no sub-path with >= 2 points): drop the element
      if (!newD) {
        svgCanvas.logDebugEvent?.('path-node-delete', {
          elemId: path.elem.id, deletedIndexes, elementDropped: true
        })
        svgCanvas.pathActions.toSelectMode(path.elem)
        svgCanvas.deleteSelectedElements()
        return
      }

      path.elem.setAttribute('d', newD)

      path.init()
      path.clearSelection()

      if ((window as unknown as { opera?: unknown }).opera) { // Opera repaints incorrectly
        path.elem.setAttribute('d', path.elem.getAttribute('d') ?? '')
      }
      path.endChanges('Delete path node(s)', { deletedIndexes })
    }

    /**
  * Move the selected nodes (with their handles) to their average position:
  * `'h'` onto a common horizontal line, `'v'` onto a common vertical line,
  * `'both'` onto one point. One undo step.
  */
    averageSelectedNodes (axis: 'h' | 'v' | 'both' = 'both'): void {
      if (!path || path.selected_pts.length < 2) { return }
      const newD = averageNodesD(path.segs, path.selected_pts, axis)
      if (!newD) { return }
      path.storeD()
      path.elem.setAttribute('d', newD)
      path.init()
      path.clearSelection()
      path.endChanges('Average path node(s)', { axis })
    }

    /**
  * Add an anchor at the middle of every segment of the path being edited,
  * keeping its shape. One undo step.
  */
    addAnchorPoints (): void {
      if (!path) { return }
      const newD = addAnchorPointsD(path.segs)
      if (!newD) { return }
      path.storeD()
      path.elem.setAttribute('d', newD)
      path.init()
      path.clearSelection()
      path.endChanges('Add anchor points')
    }

    // Can't seem to use `@borrows` here, so using `@see`
    /**
  * Smooth polyline into path.
  * @see module:path~smoothPolylineIntoPath
  */
    smoothPolylineIntoPath (element: Element): Element {
      return this.#smoothPolylineIntoPath(element)
    }

    /* eslint-enable  */
    /**
  * @param v See {@link https://www.w3.org/TR/SVG/single-page.html#paths-InterfaceSVGPathSeg}
  */
    setSegType (v: number | null): void {
      path?.setSegType(v)
    }

    /**
  * Recompute the selected node(s)' bezier handles so they're smooth again,
  * without moving any anchor. See {@link module:path.Path#smoothSelectedNodes}.
  */
    smoothSelectedNodes (): void {
      path?.smoothSelectedNodes()
    }

    moveNode (attr: string, newValue: number): void {
      const selPts = path.selected_pts
      if (!selPts.length) { return }

      path.storeD()

      // Get first selected point
      const seg = path.segs[selPts[0]]
      const diff: Record<string, number> = { x: 0, y: 0 }
      diff[attr] = newValue - seg.item[attr]

      seg.move(diff.x, diff.y)
      path.endChanges('Move path point', { index: selPts[0], attr, newValue })
    }

    fixEnd (elem: Element): void {
    // Adds an extra segment if the last seg before a Z doesn't end
    // at its M point
    // M0,0 L0,100 L100,100 z
      const segList = (elem as PathElement).pathSegList
      const len = segList.numberOfItems
      let lastM: PathSegItem | undefined
      for (let i = 0; i < len; ++i) {
        const item = segList.getItem(i)
        if (item.pathSegType === 2) { // 2 => M segment type (move to)
          lastM = item
        }

        if (item.pathSegType === 1) { // 1 => Z segment type (close path)
          const prev = segList.getItem(i - 1)
          if (lastM && (prev.x !== lastM.x || prev.y !== lastM.y)) {
          // Add an L segment here
            const newseg = (elem as PathElement).createSVGPathSegLinetoAbs(lastM.x, lastM.y)
            segList.insertItemBefore(newseg, i)
            // Can this be done better?
            svgCanvas.pathActions.fixEnd(elem)
            break
          }
        }
      }
    }

    // Can't seem to use `@borrows` here, so using `@see`
    /**
  * Convert a path to one with only absolute or relative values.
  * @see module:path.convertPath
  */
    convertPath (pth: SVGPathElement, toRel: boolean): string {
      return convertPath(pth, toRel)
    }
  }

  return new PathActions()
}
// end pathActions
