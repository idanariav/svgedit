/**
 * @file ext-glow.ts
 *
 * @license Apache-2.0
 *
 * Outer and inner glow, and feather, for any selected element, text included,
 * in the Effects tab. An outer glow is a blurred, coloured copy of the silhouette painted
 * under the shape; an inner glow is colour painted inside the shape, from the
 * edge inward or from the centre outward. Controls per glow: blur (0 = no
 * glow), opacity, colour; the inner glow also has its source. Feather (radius,
 * 0 = off) fades the object's own edges inward; the glows, outline and shadow
 * then follow the soft edge. Grayscale (amount %, 0 = off) desaturates the
 * object with everything above (the focal-point technique: grey out what
 * supports the subject).
 *
 * Glow and feather share one per-element filter with the drop shadow and the
 * outline through the {@link module:fx-filter} composer (an element's `filter`
 * attribute references only one filter). This extension only owns the glow,
 * feather and grayscale slices of the combined spec. Ported from VectorCraft's SVG export
 * (`crates/svg/src/export.rs`); glows composite normally, not "screen".
 */

import { createFxComposer } from '../fx-filter.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { wireDisclosures, resetDisclosures, syncDisclosure } from '../fxDisclosure.ts'
import type { DocumentChangedDetail } from '@svgedit/svgcanvas/core/document-changes.ts'

const name = 'glow'

export type OuterGlow = import('../fx-filter.ts').OuterGlow

export type InnerGlow = import('../fx-filter.ts').InnerGlow

export type GlowParams = { outer?: OuterGlow | null, inner?: (OuterGlow & { source?: string }) | null, feather?: { radius: number } | null, grayscale?: { amount: number } | null, remove?: boolean }

export type GlowKind = 'outer' | 'inner'

