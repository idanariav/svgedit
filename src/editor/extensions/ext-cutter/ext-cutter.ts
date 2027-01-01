/**
 * @file ext-cutter.ts
 *
 * Cutter (knife) tool — cut shapes along a straight line, a multi-point
 * zigzag line or a curved line drawn like the pen tool.
 *
 * Behaviour mirrors Illustrator's knife tool, extended with a pen-tool-style
 * multi-point mode:
 *   • Press, drag, release in one motion → an instant straight cut, exactly
 *     like before.
 *   • Press and release without moving (a plain click) → starts a
 *     multi-point line instead: click to add each further vertex, then
 *     press Enter or double-click to cut along the resulting zigzag.
 *     Backspace/Delete removes the last vertex; Escape cancels.
 *   • In multi-point mode, press and drag when placing a vertex → pulls
 *     out symmetric handles (pen-tool style), curving the stretches on
 *     either side of it; Shift snaps the handle to 15°. A plain click
 *     keeps the vertex a corner, so a cut is straight unless you drag.
 *     The last vertex's handles show as lines with round tips, as the pen
 *     tool shows a node's handles.
 *   • If shapes are selected, only those shapes are cut.
 *   • If nothing is selected, every shape in the current layer that the
 *     cut line crosses is split.
 *
 * The dashed red preview path (and the handle guide) is a tool overlay
 * (`ctx.addOverlay`, document units, outside #svgcontent), removed once the
 * cut is committed or cancelled — never saved, never in undo history.
 *
 * @license MIT
 */

import { snapToAngle } from '@svgedit/svgcanvas/core/math.ts'
import type { CutPoint } from '@svgedit/svgcanvas/core/cutter.ts'
import type { ToolContext } from '@svgedit/svgcanvas/core/tool-registry.ts'
import { overlayElement as mk } from '../../toolSpace.ts'
import { ownsInput } from '../../domScope.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'cutter'

