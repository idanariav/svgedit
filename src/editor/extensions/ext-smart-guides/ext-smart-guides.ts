/**
 * @file ext-smart-guides.ts
 *
 * Draws the snap overlay: every snap of the canvas (a dragged selection lining up with other objects or sitting at an equal
 * gap, a scaled box meeting a line, a turn landing on an angle, a drawn point taking hold of an anchor or a construction
 * angle, a dragged path node, the distance guides) hands this extension a list of marks in content space
 * (`@svgedit/svgcanvas/core/snap-overlay.ts`), through `svgCanvas.showSnapOverlay(marks)`. A mark is a line, a ring, a gap
 * with end ticks, a label, a box or a right angle; the sizes of ticks and label offsets are screen pixels, so guides look the
 * same at every zoom.
 *
 * Also owns the `tool_smart_snap` toggle button (view tray) and the `smartSnapping` config flag, persisted as the
 * `smart_snapping` pref. The options of the snap engine (tolerance, what snaps, angles, pixels) live in the Grid & snapping
 * popover.
 *
 * The overlay `<svg>` is appended last into `#svgroot` so guides render above the drawing content; its position is synced
 * from `#svgcontent` on every draw, and its contents are transient (cleared on every mouse-up by core).
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import type { SnapMark } from '@svgedit/svgcanvas/core/snap-overlay.ts'

const name = 'smart-guides'

const GUIDE_COLOR = '#e11d48'
const TICK = 4 // gap end tick half-length, screen px
const RING_RADIUS = 7 // ring around the target a point took hold of, screen px
const RIGHT_ANGLE = 8 // legs of the right-angle marker, screen px
const GAP_DASH = '4 2'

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
    svgCanvas.showSnapOverlay = (marks: readonly SnapMark[] | null): void => {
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
