/**
 * layerCommands.ts — the registry commands that act on several layers at once (merge, flatten, reverse, collect, hide /
 * lock the others), thin wrappers over `svgCanvas` `layer-batch`. They share one target rule, so a menu, a key, the
 * command picker and an agent all mean the same layers: the `layers` param (layer element ids, or names, comma separated),
 * else the layers that hold the selection, else the current layer.
 * Ported in spirit from VectorCraft's Layers-panel commands (MIT OR Apache-2.0).
 * @module layerCommands
 */
import type { CommandRegistry } from './commands.ts'
import type { Gate } from './commandGates.ts'
import { needsSelection } from './commandGates.ts'

const LAYERS_PARAM = { layers: { type: 'string' as const } }

/** The layers a command acts on (see the module comment). A token matching no layer is skipped; none matching at all falls back to the rule. */
const targetsOf = (editor: EditorInstance, params?: Record<string, unknown>): SVGGElement[] => {
  const canvas = editor.svgCanvas
  const tokens = typeof params?.layers === 'string' ? params.layers.split(',').map((t) => t.trim()).filter(Boolean) : []
  if (!tokens.length) return canvas.layersOf()
  const root = canvas.getSvgContent()
  const refs = tokens.map((t) => Array.from(root.querySelectorAll(':scope > g.layer')).find((g) => g.id === t) ?? t)
  return canvas.layersOf(refs)
}

const layerCount = (editor: EditorInstance): number => editor.svgCanvas.getCurrentDrawing().getNumLayers()
const needsTwoLayers: Gate = (editor) => layerCount(editor) > 1 ? true : 'The drawing has one layer'

export const registerLayerCommands = (commands: CommandRegistry): void => {
  const add = (id: string, label: string, enabled: Gate, run: (editor: EditorInstance, params: { layers?: string }) => unknown, params: Record<string, { type: 'string' }> = LAYERS_PARAM): void => {
    commands.register({
      id,
      label,
      group: 'Layers',
      params,
      enabled,
      // the canvas operation is one undo step already; atomic would only nest it
      run: run as (editor: EditorInstance, params: never) => unknown
    })
  }
  add('layer_merge_selected', 'layers.merge_selected',
    (editor, params) => targetsOf(editor, params).length > 1 ? true : 'Select objects on two or more layers first',
    (editor, params) => editor.svgCanvas.mergeLayers(targetsOf(editor, params)))
  add('layer_flatten', 'layers.flatten', needsTwoLayers,
    (editor, params) => editor.svgCanvas.flattenLayers(targetsOf(editor, params)[0]))
  add('layer_reverse', 'layers.reverse',
    (editor, params) => (params?.layers ? targetsOf(editor, params).length : layerCount(editor)) > 1 ? true : 'Needs two or more layers',
    (editor, params) => editor.svgCanvas.reverseLayers(params.layers ? targetsOf(editor, params) : undefined))
  add('layer_collect', 'layers.collect', needsSelection,
    (editor) => editor.svgCanvas.collectInNewLayer(), {})
  add('layer_hide_others', 'layers.hide_others', needsTwoLayers,
    (editor, params) => editor.svgCanvas.setOtherLayersVisible(false, targetsOf(editor, params)))
  add('layer_show_all', 'layers.show_all', needsTwoLayers,
    (editor) => editor.svgCanvas.setOtherLayersVisible(true, []), {})
  add('layer_lock_others', 'layers.lock_others', needsTwoLayers,
    (editor, params) => editor.svgCanvas.setOtherLayersLocked(true, targetsOf(editor, params)))
  add('layer_unlock_all', 'layers.unlock_all', needsTwoLayers,
    (editor) => editor.svgCanvas.setOtherLayersLocked(false, []), {})
}
