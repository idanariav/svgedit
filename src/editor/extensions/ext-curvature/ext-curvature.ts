/**
 * @file ext-curvature.ts
 *
 * Curvature tool: the toolbar button, its strings and the "show the curve to the pointer" preference. The tool itself is
 * `registerCurvatureTool` in `packages/svgcanvas/core/curvature-tool.ts` (a draft of points drawn as overlays, each stretch of
 * three points following the circle through them; it also edits the selected path), over the geometry in
 * `core/curvature-spline.ts`.
 *
 * @license MIT
 */

import { registerCurvatureTool } from '@svgedit/svgcanvas/core/curvature-tool.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'

const name = 'curvature'
/** Preference key of the options bar's "Rubber band" checkbox. */
const RUBBER_BAND_PREF = 'curvature_rubber_band'

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    // svgedit's native double-click handler switches the canvas mode to 'select' (and may enter path-edit). While the curvature
    // tool is active that desyncs the canvas mode from the still-pressed toolbar button, leaving the tool visually selected
    // but inert. The tool finishes a path on a double-click of its own (detail >= 2), so swallow the native one over the canvas.
    const suppressNativeDblClick = (evt: MouseEvent) => {
      if (svgCanvas.getMode() !== 'curvature') return
      const root = $id('svgcanvas')
      if (!root || root.contains((evt.target as Node | null))) {
        evt.stopPropagation()
      }
    }
    window.addEventListener('dblclick', suppressNativeDblClick, { capture: true, signal: svgEditor.listenerAbort.signal })

    registerCurvatureTool(svgCanvas, {
      rubberBand: () => String(svgEditor.configObj.pref(RUBBER_BAND_PREF)) !== 'false',
      setRubberBand: (on) => { svgEditor.configObj.pref(RUBBER_BAND_PREF, on ? 'true' : 'false', true) },
      rubberBandLabel: () => ({ label: tr('rubberBand'), title: tr('rubberBandTitle') })
    })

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
