/**
 * @file ext-recolor.ts
 *
 * Recolor Artwork: a "Recolor" button in Properties › Effects (command `tool_recolor`) opens `se-recolor-dialog`, which
 * lists the distinct colours of the selection (fills, strokes, gradient stops, filter flood colours) as rows
 * "current → new"; the rows can be limited to the palette (each colour snaps to its nearest, by CIEDE2000), picked from it, shuffled
 * or given random saturation and brightness. The dialog is only a view; this extension runs the colour maths from
 * `packages/svgcanvas/core/recolor.js`.
 *
 * Every edit in the dialog previews the result on the canvas: the previous preview is rolled back and the new
 * plan applied inside an undo transaction. OK commits it (one undo step), Cancel or Escape rolls it back.
 *
 * @license Apache-2.0
 */
import { collectColors, applyColors } from '@svgedit/svgcanvas/core/recolor.ts'
import { BLEND_ATTR } from '@svgedit/svgcanvas/core/blend-canvas.ts'
import { paintFollowersOf } from '@svgedit/svgcanvas/core/paint-followers.ts'
import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { placeSection } from '../../panels/panelSections.ts'

const name = 'recolor'
const DIALOG_LABELS = [
  'title', 'method', 'harmony', 'harmonyNone', 'reduce', 'hue', 'keepWhite', 'keepBlack', 'keepGrays', 'newColor',
  'empty', 'cancel', 'ok', 'limit', 'noPalette', 'pickPalette', 'shuffle', 'randomize'
]

export default defineFeature({
  name,
  async init (svgEditor) {
    const { svgCanvas } = svgEditor
    const { $id } = svgCanvas
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const tr = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    const selection = () => svgCanvas.getSelectedElements().filter(Boolean)
    /** What a recolor reaches: the selection, or with nothing selected the whole drawing (its layers). */
    const targets = (): Element[] => {
      const sel = selection()
      // a preview writes the DOM, so the generated copies of a shape's stroke are recoloured with it
      if (sel.length) return [...sel, ...paintFollowersOf(sel)]
      return Array.from(svgCanvas.getSvgContent().children).filter((c) => c.tagName === 'g' && c.classList.contains('layer'))
    }

    let dialog: (HTMLElement & { open: Function }) | null = null
    const dialogElement = () => {
      if (!dialog) {
        dialog = document.createElement('se-recolor-dialog')
        dialog.setAttribute('id', 'se-recolor-dialog')
        svgEditor.$container?.append(dialog)
      }
      return dialog
    }

    const open = () => {
      const els = targets()
      if (!els.length) return
      const scope = svgCanvas.getSvgContent()
      const uses = collectColors(scope, els)
      let tx: { cancel: () => void, commit: () => void } | null = null
      const rollBack = () => {
        tx?.cancel()
        tx = null
      }
      const labels = Object.fromEntries(DIALOG_LABELS.map((key) => [key, tr(`dialog.${key}`)]))
      const strip = svgEditor.$container?.querySelector('se-palette') as (HTMLElement & { exportColors?: () => string[] }) | null | undefined
      dialogElement().open({
        uses,
        labels,
        palette: strip?.exportColors?.() ?? [],
        onChange (plan: Map<string, string>) {
          rollBack()
          if (!plan.size) return
          tx = svgCanvas.beginTransaction(tr('undo'), { preview: true })
          applyColors(scope, els, plan, () => svgCanvas.getNextId())
          // a blend's steps follow its keys now, so the preview is what OK keeps
          for (const g of scope.querySelectorAll('g')) {
            if (g.hasAttribute(BLEND_ATTR) && els.some((el) => el.contains(g) || g.contains(el))) svgCanvas.refreshBlend(g)
          }
        },
        onOk () {
          tx?.commit()
          tx = null
        },
        onCancel: rollBack
      })
    }

    return {
      name: tr('name'),

      callback () {
        svgEditor.commands.register({
          id: 'tool_recolor',
          label: `${name}:button.title`,
          group: 'Edit',
          pd: true,
          interactive: true,
          enabled: () => (targets().length ? true : tr('selectFirst')),
          run: open
        })

        // Properties › Effects, before the colour shift
        const panel = $id('tab_properties')
        if (!panel) return
        const tpl = document.createElement('template')
        tpl.innerHTML = `
          <div id="recolor_panel" class="sidepanel_section" style="display:none">
            <div class="sidepanel_section_label">${tr('panelTitle')}</div>
            <div class="sidepanel_btn_row">
              <se-button id="tool_recolor" command="tool_recolor" size="small" title="${tr('button.title')}"
                src="recolor-tool.svg"></se-button>
            </div>
          </div>`
        placeSection(panel, tpl.content.cloneNode(true), 'effects', 60)
        // with nothing selected it recolours the whole drawing, so the panel stays
        const section = $id('recolor_panel')
        if (section) section.style.display = ''
      }
    }
  }
})
