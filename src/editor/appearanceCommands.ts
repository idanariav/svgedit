/**
 * appearanceCommands.ts — the registry commands for an object's paint stack (more than one fill or stroke, an aligned stroke,
 * a stroke's own blend mode, a live Outline Stroke): thin wrappers over `svgCanvas.paintLayers` (`core/paint-layers.ts`), each one
 * undo step. The Appearance section (`panels/appearancePanel.ts`) runs the same commands, so a key, the command picker, an
 * agent and the panel mean the same thing.
 * Ported in spirit from VectorCraft's appearance commands (`crates/engine/src/cmd`), MIT OR Apache-2.0.
 * @module appearanceCommands
 */
import type { CommandRegistry } from './commands.ts'
import type { Gate } from './commandGates.ts'
import { BLEND_MODES, type BlendMode } from '@svgedit/svgcanvas/core/transparency.ts'
import { ALIGNS, type Align, type LayerPatch } from '@svgedit/svgcanvas/core/paint-layers.ts'

const sole = (editor: EditorInstance): Element | null => {
  const list = editor.svgCanvas.getSelectedElements().filter(Boolean)
  return list.length === 1 ? list[0] : null
}

/** One shape (or a shape that already has layers) is selected */
const canLayer: Gate = (editor) => {
  const el = sole(editor)
  return el && (editor.svgCanvas.paintLayers.wrapperOf(el) || editor.svgCanvas.paintLayers.canLayer(el)) ? true : 'Select one shape (not a group, text or image)'
}

/** One closed shape: only a closed shape has an inside */
const canAlign: Gate = (editor) => {
  const ok = canLayer(editor)
  if (ok !== true) return ok
  return editor.svgCanvas.paintLayers.canAlign(sole(editor)) ? true : 'Alignment needs a closed shape'
}

/** The selection has layers */
const hasLayers: Gate = (editor) => editor.svgCanvas.paintLayers.wrapperOf(sole(editor)) ? true : 'The object has no extra paint layers'

const PARAMS = {
  paint: { type: 'string' as const },
  width: { type: 'number' as const, min: 0, max: 999 },
  opacity: { type: 'number' as const, min: 0, max: 1 },
  blend: { type: 'enum' as const, values: [...BLEND_MODES] },
  align: { type: 'enum' as const, values: [...ALIGNS] }
}

export const registerAppearanceCommands = (commands: CommandRegistry): void => {
  const group = 'Appearance'
  commands.register({
    id: 'appearance_add_stroke',
    label: 'appearance.add_stroke',
    group,
    params: { paint: PARAMS.paint, width: PARAMS.width, opacity: PARAMS.opacity, blend: PARAMS.blend, align: PARAMS.align },
    enabled: canLayer,
    run: (editor: EditorInstance, p: { paint?: string, width?: number, opacity?: number, blend?: BlendMode, align?: Align }) =>
      editor.svgCanvas.paintLayers.add({ kind: 'stroke', ...p })
  })
  commands.register({
    id: 'appearance_add_fill',
    label: 'appearance.add_fill',
    group,
    params: { paint: PARAMS.paint, opacity: PARAMS.opacity, blend: PARAMS.blend },
    enabled: canLayer,
    run: (editor: EditorInstance, p: { paint?: string, opacity?: number, blend?: BlendMode }) =>
      editor.svgCanvas.paintLayers.add({ kind: 'fill', ...p })
  })
  commands.register({
    id: 'appearance_outline_stroke',
    label: 'appearance.outline_stroke',
    group,
    enabled: (editor) => {
      const ok = canLayer(editor)
      if (ok !== true) return ok
      const rows = editor.svgCanvas.paintLayers.rows(sole(editor))
      const stroke = rows.find((r) => r.role === 'base-stroke')
      if (stroke) return stroke.paint !== 'none' && stroke.width > 0 ? true : 'The shape has no stroke to outline'
      const el = sole(editor)
      return el && el.getAttribute('stroke') && el.getAttribute('stroke') !== 'none' ? true : 'The shape has no stroke to outline'
    },
    run: (editor: EditorInstance) => editor.svgCanvas.paintLayers.outlineStroke()
  })
  commands.register({
    id: 'appearance_stroke_align',
    label: 'appearance.stroke_align',
    group,
    params: { align: { type: 'enum', values: [...ALIGNS], default: 'inside' } },
    enabled: canAlign,
    run: (editor: EditorInstance, { align }: { align: Align }) => editor.svgCanvas.paintLayers.setBaseStroke({ align })
  })
  commands.register({
    id: 'appearance_stroke_blend',
    label: 'appearance.stroke_blend',
    group,
    params: { mode: { type: 'enum', values: [...BLEND_MODES], default: 'multiply' } },
    enabled: canLayer,
    run: (editor: EditorInstance, { mode }: { mode: BlendMode }) => editor.svgCanvas.paintLayers.setBaseStroke({ blend: mode })
  })
  commands.register({
    id: 'appearance_layer_set',
    label: 'appearance.layer_set',
    group,
    params: { id: { type: 'string', required: true }, ...PARAMS, visible: { type: 'boolean' } },
    enabled: hasLayers,
    run: (editor: EditorInstance, { id, ...patch }: { id: string } & LayerPatch) => editor.svgCanvas.paintLayers.update(id, patch)
  })
  commands.register({
    id: 'appearance_layer_remove',
    label: 'appearance.layer_remove',
    group,
    params: { id: { type: 'string', required: true } },
    enabled: hasLayers,
    run: (editor: EditorInstance, { id }: { id: string }) => editor.svgCanvas.paintLayers.remove(id)
  })
  commands.register({
    id: 'appearance_layer_duplicate',
    label: 'appearance.layer_duplicate',
    group,
    params: { id: { type: 'string', required: true } },
    enabled: hasLayers,
    run: (editor: EditorInstance, { id }: { id: string }) => editor.svgCanvas.paintLayers.duplicate(id)
  })
  commands.register({
    id: 'appearance_layer_move',
    label: 'appearance.layer_move',
    group,
    params: { id: { type: 'string', required: true }, dir: { type: 'enum', values: ['under', 'over'], default: 'over' } },
    enabled: hasLayers,
    run: (editor: EditorInstance, { id, dir }: { id: string, dir: 'under' | 'over' }) => editor.svgCanvas.paintLayers.move(id, dir === 'under' ? -1 : 1)
  })
  commands.register({
    id: 'appearance_release',
    label: 'appearance.release',
    group,
    enabled: hasLayers,
    run: (editor: EditorInstance) => editor.svgCanvas.paintLayers.release()
  })

  // Palette links (core/swatches.ts): an object painted from a palette colour follows the colour when it is edited.
  commands.register({
    id: 'swatch_apply',
    label: 'appearance.swatch_apply',
    group,
    params: { slot: { type: 'string', required: true }, prop: { type: 'enum', values: ['fill', 'stroke'], default: 'fill' } },
    enabled: (editor) => editor.svgCanvas.getSelectedElements().some(Boolean) ? true : 'Select something to paint',
    run: (editor: EditorInstance, { slot, prop }: { slot: string, prop: 'fill' | 'stroke' }) => {
      const entry = editor.$req('palette').entries().find((e) => e.slot === slot)
      if (!entry) return false
      editor.bottomPanel.applyPalettePick(prop, entry.color, undefined, slot)
      return true
    }
  })
}
