/**
 * The node-edit commands of the path being edited: read a node, clone, open / close, delete, average, align, add anchors and move one.
 * Each is one undo step (`Path#endChanges`) and runs on the path of the edit session it is given (core/path-actions.ts).
 * @module path-node-commands
 * @license MIT
 */

import { transformPoint } from './math.ts'
import { alignType, distributeAxis, planAlign, planDistribute, referenceBox } from './align.ts'
import type { AlignOptions, RelativeTo, Shifts } from './align.ts'
import { deleteNodesD, averageNodesD, addAnchorPointsD } from './path-edit.ts'
import type SvgCanvas from '../svgcanvas.ts'
import type { PathElement, PathObject, PathSegItem } from './path-types.ts'

export interface NodePoint { x: number, y: number, type: number }

/** How the commands reach the path being edited: `current()` is soft (null when there is none), `require()` throws. */
export interface NodeEditSession {
  current: () => PathObject | null
  require: () => PathObject
}

/**
 * The node commands of one canvas.
 * @param svgCanvas the canvas
 * @param session the node-edit session of its `pathActions`
 */
export const createNodeCommands = (svgCanvas: SvgCanvas, session: NodeEditSession) => {
  const { current, require: requirePath } = session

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

  const getNodePoint = (): NodePoint => {
    const path = requirePath()
    const selPt = path.selected_pts.length ? path.selected_pts[0] : 1

    const seg = path.segs[selPt]
    return {
      x: seg.item.x,
      y: seg.item.y,
      type: seg.type
    }
  }

  const clonePathNode = (): void => {
    const path = requirePath()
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

  /** Which subpath the segment at `index` is in (the index of its `M`), and whether that one is closed. */
  const subpathAt = (elem: PathElement, index: number): { start: number, closed: boolean } => {
    const list = elem.pathSegList
    let start = index
    while (start > 0 && list.getItem(start).pathSegType !== 2) start--
    let end = start + 1
    while (end < list.numberOfItems && list.getItem(end).pathSegType !== 2 && list.getItem(end).pathSegType !== 1) end++
    return { start, closed: end < list.numberOfItems && list.getItem(end).pathSegType === 1 }
  }

  /** Why Open / Close cannot run on the selected nodes: one node opens or closes its subpath, several close the one open subpath they are all in. */
  const openCloseIssue = (): string | null => {
    const path = current()
    if (!path || !path.selected_pts.length) return 'Select a node first'
    if (path.selected_pts.length === 1) return null
    const subpaths = path.selected_pts.map((i) => subpathAt(path.elem as PathElement, i))
    return subpaths.every((s) => s.start === subpaths[0].start && !s.closed) ? null : 'Select one node to open a closed path'
  }

  const opencloseSubPath = (): void => {
    const path = requirePath()
    if (openCloseIssue()) { return }
    const selPts = path.selected_pts

    const { elem } = path
    // Like every other pathedit action (move/clone/delete/toggle-seg-type/
    // smooth), bracket the direct pathSegList mutation below with
    // storeD()/endChanges() so an open/close toggle gets a real undo-history
    // entry instead of Ctrl+Z silently undoing whatever came before it.
    path.storeD()
    const beforeD = path.last_d
    path.materialize()

    // const len = list.numberOfItems;

    const index = selPts[0]
    const list = (elem as PathElement).pathSegList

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

      // Create a line going to the previous "M", unless the subpath already ends there (a second node on the start)
      const { x, y } = startItem as PathSegItem
      const atEnd = openPt === path.segs.length - 1
      const last = list.getItem(atEnd ? openPt as number : (openPt as number) - 1)
      const meets = Math.abs(last.x - x) < 1e-6 && Math.abs(last.y - y) < 1e-6
      const added = [
        ...(meets ? [] : [(elem as PathElement).createSVGPathSegLinetoAbs(x, y)]),
        (elem as PathElement).createSVGPathSegClosePath()
      ]
      const at = atEnd ? list.numberOfItems : openPt as number
      added.forEach((item, i) => {
        if (atEnd) list.appendItem(item)
        else list.insertItemBefore(item, at + i)
      })

      svgCanvas.logDebugEvent?.('path-open-close', {
        elemId: elem.id, index, action: 'close', before: beforeD, after: elem.getAttribute('d')
      })
      // the closing node: the subpath's last segment before the Z
      path.init().selectPt(meets ? at - 1 : at)
      path.endChanges('Close subpath', { index })
      return
    }

    // Open at the selected node: the segment that ends there goes, the path starts at that node and runs round to where
    // that segment began. `M a, s1 … sk … sn, Z` becomes `M end(sk), s(k+1) … sn, s1 … s(k-1)`.
    let m = index
    while (list.getItem(m).pathSegType !== 2) m--
    let z = index
    while (list.getItem(z).pathSegType !== 1) z++
    const segments = []
    for (let i = m + 1; i < z; i++) segments.push(list.getItem(i))
    const k = index - m - 1 // the selected node's segment among them
    const cut = segments[k]
    const opened = [
      (elem as PathElement).createSVGPathSegMovetoAbs(cut.x, cut.y),
      ...segments.slice(k + 1),
      ...segments.slice(0, k)
    ]
    for (let i = z; i >= m; i--) list.removeItem(i)
    opened.forEach((item, i) => {
      if (m + i < list.numberOfItems) list.insertItemBefore(item, m + i)
      else list.appendItem(item)
    })

    svgCanvas.logDebugEvent?.('path-open-close', {
      elemId: elem.id, index, action: 'open', before: beforeD, after: elem.getAttribute('d')
    })
    // cut at the closing node the new end is the node before it, else the new start
    path.init().selectPt(k === segments.length - 1 ? index - 1 : m)
    path.endChanges('Open subpath', { index })
  }

  /**
* Removes the selected node(s) and reconnects their neighbors directly,
* keeping the path exactly as closed/continuous as it was. Splitting a path
* open is the cutter tool's job, not delete-node's.
*/
  const deletePathNode = (): void => {
    if (!svgCanvas.pathActions.canDeleteNodes) { return }
    const path = requirePath()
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
  const averageSelectedNodes = (axis: 'h' | 'v' | 'both' = 'both'): void => {
    const path = current()
    if (!path || path.selected_pts.length < 2) { return }
    const frame = path.matrix && path.imatrix ? { matrix: path.matrix, imatrix: path.imatrix } : null
    const newD = averageNodesD(path.segs, path.selected_pts, axis, frame)
    if (!newD) { return }
    path.storeD()
    path.elem.setAttribute('d', newD)
    path.init()
    path.clearSelection()
    path.endChanges('Average path node(s)', { axis })
  }

  const selectedNodeCount = (): number => {
    const path = current()
    return svgCanvas.getCurrentMode() === 'pathedit' && path ? path.selected_pts.length : 0
  }

  const alignSelectedNodes = (type: string, relativeTo: RelativeTo, options: AlignOptions = {}): void => {
    const path = current()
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
  const addAnchorPoints = (): void => {
    const path = current()
    if (!path) { return }
    const newD = addAnchorPointsD(path.segs)
    if (!newD) { return }
    path.storeD()
    path.elem.setAttribute('d', newD)
    path.init()
    path.clearSelection()
    path.endChanges('Add anchor points')
  }

  /** Move the selected nodes by a vector of the drawing (the arrow keys). One undo step. */
  const nudgeNodes = (dx: number, dy: number): void => {
    const path = current()
    if (!path || !path.selected_pts.length) { return }
    const inv = path.imatrix
    // a vector, so only the linear part of the path's inverse matrix maps it
    const local = inv ? { x: inv.a * dx + inv.c * dy, y: inv.b * dx + inv.d * dy } : { x: dx, y: dy }
    path.storeD()
    path.movePts(local.x, local.y)
    path.endChanges('Move path node(s)')
  }

  const moveNode = (attr: string, newValue: number): void => {
    const path = requirePath()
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

  return {
    getNodePoint, clonePathNode, opencloseSubPath, deletePathNode, averageSelectedNodes, selectedNodeCount, alignSelectedNodes, addAnchorPoints, moveNode, nudgeNodes, openCloseIssue
  }
}
