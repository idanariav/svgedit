/**
 * @file ext-outline.ts
 *
 * @license Apache-2.0
 *
 * Adds a second outline (halo / casing) color around a line's own stroke — e.g.
 * a white line with a thin black outline so it stays readable on any background,
 * analogous to a text outline. Implemented as an SVG filter that dilates the
 * source alpha and floods the grown ring with the chosen color, then draws the
 * original stroke back on top.
 *
 * Controls: width (halo thickness, 0 = no outline), opacity, color.
 *
 * The outline shares one per-element filter with the drop shadow through the
 * {@link module:fx-filter} composer, so a line can carry both at once (an
 * element's `filter` attribute references only one filter). This extension only
 * owns the outline slice of the combined spec.
 *
 * Shown for line-family elements only (line, polyline, path, polygon) — the same
 * set the markers/arrowheads control targets.
 */

import { createFxComposer } from '../fx-filter.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { isTypingIn } from '../fxDisclosure.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'
import { placeSection } from '../../panels/panelSections.ts'

const name = 'outline'

// Elements that may carry an outline (mirrors ext-markers' marker scope).
const outlineElems = ['line', 'polyline', 'path', 'polygon']

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)

    // Shared filter composer (one instance for all effect extensions).
    const fx = svgEditor.fxFilter || (svgEditor.fxFilter = createFxComposer(svgCanvas))

    /**
     * Read outline params from an element's shared effect filter.
     * Returns null if no outline is set.
     */
    const getOutlineFromElement = (elem: Element) => {
      if (!elem) return null
      return fx.readEffects(elem).outline
    }

    /** Read current panel values. */
    const getOutlinePanelValues = () => ({
      width: Number($req('outline_width').value),
      opacity: Number($req('outline_opacity').value),
      color: $req('outline_color').value
    })

    /**
     * Apply, update, or remove the outline on a specific element, recording every
     * change into the supplied batch command. Reads the current combined spec,
     * mutates only the outline slice, and writes it back via the shared composer
     * — so any existing drop shadow on the element is preserved. Shared by the
     * panel's setOutline and the class library's apply path.
 * @param params - { width, opacity, color } or { remove: true }
     */
    const applyOutlineToElement = (elem: Element, params: { width?: number, opacity?: number, color?: string, remove?: boolean }) => {
      if (!elem) return
      const spec = fx.readEffects(elem)

      // Width is the on/off control: 0 means "no outline".
      if (params.remove || Number(params.width) === 0) {
        spec.outline = null
      } else {
        const { width, opacity, color } = params
        spec.outline = { width: (width as number), color: (color as string), opacity: (opacity as number) }
      }
      fx.writeEffects(elem, spec)
    }

    /**
     * Apply/update/remove the outline on the current selection, committing the
     * change as one undo step. Thin wrapper over {@link applyOutlineToElement}.
     */
    const setOutline = (params: { width?: number, opacity?: number, color?: string, remove?: boolean }) => {
      const elem = svgCanvas.getSelectedElements()[0]
      if (!elem) return
      applyOutlineToElement(elem, params)
      svgEditor.commands.refreshEnablement() // Remove follows whether an outline is left
    }

    // Expose a minimal outline API so other subsystems (e.g. the class library)
    // can read an element's outline params and stamp them onto other elements
    // without duplicating the filter-construction logic.
    svgEditor.outlineApi = {
      read: getOutlineFromElement,
      apply: applyOutlineToElement
    }

    /** Show/hide the outline panel and populate controls from the element. */
    const showPanel = (on: boolean, elem: Element | null = null) => {
      const panel = $id('outline_panel')
      if (!panel) return
      panel.style.display = on ? '' : 'none'
      if (on && elem) {
        const p = getOutlineFromElement(elem)
        // Default width 0 when the element has no outline, so the panel clearly
        // reflects "no outline" rather than showing phantom active values.
        $req('outline_width').value = p?.width ?? 0
        $req('outline_opacity').value = p?.opacity ?? 1
        $req('outline_color').value = p?.color ?? '#000000'
      }
    }

    /** Whether the panel is for `elem`: a shape that takes an outline, or anything that has one (a class or Copy style). */
    const takesPanel = (elem: Element) => outlineElems.includes(elem.tagName) || !!getOutlineFromElement(elem)

    /** the element the panel shows, or null while it is hidden */
    let shown: Element | null = null
    svgCanvas.bind('selectedChanged', (_win: Window, opts: { selectedElement: Element | null, multiselected: boolean }) => {
      if (opts.selectedElement) fx.refreshRegion(opts.selectedElement)
      shown = !opts.multiselected && opts.selectedElement && takesPanel(opts.selectedElement) ? opts.selectedElement : null
      showPanel(!!shown, shown)
    })

    // The effect filter region is an absolute box (see fx-filter setRegion), re-derived from the shape whenever the drawing
    // changes: an attribute edit, or a move that baked the drag into the geometry.
    svgCanvas.bind('documentChanged', (_win: Window, opts: DocumentChangedDetail) => {
      opts.elems.forEach(el => fx.refreshRegion(el))
      // The panel follows the drawing whatever changed it (Remove, a class, "apply style"): a field left showing a removed
      // outline would write it back on the next edit. With no outline only the width reads 0; the picked colour stays.
      const panel = $id('outline_panel')
      if (!shown?.isConnected || !panel || isTypingIn(panel)) return
      const p = getOutlineFromElement(shown)
      $req('outline_width').value = p?.width ?? 0
      if (!p) return
      $req('outline_opacity').value = p.opacity
      $req('outline_color').value = p.color
    })

    return {
      name: svgEditor.i18next.t(`${name}:name`),

      callback () {
        // The outline panel: Properties › Effects, after the shadow panel.
        const panelTemplate = document.createElement('template')
        panelTemplate.innerHTML = `
          <div id="outline_panel" class="sidepanel_section" style="display:none">
            <div class="sidepanel_section_label">${svgEditor.i18next.t(`${name}:name`)}</div>
            <div class="sidepanel_section_grid">
              <se-spin-input id="outline_width" label="Width" min="0" max="50" step="1" value="0"
                title="${svgEditor.i18next.t(`${name}:contextTools.width.title`)}"></se-spin-input>
              <se-spin-input id="outline_opacity" label="Opacity" min="0" max="1" step="0.05" value="1"
                title="${svgEditor.i18next.t(`${name}:contextTools.opacity.title`)}"></se-spin-input>
            </div>
            <div class="shadow_panel_footer">
              <input type="color" id="outline_color" value="#000000"
                title="${svgEditor.i18next.t(`${name}:contextTools.color.title`)}">
              <span class="shadow_panel_footer_label">${svgEditor.i18next.t(`${name}:contextTools.color.title`)}</span>
              <se-button id="outline_remove" command="outline_remove" src="delete.svg"
                title="${svgEditor.i18next.t(`${name}:contextTools.remove.title`)}"></se-button>
            </div>
          </div>
        `
        const node = panelTemplate.content.cloneNode(true)
        if (!placeSection($id('tab_properties'), node, 'effects', 40)) $req('tools_top').appendChild(node)

        // Wire event listeners
        ;['outline_width', 'outline_opacity'].forEach((id) => {
          $req(id).addEventListener('change', () => setOutline(getOutlinePanelValues()))
        })
        $req('outline_color').addEventListener('change', () => setOutline(getOutlinePanelValues()))
        svgEditor.commands.register({
          id: 'outline_remove',
          label: `${name}:contextTools.remove.title`,
          group: 'Tools',
          pd: true,
          enabled: () => getOutlineFromElement(svgCanvas.getSelectedElements()[0]) ? true : 'The selection has no outline',
          run: () => setOutline({ remove: true })
        })
      },
    }
  }
})
