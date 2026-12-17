/**
 * The Appearance section of the Properties panel: the selected shape's paint stack, topmost first. Each row is a fill, a stroke
 * or a live outline, with its own visibility, paint, opacity, blend mode (and, for strokes, width and alignment); the shape's
 * own fill and stroke are two of the rows, so the paint tray and these rows edit the same attributes. Every edit runs a command
 * (`appearance_*`, `appearanceCommands.ts`), one undo step. `topPanelContext.ts` calls `updateAppearancePanel` on every
 * context-panel refresh; rows are only rebuilt when what they show changed, so a field being typed in keeps its focus.
 * @module appearancePanel
 */

import { BLEND_MODES } from '@svgedit/svgcanvas/core/transparency.ts'
import type { LayerRow, Align } from '@svgedit/svgcanvas/core/paint-layers.ts'
import { t } from '../locale.ts'

/** The `#rrggbb` a native colour input can show for a paint, or null for none / a gradient / a pattern. */
export const solidOf = (paint: string): string | null => {
  const v = paint.trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(v)) return v
  const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v)
  return m3 ? `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}` : null
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  return e
}

const iconButton = (src: string, title: string, onClick: () => void): HTMLElement => {
  const b = document.createElement('se-button')
  b.setAttribute('src', src)
  b.setAttribute('size', 'small')
  b.setAttribute('title', title)
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick() })
  return b
}

const nameOf = (row: LayerRow): string => {
  const kind = row.kind === 'outline' ? t('appearance.outline_row') : row.kind === 'fill' ? t('appearance.fill_row') : t('appearance.stroke_row')
  return row.role === 'layer' ? kind : `${kind} (${t('appearance.base')})`
}

/** The text the rows are rebuilt on: change it and the panel is redrawn. */
export const signature = (rows: LayerRow[]): string => JSON.stringify(rows)

export const initAppearancePanel = (editor: EditorInstance): void => {
  const run = (id: string, params?: Record<string, unknown>): void => { editor.commands.run(id, params, 'panel') }
  editor.$req('appearance_add_stroke').addEventListener('click', () => run('appearance_add_stroke'))
  editor.$req('appearance_add_fill').addEventListener('click', () => run('appearance_add_fill'))
  editor.$req('appearance_outline_stroke').addEventListener('click', () => run('appearance_outline_stroke'))
  editor.$req('appearance_release').addEventListener('click', () => run('appearance_release'))
}

let shown = ''

/** Show the section for a shape (or its layers wrapper) and keep its rows current. */
export const updateAppearancePanel = (editor: EditorInstance, $id: (id: string) => HTMLElement | null): void => {
  const section = $id('appearance_panel')
  if (!section) return
  const { paintLayers } = editor.svgCanvas
  const sel = editor.svgCanvas.getSelectedElements().filter(Boolean)
  const target = sel.length === 1 ? sel[0] : null
  const layered = !!paintLayers.wrapperOf(target)
  const usable = !!target && (layered || paintLayers.canLayer(target))
  section.style.display = usable ? '' : 'none'
  const list = $id('appearance_rows')
  if (!usable || !list) { shown = ''; return }
  const rows = paintLayers.rows(target)
  const sig = signature(rows) + (layered ? 'L' : '')
  const release = $id('appearance_release')
  if (release) release.style.display = layered ? '' : 'none'
  if (sig === shown) return
  shown = sig
  list.replaceChildren(...rows.map((r) => buildRow(editor, r, rows)))
  const hint = $id('appearance_hint')
  if (hint) hint.style.display = layered ? 'none' : ''
}

const buildRow = (editor: EditorInstance, row: LayerRow, rows: LayerRow[]): HTMLElement => {
  const run = (id: string, params?: Record<string, unknown>): void => { editor.commands.run(id, params, 'panel') }
  const base = row.role !== 'layer'
  const set = (patch: Record<string, unknown>): void => {
    if (base) editor.svgCanvas.paintLayers.update(row.id, patch)
    else run('appearance_layer_set', { id: row.id, ...patch })
  }
  const box = el('div', `appearance_row appearance_${row.kind}${row.visible ? '' : ' appearance_hidden'}`, { 'data-row': row.id })
  const head = el('div', 'appearance_head')
  if (!base) {
    const eye = iconButton('eye.svg', t('appearance.show'), () => set({ visible: !row.visible }))
    if (row.visible) eye.setAttribute('pressed', '')
    head.append(eye)
  }
  const solid = solidOf(row.paint)
  const color = el('input', 'appearance_color', { type: 'color', title: t('appearance.paint') })
  color.value = solid ?? '#000000'
  if (!solid) color.classList.add('appearance_color_other')
  if (row.paint === 'none') color.classList.add('appearance_color_none')
  color.addEventListener('change', () => set({ paint: color.value }))
  head.append(color, Object.assign(el('span', 'appearance_name'), { textContent: nameOf(row) }))
  if (row.kind !== 'fill') {
    const width = el('input', 'appearance_num', { type: 'number', min: '0', max: '999', step: '0.5', title: t('appearance.width') })
    width.value = String(row.width)
    width.addEventListener('change', () => set({ width: Number(width.value) }))
    head.append(width)
  }
  if (!base) {
    const at = rows.findIndex((r) => r.id === row.id)
    const up = iconButton('move_forward.svg', t('appearance.up'), () => run('appearance_layer_move', { id: row.id, dir: 'over' }))
    const down = iconButton('move_backwards.svg', t('appearance.down'), () => run('appearance_layer_move', { id: row.id, dir: 'under' }))
    if (at === 0) up.setAttribute('disabled', '')
    if (at === rows.length - 1) down.setAttribute('disabled', '')
    head.append(up, down,
      iconButton('clone.svg', t('appearance.layer_duplicate'), () => run('appearance_layer_duplicate', { id: row.id })),
      iconButton('delete.svg', t('appearance.layer_remove'), () => run('appearance_layer_remove', { id: row.id })))
  }
  const opts = el('div', 'appearance_opts')
  const opacity = el('input', 'appearance_num', { type: 'number', min: '0', max: '100', step: '1', title: t('appearance.opacity') })
  opacity.value = String(Math.round(row.opacity * 100))
  opacity.addEventListener('change', () => set({ opacity: Math.max(0, Math.min(100, Number(opacity.value))) / 100 }))
  const blend = el('select', 'appearance_select', { title: t('appearance.blend') })
  for (const mode of BLEND_MODES) blend.append(Object.assign(el('option'), { value: mode, textContent: t(`properties.blend_${mode.replace(/-/g, '_')}`), selected: mode === row.blend }))
  blend.addEventListener('change', () => set({ blend: blend.value }))
  opts.append(opacity, Object.assign(el('span', 'appearance_unit'), { textContent: '%' }), blend)
  if (row.kind === 'stroke') {
    const align = el('select', 'appearance_select', { title: t('appearance.align') })
    for (const a of ['center', 'inside', 'outside'] as Align[]) align.append(Object.assign(el('option'), { value: a, textContent: t(`appearance.align_${a}`), selected: a === row.align }))
    const canAlign = editor.svgCanvas.paintLayers.canAlign(editor.svgCanvas.getSelectedElements()[0])
    if (!canAlign && row.align === 'center') align.disabled = true
    align.addEventListener('change', () => set({ align: align.value }))
    opts.append(align)
  }
  box.append(head, opts)
  return box
}
