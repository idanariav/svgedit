/**
 * Path-drawing and path-editing gestures (the Pen, the node editor's mouse handling, node delete / add / align) and the path-data converters.
 * @module path-actions
 * @license MIT
 *
 * @copyright 2011 Alexis Deveria, 2011 Jeff Schiller
 */

import { dragSegment, hitSegment } from './path-segment-drag.ts'
import type { SegmentDrag } from './path-segment-drag.ts'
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
import { snapToAngle } from './math.ts'
import { collectPathNodeTargets, snapPathNodeToTargets } from './path-node-guides.ts'
import { nodeGuideMarks } from './snap-overlay.ts'
import type { AlignOptions, RelativeTo } from './align.ts'
import { warn as logWarn } from '../common/logger.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { createConvertPath } from './path-convert.ts'
import { createNodeCommands } from './path-node-commands.ts'
import type { NodePoint } from './path-node-commands.ts'
import type { PathElement, PathObject, PathSegItem } from './path-types.ts'

export type { NodePoint }

/** What a release handler hands back for the caller to keep or drop. */
export interface KeepElement { keep: boolean, element?: Element | null }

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
  /** Move the selected nodes by a vector of the drawing (the arrow keys). One undo step. */
  nudgeNodes: (dx: number, dy: number) => void
  /** Why Open / Close cannot run on the selected nodes, or null. */
  openCloseIssue: () => string | null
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
  /** Node editing, no button down: set the reshape cursor hint over an outline that a drag would move. */
  hoverOutline: (evt: MouseEvent) => void
}

