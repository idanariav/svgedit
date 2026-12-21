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
  transformPoint, rectsIntersect,
  transformListToTransform, getTransformList
} from './math.ts'
import {
  assignAttributes, restoreAttr
} from './dom-utils.ts'
import { getBBox, requireBBox } from './bbox-utils.ts'
import { collectPathNodeTargets, snapPathNodeToTargets } from './path-node-guides.ts'
import { nodeGuideMarks } from './snap-overlay.ts'
import { alignType, distributeAxis, planAlign, planDistribute, referenceBox } from './align.ts'
import type { AlignOptions, RelativeTo, Shifts } from './align.ts'
import { warn as logWarn } from '../common/logger.ts'
import { deleteNodesD, averageNodesD, addAnchorPointsD } from './path-edit.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { PathElement, PathObject, PathSegItem } from './path-types.ts'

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
  /**
   * The path whose nodes are being edited, or null: outside node editing (and Add Subpath), and once its element has left the
   * drawing. The node-edit session starts in `toEditMode` and ends in `toSelectMode` / `clear`.
   */
  current: () => PathObject | null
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
  /** Align (two or more selected nodes) or distribute (three or more) the selected nodes, as Align does objects (core/align.ts). One undo step. */
  alignSelectedNodes: (type: string, relativeTo: RelativeTo, options?: AlignOptions) => void
  /** How many nodes of the path being edited are selected (0 outside Edit Nodes). */
  selectedNodeCount: () => number
  addAnchorPoints: () => void
  setSegType: (type: number) => void
  moveNode: (attr: string, newValue: number) => void
  toEditMode: (element: Element) => void
  toSelectMode: (elem?: Element | null) => void
  fixEnd: (elem: Element) => void
  convertPath: (pth: SVGPathElement, toRel: boolean) => string
  opencloseSubPath: () => void
  smoothSelectedNodes: () => void
  cornerSelectedNodes: () => void
  addSubPath: (on: boolean) => void
  /** The path Add Subpath is drawing a loop for (the Pen's finish appends to it), or null. */
  subpathTarget: () => Element | null
  hover: (mouseX: number | null, mouseY: number | null) => void
}

