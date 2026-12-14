/**
 * @file ext-scissors.ts
 *
 * Scissors tool: click a path to cut it open there, or (Remove segment) to take out the stretch between two nodes.
 * A closed outline becomes one open path whose ends meet at the cut, an open path becomes two, and a removed
 * segment leaves an opening. The Cutter slices filled shapes into pieces; this works on the path's own nodes. The
 * geometry and the undo step are `svgCanvas.cutPathAt` ({@link module:path-cut}); this file is the gesture.
 *
 * It acts on the selected paths, or, with none selected, on the path under the pointer. A dot on the path shows
 * where a click would cut. Alt+click does the other of the two things. Paths with live geometry (`se:taper-d`,
 * `se:orig-d`, `se:fx-d`) are skipped: rewriting `d` would orphan their source. Idea from VectorCraft's Scissors
 * tool (https://github.com/storytold/vectorcraft), `crates/tools/src/draw2/anchor.rs`, MIT OR Apache-2.0.
 *
 * @license MIT
 */

import { isCuttable } from '@svgedit/svgcanvas/core/path-cut.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { toolSpace, overlayElement } from '../../toolSpace.ts'

const name = 'scissors'

/** How near (screen px) a click has to be to the path to cut it. */
export const CUT_RADIUS_PX = 8
/** Preference key of the options bar's click choice. */
const MODE_PREF = 'scissors_mode'
/** The marker's ink; the overlay is never saved. */
const MARK_STROKE = '#2b7fff'

export type ScissorsMode = 'split' | 'remove'

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $req } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)
    const space = toolSpace(svgCanvas)

    const baseMode = (): ScissorsMode => (svgEditor.configObj.pref(MODE_PREF) === 'remove' ? 'remove' : 'split')
    /** Alt does the other of the two things. */
    const modeOf = (alt: boolean): ScissorsMode => (alt ? (baseMode() === 'split' ? 'remove' : 'split') : baseMode())

    /** The paths a click works on: the cuttable ones among the selection, else the one under the pointer. */
    const pickTargets = (ev: import('@svgedit/svgcanvas').ToolEvent): Element[] => {
      const selected = svgCanvas.getSelectedElements().filter(isCuttable)
      if (selected.length) return selected
      const under = svgCanvas.getMouseTarget(ev.event)
      return isCuttable(under) ? [under] : []
    }

    /** The element's screen → local mapping, and the click radius in its own units. */
    const frameOf = (el: Element) => {
      const ctm = (el as SVGGraphicsElement).getScreenCTM?.()
      const det = ctm ? ctm.a * ctm.d - ctm.b * ctm.c : 0
      if (!ctm || !Number.isFinite(det) || det === 0) return null
      return { inverse: ctm.inverse(), scale: Math.sqrt(Math.abs(det)) }
    }

    /** The nearest cut spot over the targets, as the element, the local point and the radius it was found with. */
    const aim = (ev: import('@svgedit/svgcanvas').ToolEvent) => {
      let best: { el: Element, point: { x: number, y: number }, tolerance: number, dist: number, spot: { x: number, y: number } } | null = null
      for (const el of pickTargets(ev)) {
        const f = frameOf(el)
        if (!f) continue
        const point = new DOMPoint(ev.screenX, ev.screenY).matrixTransform(f.inverse)
        const tolerance = CUT_RADIUS_PX / f.scale
        const spot = svgCanvas.findCutSpot(el, point, tolerance)
        if (spot && (!best || spot.dist * f.scale < best.dist)) best = { el, point, tolerance, dist: spot.dist * f.scale, spot: spot.point }
      }
      return best
    }

    /** The dot is rebuilt on every move: the overlay is emptied when a gesture ends, and it is never saved. */
    const showMark = (ctx: import('@svgedit/svgcanvas').ToolContext, el: Element, local: { x: number, y: number }) => {
      const m = space.localToDoc(el)
      ctx.clearOverlays()
      if (!m) return
      ctx.addOverlay(overlayElement('circle', {
        cx: m.a * local.x + m.c * local.y + m.e,
        cy: m.b * local.x + m.d * local.y + m.f,
        r: 4 / ctx.zoom,
        fill: '#ffffff',
        stroke: MARK_STROKE,
        'stroke-width': 1.5,
        'vector-effect': 'non-scaling-stroke'
      }))
    }

    svgCanvas.registerTool({
      id: 'scissors',
      undoLabel: 'Scissors',
      wantsHover: true,

      deactivate (ctx) { ctx.clearOverlays() },

      pointerDown (ctx, ev) {
        const hit = aim(ev)
        ctx.clearOverlays()
        if (!hit) return
        const remove = modeOf(ev.mods.alt) === 'remove'
        const result = svgCanvas.cutPathAt(hit.el, hit.point, { tolerance: hit.tolerance, remove })
        if (!result) return
        if (result.length) svgCanvas.selectOnly(result, true)
        else svgCanvas.clearSelection()
      },

      pointerMove (ctx, ev) {
        const hit = aim(ev)
        if (hit) showMark(ctx, hit.el, hit.spot)
        else ctx.clearOverlays()
      },

      options: () => [
        {
          id: 'mode',
          type: 'select',
          label: tr('mode'),
          title: tr('modeTitle'),
          value: baseMode(),
          choices: [
            { value: 'split', label: tr('modeSplit'), title: tr('modeSplitTitle') },
            { value: 'remove', label: tr('modeRemove'), title: tr('modeRemoveTitle') }
          ]
        }
      ],
      setOption: (id, value) => {
        if (id === 'mode') svgEditor.configObj.pref(MODE_PREF, value === 'remove' ? 'remove' : 'split', true)
      }
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        const title = `${name}:buttons.0.title`
        // In the Cutter's flyout: both take a path or a shape apart.
        svgCanvas.insertChildAtIndex(
          $req('tools_left'),
          `<se-button id="tool_scissors" command="tool_scissors" title="${title}" src="scissors.svg"></se-button>`,
          12
        )
        svgEditor.leftPanel.addModeCommand('tool_scissors', 'scissors', { label: title, hint: 'hints.scissors' })
      }
    }
  }
})
