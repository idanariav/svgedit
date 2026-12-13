/**
 * The Blend mode row of the Stroke & Blending section: the blend-mode list (the 16 modes, grouped with dividers as Illustrator's
 * Transparency panel groups them) and, for a selected group, the Isolate Blending toggle. A pick runs
 * `transparency_blend_mode`; `topPanelContext.ts` calls `updateBlendModeRow` on every context-panel refresh.
 */

import { BLEND_GROUP_STARTS, BLEND_MODES } from '@svgedit/svgcanvas/core/transparency.ts'
import { t } from '../locale.ts'
import type SvgCanvas from '@svgedit/svgcanvas/svgcanvas.ts'
import type { SeSelect } from '../components/seSelect.ts'

/** Fill the list and send a pick to the command. */
export const initBlendModeRow = (editor: EditorInstance): void => {
  const select = editor.$req('blend_mode') as SeSelect
  for (const mode of BLEND_MODES) {
    if (BLEND_GROUP_STARTS.includes(mode)) select.addSeparator()
    select.addOption(mode, t(`properties.blend_${mode.replace(/-/g, '_')}`))
  }
  select.addEventListener('change', (e) => {
    const mode = (e as CustomEvent<{ value: string }>).detail?.value
    if (mode) editor.commands.run('transparency_blend_mode', { mode }, 'panel')
  })
}

/** Show the selection's common mode (blank when they differ) and, for groups, whether they isolate; with nothing selected the row
 * hides (a blend mode belongs to an object: unlike stroke width and opacity it is no default for new shapes). */
export const updateBlendModeRow = (canvas: SvgCanvas, $id: (id: string) => HTMLElement | null): void => {
  const select = $id('blend_mode') as SeSelect | null
  const any = canvas.getSelectedElements().some(Boolean)
  const row = $id('blend_mode_row')
  if (row) row.style.display = any ? '' : 'none'
  if (select) {
    select.value = canvas.transparency.blendMode()
    if (any) select.$select.removeAttribute('disabled')
    else select.$select.setAttribute('disabled', 'disabled')
  }
  const isolate = $id('transparency_isolate') as (HTMLElement & { pressed: boolean }) | null
  if (isolate) {
    const isolated = canvas.transparency.isolated()
    const hasGroup = canvas.getSelectedElements().some((el) => el && ['g', 'a'].includes(el.tagName.toLowerCase()))
    isolate.style.display = hasGroup ? '' : 'none'
    isolate.pressed = isolated === true
  }
}
