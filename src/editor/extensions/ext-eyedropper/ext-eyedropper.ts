/**
 * @file ext-eyedropper.ts
 *
 * Toolbar eyedropper tool: click an element on canvas to sample the colour it
 * shows there (its fill, else its stroke; a gradient gives the colour under the
 * pointer), then choose what to do with it from a small action menu (set as
 * fill/outline/background, generate a matching OKLCH palette, or copy the
 * whole style to / from the selection, see styleCopy.js). This is a
 * single-shot pick-then-act flow: a click never stamps a style by itself the
 * way the tool historically did.
 *
 * @license MIT
 *
 * @copyright 2010 Jeff Schiller
 * @copyright 2021 OptimistikSAS
 *
 */

import { screenMatrix } from '@svgedit/svgcanvas/core/frames.ts'
import '../../components/eyedropper/EyedropperActionMenu.ts'
import '../../components/palette/PaletteDialog.ts'
import { closestRoot, ownsInput } from '../../domScope.ts'
import { sampleColor } from '@svgedit/svgcanvas/core/paint-sample.ts'
import { parseCss, toHex } from '@svgedit/svgcanvas/core/color.ts'
import { copyStyle, styleObjectOf } from '../../styleCopy.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'eyedropper'

/** `hex` at `opacity` over the page colour (white when the page has no plain colour), mixed per channel as a browser does. */
const mixOver = (hex: string, opacity: number, page: string | null | undefined): string => {
  if (opacity >= 1) return hex
  const back = parseCss(page ?? '') ?? { r: 255, g: 255, b: 255 }
  const front = parseCss(hex)
  if (!front) return hex
  return toHex([front.r, front.g, front.b].map((v, i) => Math.round(v * opacity + [back.r, back.g, back.b][i] * (1 - opacity))) as [number, number, number])
}

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    /** The click in the target's own coordinates, and its geometry box (what a gradient is laid out against). */
    const sampleAt = (e: MouseEvent, target: Element) => {
      const g = target as SVGGraphicsElement
      const ctm = screenMatrix(g)
      const p = ctm ? new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()) : null
      let box = null
      try { box = g.getBBox?.() ?? null } catch { /* not rendered */ }
      return sampleColor((g.ownerSVGElement ?? target.getRootNode()) as ParentNode, target, { point: p ? { x: p.x, y: p.y } : null, box })
    }

    /** Open the action menu at the click point, sampling the colour the target shows there. */
    const openActionMenu = (e: MouseEvent, target: Element): void => {
      const sampled = sampleAt(e, target)
      const hex = sampled?.hex ?? '#000000'
      const root = closestRoot(svgEditor.workarea ?? null)
      const host = (root as Document).body ?? root

      host.querySelector('se-eyedropper-menu')?.remove()
      const menu = document.createElement('se-eyedropper-menu')
      menu.i18next = svgEditor.i18next
      host.appendChild(menu)

      const backToSelect = () => svgEditor.leftPanel.clickSelect()
      const selection = svgCanvas.getSelectedElements().filter(Boolean)
      // (the hit may be a run of a text or a layer of an object: that object is not "something else")
      const object = styleObjectOf(target)
      const others = selection.filter((el) => el !== object)

      menu.open(e.clientX, e.clientY, {
        onFill: () => {
          backToSelect()
          svgCanvas.setColor('fill', hex)
        },
        onStroke: () => {
          backToSelect()
          svgCanvas.setColor('stroke', hex)
        },
        onBackground: () => {
          backToSelect()
          svgEditor.setBackground(hex, '', undefined, true)
        },
        onPalette: () => {
          backToSelect()
          host.querySelector('se-palette-dialog')?.remove()
          const dialog = document.createElement('se-palette-dialog')
          dialog.i18next = svgEditor.i18next
          // the palette is made against what is seen: a see-through paint is mixed with the page colour first (VectorCraft's
          // `over`, crates/color/src/wcag.rs). Art between the two is not read.
          const page = svgCanvas.getSvgRoot().querySelector('#canvasBackground rect')?.getAttribute('fill')
          dialog.backgroundHex = mixOver(hex, sampled?.opacity ?? 1, page)
          host.appendChild(dialog)
        },
        // The clicked shape's whole look onto the selection, or the selection's onto the clicked shape.
        onStyleToSelection: () => {
          backToSelect()
          copyStyle(svgEditor, target, others)
        },
        onStyleFromSelection: () => {
          backToSelect()
          copyStyle(svgEditor, others[0], [target])
        }
      }, {
        // nothing to sample (no fill or stroke colour, or a pattern): the colour actions are greyed out, never applied as black
        disabled: [...(sampled ? [] : ['fill', 'stroke', 'background', 'palette']), ...(others.length ? [] : ['styleToSelection', 'styleFromSelection'])]
      })
    }

    // Clicking a shape opens the sampling menu at the pointer; nothing is drawn.
    svgCanvas.registerTool({
      id: name,
      pointerDown (ctx, ev) {
        const target = ev.event.target as Element
        if (['svg', 'g', 'use'].includes(target.nodeName)) return false
        openActionMenu(ev.event, target)
      }
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),
      callback () {
        // Add the button and its handler(s)
        const title = `${name}:buttons.0.title`
        svgEditor.leftPanel.addTool('tool_eyedropper', { title })

        // Escape while the tool is active (and no menu is capturing it)
        // returns to the Select tool.
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && svgCanvas.getMode() === name && ownsInput(svgEditor, e)) {
            svgEditor.leftPanel.clickSelect()
          }
        }, { signal: svgEditor.listenerAbort.signal })
      }
    }
  }
})
