/**
 * @file ext-smart-guides.ts
 *
 * Renders the smart alignment guides: while dragging a selection, core
 * `event.js` snaps it to other elements' edges/centers (or the page) and to
 * equal spacing between neighbors — see
 * `@svgedit/svgcanvas/core/smart-guides.js` — then calls
 * `svgCanvas.showSmartGuides(payload)`, implemented here. Alignment matches
 * draw as solid lines spanning the moving box and the matched target; equal
 * spacing draws the two gap segments with end ticks.
 *
 * Also owns the `tool_smart_snap` toggle button (view tray) and the
 * `smartSnapping` config flag, persisted as the `smart_snapping` pref.
 *
 * The overlay `<svg>` is appended last into `#svgroot` so guides render above
 * the drawing content (unlike `#canvasBackground` overlays); its position is
 * synced from `#svgcontent` on every draw, and its contents are transient
 * (cleared on every mouse-up by core).
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'smart-guides'

const GUIDE_COLOR = '#e11d48'
const TICK = 4 // spacing-segment end tick half-length, screen px

/** a snap target's edges */
export type Box = { left: number, right: number, top: number, bottom: number }
/** the equal-spacing gaps to draw */
export type Spacing = { segments: { x1: number, y1: number, x2: number, y2: number }[] }
/** the path node a drag snaps to */
export type PathNodeTarget = { index: number, x: number, y: number }

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req, NS, assignAttributes } = svgCanvas
    const svgdoc = $req('svgcanvas').ownerDocument
    const svgroot = svgCanvas.getSvgRoot()

    // Seed the config flag from the persisted pref (default: on).
    svgCanvas.getCurConfig().smartSnapping = svgEditor.configObj.pref('smart_snapping') !== 'off'

    // Guide overlay — last child of svgroot so it renders above the content.
    const overlay = svgdoc.createElementNS(NS.SVG, 'svg')
    assignAttributes(overlay, {
      id: 'smartGuides',
      overflow: 'visible',
      style: 'pointer-events: none;'
    })
    svgroot.append(overlay)

    const addLine = (frag: DocumentFragment, x1: number, y1: number, x2: number, y2: number, dash?: string) => {
      const ln = svgdoc.createElementNS(NS.SVG, 'line')
      assignAttributes(ln, {
        x1, y1, x2, y2, stroke: GUIDE_COLOR, 'stroke-width': 1, ...(dash ? { 'stroke-dasharray': dash } : {})
      })
      frag.append(ln)
    }

    // Ring drawn around the specific node a path-node drag is snapping to, so
    // the alignment guide line's far end reads as "this exact node" rather
    // than just "somewhere along this line" (relevant on curvy paths, where
    // several nodes can sit near the same line).
    const NODE_TARGET_RING_RADIUS = 7
    const addNodeTargetRing = (frag: DocumentFragment, x: number, y: number) => {
      const ring = svgdoc.createElementNS(NS.SVG, 'circle')
      assignAttributes(ring, {
        cx: x, cy: y, r: NODE_TARGET_RING_RADIUS, fill: 'none', stroke: GUIDE_COLOR, 'stroke-width': 1.5
      })
      frag.append(ring)
    }

    /**
     * Draw the current snap state. Called from core `event.js` on every
     * drag move; `null` (or a payload with no matches) clears the overlay.
     */
    svgCanvas.showSmartGuides = (payload: { x: ({ pos: number, target: Box } | null), y: ({ pos: number, target: Box } | null), spacingX: (Spacing | null), spacingY: (Spacing | null), moving: { x: number, y: number, width: number, height: number } } | null): void => {
      if (!payload || (!payload.x && !payload.y && !payload.spacingX && !payload.spacingY)) {
        overlay.replaceChildren()
        return
      }
      // Align the overlay with the drawing content (same placement contract
      // as #canvasBackground: x/y/width/height track #svgcontent).
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height']) {
        overlay.setAttribute(attr, content.getAttribute(attr) ?? '')
      }

      const zoom = svgCanvas.getZoom()
      const frag = svgdoc.createDocumentFragment()
      const m = payload.moving
      const mEdges = {
        left: m.x, right: m.x + m.width, top: m.y, bottom: m.y + m.height
      }

      // Alignment lines span the moving bbox and the matched target bbox.
      if (payload.x) {
        const t = payload.x.target
        const y1 = Math.min(mEdges.top, t.top) * zoom
        const y2 = Math.max(mEdges.bottom, t.bottom) * zoom
        addLine(frag, payload.x.pos * zoom, y1, payload.x.pos * zoom, y2)
      }
      if (payload.y) {
        const t = payload.y.target
        const x1 = Math.min(mEdges.left, t.left) * zoom
        const x2 = Math.max(mEdges.right, t.right) * zoom
        addLine(frag, x1, payload.y.pos * zoom, x2, payload.y.pos * zoom)
      }

      // Equal-spacing gap segments with end ticks.
      const drawSpacing = (spacing: Spacing, vertical: boolean) => {
        for (const seg of spacing.segments) {
          const x1 = seg.x1 * zoom
          const y1 = seg.y1 * zoom
          const x2 = seg.x2 * zoom
          const y2 = seg.y2 * zoom
          addLine(frag, x1, y1, x2, y2, '4 2')
          if (vertical) {
            addLine(frag, x1 - TICK, y1, x1 + TICK, y1)
            addLine(frag, x2 - TICK, y2, x2 + TICK, y2)
          } else {
            addLine(frag, x1, y1 - TICK, x1, y1 + TICK)
            addLine(frag, x2, y2 - TICK, x2, y2 + TICK)
          }
        }
      }
      if (payload.spacingX) drawSpacing(payload.spacingX, false)
      if (payload.spacingY) drawSpacing(payload.spacingY, true)

      overlay.replaceChildren(frag)
    }

    /**
     * Draw the snap state of a point being drawn (core/draw-snap.js): a ring on the anchor / box corner /
     * midpoint / centre it snapped to, or a guide line along each box edge or centre line it snapped to,
     * from the snapped point out to the object's extent. `null` clears the overlay.
     */
    svgCanvas.showDrawGuides = (payload: { at: { x: number, y: number }, point: ({ x: number, y: number } | null), xLine: ({ pos: number, lo: number, hi: number } | null), yLine: ({ pos: number, lo: number, hi: number } | null) } | null): void => {
      if (!payload || (!payload.point && !payload.xLine && !payload.yLine)) {
        overlay.replaceChildren()
        return
      }
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height']) {
        overlay.setAttribute(attr, content.getAttribute(attr) ?? '')
      }
      const zoom = svgCanvas.getZoom()
      const frag = svgdoc.createDocumentFragment()
      const { at } = payload
      if (payload.point) {
        addNodeTargetRing(frag, payload.point.x * zoom, payload.point.y * zoom)
      }
      if (payload.xLine) {
        const { pos, lo, hi } = payload.xLine
        addLine(frag, pos * zoom, Math.min(lo, at.y) * zoom, pos * zoom, Math.max(hi, at.y) * zoom)
      }
      if (payload.yLine) {
        const { pos, lo, hi } = payload.yLine
        addLine(frag, Math.min(lo, at.x) * zoom, pos * zoom, Math.max(hi, at.x) * zoom, pos * zoom)
      }
      overlay.replaceChildren(frag)
    }

    /**
     * Draw the current path-node alignment snap state (pathedit node drag).
     * Same overlay/mechanism as `showSmartGuides`, but for a single dragged
     * anchor node snapping to another node's x/y rather than bbox edges —
     * see `@svgedit/svgcanvas/core/path-node-guides.js`. Called from core
     * `path-actions.js` on every pathedit drag move; `null` (or a payload
     * with no matches) clears the overlay.
     */
    svgCanvas.showPathNodeGuides = (payload: { x: ({ target: PathNodeTarget } | null), y: ({ target: PathNodeTarget } | null), from: { x: number, y: number } } | null): void => {
      if (!payload || (!payload.x && !payload.y)) {
        overlay.replaceChildren()
        return
      }
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height']) {
        overlay.setAttribute(attr, content.getAttribute(attr) ?? '')
      }

      const zoom = svgCanvas.getZoom()
      const frag = svgdoc.createDocumentFragment()
      const { from } = payload

      // A shared coordinate makes the line between the two points already
      // perfectly vertical (x match) or horizontal (y match).
      const ringedIndices: Set<number> = new Set()
      const ringTarget = (t: PathNodeTarget) => {
        if (ringedIndices.has(t.index)) return
        ringedIndices.add(t.index)
        addNodeTargetRing(frag, t.x * zoom, t.y * zoom)
      }
      if (payload.x) {
        const t = payload.x.target
        addLine(frag, t.x * zoom, t.y * zoom, from.x * zoom, from.y * zoom)
        ringTarget(t)
      }
      if (payload.y) {
        const t = payload.y.target
        addLine(frag, t.x * zoom, t.y * zoom, from.x * zoom, from.y * zoom)
        ringTarget(t)
      }

      overlay.replaceChildren(frag)
    }

    /**
     * Draw the distance guides of the selection (core/distance-guides.ts): a dashed measure with end ticks and its length
     * beside it, and the box it is measured to. `null` clears the overlay.
     */
    svgCanvas.showDistanceGuides = (payload): void => {
      if (!payload || !payload.measures.length) {
        overlay.replaceChildren()
        return
      }
      const content = svgCanvas.getSvgContent()
      for (const attr of ['x', 'y', 'width', 'height']) {
        overlay.setAttribute(attr, content.getAttribute(attr) ?? '')
      }
      const zoom = svgCanvas.getZoom()
      const frag = svgdoc.createDocumentFragment()
      const box = (b: { x: number, y: number, width: number, height: number }) => {
        const r = svgdoc.createElementNS(NS.SVG, 'rect')
        assignAttributes(r, { x: b.x * zoom, y: b.y * zoom, width: b.width * zoom, height: b.height * zoom, fill: 'none', stroke: GUIDE_COLOR, 'stroke-width': 1 })
        frag.append(r)
      }
      if (payload.to) box(payload.to)
      payload.measures.forEach((m, i) => {
        const x1 = m.x1 * zoom; const y1 = m.y1 * zoom; const x2 = m.x2 * zoom; const y2 = m.y2 * zoom
        const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1)
        addLine(frag, x1, y1, x2, y2, '4 2')
        if (vertical) {
          addLine(frag, x1 - TICK, y1, x1 + TICK, y1)
          addLine(frag, x2 - TICK, y2, x2 + TICK, y2)
        } else {
          addLine(frag, x1, y1 - TICK, x1, y1 + TICK)
          addLine(frag, x2, y2 - TICK, x2, y2 + TICK)
        }
        const text = svgdoc.createElementNS(NS.SVG, 'text')
        assignAttributes(text, {
          x: (x1 + x2) / 2 + (vertical ? 6 : 0),
          y: (y1 + y2) / 2 + (vertical ? 4 : -6),
          'text-anchor': vertical ? 'start' : 'middle',
          'font-size': 11,
          'font-family': 'system-ui, sans-serif',
          fill: GUIDE_COLOR,
          stroke: '#fff',
          'stroke-width': 3,
          'paint-order': 'stroke'
        })
        text.textContent = payload.labels[i] ?? String(m.value)
        frag.append(text)
      })
      overlay.replaceChildren(frag)
    }

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        const buttonTemplate = document.createElement('template')
        const title = `${name}:buttons.0.title`
        buttonTemplate.innerHTML = `
          <se-button id="tool_smart_snap" command="tool_smart_snap" title="${title}" src="smart_snap.svg"></se-button>
        `
        $req('editor_panel').append(buttonTemplate.content.cloneNode(true))
        const btn = $id('tool_smart_snap')
        if (btn) btn.pressed = svgCanvas.getCurConfig().smartSnapping !== false
        svgEditor.commands.register({
          id: 'tool_smart_snap',
          label: title,
          group: 'Tools',
          pd: true,
          run: () => {
            const on = !svgCanvas.getCurConfig().smartSnapping
            svgCanvas.getCurConfig().smartSnapping = on
            if (btn) btn.pressed = on
            svgEditor.configObj.pref('smart_snapping', on ? 'on' : 'off')
          }
        })
      }
    }
  }
})
