// ext-polystar.ts — Star and polygon tools
/**
 * @file ext-polystar.ts
 *
 *
 * @copyright 2010 CloudCanvas, Inc. All rights reserved
 * @copyright 2021 Optimistik SAS, Inc. All rights reserved
 * @license MIT
 *
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import type { ToolContext } from '@svgedit/svgcanvas'
import { getRotationAngle, normalTransform } from '@svgedit/svgcanvas/core/dom-utils.ts'
import {
  frameOf, parsePoints, pointsValue, polygonSides, polygonVertices, radiusOfSide, starMultiplier, starPoints, starVertices
} from './polystar-shape.ts'
import type { StarParams } from './polystar-shape.ts'

const name = 'polystar'

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    let selElems: Element[] = []
    let newFO: Element | null
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    /**
 * @param on true=display
 * @param tool "star" or "polygone"
     */
    const showPanel = (on: boolean, tool: string): void => {
      // A torn-down editor's leaked modeChange listener (see below) could reach
      // here after its panel is gone; bail rather than throw on null.style.
      const panel = $id(`${tool}_panel`)
      if (!panel) return
      if (on) {
        panel.style.removeProperty('display')
      } else {
        panel.style.display = 'none'
      }
    }

    const starParams = (elem: Element): StarParams => ({
      points: starPoints(elem.getAttribute('point')),
      multiplier: starMultiplier(elem.getAttribute('starRadiusMultiplier')),
      shift: Number(elem.getAttribute('radialshift')) || 0,
      orient: elem.getAttribute('orient')
    })

    /**
     * The `points` of `elem` once `attr` is `value`: the same placement (moved, stretched, flipped), with the new corners.
     * A star keeps its radius, a polygon the length of its sides.
     * @returns null when the element has no points to place
     */
    const rebuiltPoints = (elem: Element, attr: string, value: number): string | null => {
      const actual = parsePoints(elem.getAttribute('points') ?? '')
      if (elem.getAttribute('shape') === 'star') {
        const old = starParams(elem)
        const next = { ...old, [{ point: 'points', starRadiusMultiplier: 'multiplier', radialshift: 'shift' }[attr] as string]: value }
        const placed = frameOf(actual, starVertices(old), 2)
        return placed && pointsValue(starVertices(next), placed.frame, 2)
      }
      const old = polygonSides(elem.getAttribute('sides'))
      const placed = frameOf(actual, polygonVertices(old), 1)
      if (!placed) return null
      const radius = placed.fitted ? radiusOfSide(value) / radiusOfSide(old) : 1
      return pointsValue(polygonVertices(value, radius), placed.frame, 1)
    }

    /**
     * A field of the selected star or polygon changed: the attribute and the geometry it changes, as one step.
     * @param shape the `shape` the field belongs to
     * @param attr attribute to change
     * @param value new value
     */
    const applyShapeAttr = (shape: string, attr: string, value: number): void => {
      const step = shape === 'star' ? 'Star' : 'Polygon'
      svgCanvas.transact(step, () => {
        for (const elem of selElems) {
          if (elem?.tagName !== 'polygon' || elem.getAttribute('shape') !== shape) continue
          // the value it has: recomputed corners would differ in their last digits and make an empty step
          if (elem.getAttribute(attr) === String(value)) continue
          const points = rebuiltPoints(elem, attr, value)
          if (points === null) continue
          svgCanvas.changeSelectedAttribute(attr, value, [elem])
          write(step, elem, 'points', points)
          // the new corners have another box: a turned shape's rotate() goes to its centre, looking the same
          const turned = getRotationAngle(elem) ? normalTransform(elem) : null
          if (turned !== null) write(step, elem, 'transform', turned)
        }
      })
    }

    const write = (step: 'Star' | 'Polygon', elem: Element, attr: string, value: string): void => {
      if (!svgCanvas.setElementAttributes(step, elem, { [attr]: value })) {
        elem.setAttribute(attr, value)
        svgCanvas.undoMgr.record(step)
      }
    }

    // Both shapes are drawn by dragging from the centre; the pointer is in document units. The loose element shown in the
    // tool overlay is half as opaque as the shape will be; the registry makes it through the model when the gesture ends.
    const start = (ctx: ToolContext, ev: { x: number, y: number }, attr: Record<string, string | number>) => {
      newFO = svgCanvas.buildElementFromJson({
        element: 'polygon',
        curStyles: true,
        attr: { cx: ev.x, cy: ev.y, id: svgCanvas.getNextId(), ...attr }
      })
      if (newFO) ctx.addOverlay(newFO, 'drawing')
    }
    const startStar = (ctx: ToolContext, ev: { x: number, y: number }) => start(ctx, ev, {
      shape: 'star',
      point: starPoints($req('starNumPoints').value),
      r: 0,
      radialshift: $req('radialShift').value,
      r2: 0,
      orient: 'point'
    })
    const startPolygon = (ctx: ToolContext, ev: { x: number, y: number }) => start(ctx, ev, {
      shape: 'regularPoly',
      sides: polygonSides($req('polySides').value),
      orient: 'x',
      edge: 0
    })

    /** The pointer's distance from the centre the shape was started at, scaled to the shape's size. */
    const reach = (fo: Element, px: number, py: number): { cx: number, cy: number, size: number } => {
      const cx = Number(fo.getAttribute('cx'))
      const cy = Number(fo.getAttribute('cy'))
      return { cx, cy, size: Math.hypot(px - cx, py - cy) / 1.5 }
    }
    const updateStar = (px: number, py: number) => {
      const fo = newFO as Element
      const { cx, cy, size } = reach(fo, px, py)
      const multiplier = starMultiplier($req('RadiusMultiplier').value)
      fo.setAttribute('r', String(size))
      fo.setAttribute('r2', String(size / multiplier))
      fo.setAttribute('starRadiusMultiplier', String(multiplier))
      fo.setAttribute('points', pointsValue(starVertices({ ...starParams(fo), multiplier }), { a: size, b: 0, c: 0, d: size, e: cx, f: cy }, 2))
    }
    const updatePolygon = (px: number, py: number) => {
      const fo = newFO as Element
      const { cx, cy, size } = reach(fo, px, py)
      const sides = polygonSides(fo.getAttribute('sides'))
      const radius = size * radiusOfSide(sides)
      fo.setAttribute('edge', String(size))
      fo.setAttribute('points', pointsValue(polygonVertices(sides), { a: radius, b: 0, c: 0, d: radius, e: cx, f: cy }, 1))
    }

    for (const [mode, start, update, emptyAttr, emptyValue] of ([
      ['star', startStar, updateStar, 'r', '0'],
      ['polygon', startPolygon, updatePolygon, 'edge', '0']
    ] as Array<[string, (ctx: ToolContext, ev: { x: number, y: number }) => void, (px: number, py: number) => void, string, string]>)) {
      svgCanvas.registerTool({
        id: mode,
        undoLabel: `Draw ${mode}`,
        snap: true, // the centre and the dragged point snap to other objects
        planeShape: () => newFO,
        pointerDown (ctx, ev) { start(ctx, ev) },
        pointerMove (ctx, ev) { if (newFO) update(ev.x, ev.y) },
        pointerUp () {
          const el = newFO
          newFO = null
          // a click without a drag leaves a zero-size shape: drop it
          if (!el || el.getAttribute(emptyAttr) === emptyValue) return 'cancel'
          el.setAttribute('opacity', String(svgCanvas.getStyle().opacity))
          return { create: svgCanvas.getJsonFromSvgElements(el) }
        },
        cancel () { newFO = null }
      })
    }

    svgCanvas.bind('selectedChanged', (_win: Window, opts: { elems: Element[], selectedElement: Element | null, multiselected: boolean }) => {
      // Use this to update the current selected elements
      selElems = opts.elems
      let i = selElems.length
      // Hide panels if nothing is selected
      if (!i) {
        showPanel(false, 'star')
        showPanel(false, 'polygon')
        return
      }
      while (i--) {
        const elem = selElems[i]
        // only a polygon is rebuilt: corners or node editing make a path of it, which these fields cannot change
        const shape = elem?.tagName === 'polygon' ? elem.getAttribute('shape') : null
        if (shape === 'star') {
          if (opts.selectedElement && !opts.multiselected) {
            $req('starNumPoints').value = elem!.getAttribute('point') as string
            $req('RadiusMultiplier').value = elem!.getAttribute('starRadiusMultiplier') as string
            $req('radialShift').value = elem!.getAttribute('radialshift') as string
            showPanel(true, 'star')
          } else {
            showPanel(false, 'star')
          }
        } else if (shape === 'regularPoly') {
          if (opts.selectedElement && !opts.multiselected) {
            $req('polySides').value = elem!.getAttribute('sides') as string
            showPanel(true, 'polygon')
          } else {
            showPanel(false, 'polygon')
          }
        } else {
          showPanel(false, 'star')
          showPanel(false, 'polygon')
        }
      }
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      // The callback should be used to load the DOM with the appropriate UI items
      callback () {
        // Add the button and its handler(s)
        // Note: the star extension needs to be loaded before the polygon extension
        // Star and polygon join the Shapes flyout (toolCatalog.ts `SHAPE_TOOLS`).
        const titleStar = `${name}:buttons.0.title`
        const titlePolygon = `${name}:buttons.1.title`
        svgEditor.leftPanel.addTool('tool_star', {
          title: titleStar,
          onEnter: () => { showPanel(true, 'star'); showPanel(false, 'polygon') }
        })
        svgEditor.leftPanel.addTool('tool_polygon', {
          title: titlePolygon,
          onEnter: () => { showPanel(true, 'polygon'); showPanel(false, 'star') }
        })
        // Hide each context panel when the canvas leaves its drawing mode.
        // setMode dispatches 'modeChange' for every tool switch (button, flyout
        // sub-tool, keyboard), covering switches that don't bubble a click here.
        // These panels double as the editor for an already-selected star/polygon,
        // so keep a panel visible while its shape is selected — setMode('select')
        // also fires on canvas clicks / attribute edits with the shape still
        // selected, and selectedChanged owns the selection-driven display.
        document.addEventListener('modeChange', (evt) => {
          const mode = (evt as CustomEvent).detail.getMode()
          const shapes = (selElems || []).filter(Boolean).map((el) => el.getAttribute?.('shape'))
          if (mode !== 'star' && !shapes.includes('star')) showPanel(false, 'star')
          if (mode !== 'polygon' && !shapes.includes('regularPoly')) showPanel(false, 'polygon')
        }, { signal: svgEditor.listenerAbort.signal })
        const label0 = `${name}:contextTools.0.label`
        const title0 = `${name}:contextTools.0.title`
        const label1 = `${name}:contextTools.1.label`
        const title1 = `${name}:contextTools.1.title`
        const label2 = `${name}:contextTools.2.label`
        const title2 = `${name}:contextTools.2.title`
        const label3 = `${name}:contextTools.3.label`
        const title3 = `${name}:contextTools.3.title`
        // Add the context panel and its handler(s)
        const panelTemplate = document.createElement('template')
        panelTemplate.innerHTML = `
          <div id="star_panel">
            <se-spin-input id="starNumPoints" label="${label0}" min=2 step=1 value=5 title="${title0}">
            </se-spin-input>
            <se-spin-input id="RadiusMultiplier" label="${label1}" min=1 step=2.5 value=3 title="${title1}">
            </se-spin-input>
            <se-spin-input id="radialShift" min=0 step=1 value=0 label="${label2}" title="${title2}">
            </se-spin-input>
          </div>
          <div id="polygon_panel">
            <se-spin-input size="3" id="polySides" min=3 step=1 value=5 label="${label3}" title="${title3}">
            </se-spin-input>
          </div>
        `
        // add handlers for the panel
        $req('tools_top').appendChild(panelTemplate.content.cloneNode(true))
        // don't display the panels on start
        showPanel(false, 'star')
        showPanel(false, 'polygon')
        for (const [id, shape, attr, read] of [
          ['starNumPoints', 'star', 'point', starPoints],
          ['RadiusMultiplier', 'star', 'starRadiusMultiplier', starMultiplier],
          ['radialShift', 'star', 'radialshift', (v: string) => Number(v) || 0],
          ['polySides', 'regularPoly', 'sides', polygonSides]
        ] as const) {
          $req(id).addEventListener('change', (event) => {
            applyShapeAttr(shape, attr, read((event.target as HTMLInputElement).value))
          })
        }
      },
    }
  }
})