export const createPathActions = (canvas: SvgCanvas): PathActionsApi => {
  const svgCanvas = canvas // per-instance; PathActions + convertPath below close over it
  const { shortFloat } = getUnits(canvas)
  /** Screen pixels within which a press counts as on an open path's end. */
  const END_HINT_ID = 'pen_end_hint'
  const convertPath = createConvertPath(shortFloat)

  /**
* Group: Path edit functions.
* Functions relating to editing path elements.
*/
  class PathActions {
    /** The node-edit session: the path, and whether Add Subpath has the Pen drawing a new loop for it. Null outside node editing. */
    #session: { path: PathObject, subpath: boolean } | null = null
    /** The node commands (core/path-node-commands.ts), run on this session's path. */
    #nodes = createNodeCommands(svgCanvas, { current: () => this.current(), require: () => this.#requirePath() })
    #currentPath: (Element | false) | null = null
    #hasMoved = false
    #segmentDrag: SegmentDrag | null = null
    #downOnPath = false
    // The selected node a Shift-press landed on: it leaves the selection on release, unless the press became a drag
    // (Shift then snaps the dragged node, which has to stay selected to move)
    #toggleOff: number | null = null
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

    /** Half the painted stroke of `elem` in screen pixels (0 without one). */
    #halfStroke (elem: Element): number {
      const style = getComputedStyle(elem)
      return style.stroke === 'none' ? 0 : (Number.parseFloat(style.strokeWidth) || 0) * svgCanvas.getZoom() / 2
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
      this.#segmentDrag = null
      this.#toggleOff = null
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
          this.#toggleOff = curPt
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
      } else if (mouseTarget === path.elem || evt.target === path.elem ||
        (mouseTarget === svgCanvas.getSvgRoot() && this.#outlineAt(evt, path))) {
      // Pressed the path itself (between grips), or close enough to its outline. The outline runs right under the control
      // handles, so a near-miss here must NOT marquee-select, reselect a neighbouring node, or exit edit mode: a click
      // does nothing. A drag of the outline reshapes the segment under it (path-segment-drag.ts).
        this.#segmentDrag = this.#outlineAt(evt, path)
        if (!this.#segmentDrag) {
          this.#downOnPath = true
          return undefined
        }
        path.dragging = [startX, startY]
        path.cur_pt = this.#segmentDrag.end
        this.#snappedDuringDrag = false
        this.#snapOffset = { x: 0, y: 0 }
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

    /** The segment whose outline is under the pointer (where it is on screen: a grid does not move a press off it). */
    #outlineAt (evt: MouseEvent, path: PathObject): SegmentDrag | null {
      const at = svgCanvas.frames.docPoint(evt.clientX, evt.clientY)
      if (!at) return null
      const zoom = svgCanvas.getZoom()
      return hitSegment(path, { x: at.x * zoom, y: at.y * zoom }, zoom, this.#halfStroke(path.elem))
    }

    /** The pointer moved with no button down while nodes are edited: say when a drag from here would reshape the path. */
    hoverOutline (evt: MouseEvent): void {
      if (svgCanvas.getCurrentMode() !== 'pathedit') return
      const path = this.current()
      const target = evt.target as Element
      // a grip is its own target, and another object's outline is not this one's
      const free = path && !/^(path|ctrl)pointgrip_/.test(target.id) &&
        (target === path.elem || svgCanvas.getMouseTarget(evt) === svgCanvas.getSvgRoot())
      svgCanvas.setCursorHint(free && this.#outlineAt(evt, path) ? 'reshape' : null)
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

        if (this.#segmentDrag) {
          dragSegment(path, this.#segmentDrag, diffX, diffY, svgCanvas.getLinkControlPts())
        } else if (path.dragctrl) {
        // Shift holds the handle to angle steps round its node, as seen in the drawing; `#snapOffset` keeps the
        // pointer's own position, as for a node below.
          const seg = path.segs[path.selected_pts[0] as number]
          const n = path.dragctrl as number
          const node = n === 1 ? seg?.prev?.item : seg?.item
          const { matrix, imatrix } = path
          const toDoc = (p: { x: number, y: number }) => matrix ? transformPoint(p.x, p.y, matrix) : p
          const item = seg?.item as unknown as Record<string, number>
          const held = { x: item[`x${n}`] as number, y: item[`y${n}`] as number }
          const raw = { x: held.x + diffX - this.#snapOffset.x, y: held.y + diffY - this.#snapOffset.y }
          let to = raw
          if (snap && node) {
            const from = toDoc(node)
            const shown = toDoc(raw)
            const stepped = snapToAngle(from.x, from.y, shown.x, shown.y)
            to = imatrix ? transformPoint(stepped.x, stepped.y, imatrix) : stepped
          }
          this.#snapOffset = { x: to.x - raw.x, y: to.y - raw.y }
          path.moveCtrl(to.x - held.x, to.y - held.y)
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
            // Nodes line up, and the guides are drawn, in document space (`path.matrix`: the path's own transform and
            // its parents'); the path data they move is in the path's own.
            const { matrix, imatrix } = path
            const toDoc = <T extends { x: number, y: number }>(p: T): T => (matrix ? { ...p, ...transformPoint(p.x, p.y, matrix) } : p)
            const targets = collectPathNodeTargets(path, exclude).map(toDoc)
            const tol = 8 / zoom // ~8 screen px
            const raw = { x: curSeg.item.x + diffX - this.#snapOffset.x, y: curSeg.item.y + diffY - this.#snapOffset.y }
            const shown = toDoc(raw)
            const match = snapPathNodeToTargets(shown.x, shown.y, targets, tol)
            if (match.x || match.y) this.#snappedDuringDrag = true
            const lands = snap && (match.x || match.y) ? { x: match.x?.pos ?? shown.x, y: match.y?.pos ?? shown.y } : null
            const to = lands ? (imatrix ? transformPoint(lands.x, lands.y, imatrix) : lands) : raw
            this.#snapOffset = { x: to.x - raw.x, y: to.y - raw.y }
            moveX = to.x - curSeg.item.x
            moveY = to.y - curSeg.item.y
            svgCanvas.showSnapOverlay?.(nodeGuideMarks(match.x, match.y, lands ?? shown))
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

        const segment = this.#segmentDrag
        this.#segmentDrag = null
        if (this.#hasMoved) {
          path.endChanges(segment ? 'Reshape path segment' : 'Move path point(s)', {
            index: lastPt,
            selectedPts: [...path.selected_pts],
            snapped: this.#snappedDuringDrag
          })
        }
        this.#snappedDuringDrag = false

        if (this.#toggleOff !== null && !this.#hasMoved) {
          path.removePtFromSelection(this.#toggleOff)
          path.announceSelection()
        } else if (!segment && !evt.shiftKey && !this.#hasMoved) {
          path.selectPt(lastPt)
        }
        this.#toggleOff = null
      } else if (rubberBox && rubberBox.getAttribute('display') !== 'none') {
      // Done with multi-node-select
        rubberBox.setAttribute('display', 'none')

        if (Number(rubberBox.getAttribute('width')) <= 2 && Number(rubberBox.getAttribute('height')) <= 2) {
          svgCanvas.pathActions.toSelectMode((evt.target as Element))
        } else {
          // the marquee marked the nodes as it went, without a word to the editor
          path.announceSelection()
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
      // getPath_() caches this wrapper for as long as its element lives. If `element`'s `d` changed while some other path was being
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
      svgCanvas.setCursorHint(null)
      svgCanvas.setCurrentMode('select')
      path.show(false)
      this.#currentPath = false
      svgCanvas.clearSelection()

      // Node-editing a path inside a group is entered implicitly (the initial
      // double-click drills into the group so the path becomes clickable at
      // all), so the user does not think of themselves as "inside" that group
      // once they're done editing nodes (the editor ends this session before it
      // changes level, contextBreadcrumb.ts). Left alone, `currentGroup` (and the siblings dimmed/disabled by
      // setContext()) stays stuck that way until some unrelated action happens
      // to call leaveContext() — meanwhile any new shape drawn next silently
      // lands inside that stale group instead of the current layer. Release it
      // here, the same way clicking outside the group normally would. Drawing inside a shape and editing a mask are contexts the user
      // entered on purpose, and they stay (core/draw-inside.ts, core/mask-edit.ts).
      if (svgCanvas.getCurrentGroup() && !svgCanvas.drawInside?.active() && !svgCanvas.clipMask?.editedMask()) {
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
      const next = selPath ? pathElem : target
      if (next && next !== svgCanvas.getSvgRoot()) {
        // the centre line of a brushed path is no object of its own: what is set next belongs to the brushed group
        const object = svgCanvas.getArtBrushGroup?.(next as Element) ?? next as Element
        svgCanvas.call('selected', [object])
        svgCanvas.addToSelection([object], true)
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
      this.#segmentDrag = null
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

    getNodePoint (): NodePoint { return this.#nodes.getNodePoint() }
    clonePathNode (): void { this.#nodes.clonePathNode() }
    opencloseSubPath (): void { this.#nodes.opencloseSubPath() }
    openCloseIssue (): string | null { return this.#nodes.openCloseIssue() }
    nudgeNodes (dx: number, dy: number): void { this.#nodes.nudgeNodes(dx, dy) }
    deletePathNode (): void { this.#nodes.deletePathNode() }
    averageSelectedNodes (axis: 'h' | 'v' | 'both' = 'both'): void { this.#nodes.averageSelectedNodes(axis) }
    selectedNodeCount (): number { return this.#nodes.selectedNodeCount() }
    alignSelectedNodes (type: string, relativeTo: RelativeTo, options: AlignOptions = {}): void { this.#nodes.alignSelectedNodes(type, relativeTo, options) }
    addAnchorPoints (): void { this.#nodes.addAnchorPoints() }
    moveNode (attr: string, newValue: number): void { this.#nodes.moveNode(attr, newValue) }

    linkControlPoints (linkPoints: boolean): void {
      svgCanvas.setLinkControlPoints(linkPoints)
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
