/**
 * Layer operations on several layers at once (merge, flatten, reverse order, collect the selection in a new layer, hide
 * or lock the others), each one undo step. Every one takes layers by `LayerRef` (name or group element), so layers that
 * share a name are still addressable, and resolves them with `layersOf`: the layers given, else the layers that hold the
 * selection, else the current layer.
 * Ported in spirit from VectorCraft's Layers-panel commands (`crates/engine/src/cmd/layer.rs`, `layerpanel.rs`;
 * MIT OR Apache-2.0).
 * @module layer-batch
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import Layer from './layer.ts'
import type { LayerRef } from './layer.ts'
import { mergeInto, removeIds, reverseIds } from './model/edit.ts'

/** The members `layer-batch.ts` gives its canvas. */
export interface LayerBatchApi {
  /**
   * The layers a batch command acts on, bottom to top, each once: `refs` (names or group elements; what is not a layer
   * is dropped), else the layers that hold the selected objects, else the current layer.
   */
  layersOf(refs?: LayerRef[]): SVGGElement[]
  /** Merge the layers into the bottom-most of them (their stacking kept; one undo step). False with fewer than two. */
  mergeLayers(refs?: LayerRef[]): boolean
  /**
   * Flatten the artwork: every other visible layer goes into `ref`'s layer (default: the current layer) in its stacking
   * order; hidden layers are deleted with their art; comment layers (tracing templates among them) stay. One undo step.
   */
  flattenLayers(ref?: LayerRef): boolean
  /** Reverse the order of the layers (the ones in between stay where they are; one undo step). False with fewer than two. */
  reverseLayers(refs?: LayerRef[]): boolean
  /** Put the selected objects in a new layer on top of the drawing, which becomes current (one undo step). */
  collectInNewLayer(name?: string): boolean
  /** Show or hide every layer that is not in `keep` (default: the selection's layers; none: all layers). Comment layers are left as they are. */
  setOtherLayersVisible(visible: boolean, keep?: LayerRef[]): boolean
  /** Lock or unlock every layer that is not in `keep`, as `setOtherLayersVisible` picks them. */
  setOtherLayersLocked(locked: boolean, keep?: LayerRef[]): boolean
}

const isLayerGroup = (el: unknown): el is SVGGElement => el instanceof Element && Layer.isLayer(el)