export const createPathActions = (canvas: SvgCanvas): PathActionsApi => {
  const svgCanvas = canvas // per-instance; PathActions + convertPath below close over it
  const { shortFloat } = getUnits(canvas)
  /** Screen pixels within which a press counts as on an open path's end. */
  const END_HINT_ID = 'pen_end_hint'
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
    /** The node-edit session: the path, and whether Add Subpath has the Pen drawing a new loop for it. Null outside node editing. */
    #session: { path: PathObject, subpath: boolean } | null = null
    #currentPath: (Element | false) | null = null
    #hasMoved = false
    #downOnPath = false
    // Whether the node-alignment snap (see mouseMove's smartSnapping branch)
    // applied at any point during the drag currently in progress — reset at
    // drag-start, read (and logged) once at drag-end, since the per-mousemove
    // snap decision itself is too high-frequency to log.
    #snappedDuringDrag = false
    /** How far a Shift-snap has put the dragged anchor from the pointer (path units) */
    #snapOffset = { x: 0, y: 0 }

    current (): PathObject | null {
      const session = this.#session
      return session && session.path.elem.isConnected ? session.path : null
    }

    /** The path being edited, for the handlers and commands that only exist while one is: a call without a session is a bug. */
    #requirePath (): PathObject {
      const path = this.current()
      if (!path) throw new Error('svgedit: pathActions: no path is being edited')
      return path
    }

    /**
     * The pointer moved with no button down in `fhpath` mode (`null` coordinates just hide the ring). The Pen marks its
     * own ends (`pen-tool.ts`).
     */
    hover (mouseX: number | null, mouseY: number | null): void {
      if (mouseX === null || mouseY === null) this.#hideEndHint()
      else this.#showEndHint(mouseX, mouseY)
    }

    /**
     * A ring on the open end the next pencil stroke would carry on (screen coordinates).
     */
    #showEndHint (mouseX: number, mouseY: number): void {
      const zoom = svgCanvas.getZoom()
      const end = this.#session?.subpath ? null : svgCanvas.pencilEnd?.(mouseX / zoom, mouseY / zoom)
      if (!end) {
        this.#hideEndHint()
        return
      }
      svgCanvas.setCursorHint('continue')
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
      const path = this.current()
      if (!path) { return undefined }

      path.storeD()

      const { id } = evt.target as Element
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
      // Mousedown landed on the path's own stroke (not a grip): ignore any
      // drag so it can't marquee-select or reselect a neighbouring node.
      if (this.#downOnPath) { return }
      const path = this.#requirePath()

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
            svgCanvas.showSnapOverlay?.(nodeGuideMarks(match.x, match.y, to))
          } else {
            svgCanvas.showSnapOverlay?.(null)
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
      // Edit mode
      // Mousedown was on the path's own stroke (not a grip): leave the current
      // node selection untouched and stay in edit mode.
      if (this.#downOnPath) {
        this.#downOnPath = false
        this.#hasMoved = false
        return undefined
      }

      const path = this.#requirePath()
      const rubberBox = svgCanvas.getRubberBox()
      if (path.dragging) {
        const lastPt = path.cur_pt

        path.dragging = false
        path.dragctrl = false
        path.update()
        svgCanvas.showSnapOverlay?.(null)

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
      const path = svgCanvas.getPath_((element as SVGPathElement))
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
      this.#session = { path, subpath: false }
      path.show(true).update()
      path.oldbbox = getBBox(path.elem)
      svgCanvas.logDebugEvent?.('pathedit-enter', {
        elemId: path.elem.id, segCount: path.segs.length, d: path.elem.getAttribute('d')
      })
    }

    /**
    * @fires module:svgcanvas.SvgCanvas#event:selected
    */
    toSelectMode (elem?: Element | null): void {
      // The session itself, even for an element that has left the drawing: its grips still have to be hidden.
      const path = this.#session?.path
      if (!path) {
        // The mode says `pathedit` but nothing was ever set up (a mode committed without `toEditMode`): just leave it.
        svgCanvas.setCurrentMode('select')
        this.#currentPath = false
        svgCanvas.clearSelection()
        return
      }
      svgCanvas.logDebugEvent?.('pathedit-exit', {
        elemId: path.elem.id, segCount: path.segs.length, d: path.elem.getAttribute('d')
      })
      const pathElem = path.elem
      const selPath = (elem === pathElem)
      svgCanvas.setCurrentMode('select')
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
      this.#session = null
      if (selPath) {
        svgCanvas.call('selected', [pathElem])
        svgCanvas.addToSelection([pathElem], true)
      } else if (target && target !== svgCanvas.getSvgRoot()) {
        svgCanvas.call('selected', [target])
        svgCanvas.addToSelection([target], true)
      }
    }

    /** The path whose nodes are being edited while Add Subpath has the Pen draw a new loop for it, else null (`pen-tool.ts`). */
    subpathTarget (): Element | null {
      const path = this.current()
      return this.#session?.subpath && path ? path.elem : null
    }

    addSubPath (on: boolean): void {
      const path = this.#requirePath()
      if (on) {
      // Internally we go into "path" mode, but in the UI it will
      // still appear as if in "pathedit" mode.
        svgCanvas.setCurrentMode('path')
        if (this.#session) this.#session.subpath = true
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
        const { elem } = path
        svgCanvas.pathActions.clear(true)
        svgCanvas.pathActions.toEditMode(elem)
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
      svgCanvas.showSnapOverlay?.(null)
      const path = this.#session?.path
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
      const mode = svgCanvas.getCurrentMode()
      // The session (if any) ends here, whatever the mode: a node-edit session is not kept past leaving node editing. Whether this
      // call is path-related is told by the mode, or by `dragging` (truthy only during or just after a node drag).
      const path = this.#session?.path
      const wasDragging = Boolean(path?.dragging)
      this.#currentPath = null
      this.#downOnPath = false
      this.#hasMoved = false
      this.#hideEndHint()
      if (mode === 'pathedit') {
      // clear() has ~7 call sites across the codebase (every setMode(), svgCanvasToString() i.e. every save, the plain
      // document-clear(), undo, draw.js, and the select-mode mouseup handler) and every one of them assumes clear() itself is
      // a safe no-fail teardown. Guarding here protects all of them, including any future call site, at the source.
        try {
          this.toSelectMode()
        } catch (e) {
          logWarn('svgedit: pathActions.toSelectMode() failed during clear(); continuing', e, 'path-actions')
        }
      } else if (mode === 'path') {
      // Mode 'path' with node grips up is Add Subpath (the edited path's nodes show while its new loop is drawn): hide
      // whatever the shared grip container still shows; the next path edited re-adds only the grips it owns.
        const elements = svgCanvas.getElement('pathpointgrip_container')?.querySelectorAll('*') ?? []
        for (const el of elements) {
          el.setAttribute('display', 'none')
        }
      }
      this.#session = null
      // A session whose element was deleted can only draw ghost grips: nothing to reset on it.
      if (path?.elem.isConnected) {
      // A lost mouseup (e.g. the button released outside the canvas mid-drag) never reaches path-actions' own dragging=false
      // reset, so a node can be left permanently "stuck" following the pointer (the wrapper is cached by element id and
      // reused by the next edit): reset it whenever a session ends.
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
      if (mode === 'path' || mode === 'pathedit' || wasDragging) {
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
      const path = this.current()
      if (svgCanvas.getCurrentMode() === 'pathedit' && path) {
        path.update()
      }
    }

    getNodePoint (): NodePoint {
      const path = this.#requirePath()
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
      const path = this.#requirePath()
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
      const path = this.#requirePath()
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
      svgCanvas.replacePathSeg(2, lastM, [pt.x, pt.y], elem)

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
      const path = this.#requirePath()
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
      const path = this.current()
      if (!path || path.selected_pts.length < 2) { return }
      const newD = averageNodesD(path.segs, path.selected_pts, axis)
      if (!newD) { return }
      path.storeD()
      path.elem.setAttribute('d', newD)
      path.init()
      path.clearSelection()
      path.endChanges('Average path node(s)', { axis })
    }

    selectedNodeCount (): number {
      const path = this.current()
      return svgCanvas.getCurrentMode() === 'pathedit' && path ? path.selected_pts.length : 0
    }

    alignSelectedNodes (type: string, relativeTo: RelativeTo, options: AlignOptions = {}): void {
      const path = this.current()
      if (!path || path.selected_pts.length < 2) { return }
      const nodes = [...path.selected_pts].sort((a, b) => a - b)
        .filter((i) => typeof path.segs[i]?.item?.x === 'number' && typeof path.segs[i]?.item?.y === 'number')
      if (nodes.length < 2) { return }
      // a node is a box with no size, in content space (the path's own matrix takes its coordinates there)
      const m = path.matrix
      const boxes = nodes.map((i) => {
        const { x, y } = path.segs[i].item as { x: number, y: number }
        const p = m ? transformPoint(x, y, m) : { x, y }
        return { x: p.x, y: p.y, width: 0, height: 0 }
      })
      const page = { w: svgCanvas.getContentW(), h: svgCanvas.getContentH() }
      const axis = distributeAxis(type)
      let shifts: Shifts
      if (axis) {
        shifts = planDistribute(boxes, axis, { mode: options.mode ?? 'start', spacing: options.spacing, page: relativeTo === 'page' && !options.spacing ? page : null })
      } else {
        const kind = alignType(type)
        if (!kind) { return }
        shifts = planAlign(boxes, kind, referenceBox(boxes, relativeTo, page))
      }
      const inv = path.imatrix
      path.storeD()
      nodes.forEach((i, k) => {
        // a shift in content space is a vector: only the linear part of the inverse matrix maps it back
        const dx = inv ? inv.a * shifts.dx[k] + inv.c * shifts.dy[k] : shifts.dx[k]
        const dy = inv ? inv.b * shifts.dx[k] + inv.d * shifts.dy[k] : shifts.dy[k]
        if (dx || dy) path.segs[i].move(dx, dy)
      })
      path.endChanges('Align path node(s)', { type })
    }

    /**
  * Add an anchor at the middle of every segment of the path being edited,
  * keeping its shape. One undo step.
  */
    addAnchorPoints (): void {
      const path = this.current()
      if (!path) { return }
      const newD = addAnchorPointsD(path.segs)
      if (!newD) { return }
      path.storeD()
      path.elem.setAttribute('d', newD)
      path.init()
      path.clearSelection()
      path.endChanges('Add anchor points')
    }

    /* eslint-enable  */
    /**
  * @param v See {@link https://www.w3.org/TR/SVG/single-page.html#paths-InterfaceSVGPathSeg}
  */
    setSegType (v: number | null): void {
      this.current()?.setSegType(v)
    }

    /**
  * Make the selected node(s) smooth (their handles along the circle through them and
  * their neighbours), without moving any anchor. See {@link module:path.Path#smoothSelectedNodes}.
  */
    smoothSelectedNodes (): void {
      this.current()?.smoothSelectedNodes()
    }

    /** Make the selected node(s) corners (both handles go), without moving any anchor. See {@link module:path.Path#cornerSelectedNodes}. */
    cornerSelectedNodes (): void {
      this.current()?.cornerSelectedNodes()
    }

    moveNode (attr: string, newValue: number): void {
      const path = this.#requirePath()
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