// Minimum movement (canvas units) to count as an intentional drag/new vertex
// rather than an accidental click-in-place (also absorbs the redundant
// second mousedown of a double-click used to finish a multi-point line).
const MIN_SEGMENT = 2

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor

    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    // ── Drawing state ────────────────────────────────────────────────────────
    let active = false // true from the first mousedown until finish/cancel
    let drawing = false // true once committed to multi-point mode
    let pendingStart: { x: number, y: number } | null = null // first click/drag-start point, while active && !drawing
    let points: CutPoint[] = [] // committed vertices, once drawing
    let pulling: CutPoint | null = null // the vertex just placed, while its handles follow the pressed pointer
    // The selection when multi-point mode started, so it can be restored
    // right before the actual cut (cutShapes scopes to it) after being
    // cleared for the duration of the draw — see the `drawing` transition in
    // mouseUp for why it's cleared: the global Backspace/Delete "delete
    // selected shape" hotkey would otherwise also fire on the same keypress
    // used here to remove the last vertex.
    let selectionAtStart: Element[] = []
    let tail: { x: number, y: number } | null = null // where the rubber band ends (the pointer), between clicks
    // The registry's context, kept for the key handlers: the preview is a tool
    // overlay (outside #svgcontent, never saved or recorded), and the session
    // spans several gestures, so the tool keeps and redraws it (`keepOverlays`).
    let toolCtx: ToolContext | null = null

    // ── Preview ──────────────────────────────────────────────────────────────

    /** One stretch from `a` to `b`: a line, or a cubic when either end has a handle. */
    const stretch = (a: CutPoint, b: CutPoint) => {
      if (!a.handleOut && !b.handleIn) return ` L${b.x},${b.y}`
      const c1 = { x: a.x + (a.handleOut?.x ?? 0), y: a.y + (a.handleOut?.y ?? 0) }
      const c2 = { x: b.x + (b.handleIn?.x ?? 0), y: b.y + (b.handleIn?.y ?? 0) }
      return ` C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`
    }

    const buildD = (pts: CutPoint[], end: { x: number, y: number } | undefined) => {
      if (pts.length === 0) return ''
      let d = `M${pts[0].x},${pts[0].y}`
      for (let i = 1; i < pts.length; i++) d += stretch(pts[i - 1], pts[i])
      if (end) d += stretch(pts[pts.length - 1], end)
      return d
    }

    /**
     * Redraw the preview: the dashed red cut line (with the rubber band to the
     * pointer) and, when the last vertex is curved, its handles as the pen tool
     * shows a node's: a line from the in tip through the vertex to the out tip,
     * a round grip on each tip.
     */
    const drawPreview = () => {
      if (!toolCtx) return
      toolCtx.clearOverlays()
      if (!active) return
      const z = toolCtx.zoom
      const committed = drawing ? points : (pendingStart ? [pendingStart] : [])
      toolCtx.addOverlay(mk('path', {
        id: 'cutter_preview_line',
        d: buildD(committed, tail ?? undefined),
        fill: 'none',
        stroke: '#e00',
        'stroke-width': 1.5 / z,
        'stroke-dasharray': `${6 / z},${4 / z}`,
        opacity: 0.85,
        'pointer-events': 'none'
      }))
      const vertex = drawing ? points[points.length - 1] : undefined
      if (!vertex?.handleIn || !vertex.handleOut) return
      const inTip = { x: vertex.x + vertex.handleIn.x, y: vertex.y + vertex.handleIn.y }
      const outTip = { x: vertex.x + vertex.handleOut.x, y: vertex.y + vertex.handleOut.y }
      const grip = (p: { x: number, y: number }) => mk('circle', { cx: p.x, cy: p.y, r: 3 / z, fill: '#fff', stroke: '#e00', 'stroke-width': 1 / z })
      toolCtx.addOverlay(mk('g', { id: 'cutter_preview_handles', 'pointer-events': 'none' }, [
        mk('path', { d: `M${inTip.x},${inTip.y} L${vertex.x},${vertex.y} L${outTip.x},${outTip.y}`, fill: 'none', stroke: '#e00', 'stroke-width': 1 / z }),
        grip(inTip),
        grip(outTip)
      ]))
    }

    const updateRubberBand = (x: number, y: number) => {
      tail = { x, y }
      drawPreview()
    }

    const updatePreviewPath = () => {
      tail = null
      drawPreview()
    }

    const removePreviewPath = () => {
      tail = null
      toolCtx?.clearOverlays()
    }

    // ── Drawing lifecycle ────────────────────────────────────────────────────

    const reset = () => {
      active = false
      drawing = false
      pendingStart = null
      points = []
      pulling = null
      tail = null
      selectionAtStart = []
    }

    /** Cancel the in-progress line without cutting anything. */
    const cancel = () => {
      removePreviewPath()
      if (selectionAtStart.length) svgCanvas.selectOnly(selectionAtStart, true)
      reset()
    }

    /** Commit the in-progress multi-point line as a cut, or cancel if too short. */
    const finish = () => {
      if (points.length < 2) {
        cancel()
        return
      }
      const cutPoints = points
      const selection = selectionAtStart
      removePreviewPath()
      reset()
      // Restore the selection cutShapes should scope to (cleared while
      // drawing so Backspace/Delete couldn't also delete the selected shape).
      if (selection.length) svgCanvas.selectOnly(selection, true)
      svgCanvas.cutShapes(cutPoints)
      // Return to the select tool once a cut is made (mirrors pen/pencil).
      svgEditor.leftPanel.clickSelect()
    }

    const removeLastPoint = () => {
      if (!drawing) return
      if (points.length > 1) {
        points.pop()
        updatePreviewPath()
      } else {
        cancel()
      }
    }

    // ── The tool ─────────────────────────────────────────────────────────────

    const rubberBand = (ev: import('@svgedit/svgcanvas').ToolEvent) => {
      if (!active) return
      let { x, y } = ev
      const anchor = drawing ? points[points.length - 1] : pendingStart
      if (ev.mods.shift && anchor) ({ x, y } = snapToAngle(anchor.x, anchor.y, x, y))
      updateRubberBand(x, y)
    }

    /**
     * Pen-tool style: dragging from the vertex just placed pulls its handles,
     * the out handle toward the pointer and the in handle mirrored. Back within
     * `MIN_SEGMENT` of the vertex, it is a corner again.
     */
    const pullHandles = (vertex: CutPoint, ev: import('@svgedit/svgcanvas').ToolEvent) => {
      let { x, y } = ev
      if (ev.mods.shift) ({ x, y } = snapToAngle(vertex.x, vertex.y, x, y))
      const dx = x - vertex.x
      const dy = y - vertex.y
      if (Math.hypot(dx, dy) < MIN_SEGMENT) {
        delete vertex.handleIn
        delete vertex.handleOut
      } else {
        vertex.handleOut = { x: dx, y: dy }
        vertex.handleIn = { x: -dx, y: -dy }
      }
      updatePreviewPath()
    }

    svgCanvas.registerTool({
      id: 'cutter',
      undoLabel: 'Cut shapes',
      wantsHover: true, // the rubber band follows the pointer between clicks
      keepOverlays: true, // the preview spans the clicks of a multi-point line; drawPreview / removePreviewPath manage it
      snap: true, // vertices and the rubber band snap to other objects

      // Leaving cutter mode by any route (Escape, switching tools) tears down an
      // in-progress line so no stale state or preview lingers.
      activate (ctx) { toolCtx = ctx },
      deactivate (ctx) {
        toolCtx = ctx
        if (active) cancel()
        removePreviewPath()
      },
      // A press taken back (a pinch, a lost focus) takes only its own vertex: the line the clicks before it placed stays.
      // Leaving the tool drops the line (`deactivate`).
      cancel (ctx) {
        toolCtx = ctx
        if (!active) return
        if (!drawing) {
          cancel()
          return
        }
        if (pulling) points.pop()
        pulling = null
        updatePreviewPath()
      },

      pointerDown (ctx, ev) {
        toolCtx = ctx
        const { x, y } = ev

        if (!active) {
          active = true
          pendingStart = { x, y }
          updatePreviewPath()
          return
        }

        if (!drawing) return // stray mousedown before the first mouseUp resolved

        // Already drawing: commit a new vertex (pen-tool style — click to add a point).
        const last = points[points.length - 1]
        let px = x
        let py = y
        if (ev.mods.shift) ({ x: px, y: py } = snapToAngle(last.x, last.y, px, py))
        const dx = px - last.x
        const dy = py - last.y
        if (Math.sqrt(dx * dx + dy * dy) < MIN_SEGMENT) {
          // Too close to the previous vertex — likely the second mousedown
          // of a double-click finishing the line. Don't add a duplicate.
          return
        }

        pulling = { x: px, y: py }
        points.push(pulling)
        updatePreviewPath()
      },

      pointerMove (ctx, ev) {
        toolCtx = ctx
        if (pulling) pullHandles(pulling, ev)
        else rubberBand(ev)
      },

      pointerUp (ctx, ev) {
        toolCtx = ctx
        if (!active) return
        if (drawing) { // vertices commit on mouseDown; a release only ends a handle pull
          pulling = null
          return
        }
        const start = pendingStart
        if (!start) return

        let { x, y } = ev
        if (ev.mods.shift) ({ x, y } = snapToAngle(start.x, start.y, x, y))
        const dx = x - start.x
        const dy = y - start.y

        if (Math.sqrt(dx * dx + dy * dy) >= MIN_SEGMENT) {
          // A real drag: instant straight cut, exactly like before.
          const cutPoints = [start, { x, y }]
          removePreviewPath()
          reset()
          svgCanvas.cutShapes(cutPoints)
          svgEditor.leftPanel.clickSelect()
          return
        }

        // A plain click: start multi-point mode and keep the tool active.
        // Clear the selection for the duration of the draw so the global
        // Backspace/Delete "delete selected shape" hotkey has nothing to act
        // on — it would otherwise also fire when Backspace removes a vertex
        // here. Restored right before the cut (or on cancel) in finish/cancel.
        selectionAtStart = svgCanvas.getSelectedElements().filter(Boolean)
        svgCanvas.clearSelection()
        points = [start]
        drawing = true
      }
    })

    // ── Extension object ─────────────────────────────────────────────────────

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      /**
       * Inject the toolbar button into the left panel.
       */
      callback () {
        const title = `${name}:buttons.0.title`
        svgEditor.leftPanel.addTool('tool_cutter', { title })

        // Finish a multi-point line via double-click.
        svgEditor.workarea?.addEventListener('dblclick', () => {
          if (svgCanvas.getMode() !== 'cutter' || !drawing) return
          finish()
        })

        // Finish via Enter, undo the last vertex via Backspace/Delete.
        document.addEventListener('keydown', (evt) => {
          if (svgCanvas.getMode() !== 'cutter' || !drawing || !ownsInput(svgEditor, evt)) return
          if (evt.key === 'Enter') {
            evt.preventDefault()
            finish()
          } else if (evt.key === 'Backspace' || evt.key === 'Delete') {
            evt.preventDefault()
            removeLastPoint()
          }
        }, { signal: svgEditor.listenerAbort?.signal })
      }
    }
  }
})
