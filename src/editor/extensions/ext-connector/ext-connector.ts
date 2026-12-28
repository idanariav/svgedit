/**
 * @file ext-connector.ts
 *
 * Line-binding engine. Powers the **Line tool**: a line drawn in `line` mode can
 * have either endpoint independently bound to a shape (auto-binds when released
 * near one; hold Alt to keep an endpoint free). Bound endpoints track their shape
 * as it moves/resizes and snap to the shape's edge.
 *
 * Binding is stored per-endpoint on the `<line>`:
 *   se:bind-start = elemId   (start point x1,y1 is bound; absent = free)
 *   se:bind-end   = elemId   (end point x2,y2 is bound; absent = free)
 *
 * Legacy `<polyline>` connectors (se:connector="startId endId", both ends bound,
 * cardinal/elbow routing) are still recognised so older saved diagrams keep
 * tracking. New lines use the simpler two-point `<line>` + se:bind-* model.
 *
 * @license MIT
 *
 * @copyright 2010 Alexis Deveria
 * @copyright 2023 Optimistik SAS
 *
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import type { ElementsPayload, GestureStartedPayload, GestureMovedPayload, GestureReleasedPayload } from '@svgedit/svgcanvas/core/extension-hooks.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'

const name = 'connector'

type BBox = { x: number, y: number, width: number, height: number }
type Pt = { x: number, y: number }
type Matrix = Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>
/** A bound shape as a connector sees it: its box (in its parent's space) and the maps to and from that space. */
type Target = { bb: BBox, into: Matrix, back: Matrix }

