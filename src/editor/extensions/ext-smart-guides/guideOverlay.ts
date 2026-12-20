/**
 * The smart-guides overlay: the `<svg>` the snap marks are drawn into, beside the drawing in `#svgroot` (never part of the
 * drawing), and the painter that turns a list of marks into its contents. It writes only its own overlay, which is why the
 * `check-dom-writes` ratchet exempts it.
 * @license Apache-2.0
 */
import type SvgCanvas from '@svgedit/svgcanvas'
import type { SnapMark } from '@svgedit/svgcanvas/core/snap-overlay.ts'

const GUIDE_COLOR = '#e11d48'
const TICK = 4 // gap end tick half-length, screen px
const RING_RADIUS = 7 // ring around the target a point took hold of, screen px
const RIGHT_ANGLE = 8 // legs of the right-angle marker, screen px
const GAP_DASH = '4 2'

/** Make the overlay (last child of svgroot, so it renders above the content) and return the function that draws marks into it. */
export const createGuideOverlay = (svgCanvas: SvgCanvas): ((marks: readonly SnapMark[] | null) => void) => {
  const { $req, NS, assignAttributes } = svgCanvas
  const svgdoc = $req('svgcanvas').ownerDocument
  const svgroot = svgCanvas.getSvgRoot()
  const overlay = svgdoc.createElementNS(NS.SVG, 'svg')
  assignAttributes(overlay, {
    id: 'smartGuides',
    overflow: 'visible',
    style: 'pointer-events: none;'
  })
  svgroot.append(overlay)

  const make = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
    const el = svgdoc.createElementNS(NS.SVG, tag)
    assignAttributes(el, attrs)
    return el
  }
  const line = (x1: number, y1: number, x2: number, y2: number, dash?: string): SVGLineElement =>
    make('line', { x1, y1, x2, y2, stroke: GUIDE_COLOR, 'stroke-width': 1, ...(dash ? { 'stroke-dasharray': dash } : {}) })

  /**
   * Draw the snap overlay. `null` (or no marks) clears it. Marks are in content units; the overlay scales them by the zoom.
   */
  return (marks: readonly SnapMark[] | null): void => {
    if (!marks || !marks.length) {
      overlay.replaceChildren()
      return
    }
    // Align the overlay with the drawing content (same placement contract as #canvasBackground: x/y/width/height track #svgcontent).
    const content = svgCanvas.getSvgContent()
    for (const attr of ['x', 'y', 'width', 'height']) {
      overlay.setAttribute(attr, content.getAttribute(attr) ?? '')
    }
    const zoom = svgCanvas.getZoom()
    const frag = svgdoc.createDocumentFragment()
    for (const m of marks) {
      switch (m.t) {
        case 'line':
          frag.append(line(m.x1 * zoom, m.y1 * zoom, m.x2 * zoom, m.y2 * zoom, m.dashed ? GAP_DASH : undefined))
          break
        case 'ring':
          frag.append(make('circle', { cx: m.x * zoom, cy: m.y * zoom, r: RING_RADIUS, fill: 'none', stroke: GUIDE_COLOR, 'stroke-width': 1.5 }))
          break
        case 'gap': {
          const x1 = m.x1 * zoom; const y1 = m.y1 * zoom; const x2 = m.x2 * zoom; const y2 = m.y2 * zoom
          const vertical = Math.abs(x2 - x1) < Math.abs(y2 - y1)
          frag.append(line(x1, y1, x2, y2, GAP_DASH))
          if (vertical) frag.append(line(x1 - TICK, y1, x1 + TICK, y1), line(x2 - TICK, y2, x2 + TICK, y2))
          else frag.append(line(x1, y1 - TICK, x1, y1 + TICK), line(x2, y2 - TICK, x2, y2 + TICK))
          break
        }
        case 'box':
          frag.append(make('rect', { x: m.x * zoom, y: m.y * zoom, width: m.width * zoom, height: m.height * zoom, fill: 'none', stroke: GUIDE_COLOR, 'stroke-width': 1 }))
          break
        case 'right': {
          const x = m.x * zoom; const y = m.y * zoom
          const ax = x + m.ax * RIGHT_ANGLE; const ay = y + m.ay * RIGHT_ANGLE
          const bx = x + m.bx * RIGHT_ANGLE; const by = y + m.by * RIGHT_ANGLE
          frag.append(make('polyline', { points: `${ax},${ay} ${ax + m.bx * RIGHT_ANGLE},${ay + m.by * RIGHT_ANGLE} ${bx},${by}`, fill: 'none', stroke: GUIDE_COLOR, 'stroke-width': 1 }))
          break
        }
        case 'label': {
          const text = make('text', {
            x: m.x * zoom + (m.dx ?? 0),
            y: m.y * zoom + (m.dy ?? 0),
            'text-anchor': m.anchor ?? 'start',
            'font-size': 11,
            'font-family': 'system-ui, sans-serif',
            fill: GUIDE_COLOR,
            stroke: '#fff',
            'stroke-width': 3,
            'paint-order': 'stroke'
          })
          text.textContent = m.text
          frag.append(text)
          break
        }
      }
    }
    overlay.replaceChildren(frag)
  }
}
