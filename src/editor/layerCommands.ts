/**
 * layerCommands.ts — the registry commands that act on several layers at once (merge, flatten, reverse, collect, hide /
 * lock the others), thin wrappers over `svgCanvas` `layer-batch`. They share one target rule, so a menu, a key, the
 * command picker and an agent all mean the same layers: the `layers` param (layer element ids, or names, comma separated),
 * else the layers that hold the selection, else the current layer.
 * Ported in spirit from VectorCraft's Layers-panel commands (MIT OR Apache-2.0).
 * @module layerCommands
 */
import type { CommandRegistry, ParamSpec } from './commands.ts'
import type { Gate } from './commandGates.ts'
import { needsSelection } from './commandGates.ts'

const LAYERS_PARAM = { layers: { type: 'string' as const } }
const MERGE_PARAMS = { ...LAYERS_PARAM, into: { type: 'string' as const } }

/** The layers a command acts on (see the module comment). A token matching no layer is skipped; none matching at all falls back to the rule. */
const targetsOf = (editor: EditorInstance, params?: Record<string, unknown>): SVGGElement[] => {
  const canvas = editor.svgCanvas
  const tokens = typeof params?.layers === 'string' ? params.layers.split(',').map((t) => t.trim()).filter(Boolean) : []
  if (!tokens.length) return canvas.layersOf(editor.rightPanel?.layerHighlight)
  return canvas.layersOf(tokens.map((t) => layerToken(editor, t)))
}

/** A layer named by its id, else by its name. */
const layerToken = (editor: EditorInstance, token: string): Element | string =>
  Array.from(editor.svgCanvas.getSvgContent().querySelectorAll(':scope > g.layer')).find((g) => g.id === token) ?? token

/** The layer Merge Selected merges into: the `into` param, else the layer highlighted last (when the targets are the highlighted ones). */
const intoOf = (editor: EditorInstance, params?: Record<string, unknown>): Element | string | undefined => {
  if (typeof params?.into === 'string' && params.into) return layerToken(editor, params.into)
  const hl = editor.rightPanel?.layerHighlight ?? []
  return !params?.layers && hl.length > 1 ? hl[hl.length - 1] : undefined
}

const layerCount = (editor: EditorInstance): number => editor.svgCanvas.getCurrentDrawing().getNumLayers()
const needsTwoLayers: Gate = (editor) => layerCount(editor) > 1 ? true : 'The drawing has one layer'

export const registerLayerCommands = (commands: CommandRegistry): void => {
  const add = (id: string, label: string, enabled: Gate, run: (editor: EditorInstance, params: { layers?: string, into?: string, build?: boolean, color?: string, outline?: boolean }) => unknown, params: Record<string, ParamSpec> = LAYERS_PARAM): void => {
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
    (editor, params) => targetsOf(editor, params).length > 1
      ? editor.svgCanvas.mergeIssue(targetsOf(editor, params), intoOf(editor, params)) ?? true
      : 'Select objects on two or more layers first',
    (editor, params) => editor.svgCanvas.mergeLayers(targetsOf(editor, params), intoOf(editor, params)), MERGE_PARAMS)
  add('layer_release_to_layers', 'layers.release',
    (editor, params) => targetsOf(editor, params)[0]?.querySelectorAll(':scope > :not(title)').length > 1 ? true : 'The layer needs two or more objects',
    (editor, params) => editor.svgCanvas.releaseToLayers(targetsOf(editor, params)[0], !!params.build), { ...LAYERS_PARAM, build: { type: 'boolean' } })
  add('layer_flatten', 'layers.flatten',
    (editor, params) => layerCount(editor) > 1 ? editor.svgCanvas.flattenIssue(targetsOf(editor, params)[0]) ?? true : needsTwoLayers(editor),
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
  add('layer_color', 'layers.color', () => true,
    (editor, params) => {
      const changed = editor.svgCanvas.setLayersColor(params.color ? params.color : null, targetsOf(editor, params))
      editor.rightPanel?.syncLayerRows()
      return changed
    },
    { ...LAYERS_PARAM, color: { type: 'string' } })
  add('layer_outline', 'layers.outline', () => true,
    (editor, params) => {
      const layers = targetsOf(editor, params)
      const on = typeof params.outline === 'boolean' ? params.outline : !layers.every((g) => editor.svgCanvas.getLayerOutline(g))
      const changed = editor.svgCanvas.setLayersOutline(on, layers)
      editor.rightPanel?.syncLayerRows()
      return changed
    },
    { ...LAYERS_PARAM, outline: { type: 'boolean' } })
}