const mapPt = (m: Matrix, p: Pt): Pt => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f })
/** An identity matrix read off the screen carries float noise: make it exact, so an untransformed drawing is written as before. */
const snapIdentity = (m: Matrix): Matrix =>
  [m.a - 1, m.b, m.c, m.d - 1, m.e, m.f].every((v) => Math.abs(v) < 1e-4) ? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 } : m

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { getElement, $id } = svgCanvas
    const svgroot = svgCanvas.getSvgRoot()
    const { selectorManager } = svgCanvas
    const seNs = svgCanvas.getEditorNS()
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    let startElem: Element | null // shape under the cursor when a line draw began (pending start binding)

    let started = false

    // ── Hover-highlight state ────────────────────────────────────────────────
    let highlightRect: SVGRectElement | null = null
    const snapDots: Record<string, SVGCircleElement> = {} // { n, s, e, w } → SVGCircleElement
    let currentHoverElem: Element | null = null

    // ── Proximity snap constants ─────────────────────────────────────────────
    // How far (screen px) outside a shape the cursor can be and still bind.
    const SNAP_RING_OFFSETS = [
      [0, 0], [12, 0], [-12, 0], [0, 12], [0, -12],
      [9, 9], [-9, 9], [9, -9], [-9, -9]
    ]

    // ── Binding identity helpers ─────────────────────────────────────────────

    /**
     * Returns the bound element ids for a connector, normalising the new
     * per-endpoint `se:bind-*` scheme and the legacy `se:connector` scheme.
     */
    const getBindIds = (el: Element): { start: string | null, end: string | null } => {
      const legacy = el.getAttributeNS(seNs, 'connector')
      if (legacy) {
        const [s, e] = legacy.split(' ')
        return { start: s || null, end: e || null }
      }
      return {
        start: el.getAttributeNS(seNs, 'bind-start') || null,
        end: el.getAttributeNS(seNs, 'bind-end') || null
      }
    }

    /** A `<line>` given a taper or width profile: a filled outline around its two-point centerline. */
    const isWidthLine = (el: Element): boolean => el.tagName === 'path' && centerEnds(el) !== null
    /** The two ends of a width stroke's straight centerline, or null when it is anything else. */
    const centerEnds = (el: Element): Array<{ x: number, y: number }> | null => {
      const m = /^\s*M\s*([-\d.e]+)[\s,]+([-\d.e]+)\s*L\s*([-\d.e]+)[\s,]+([-\d.e]+)\s*$/i.exec(el.getAttribute('se:taper-d') ?? '')
      return m ? [{ x: Number(m[1]), y: Number(m[2]) }, { x: Number(m[3]), y: Number(m[4]) }] : null
    }

    /** All elements that carry a binding (new lines + legacy polylines). */
    const getBoundConnectors = () => {
      const svgContent = svgCanvas.getSvgContent()
      return Array.from(svgContent.querySelectorAll('line, polyline, path')).filter((el) => {
        if (el.tagName === 'path' && !isWidthLine(el)) return false
        const { start, end } = getBindIds(el)
        return start || end
      })
    }

    // ── Bound shapes ─────────────────────────────────────────────────────────
    // A bound end is derived, so it is read from the drawing every time it is routed: nothing about the shape is cached
    // (a cached box outlived a deleted shape and ignored the groups the shape was put in).

    /** The shape a binding means: a text's line (`<tspan>`) is the text, whose lines are replaced by every edit. */
    const bindable = (el: Element): Element => el.closest('text') ?? el
    const targetOf = (id: string | null): Element | null => {
      const el = id ? getElement(id) : null
      return el ? bindable(el) : null
    }
    /** A hidden shape has no box (getBBox is all zeros): the connector stays where it is until it is shown. */
    const isHidden = (el: Element): boolean => el.closest('[display="none"]') !== null

    /** The shape bound under `id`, seen from the connector `line`; null when there is nothing to route to. */
    const readTarget = (id: string | null, line: Element): Target | null => {
      const el = targetOf(id)
      const parent = el?.parentElement
      if (!el || !parent || isHidden(el)) return null
      const bb = svgCanvas.getStrokedBBox([el])
      // the box is in the parent's space; the connector is written in its own (its transform included)
      const into = svgCanvas.frames.between(line, parent)
      const back = svgCanvas.frames.between(parent, line)
      return bb && into && back ? { bb, into: snapIdentity(into), back: snapIdentity(back) } : null
    }

    /** The box around a bound shape's box, in the connector's space. */
    const boxIn = ({ bb, back }: Target): BBox => {
      const pts = [0, 1].flatMap((i) => [0, 1].map((j) => mapPt(back, { x: bb.x + i * bb.width, y: bb.y + j * bb.height })))
      const xs = pts.map((p) => p.x)
      const ys = pts.map((p) => p.y)
      return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
    }
    const centreOf = (bb: BBox): Pt => ({ x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 })

    // Save the original groupSelectedElements method
    const originalGroupSelectedElements = svgCanvas.groupSelectedElements

    // Override the original groupSelectedElements to leave bound connectors out of a new group (they follow their shapes).
    svgCanvas.groupSelectedElements = function (...args) {
      svgCanvas.removeFromSelection(getBoundConnectors())
      return originalGroupSelectedElements.apply(this, args)
    }

    // Save the original moveSelectedElements method
    const originalMoveSelectedElements = svgCanvas.moveSelectedElements

    // Override the original moveSelectedElements to keep bound lines in sync.
    svgCanvas.moveSelectedElements = function (...args) {
      const cmd = originalMoveSelectedElements.apply(this, args)
      updateConnectors(svgCanvas.getSelectedElements())
      return cmd
    }

    // ── Cardinal-point geometry (legacy polyline connectors) ─────────────────

    /**
     * Returns the midpoint of the face of `bb` that faces toward (fromX, fromY),
     * pushed outward by `offset` px. Used for clean N/S/E/W connector exits.
     */
    const getCardinalPoint = (fromX: number, fromY: number, bb: BBox, offset: number = 0): Pt => {
      const cx = bb.x + bb.width / 2
      const cy = bb.y + bb.height / 2
      const dx = fromX - cx
      const dy = fromY - cy
      // Normalize by half-dimensions so rectangular shapes pick the right face.
      const hw = bb.width / 2 || 1
      const hh = bb.height / 2 || 1
      if (Math.abs(dx) / hw >= Math.abs(dy) / hh) {
        // Horizontal dominant → exit left or right face
        return dx >= 0
          ? { x: bb.x + bb.width + offset, y: cy }
          : { x: bb.x - offset, y: cy }
      }
      // Vertical dominant → exit top or bottom face
      return dy >= 0
        ? { x: cx, y: bb.y + bb.height + offset }
        : { x: cx, y: bb.y - offset }
    }

    /** Euclidean distance between two points. */
    const ptDist = (a: { x: number, y: number }, b: { x: number, y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

    // ── Proximity hit detection ──────────────────────────────────────────────

    /**
     * Returns the nearest connectable SVG element within a proximity zone around
     * (clientX, clientY). Scans a ring of offsets so the user does not need to
     * click exactly on a shape — up to ~12 screen px away still binds.
 * @param clientX Page/screen X coordinate.
 * @param clientY Page/screen Y coordinate.
     */
    const findConnectableAt = (clientX: number, clientY: number): Element | null => {
      const svgContent = svgCanvas.getSvgContent()

      const isConnectable = (el: Element | SVGSVGElement) => {
        if (!el || el === svgContent || el.tagName === 'svg') return false
        // Exclude our own overlay and connector lines.
        if (el.id?.startsWith('conn_') || el.id?.startsWith('se_conn_')) return false
        // Lines/polylines are strokes, not bindable shapes — never a target.
        if (el.tagName === 'line' || el.tagName === 'polyline' || isWidthLine(el)) return false
        // Must be a descendant of svgcontent (possibly inside a layer <g>).
        let node = el.parentNode
        while (node) {
          if (node === svgContent) return true
          node = node.parentNode
        }
        return false
      }

      for (const [dx, dy] of SNAP_RING_OFFSETS) {
        for (const el of document.elementsFromPoint(clientX + dx, clientY + dy)) {
          if (isConnectable(el)) return bindable(el)
        }
      }
      return null
    }

    // ── Hover highlight ──────────────────────────────────────────────────────

    /**
     * Creates the hover-highlight overlay in svgroot (above svgcontent).
     * Contains a shape outline rect and four cardinal snap-point circles.
     */
    const createHighlightLayer = () => {
      if ($id('se_conn_hover')) return

      const ns = 'http://www.w3.org/2000/svg'
      const g = document.createElementNS(ns, 'g')
      g.id = 'se_conn_hover'
      g.setAttribute('style', 'pointer-events:none')

      // Shape outline rect
      const rect = document.createElementNS(ns, 'rect')
      rect.id = 'se_conn_hrect'
      rect.setAttribute('fill', 'none')
      rect.setAttribute('stroke', '#6965db')
      rect.setAttribute('stroke-width', '2')
      rect.setAttribute('rx', '3')
      rect.setAttribute('opacity', '0.8')
      rect.style.display = 'none'
      g.appendChild(rect)
      highlightRect = rect

      // N / S / E / W snap dots
      for (const key of ['n', 's', 'e', 'w']) {
        const c = document.createElementNS(ns, 'circle')
        c.id = `se_conn_snap_${key}`
        c.setAttribute('r', '5')
        c.setAttribute('fill', '#6965db')
        c.setAttribute('stroke', '#fff')
        c.setAttribute('stroke-width', '1.5')
        c.style.display = 'none'
        g.appendChild(c)
        snapDots[key] = c
      }

      svgroot.appendChild(g)
    }

    /**
     * Converts a pair of screen (client) coordinates to svgroot user-space
     * coordinates using the root SVG element's CTM. This works regardless of
     * how zoom/pan is implemented (viewBox, transform, scroll, etc.) because
     * getScreenCTM() accounts for the full transformation chain.
     */
    const clientToSvgRoot = (clientX: number, clientY: number) => {
      const ctm = svgroot.getScreenCTM()
      if (!ctm) return { x: clientX, y: clientY }
      const pt = svgroot.createSVGPoint()
      pt.x = clientX
      pt.y = clientY
      const r = pt.matrixTransform(ctm.inverse())
      return { x: r.x, y: r.y }
    }

    /**
     * Shows the highlight outline and four snap dots for `elem`.
     * Positions everything using getBoundingClientRect → svgroot CTM so the
     * result is correct regardless of svgcontent's nested coordinate system.
 * @param elem The connectable shape to highlight.
 * @param clientX Cursor screen X (used to pick the nearest snap dot).
 * @param clientY Cursor screen Y.
     */
    const showHoverHighlight = (elem: Element, clientX: number, clientY: number) => {
      if (!highlightRect) return
      const domRect = elem.getBoundingClientRect()
      if (!domRect || !domRect.width) return

      // Convert the element's screen bbox corners to svgroot coordinates.
      const PAD = 5
      const tl = clientToSvgRoot(domRect.left - PAD, domRect.top - PAD)
      const br = clientToSvgRoot(domRect.right + PAD, domRect.bottom + PAD)
      const rx = tl.x
      const ry = tl.y
      const rw = br.x - tl.x
      const rh = br.y - tl.y

      highlightRect.setAttribute('x', String(rx))
      highlightRect.setAttribute('y', String(ry))
      highlightRect.setAttribute('width', String(rw))
      highlightRect.setAttribute('height', String(rh))
      highlightRect.style.display = ''

      // Cardinal midpoints in svgroot space (derived from the converted bbox).
      const pts: Record<string, { x: number, y: number }> = {
        n: { x: rx + rw / 2, y: ry },
        s: { x: rx + rw / 2, y: ry + rh },
        e: { x: rx + rw, y: ry + rh / 2 },
        w: { x: rx, y: ry + rh / 2 }
      }

      // Find the dot nearest to the cursor (cursor converted to svgroot space).
      const cur = clientToSvgRoot(clientX, clientY)
      let nearKey = null
      let nearDist = Infinity
      for (const [key, pt] of Object.entries(pts)) {
        const d = ptDist(cur, pt)
        if (d < nearDist) { nearDist = d; nearKey = key }
      }

      for (const [key, dot] of Object.entries(snapDots)) {
        dot.setAttribute('cx', String(pts[key].x))
        dot.setAttribute('cy', String(pts[key].y))
        dot.style.display = ''
        const isNearest = key === nearKey
        dot.setAttribute('r', isNearest ? '7' : '5')
        dot.setAttribute('fill-opacity', isNearest ? '1' : '0.55')
      }
    }

    /**
     * Updates only the "active nearest dot" highlight without repositioning.
 * @param clientX Cursor screen X.
 * @param clientY Cursor screen Y.
     */
    const updateSnapHighlight = (clientX: number, clientY: number, elem: Element) => {
      if (!highlightRect || highlightRect.style.display === 'none') return
      const domRect = elem.getBoundingClientRect()
      if (!domRect || !domRect.width) return

      const tl = clientToSvgRoot(domRect.left, domRect.top)
      const br = clientToSvgRoot(domRect.right, domRect.bottom)
      const rx = tl.x; const ry = tl.y
      const rw = br.x - tl.x; const rh = br.y - tl.y

      const pts = {
        n: { x: rx + rw / 2, y: ry },
        s: { x: rx + rw / 2, y: ry + rh },
        e: { x: rx + rw, y: ry + rh / 2 },
        w: { x: rx, y: ry + rh / 2 }
      }
      const cur = clientToSvgRoot(clientX, clientY)
      let nearKey = null; let nearDist = Infinity
      for (const [key, pt] of Object.entries(pts)) {
        const d = ptDist(cur, pt)
        if (d < nearDist) { nearDist = d; nearKey = key }
      }
      for (const [key, dot] of Object.entries(snapDots)) {
        const isNearest = key === nearKey
        dot.setAttribute('r', isNearest ? '7' : '5')
        dot.setAttribute('fill-opacity', isNearest ? '1' : '0.55')
      }
    }

    /** Hides the shape outline and all snap dots. */
    const hideHoverHighlight = () => {
      if (highlightRect) highlightRect.style.display = 'none'
      for (const dot of Object.values(snapDots)) dot.style.display = 'none'
      currentHoverElem = null
    }

    /**
     * Converts document units (opts.mouse_x/zoom) to screen coordinates (`svgCanvas.frames`, through the first layer's
     * matrix: `#svgcontent`'s own differs across browsers). Used so mouseMove can call findConnectableAt.
     */
    const svgContentToScreen = (svgX: number, svgY: number) => {
      const m = svgCanvas.frames.docToScreen()
      if (!m) return { x: svgX, y: svgY }
      return { x: m.a * svgX + m.c * svgY + m.e, y: m.b * svgX + m.d * svgY + m.f }
    }

    // ── Edge-intersection geometry ───────────────────────────────────────────

    /**
     * getBBintersect — finds the intersection of the line from bb-center to (x,y)
     * with the bounding box perimeter, optionally inflated by `offset`.
     */
    const getBBintersect = (x: number, y: number, bb: BBox, offset: number): Pt => {
      // Adjust bounding box if offset is provided
      if (offset) {
        bb = { ...bb } // Create a shallow copy
        bb.width += offset
        bb.height += offset
        bb.x -= offset / 2
        bb.y -= offset / 2
      }

      // Calculate center of bounding box
      const midX = bb.x + bb.width / 2
      const midY = bb.y + bb.height / 2

      // Calculate lengths from (x, y) to center
      const lenX = x - midX
      const lenY = y - midY

      // Calculate slope of line from (x, y) to center
      const slope = Math.abs(lenY / lenX)

      // Calculate ratio to find intersection point
      let ratio
      if (slope < bb.height / bb.width) {
        ratio = bb.width / 2 / Math.abs(lenX)
      } else {
        ratio = lenY ? bb.height / 2 / Math.abs(lenY) : 0
      }

      // Calculate intersection point
      return {
        x: midX + lenX * ratio,
        y: midY + lenY * ratio
      }
    }

    /**
     * getOffset
 * @param side - The side of the line where a marker may be present.
 * @param line - The line element to check for a marker.
 * @returns - The endpoint offset if a marker is present, else 0.
     */
    const getOffset = (side: 'start' | 'end', line: Element): number => {
      // An aligned head knows exactly how far from the shape the stroke must stop.
      const aligned = svgCanvas.getArrowOffset(line, side)
      if (aligned !== null) return aligned
      const hasMarker = line.getAttribute('marker-' + side)
      // TODO: This factor should ideally be based on the actual marker size.
      // A missing stroke-width means the SVG initial value of 1, not 0 —
      // cleanupElement strips the attribute at that value.
      const size = Number(line.getAttribute('stroke-width') ?? 1) * 5
      return hasMarker ? size : 0
    }

    /**
     * getConnMode — reads the routing mode stored on a legacy connector.
 * @param line - The connector polyline.
 * @returns Defaults to "straight".
     */
    const getConnMode = (line: Element): 'straight' | 'elbow' => {
      return line.getAttributeNS(seNs, 'conn_mode') === 'elbow' ? 'elbow' : 'straight'
    }

    /**
     * computeConnectorPoints — point list for a legacy `<polyline>` connector.
 * @param line - The connector polyline (for mode + marker offsets).
     */
    const computeConnectorPoints = (startBB: BBox, endBB: BBox, line: Element): Pt[] => {
      const sc = { x: startBB.x + startBB.width / 2, y: startBB.y + startBB.height / 2 }
      const ec = { x: endBB.x + endBB.width / 2, y: endBB.y + endBB.height / 2 }

      if (getConnMode(line) === 'elbow') {
        const offS = getOffset('start', line) / 2
        const offE = getOffset('end', line) / 2
        const dx = ec.x - sc.x
        const dy = ec.y - sc.y
        let sPt, ePt
        if (Math.abs(dx) >= Math.abs(dy)) {
          if (dx >= 0) {
            sPt = { x: startBB.x + startBB.width + offS, y: sc.y }
            ePt = { x: endBB.x - offE, y: ec.y }
          } else {
            sPt = { x: startBB.x - offS, y: sc.y }
            ePt = { x: endBB.x + endBB.width + offE, y: ec.y }
          }
          const midX = (sPt.x + ePt.x) / 2
          return [sPt, { x: midX, y: sPt.y }, { x: midX, y: ePt.y }, ePt]
        }
        if (dy >= 0) {
          sPt = { x: sc.x, y: startBB.y + startBB.height + offS }
          ePt = { x: ec.x, y: endBB.y - offE }
        } else {
          sPt = { x: sc.x, y: startBB.y - offS }
          ePt = { x: ec.x, y: endBB.y + endBB.height + offE }
        }
        const midY = (sPt.y + ePt.y) / 2
        return [sPt, { x: sPt.x, y: midY }, { x: ePt.x, y: midY }, ePt]
      }

      // Straight mode: cardinal face midpoints for clean N/S/E/W exits.
      const sPt = getCardinalPoint(ec.x, ec.y, startBB, getOffset('start', line))
      const ePt = getCardinalPoint(sc.x, sc.y, endBB, getOffset('end', line))
      return [sPt, { x: (sPt.x + ePt.x) / 2, y: (sPt.y + ePt.y) / 2 }, ePt]
    }

    /**
     * routeConnector — recompute a legacy polyline's geometry from both bboxes.
 * @param line - The connector polyline.
     */
    const routeConnector = (line: Element, startBB: BBox | null | undefined, endBB: BBox | null | undefined): void => {
      if (!startBB || !endBB) return
      const pts = computeConnectorPoints(startBB, endBB, line)
      // An aligned polyline is trimmed from its real ends.
      if (!svgCanvas.setArrowSourcePoints(line, pts)) line.setAttribute('points', pts.map((p: { x: number, y: number }) => `${p.x},${p.y}`).join(' '))
    }

    /**
     * routeLineBinding — snaps a two-point `<line>`'s bound endpoint(s) to the
     * edge of their target shape. A bound endpoint aims at the opposite endpoint
     * (or, if that end is also bound, at the opposite shape's centre). Free
     * endpoints are left untouched.
     */
    const routeLineBinding = (line: Element): void => {
      const { start: sId, end: eId } = getBindIds(line)
      const start = readTarget(sId, line)
      const end = readTarget(eId, line)
      if (!start && !end) return

      // An aligned head is drawn on a trimmed line: the ends to move are the real ones.
      const width = line.tagName === 'path'
      const real = width ? centerEnds(line) : svgCanvas.getArrowSourcePoints(line)
      let x1 = real ? real[0].x : Number(line.getAttribute('x1'))
      let y1 = real ? real[0].y : Number(line.getAttribute('y1'))
      let x2 = real ? real[1].x : Number(line.getAttribute('x2'))
      let y2 = real ? real[1].y : Number(line.getAttribute('y2'))

      // Aim each bound endpoint toward the opposite end.
      const startAim = end ? mapPt(end.back, centreOf(end.bb)) : { x: x2, y: y2 }
      const endAim = start ? mapPt(start.back, centreOf(start.bb)) : { x: x1, y: y1 }
      // The edge is found in the shape's own frame, where its box is the right way up.
      const onEdge = (target: Target, aim: Pt, side: 'start' | 'end'): Pt => {
        const from = mapPt(target.into, aim)
        return mapPt(target.back, getBBintersect(from.x, from.y, target.bb, getOffset(side, line)))
      }

      if (start) {
        const p = onEdge(start, startAim, 'start')
        x1 = p.x; y1 = p.y
        if (!real) {
          line.setAttribute('x1', String(x1))
          line.setAttribute('y1', String(y1))
        }
      }
      if (end) {
        const p = onEdge(end, endAim, 'end')
        x2 = p.x; y2 = p.y
        if (!real) {
          line.setAttribute('x2', String(x2))
          line.setAttribute('y2', String(y2))
        }
      }
      if (width) svgCanvas.redrawWidthStroke(line, { 'se:taper-d': `M${x1},${y1} L${x2},${y2}` })
      else if (real) svgCanvas.setArrowSourcePoints(line, [{ x: x1, y: y1 }, { x: x2, y: y2 }])
    }

    /** Re-routes any connector (new line or legacy polyline) to its shapes as they are now. */
    const routeAny = (line: Element) => {
      if (line.tagName !== 'polyline') {
        routeLineBinding(line)
        return
      }
      const { start: sId, end: eId } = getBindIds(line)
      const start = readTarget(sId, line)
      const end = readTarget(eId, line)
      if (start && end) routeConnector(line, boxIn(start), boxIn(end))
    }

    /** updateConnectors — re-route every connector bound to one of `elems`, to a child of one or to a parent of one. */
    const updateConnectors = (elems: (Element | null)[] = []): void => {
      for (const line of getBoundConnectors()) {
        const { start, end } = getBindIds(line)
        const touched = [targetOf(start), targetOf(end)].some((target) =>
          target !== null && elems.some((el) => el !== null && (el.contains(target) || target.contains(el))))
        if (touched) routeAny(line)
      }
    }

    const handleOneChangedElement = (elem: Element) => {
      // If the changed element is itself a connector, re-route it (e.g. a new
      // marker changed its endpoint offset). Otherwise re-route lines bound to it.
      const ids = getBindIds(elem)
      if (ids.start || ids.end) routeAny(elem)
      else updateConnectors([elem])
    }

    svgCanvas.bind('selectedChanged', (_win: Window, opts: { elems: (Element | null)[] }) => {
      hideHoverHighlight()
      if (!getBoundConnectors().length) return

      const { elems: selElems } = opts

      // Legacy polyline connectors keep their endpoint grips hidden (their
      // shape is driven by binding). New <line>s behave like normal lines.
      for (const elem of selElems) {
        if (elem?.id?.startsWith('conn_') && getBindIds(elem).start) {
          selectorManager.requestSelector(elem).showGrips(false)
        }
      }

      updateConnectors((selElems.filter(Boolean) as Element[]))
    })

    // Every element that differs is re-checked (a step can change several: a multi-element drag, a multi-delete), whatever
    // path the change took, including an edit whose code never called 'changed'.
    svgCanvas.bind('documentChanged', (_win: Window, opts: DocumentChangedDetail) => {
      // the connectors are routed one by one; the shapes they may be bound to together, so the drawing is searched for
      // connectors once, not once per changed shape
      const shapes: Element[] = []
      for (const elem of opts.elems) {
        const { start, end } = getBindIds(elem)
        if (start || end) handleOneChangedElement(elem)
        else shapes.push(elem)
      }
      if (shapes.length) updateConnectors(shapes)
    })

    // Fires on every mousemove while elements are being dragged/resized, so bound lines follow during the drag. A bound
    // line dragged along with its shape needs no special case: it is routed in its own space, its drag transform included.
    svgCanvas.bind('elementTransition', (_win: Window, opts: ElementsPayload) => {
      if (started) return // don't interfere during line drawing
      const elems = opts.elems?.filter(Boolean) || []
      if (elems.length) updateConnectors(elems)
    })

    svgCanvas.bind('gestureStarted', (_win: Window, opts: GestureStartedPayload) => {
      if (svgCanvas.getMode() !== 'line') return
      // Core creates the <line>; we only record which shape (if any) the
      // start point landed on, for binding when the line is released.
      started = true
      startElem = findConnectableAt(opts.event.clientX, opts.event.clientY)
      hideHoverHighlight()
    })

    // A cancelled draw (Escape, a mode switch) is never "released": every pointer release ends it here.
    svgCanvas.bind('gestureEnded', () => {
      started = false
      startElem = null
      hideHoverHighlight()
    })

    svgCanvas.bind('gestureMoved', (_win: Window, opts: GestureMovedPayload) => {
      if (svgCanvas.getMode() !== 'line' || !started) return
      const zoom = svgCanvas.getZoom()
      // Highlight the shape the end point would bind to.
      const screenPt = svgContentToScreen(opts.mouse_x / zoom, opts.mouse_y / zoom)
      const candidate = findConnectableAt(screenPt.x, screenPt.y)
      const hovered = (candidate && candidate !== startElem) ? candidate : null
      if (hovered !== currentHoverElem) {
        currentHoverElem = hovered
        if (hovered) showHoverHighlight(hovered, screenPt.x, screenPt.y)
        else hideHoverHighlight()
      } else if (hovered) {
        updateSnapHighlight(screenPt.x, screenPt.y, hovered)
      }
    })

    svgCanvas.bind('gestureReleased', (_win: Window, opts: GestureReleasedPayload) => {
      const { event: e, element: line } = opts
      if (svgCanvas.getMode() !== 'line') return

      started = false
      hideHoverHighlight()

      if (!line || line.tagName !== 'line') { startElem = null; return }

      // Alt held → keep both endpoints free regardless of nearby shapes.
      if (e.altKey) { startElem = null; return }

      const endElem = findConnectableAt(e.clientX, e.clientY)
      const startBind = (startElem && startElem.parentNode) ? startElem : null
      const endBind = (endElem && endElem.parentNode && endElem !== startBind) ? endElem : null
      startElem = null

      if (startBind) line.setAttributeNS(seNs, 'se:bind-start', startBind.id)
      if (endBind) line.setAttributeNS(seNs, 'se:bind-end', endBind.id)
      if (startBind || endBind) routeLineBinding(line)

      // Leave keep/element to core (a non-zero line is already kept).
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        // Create the SVG hover-highlight overlay (outline + snap dots).
        createHighlightLayer()

        // Pre-draw hover highlight: `gestureMoved` only fires while the mouse
        // button is held, so we attach a direct DOM listener
        // on the workarea for idle hover detection in line mode. $id is scoped
        // to this editor's own container (see EditorStartup) and already falls
        // back to a plain document lookup when unscoped (standalone use), so
        // no separate document.querySelector fallback is needed here — one
        // used to precede this call and resolve to the wrong instance's
        // workarea whenever 2+ editors were mounted.
        const workarea = $id('workarea')
        workarea?.addEventListener('mousemove', (e) => {
          if (svgCanvas.getMode() !== 'line' || started) return
          const hovered = findConnectableAt(e.clientX, e.clientY)
          if (hovered === currentHoverElem) {
            if (hovered) updateSnapHighlight(e.clientX, e.clientY, hovered)
            return
          }
          currentHoverElem = hovered
          if (hovered) showHoverHighlight(hovered, e.clientX, e.clientY)
          else hideHoverHighlight()
        })
      }
    }
  }
})