const DEFAULT_BLUR = 5
const DEFAULTS = {
  outer: { color: '#ffff00', opacity: 0.75 },
  inner: { color: '#ffffff', opacity: 0.75, source: 'edge' }
}

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { BatchCommand } = svgCanvas.history
    const { $id, $req } = svgCanvas
    /** A panel field by id (the glow panel's ids are built per kind, so they are not in the typed id map). */
    const field = (id: string) => ($req(id) as HTMLInputElement)
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const t = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    // Shared filter composer (one instance for all effect extensions).
    const fx = svgEditor.fxFilter || (svgEditor.fxFilter = createFxComposer(svgCanvas))

    /**
     * An element's glow, feather and grayscale as `{ outer, inner, feather, grayscale }` (each may
     * be null), or null when it has none — the shape the class library stores.
     */
    const getGlowFromElement = (elem: Element): { outer: (OuterGlow | null), inner: (InnerGlow | null), feather: ({ radius: number } | null), grayscale: ({ amount: number } | null) } | null => {
      if (!elem) return null
      const { glow, feather, grayscale } = fx.readEffects(elem)
      return glow.outer || glow.inner || feather || grayscale ? { ...glow, feather, grayscale } : null
    }

    /** Current panel values for one glow; null when its blur is 0 (off). */
    const readPanel = (kind: GlowKind) => {
      const blur = Number(field(`glow_${kind}_blur`).value)
      if (!(blur > 0)) return null
      const glow: OuterGlow & { source?: string } = {
        blur,
        color: field(`glow_${kind}_color`).value,
        opacity: Math.min(1, Math.max(0, Number(field(`glow_${kind}_opacity`).value) / 100))
      }
      if (kind === 'outer') {
        const spread = Number(field('glow_outer_spread').value)
        if (spread > 0) glow.spread = spread
      }
      if (kind === 'inner') glow.source = field('glow_inner_source').value === 'centre' ? 'centre' : 'edge'
      return glow
    }

    /** Current panel value of the feather; null when its radius is 0 (off). */
    const readFeather = () => {
      const radius = Number(field('glow_feather_radius').value)
      return radius > 0 ? { radius } : null
    }

    /** Current panel value of the grayscale (shown 0–100 %, stored 0–1); null when 0 (off). */
    const readGrayscale = () => {
      const amount = Math.min(100, Number(field('glow_grayscale_amount').value)) / 100
      return amount > 0 ? { amount } : null
    }

    /**
     * Apply, update or remove the glow and feather on a specific element,
     * recording every change into the supplied batch. Reads the combined spec,
     * replaces only those slices and writes it back, so a shadow / outline on
     * the element is preserved. Shared by the panel and the class library's
     * apply path.
 * @param params - `{ outer, inner, feather }` (each a glow / feather or null) or `{ remove: true }`
     */
    const applyGlowToElement = (elem: Element, params: GlowParams, batchCmd: InstanceType<typeof BatchCommand>) => {
      if (!elem) return
      const spec = fx.readEffects(elem)
      const keep = <G extends { blur: unknown }>(g: G | null | undefined) => (g && Number(g.blur) > 0 ? g : null)
      spec.glow = params.remove
        ? { outer: null, inner: null }
        : { outer: keep(params.outer), inner: keep(params.inner) as InnerGlow | null }
      spec.feather = !params.remove && params.feather && params.feather.radius > 0 ? params.feather : null
      spec.grayscale = !params.remove && params.grayscale && params.grayscale.amount > 0 ? params.grayscale : null
      fx.writeEffects(elem, spec, batchCmd)
    }

    /** Apply the panel's values to the selection as one undo step. */
    const setGlow = (params: GlowParams) => {
      const elem = svgCanvas.getSelectedElements()[0]
      if (!elem) return
      const batchCmd = new BatchCommand('Set glow')
      applyGlowToElement(elem, params, batchCmd)
      if (!batchCmd.isEmpty()) svgCanvas.addCommandToHistory(batchCmd)
      showPanel(true, elem)
      svgEditor.commands.refreshEnablement() // Remove follows whether a glow is left
    }

    // Minimal API so other subsystems (the class library) can read an
    // element's glow and stamp it onto others without knowing the filter chain.
    svgEditor.glowApi = {
      read: getGlowFromElement,
      apply: applyGlowToElement
    }

    // Shows/hides the panel and fills the controls from the element.
    function showPanel (on: boolean, elem?: Element | undefined) {
      const panel = $id('glow_panel')
      if (!panel) return
      panel.style.display = on ? '' : 'none'
      if (!on || !elem) return
      const glow = getGlowFromElement(elem) || { outer: null, inner: null }
      for (const kind of (['outer', 'inner'] as GlowKind[])) {
        const g = glow[kind]
        // Blur 0 when off, so the panel reads "no glow" rather than showing
        // phantom active values.
        field(`glow_${kind}_blur`).value = String(g?.blur ?? 0)
        field(`glow_${kind}_opacity`).value = String(Math.round((g?.opacity ?? DEFAULTS[kind].opacity) * 100))
        field(`glow_${kind}_color`).value = g?.color ?? DEFAULTS[kind].color
        if (kind === 'outer') field('glow_outer_spread').value = String(g?.spread ?? 0)
        ;(panel.querySelector(`[data-glow="${kind}"]`) as Element).toggleAttribute('data-off', !g)
      }
      field('glow_inner_source').value = glow.inner?.source ?? DEFAULTS.inner.source
      const { feather, grayscale } = fx.readEffects(elem)
      field('glow_feather_radius').value = String(feather?.radius ?? 0)
      ;(panel.querySelector('[data-glow="feather"]') as Element).toggleAttribute('data-off', !feather)
      field('glow_grayscale_amount').value = String(Math.round((grayscale?.amount ?? 0) * 100))
      ;(panel.querySelector('[data-glow="grayscale"]') as Element).toggleAttribute('data-off', !grayscale)
      panel.querySelectorAll('.fx_section').forEach(syncDisclosure)
    }

    /** the element the panel was last filled from: another one closes a group opened to set it up (fxDisclosure.ts) */
    let shownFor: Element | null = null
    svgCanvas.bind('selectedChanged', (_win: Window, opts: { selectedElement: Element | null, multiselected: boolean }) => {
      if (opts.selectedElement) fx.refreshRegion(opts.selectedElement)
      const panel = $id('glow_panel')
      if (panel && opts.selectedElement !== shownFor) resetDisclosures(panel)
      shownFor = opts.selectedElement
      if (!opts.selectedElement || opts.multiselected) {
        showPanel(false)
        return
      }
      const { tagName } = opts.selectedElement
      if (['svg', 'defs'].includes(tagName)) {
        showPanel(false)
        return
      }
      showPanel(true, opts.selectedElement)
    })

    // The effect filter region is an absolute box (see fx-filter setRegion), re-derived from the shape whenever the drawing
    // changes: an attribute edit, or a move that baked the drag into the geometry.
    svgCanvas.bind('documentChanged', (_win: Window, opts: DocumentChangedDetail) => {
      opts.elems.forEach(el => fx.refreshRegion(el))
    })

    return {
      name: t('name'),

      callback () {
        const group = (kind: GlowKind) => `
          <div class="glow_group fx_section" data-glow="${kind}" data-off>
            <button type="button" class="glow_group_label fx_disclosure" aria-expanded="false">${t(kind)}</button>
            <div class="sidepanel_section_grid">
              <se-spin-input id="glow_${kind}_blur" label="Blur" min="0" max="100" step="1" value="0"
                title="${t('contextTools.blur.title')}"></se-spin-input>
              <se-spin-input id="glow_${kind}_opacity" label="Opacity" min="0" max="100" step="5"
                value="${Math.round(DEFAULTS[kind].opacity * 100)}"
                title="${t('contextTools.opacity.title')}"></se-spin-input>
              ${kind === 'outer'
? `<se-spin-input id="glow_outer_spread" label="Spread" min="0" max="100" step="1" value="0"
                title="${t('contextTools.spread.title')}"></se-spin-input>`
: ''}
            </div>
            <div class="shadow_panel_footer">
              <input type="color" id="glow_${kind}_color" value="${DEFAULTS[kind].color}"
                title="${t('contextTools.color.title')}">
              <span class="shadow_panel_footer_label">${t('contextTools.color.title')}</span>
              ${kind === 'inner' ? `<se-select id="glow_inner_source" title="${t('contextTools.source.title')}"></se-select>` : ''}
            </div>
          </div>`
        const panelTemplate = document.createElement('template')
        panelTemplate.innerHTML = `
          <div id="glow_panel" class="sidepanel_section" style="display:none">
            <div class="shadow_panel_header">
              <div class="sidepanel_section_label">${t('name')}</div>
              <span class="glow_header_buttons">
                <se-button id="grayscale_toggle" command="grayscale_toggle" src="grayscale_view.svg" title="${t('contextTools.grayscaleToggle.title')}"></se-button>
                <se-button id="glow_remove" command="glow_remove" src="delete.svg" title="${t('contextTools.remove.title')}"></se-button>
              </span>
            </div>
            ${group('outer')}
            ${group('inner')}
            <div class="glow_group fx_section" data-glow="feather" data-off>
              <button type="button" class="glow_group_label fx_disclosure" aria-expanded="false">${t('feather')}</button>
              <div class="sidepanel_section_grid">
                <se-spin-input id="glow_feather_radius" label="Radius" min="0" max="100" step="1" value="0"
                  title="${t('contextTools.feather.title')}"></se-spin-input>
              </div>
            </div>
            <div class="glow_group fx_section" data-glow="grayscale" data-off>
              <button type="button" class="glow_group_label fx_disclosure" aria-expanded="false">${t('grayscale')}</button>
              <div class="sidepanel_section_grid">
                <se-spin-input id="glow_grayscale_amount" label="Amount" min="0" max="100" step="10" value="0"
                  title="${t('contextTools.grayscale.title')}"></se-spin-input>
              </div>
            </div>
          </div>
        `
        const node = panelTemplate.content.cloneNode(true)
        const anchor = $id('outline_panel') || $id('shadow_panel')
        if (anchor) {
          anchor.after(node)
        } else {
          const host = $id('tab_effects') || $id('sidepanel_content') || $id('tools_top')
          ;(host as Element).appendChild(node)
        }

        wireDisclosures($req('glow_panel'))
        const source = $req('glow_inner_source') as HTMLElementTagNameMap['se-select']
        source.addOption('edge', t('contextTools.edge'))
        source.addOption('centre', t('contextTools.centre'))
        source.value = DEFAULTS.inner.source

        const commit = () => setGlow({ outer: readPanel('outer'), inner: readPanel('inner'), feather: readFeather(), grayscale: readGrayscale() })
        for (const kind of (['outer', 'inner'] as GlowKind[])) {
          // Editing opacity / colour of a glow that is off switches it on at a
          // visible default blur (a zero blur would mean "no glow").
          const switchOn = () => {
            if (!(Number(field(`glow_${kind}_blur`).value) > 0)) field(`glow_${kind}_blur`).value = String(DEFAULT_BLUR)
          }
          field(`glow_${kind}_blur`).addEventListener('change', commit)
          const parts = ['opacity', 'color']
          if (kind === 'outer') parts.push('spread')
          for (const part of parts) {
            field(`glow_${kind}_${part}`).addEventListener('change', () => {
              switchOn()
              commit()
            })
          }
        }
        source.addEventListener('change', () => {
          const blur = $id('glow_inner_' + 'blur') as HTMLInputElement
          if (!(Number(blur.value) > 0)) blur.value = String(DEFAULT_BLUR)
          commit()
        })
        $req('glow_feather_radius').addEventListener('change', commit)
        $req('glow_grayscale_amount').addEventListener('change', commit)
        /** Whether `el` is fully grey (the toggle's on state; a partial amount from the Glow panel reads as off). */
        const isGrey = (el: Element) => (fx.readEffects(el).grayscale?.amount ?? 0) >= 1
        svgEditor.commands.register({
          id: 'grayscale_toggle',
          label: t('contextTools.grayscaleToggle.title'),
          group: 'Tools',
          pd: true,
          enabled: () => svgCanvas.getSelectedElements().some(Boolean) ? true : 'Select the objects to turn grey',
          run: () => {
            const elems = svgCanvas.getSelectedElements().filter(Boolean) as Element[]
            if (!elems.length) return
            // all grey already: back to colour; otherwise every one fully grey (its glow, shadow and outline kept)
            const on = !elems.every(isGrey)
            svgCanvas.transact(on ? 'Grayscale' : 'Back to colour', () => {
              for (const el of elems) {
                const spec = fx.readEffects(el)
                spec.grayscale = on ? { amount: 1 } : null
                fx.writeEffects(el, spec)
              }
            })
            if (elems.length === 1) showPanel(true, elems[0])
            svgEditor.commands.refreshEnablement()
          }
        })
        svgEditor.commands.register({
          id: 'glow_remove',
          label: t('contextTools.remove.title'),
          group: 'Tools',
          pd: true,
          enabled: () => getGlowFromElement(svgCanvas.getSelectedElements()[0]) ? true : 'The selection has no glow',
          run: () => setGlow({ remove: true })
        })
      },
    }
  }
})
