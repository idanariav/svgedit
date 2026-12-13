/**
 * @file ext-curvature.ts
 *
 * Curvature tool — click to place anchor points and draw smooth curves
 * automatically (Spiro/clothoid curves), similar to Adobe Illustrator's
 * Curvature Tool.
 *
 * Interaction:
 *   • Click              → add smooth (mid) anchor point
 *   • Shift+click        → add corner (sharp) anchor point
 *   • Alt+click          → add an "end" anchor — fixes the curve up to this
 *                          point so later points can't reshape it; also acts
 *                          as the start of the next segment. (Not Ctrl+click:
 *                          that maps to a secondary-click/context-menu on
 *                          macOS and some Linux setups.)
 *   • Alt+Shift+click    → add an end anchor that's also a sharp corner
 *   • Click-drag an
 *     existing anchor    → reposition it, reshaping its adjoining segment(s)
 *   • Click (tap) an
 *     existing anchor    → toggle it smooth ⇄ corner (the touch way to make a
 *                          corner: there is no Shift on a tablet)
 *   • Double-click        → finalize as open path
 *   • Mouse move          → rubber-band preview to cursor
 *   • Click on start      → close path and finalize
 *   • Escape              → finalize as open path
 *   • < 2 points          → abort session
 *
 * @license MIT
 */

import { spiroToBezierOnContext } from 'spiro'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'curvature'

// ── Path builders (one per smoothing mode) ───────────────────────────────────

const fmt = (n: number) => Math.round(n * 100) / 100

/**
 * Catmull-Rom → cubic Bézier (interpolating: the curve passes through every
 * anchor). Corner anchors break the curve into straight segments.
 * @param pts ≥2 anchors
 * @param closed Whether to append Z
 */
function buildCatmullRom (pts: Array<{ x: number, y: number, corner: boolean, end: boolean }>, closed: boolean): string {
  let d = `M ${fmt(pts[0].x)},${fmt(pts[0].y)}`

  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i]
    const p2 = pts[i + 1]

    // Corner → corner or into a corner: use a straight line
    if (p1.corner || p2.corner) {
      d += ` L ${fmt(p2.x)},${fmt(p2.y)}`
      continue
    }

    // Catmull-Rom neighbours (clamped at boundaries)
    const p0 = pts[Math.max(0, i - 1)]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    d += ` C ${fmt(cp1x)},${fmt(cp1y)} ${fmt(cp2x)},${fmt(cp2y)} ${fmt(p2.x)},${fmt(p2.y)}`
  }

  if (closed) d += ' Z'
  return d
}

/**
 * Collects the cubic Bézier output of `spiroToBezierOnContext` into an SVG
 * `d` string (same command vocabulary as the other builders).
 */
class SpiroPathContext {
  d: string

  constructor () { this.d = '' }
  beginShape () {}
  endShape () {}
  moveTo (x: number, y: number) { this.d += `M ${fmt(x)},${fmt(y)}` }
  lineTo (x: number, y: number) { this.d += ` L ${fmt(x)},${fmt(y)}` }
  cubicTo (x1: number, y1: number, x2: number, y2: number, x: number, y: number) {
    this.d += ` C ${fmt(x1)},${fmt(y1)} ${fmt(x2)},${fmt(y2)} ${fmt(x)},${fmt(y)}`
  }
}

/**
 * Spiro (clothoid-based, curvature-continuous) → cubic Bézier via libspiro.
 * Highest aesthetic quality for organic curves. Falls back to Catmull-Rom if
 * the solver fails to converge on a degenerate input.
 * @param pts ≥2 anchors
 * @param closed Whether the contour is closed
 */
function buildSpiro (pts: Array<{ x: number, y: number, corner: boolean, end: boolean }>, closed: boolean): string {
  const last = pts.length - 1
  const knots = pts.map((p, i) => {
    // 'g2' (curvature-continuous) is the robust smooth knot; the higher-order
    // 'g4' diverges to NaN on many configurations.
    let type = 'g2'
    if (p.corner) type = 'corner'
    else if (!closed && i === 0) type = 'open'
    else if (!closed && i === last) type = 'open_end'
    return { x: p.x, y: p.y, type }
  })

  const ctx = new SpiroPathContext()
  try {
    spiroToBezierOnContext((knots as Parameters<typeof spiroToBezierOnContext>[0]), closed, ctx)
  } catch (_err) {
    // Spiro can fail to converge; degrade gracefully rather than break drawing.
    return buildCatmullRom(pts, closed)
  }

  let d = ctx.d
  // The solver can still emit NaN control points without throwing; guard against it.
  if (!d || d.includes('NaN')) return buildCatmullRom(pts, closed)
  if (closed) d += ' Z'
  return d
}

