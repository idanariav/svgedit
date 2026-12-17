/**
 * @file ext-text-path.ts
 *
 * UI glue for text on path (logic in `@svgedit/svgcanvas/core/text-path.js`).
 *
 *  - Combine section: `tool_text_on_path` button, shown only when exactly one
 *    `<text>` and one path-convertible shape are selected —
 *    `svgCanvas.attachTextToPath()`.
 *  - Properties › Shape: a "Text path" section (`#textpath_panel`) shown for a selected
 *    text that flows on a path — `textpath_offset` spin input (startOffset %)
 *    and `tool_text_path_release` to detach back to plain text.
 *
 * @license Apache-2.0
 */

import { defineFeature, addFeatureLocale } from '../defineFeature.ts'
import { placeSection } from '../../panels/panelSections.ts'

const name = 'text-path'

export default defineFeature({
  name,
  async init (svgEditor) {
    addFeatureLocale(svgEditor, name, import.meta.glob('./locale/*.js', { eager: true }) as Record<string, { default: object }>)
    const { svgCanvas } = svgEditor
    const { $id, $req } = svgCanvas

    const t = (key: string) => svgEditor.i18next.t(`${name}:${key}`)

    const updateVisibility = () => {
      const attach = $id('tool_text_on_path')
      if (attach) {
        attach.style.display = svgCanvas.canTextOnPath?.() ? '' : 'none'
      }
      const panel = $id('textpath_panel')
      if (panel) {
        const [elem] = svgCanvas.getSelectedElements().filter(Boolean)
        const onPath = elem?.tagName === 'text' && elem.querySelector('textPath')
        panel.style.display = onPath ? 'block' : 'none'
        if (onPath) {
          $req('textpath_offset').value = svgCanvas.textPathOffset() ?? 0
        }
      }
    }

    svgCanvas.bind('selectedChanged', (_win: Window) => {
      updateVisibility()
    })

    svgCanvas.bind('elementChanged', (_win: Window) => {
      updateVisibility()
    })

    return {
      name: t('name'),
      callback () {
        // Attach button — Combine section (multi-selection tray).
        const combine = $id('tool_clip_set')?.parentElement
        if (combine) {
          const btn = document.createElement('se-button')
          btn.id = 'tool_text_on_path'
          btn.setAttribute('command', 'tool_text_on_path')
          btn.setAttribute('size', 'small')
          btn.setAttribute('title', t('attach'))
          btn.setAttribute('src', 'text_on_path.svg')
          btn.style.display = 'none'
          combine.append(btn)
          svgEditor.commands.register({
            id: 'tool_text_on_path',
            label: t('attach'),
            group: 'Tools',
            pd: true,
            enabled: () => svgCanvas.canTextOnPath() ? true : 'Select a text and a path',
            run: () => svgCanvas.attachTextToPath()
          })
        }

        // "Text path" section — Properties › Shape, after the text's Font and Spacing sections.
        const tab = $id('tab_properties')
        if (tab) {
          const section = document.createElement('div')
          section.id = 'textpath_panel'
          section.className = 'sidepanel_section'
          section.style.display = 'none'
          section.innerHTML = `
            <div class="sidepanel_section_label">${t('panel')}</div>
            <div class="sidepanel_btn_row">
              <se-spin-input id="textpath_offset" label="${t('offset')}" min="0" max="100" step="1" value="0"></se-spin-input>
              <se-button id="tool_text_path_flip" command="tool_text_path_flip" size="small" title="${t('flip')}" src="flip_horizontal.svg"></se-button>
              <se-button id="tool_text_path_release" command="tool_text_path_release" size="small" title="${t('release')}" src="text_on_path_release.svg"></se-button>
            </div>
          `
          placeSection(tab, section, 'shape', 60)
          $req('textpath_offset').addEventListener('change', (e) => {
            svgCanvas.textPathOffset(parseFloat((e.target as HTMLInputElement).value) || 0)
          })
          svgEditor.commands.register({
            id: 'tool_text_path_flip',
            label: t('flip'),
            group: 'Tools',
            pd: true,
            enabled: () => svgCanvas.getSelectedElements().some((el) => el?.querySelector?.('textPath')) ? true : 'Select text that follows a path',
            run: () => svgCanvas.flipTextPathSide()
          })
          svgEditor.commands.register({
            id: 'tool_text_path_release',
            label: t('release'),
            group: 'Tools',
            pd: true,
            enabled: () => svgCanvas.getSelectedElements().some((el) => el?.querySelector?.('textPath')) ? true : 'Select text that follows a path',
            run: () => svgCanvas.detachTextFromPath()
          })
        }
      }
    }
  }
})