export const createLayerBatch = (canvas: SvgCanvas): LayerBatchApi => {
  const svgCanvas = canvas
  const drawing = () => svgCanvas.getCurrentDrawing()
  /** the model addresses elements by id */
  const withId = (g: Element): string => {
    if (!g.id) g.id = svgCanvas.getNextId('layer')
    return g.id
  }
  const groupsOfDrawing = (): SVGGElement[] => (drawing().all_layers as Layer[]).map((l) => l.getGroup())
  const inStackOrder = (set: Iterable<SVGGElement>): SVGGElement[] => {
    const wanted = new Set(set)
    return groupsOfDrawing().filter((g) => wanted.has(g))
  }
  const resolve = (refs: LayerRef[]): SVGGElement[] => {
    const found = new Set<SVGGElement>()
    for (const ref of refs) {
      const g = drawing().getLayerByName(ref)
      if (isLayerGroup(g)) found.add(g)
    }
    return inStackOrder(found)
  }
  const layerOfElement = (el: Element): SVGGElement | null => {
    for (let cur: Element | null = el; cur; cur = cur.parentElement) if (isLayerGroup(cur)) return cur
    return null
  }

  const layersOf = (refs?: LayerRef[]): SVGGElement[] => {
    if (refs?.length) return resolve(refs)
    const held = new Set<SVGGElement>()
    for (const el of svgCanvas.getSelectedElements()) {
      const g = el && layerOfElement(el)
      if (g) held.add(g)
    }
    if (held.size) return inStackOrder(held)
    const cur = drawing().getCurrentLayer()
    return cur ? [cur] : []
  }

  /** After a layer operation: the drawing finds its layers again, `current` (a group) is the current one, nothing stays selected. */
  const settle = (current: SVGGElement | null): void => {
    drawing().identifyLayers()
    if (current?.isConnected) drawing().setCurrentLayer(current)
    svgCanvas.clearSelection()
    svgCanvas.leaveContext()
    svgCanvas.changeSvgContent() // the layers panel lists the layers again
  }

  const mergeLayers = (refs?: LayerRef[]): boolean => {
    const layers = layersOf(refs)
    if (layers.length < 2) return false
    const [target, ...rest] = layers
    const into = withId(target)
    const ids = rest.map(withId)
    svgCanvas.snapshotHistory.edit('Merge Layers', (root) => ids.reduce((r, id) => mergeInto(r, id, into), root))
    settle(target)
    return true
  }

  const flattenLayers = (ref?: LayerRef): boolean => {
    const target = ref !== undefined ? resolve([ref])[0] : drawing().getCurrentLayer()
    if (!target) return false
    const stack = groupsOfDrawing()
    const at = stack.indexOf(target)
    const others = stack.filter((g) => g !== target && !(drawing().layerOf(g)?.isCommentLayer()))
    if (!others.length) return false
    const into = withId(target)
    const todo = others.map((g) => ({ id: withId(g), hidden: g.getAttribute('display') === 'none', below: stack.indexOf(g) < at }))
    svgCanvas.snapshotHistory.edit('Flatten Artwork', (root) => {
      let out = root
      // lower layers first, each in front of what the target has so far, then the upper ones behind it: the stacking holds
      for (const { id, hidden, below } of [...todo.filter((t) => t.below).reverse(), ...todo.filter((t) => !t.below)]) {
        out = hidden ? removeIds(out, [id]) : mergeInto(out, id, into, below ? 'start' : 'end')
      }
      return out
    })
    settle(target)
    return true
  }

  const reverseLayers = (refs?: LayerRef[]): boolean => {
    const layers = refs?.length ? resolve(refs) : groupsOfDrawing()
    if (layers.length < 2) return false
    const current = drawing().getCurrentLayer()
    const ids = layers.map(withId)
    svgCanvas.snapshotHistory.edit('Reverse Layer Order', (root) => reverseIds(root, ids))
    settle(current)
    return true
  }

  const collectInNewLayer = (name?: string): boolean => {
    const picked = svgCanvas.getSelectedElements().filter((e): e is Element => !!e)
    if (!picked.length) return false
    svgCanvas.transact('Collect in New Layer', () => {
      svgCanvas.createLayer(name ?? '')
      const made = drawing().getCurrentLayer() as SVGGElement
      svgCanvas.selectOnly(picked)
      svgCanvas.moveSelectedToLayer(made)
    })
    svgCanvas.clearSelection()
    return true
  }

  /** The layers a state change reaches: all but `keep`, and never a comment layer (those are kept by hand). */
  const others = (keep?: LayerRef[]): SVGGElement[] => {
    const kept = new Set(keep ? resolve(keep) : layersOf())
    return groupsOfDrawing().filter((g) => !kept.has(g) && !drawing().layerOf(g)?.isCommentLayer())
  }

  const setOtherLayersVisible = (visible: boolean, keep?: LayerRef[]): boolean => {
    const todo = others(keep).filter((g) => (g.getAttribute('display') !== 'none') !== visible)
    if (!todo.length) return false
    svgCanvas.transact('Layer Visibility', () => { for (const g of todo) svgCanvas.setLayerVisibility(g, visible) })
    return true
  }

  const setOtherLayersLocked = (locked: boolean, keep?: LayerRef[]): boolean => {
    const todo = others(keep).filter((g) => drawing().getLayerLocked(g) !== locked)
    if (!todo.length) return false
    svgCanvas.transact('Lock Layer', () => { for (const g of todo) svgCanvas.setLayerLocked(g, locked) })
    return true
  }

  return { layersOf, mergeLayers, flattenLayers, reverseLayers, collectInNewLayer, setOtherLayersVisible, setOtherLayersLocked }
}