/**
 * Split a flat anchor array into consecutive sub-arrays ("segments") at each
 * `end`-flagged point. The end anchor is shared: it is both the last point of
 * the segment it closes and the first point of the following segment. This
 * keeps a segment's rendered geometry a pure function of the points strictly
 * within it — later points appended after an `end` anchor cannot retroactively
 * reshape an earlier, already-closed segment.
 * @returns Non-empty array of non-empty segments. If `pts` has no interior `end`
flags, returns a single segment === the whole input.
 */
function splitIntoSegments (pts: Array<{ x: number, y: number, corner: boolean, end: boolean }>): Array<Array<{ x: number, y: number, corner: boolean, end: boolean }>> {
  const segments = []
  let current = [pts[0]]

  for (let i = 1; i < pts.length; i++) {
    current.push(pts[i])
    // An `end` flag on a non-final point starts a new segment; an `end` flag
    // on the last point just marks it as an end anchor with nothing after it
    // yet, and doesn't split anything.
    if (pts[i].end && i < pts.length - 1) {
      segments.push(current)
      current = [pts[i]] // shared point: last of previous segment, first of next
    }
  }
  segments.push(current)
  return segments
}

/**
 * Build the `d` string for a single independent segment (already extracted by
 * `splitIntoSegments`), reusing the existing 1-point / ≥2-point dispatch.
 */
function buildSegmentD (pts: Array<{ x: number, y: number, corner: boolean, end: boolean }>, closed: boolean): string {
  if (pts.length === 1) return `M ${fmt(pts[0].x)},${fmt(pts[0].y)}`
  return buildSpiro(pts, closed)
}

/**
 * Build the SVG path `d` attribute for the given anchor points.
 * If no interior `end` anchor is present, this is identical to today's
 * single global Spiro/Catmull-Rom solve (including a true closed-loop solve
 * when `closed`). Once an interior `end` anchor exists, the points are split
 * into independent segments at each `end` anchor so that a segment's
 * geometry can never be reshaped by points added after it.
 * @param points Committed anchors
 * @param tentative Cursor position (rubber-band)
 * @param closed Whether to append Z
 */
function buildPathD (points: Array<{ x: number, y: number, corner: boolean, end: boolean }>, tentative: { x: number, y: number } | null = null, closed: boolean = false): string {
  const pts = tentative ? [...points, { x: tentative.x, y: tentative.y, corner: false, end: false }] : [...points]

  if (pts.length === 0) return ''

  const hasInteriorEnd = pts.some((p, i) => p.end && i < pts.length - 1)

  // No interior `end` anchors anywhere: identical to today's behavior.
  if (!hasInteriorEnd) {
    return buildSegmentD(pts, closed)
  }

  let segments = splitIntoSegments(pts)

  if (closed) {
    // Closing while interior `end` anchors exist: treat the close gesture as
    // an implicit `end` anchor at points[0]'s coordinates rather than a
    // global closed-loop solve, so the fixed-segment guarantee still holds.
    const start = pts[0]
    const lastSegment = segments[segments.length - 1]
    const lastPoint = lastSegment[lastSegment.length - 1]
    const alreadyAtStart = lastPoint.x === start.x && lastPoint.y === start.y
    if (!alreadyAtStart) {
      segments = [...segments.slice(0, -1), [...lastSegment, { x: start.x, y: start.y, corner: start.corner, end: true }]]
    }
  }

  let d = ''
  segments.forEach((seg, i) => {
    const segD = buildSegmentD(seg, false) // each segment is always built "open"
    d += i === 0 ? segD : segD.replace(/^M\s*[\d.-]+,[\d.-]+\s*/, '')
  })

  if (closed) d += ' Z'
  return d
}

