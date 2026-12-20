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
import { createGuideOverlay } from './guideOverlay.ts'

const name = 'smart-guides'

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas

    // Seed the config flag from the persisted pref (default: on).
    svgCanvas.getCurConfig().smartSnapping = svgEditor.configObj.pref('smart_snapping') !== 'off'

    svgCanvas.showSnapOverlay = createGuideOverlay(svgCanvas)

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