// ── Extension ────────────────────────────────────────────────────────────────

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas

    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    // svgedit's native double-click handler switches the canvas mode to
    // 'select' (and may enter path-edit). While the curvature tool is active
    // that desyncs the canvas mode from the still-pressed toolbar button,
    // leaving the tool visually selected but inert. We finalize paths via our
    // own dblclick (detail>=2) logic in mouseDown, so swallow the native
    // dblclick over the canvas to keep the mode intact between shapes.
    const suppressNativeDblClick = (evt: MouseEvent) => {
      if (svgCanvas.getMode() !== 'curvature') return
      const root = $id('svgcanvas')
      if (!root || root.contains((evt.target as Node | null))) {
        evt.stopPropagation()
      }
    }
    window.addEventListener('dblclick', suppressNativeDblClick, { capture: true, signal: svgEditor.listenerAbort.signal })

    // Switching to another tool mid-session must not leave the dashed
    // preview / anchor dots behind in the layer (they'd otherwise be real
    // content, serialized by getSvgString() and persisted by a host
    // autosave). Mirrors the Escape-key behavior: finalize as an open path.
    // The registry calls this when its canvas leaves the tool (roadmap R10: one finish; before, a document-wide `modeChange`
    // listener, which another editor on the page fired too). Outside a gesture, so the finish is its own undo step; it
    // stays in the tool the user switched to (no switch to Select).
    const finishOnLeave = (): void => {
      if (!isDrawing) return
      let el: Element | null = null
      svgCanvas.transact('Draw curvature path', () => { el = finalize(false) })
      if (el) svgCanvas.call('elementInserted', [el])
    }

    // ── Session state ──────────────────────────────────────────────────────
    let points: Array<{ x: number, y: number, corner: boolean, end: boolean }> = []
    let previewEl: SVGPathElement | null = null
    let isDrawing = false
    // Anchor-drag state: index into `points` currently being repositioned (-1
    // when idle), the mousedown position (for points[0] close-vs-drag
    // disambiguation), and the index hit-tested at mousedown time.
    let draggingIndex = -1
    let mouseDownHitIndex = -1
    // Whether the pointer has moved past the click-vs-drag threshold since
    // the current drag began — the dragged anchor is left untouched until
    // this flips true, so a click that merely lands within the (larger) hit
    // radius but not exactly on the anchor doesn't register as a drag.
    let dragMoved = false
    // The anchor the last click toggled smooth ⇄ corner, so the second click of a
    // double-click (finish) can take back what its first click did.
    let toggledIndex = -1

    // ── Helpers ────────────────────────────────────────────────────────────

    const dist = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2)

    const getLayer = () => (svgCanvas.getCurrentDrawing().getCurrentLayer() as Element)

    /**
     * Put a preview element in the layer, drawn in the space the anchors are in: inside an entered group (Draw Inside) the
     * tool's points are the group's, the layer's are not.
     */
    const showInLayer = (el: Element) => {
      const layer = getLayer()
      const group = svgCanvas.getCurrentGroup()
      const m = group && svgCanvas.frames.between(group, layer)
      if (m && !m.isIdentity) el.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`)
      layer.appendChild(el)
    }

    /** Return the index of the first placed anchor within hit range of (x, y), or -1. */
    const hitTestAnchor = (x: number, y: number) => {
      const hitRadius = 8 / svgCanvas.getZoom()
      for (let i = 0; i < points.length; i++) {
        if (dist(x, y, points[i].x, points[i].y) <= hitRadius) return i
      }
      return -1
    }

    /** Create a dashed preview path appended directly to the current layer. */
    const createPreview = (x: number, y: number) => {
      const svgNS = 'http://www.w3.org/2000/svg'
      const el = document.createElementNS(svgNS, 'path')
      const zoom = svgCanvas.getZoom()
      el.setAttribute('d', `M ${x},${y}`)
      el.setAttribute('fill', 'none')
      // The trace shows the outline the path will get; with no outline it still has to show the curve, as a hairline.
      const stroke = svgCanvas.getColor('stroke')
      const unstroked = !stroke || stroke === 'none'
      el.setAttribute('stroke', unstroked ? '#000' : stroke)
      el.setAttribute('stroke-width', String(unstroked ? 1 / zoom : (svgCanvas.getStrokeWidth() || 1)))
      el.setAttribute('stroke-dasharray', `${6 / zoom},${3 / zoom}`)
      el.setAttribute('opacity', '0.75')
      el.setAttribute('pointer-events', 'none')
      el.setAttribute('id', 'curvature_preview')
      el.setAttribute('data-se-ephemeral', '') // scaffolding: never saved or recorded in an undo step
      showInLayer(el)
      previewEl = el
    }

    const updatePreview = (tentative: { x: number; y: number; } | null | undefined, closed: boolean | undefined) => {
      if (!previewEl) return
      previewEl.setAttribute('d', buildPathD(points, tentative, closed))
    }

    const removePreview = () => {
      previewEl?.remove()
      previewEl = null
    }

    /**
     * Finalise the drawing session: create the permanent path element (with
     * undo support) from the accumulated points, then reset state.
     */
    const resetDragState = () => {
      draggingIndex = -1
      mouseDownHitIndex = -1
      dragMoved = false
    }

    /**
     * End the session, adding the finished path (none for fewer than two anchors).
     * Records nothing and announces nothing: a gesture hands the path to the registry
     * (`{ created }`), the mode-change finish does both itself.
     */
    const finalize = (closed: boolean | undefined): Element | null => {
      removeAnchorDots()
      resetDragState()
      if (points.length < 2) {
        removePreview()
        points = []
        isDrawing = false
        return null
      }

      const finalD = buildPathD(points, null, closed)
      removePreview()

      const el = svgCanvas.addSVGElementsFromJson({
        element: 'path',
        curStyles: true,
        attr: {
          d: finalD,
          id: svgCanvas.getNextId(),
          opacity: svgCanvas.getCurShape().opacity // override the /2 halving applied by curStyles
        }
      })

      points = []
      isDrawing = false
      return el ?? null
    }

    // ── Anchor-point indicators (small circles drawn over the layer) ───────
    let anchorDots: SVGCircleElement[] = []

    const svgNS = 'http://www.w3.org/2000/svg'

    /** Whether points[i] behaves as an implicit segment "start": index 0, or
     * immediately follows an `end`-flagged point. */
    const isImplicitStart = (i: number) => i === 0 || points[i - 1].end

    const addAnchorDot = (i: number) => {
      const p = points[i]
      const zoom = svgCanvas.getZoom()
      const isBoundary = p.end || isImplicitStart(i)
      const r = (isBoundary ? 4.5 : 3.5) / zoom
      const dot = document.createElementNS(svgNS, 'circle')
      dot.setAttribute('cx', String(p.x))
      dot.setAttribute('cy', String(p.y))
      dot.setAttribute('r', String(r))
      dot.setAttribute('fill', p.corner ? '#e00' : '#06f')
      // Start/end anchors get a heavier, higher-contrast ring; plain mid
      // anchors keep the thin white ring.
      dot.setAttribute('stroke', isBoundary ? '#000' : '#fff')
      dot.setAttribute('stroke-width', String((isBoundary ? 2 : 1) / zoom))
      dot.setAttribute('pointer-events', 'none')
      dot.setAttribute('data-se-ephemeral', '')
      showInLayer(dot)
      anchorDots.push(dot)
    }

    const removeAnchorDots = () => {
      anchorDots.forEach(d => d.remove())
      anchorDots = []
    }

    const redrawAnchorDots = () => {
      removeAnchorDots()
      points.forEach((_, i) => addAnchorDot(i))
    }

    // ── The tool ───────────────────────────────────────────────────────────
    // A path is built over several clicks; every click is its own gesture (one
    // transaction), the session between them is this tool's own state. The
    // preview and anchor dots are data-se-ephemeral, so no click's undo step
    // records them. Escape and switching tools end the session through the
    // 'modeChange' listener above (finalize as an open path).

    // Finishing switches to Select, which would cancel the gesture it happens in:
    // a double-click therefore finalizes on release, once the gesture has closed.
    let finalizeOnRelease = false

    svgCanvas.registerTool({
      id: 'curvature',
      undoLabel: 'Draw curvature path',
      deactivate: finishOnLeave,
      wantsHover: true, // the tentative segment follows the pointer between clicks
      snap: true, // anchors, the tentative segment and dragged anchors snap to other objects

      pointerDown (ctx, ev) {
        const isDoubleClick = ev.event.detail >= 2
        const isCorner = ev.mods.shift // Shift+click = corner (sharp) anchor
        const isEnd = ev.mods.alt // Alt+click = end anchor (combinable with corner)
        const { x, y } = ev

        mouseDownHitIndex = -1

        // Double-click finalizes the path open. Checked before hit-testing:
        // the double-click's own first (detail=1) click just placed a point
        // at this exact location, so the second (detail=2) click would
        // otherwise always hit-test against that just-placed point and be
        // mistaken for a drag/close gesture instead of reaching this check.
        if (isDoubleClick && isDrawing) {
          if (toggledIndex >= 0) points[toggledIndex].corner = !points[toggledIndex].corner
          toggledIndex = -1
          finalizeOnRelease = true
          return
        }
        toggledIndex = -1

        // Clicking on an already-placed anchor picks it up for dragging
        // instead of adding a new point. points[0] is ambiguous with the
        // "click near start closes the path" gesture, so its close-vs-drag
        // decision is deferred to pointerUp (movement threshold); it's still
        // live-updated during the drag via the shared draggingIndex path.
        if (isDrawing) {
          const hitIndex = hitTestAnchor(x, y)
          if (hitIndex !== -1) {
            draggingIndex = hitIndex
            mouseDownHitIndex = hitIndex
            return
          }
        }

        if (!isDrawing) {
          isDrawing = true
          createPreview(x, y)
        }

        points.push({ x, y, corner: isCorner, end: isEnd })
        addAnchorDot(points.length - 1)
        updatePreview(null, false)
      },

      pointerMove (ctx, ev) {
        if (!isDrawing || finalizeOnRelease) return

        const mx = ev.x
        const my = ev.y

        if (draggingIndex >= 0) {
          // Leave the anchor untouched until the pointer clears the
          // click-vs-drag threshold, so a click landing anywhere within the
          // (larger) hit radius — not necessarily exactly on the anchor —
          // doesn't itself register as a move.
          if (!dragMoved) {
            if (!ev.dragging) return // the click-or-drag test every press uses (core/pointer-intent.ts)
            dragMoved = true
          }
          points[draggingIndex].x = mx
          points[draggingIndex].y = my
          redrawAnchorDots()
          updatePreview(null, false) // no tentative point while repositioning a placed anchor
          return
        }

        updatePreview({ x: mx, y: my }, false)
      },

      pointerUp () {
        // A finished path goes to the registry, which records it, selects it, switches to
        // Select and announces it, like every drawing tool.
        if (finalizeOnRelease) {
          finalizeOnRelease = false
          const el = finalize(false)
          return el ? { created: el } : undefined
        }
        if (!isDrawing) return

        // points[0] is ambiguous between "close the path" (never crossed the
        // drag threshold, mirrors today's click-near-start gesture) and
        // "drag the start anchor" (crossed it — already live-updated by
        // pointerMove above).
        if (draggingIndex === 0 && mouseDownHitIndex === 0) {
          const wasMoved = dragMoved
          resetDragState()

          if (!wasMoved && points.length >= 2) {
            const el = finalize(true)
            return el ? { created: el } : undefined
          }

          // Either a genuine drag (points[0] already holds its live-updated
          // position) or too few points to close yet — leave session open.
          redrawAnchorDots()
          updatePreview(null, false)
          return
        }

        if (draggingIndex >= 0) {
          // A tap on a placed anchor (no drag) toggles it smooth ⇄ corner.
          if (!dragMoved) {
            points[draggingIndex].corner = !points[draggingIndex].corner
            toggledIndex = draggingIndex
            redrawAnchorDots()
            updatePreview(null, false)
          }
          resetDragState()
        }
        // otherwise a plain click: the point was added on press and the session stays open
      },

      cancel () { finalizeOnRelease = false }
    })

    // ── Extension object ───────────────────────────────────────────────────

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        const title = `${name}:buttons.0.title`
        svgCanvas.insertChildAtIndex(
          $req('tools_left'),
          `<se-button id="tool_curvature" command="tool_curvature" title="${title}" src="curvature.svg" shortcut="Y"></se-button>`,
          12
        )

        svgEditor.leftPanel.addModeCommand('tool_curvature', 'curvature', { label: title, hint: 'hints.curvature' })
      }
    }
  }
})
