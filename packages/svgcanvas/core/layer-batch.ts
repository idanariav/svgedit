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
import Layer, { layerColorLabel, layerColorValue, layerLike } from './layer.ts'
import type { LayerRef } from './layer.ts'
import { bakeableLook, dissolveLook, hasWholeLook } from './inherited-paint.ts'
import { appendIdsTo, mergeInto, removeIds, reverseIds, setAttrsById } from './model/edit.ts'
import { isPanelObject, reparentEdit } from './object-state.ts'

/** The members `layer-batch.ts` gives its canvas. */
export interface LayerBatchApi {
  /**
   * The layers a batch command acts on, bottom to top, each once: `refs` (names or group elements; what is not a layer
   * is dropped), else the layers that hold the selected objects, else the current layer.
   */
  layersOf(refs?: LayerRef[]): SVGGElement[]
  /**
   * Merge the layers into `into` (default: the bottom-most of them), every layer's art kept in its stacking order and looking
   * as it did: a hidden, faded or painted layer hands that to its own objects (one undo step). False with fewer than two
   * layers, when `into` is not one of them, or when `mergeIssue` gives a reason.
   */
  mergeLayers(refs?: LayerRef[], into?: LayerRef): boolean
  /** Why `mergeLayers` refuses these layers, or null. */
  mergeIssue(refs?: LayerRef[], into?: LayerRef): string | null
  /** Why `flattenLayers` refuses this layer, or null. */
  flattenIssue(ref?: LayerRef): string | null
  /**
   * Release to Layers: each object of the layer (default: the current one) goes into a layer of its own, named
   * `<layer> <n>`, stacked where the layer was (the layer goes when it is left empty). `build`: each new layer holds copies of
   * the objects up to its own, so the layers add up (a frame by frame build). One undo step; false when the layer holds less
   * than two objects.
   */
  releaseToLayers(ref?: LayerRef, build?: boolean): boolean
  /** Label the layers with a colour (a preset's name or `#rrggbb`), or none (`null`); one undo step. False when nothing changed or the colour is not one. */
  setLayersColor(color: string | null, refs?: LayerRef[]): boolean
  /** The layer's colour label as `#rrggbb`, or null. */
  getLayerColor(ref: LayerRef): string | null
  /** Show the layers' art in outline (a view state: never saved, not an undo step). */
  setLayersOutline(outline: boolean, refs?: LayerRef[]): boolean
  /** Is the layer shown in outline? */
  getLayerOutline(ref: LayerRef): boolean
  /**
   * Flatten the artwork: every other visible layer goes into `ref`'s layer (default: the current layer) in its stacking
   * order; hidden layers are deleted with their art; comment layers (tracing templates among them) stay. One undo step.
   * False when there is nothing to flatten or `flattenIssue` gives a reason.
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

  /**
   * Merge `others` into `target` through the model: the layers below it go in front of what it holds (nearest first), the ones above
   * behind it, so the stacking of the art is kept. `drop` (flatten) deletes a hidden layer instead.
   */
  const mergeEdit = (label: string, target: SVGGElement, others: SVGGElement[], drop = false): void => {
    const stack = groupsOfDrawing()
    const at = stack.indexOf(target)
    const into = withId(target)
    const todo = stack.filter((g) => others.includes(g)).map((g) => ({ id: withId(g), hidden: drop && isHidden(g), below: stack.indexOf(g) < at }))
    // layers that look alike merge as they are; else each hands its look to its own objects before they meet
    const meeting = [target, ...others.filter((g) => !(drop && isHidden(g)))]
    const differ = new Set(meeting.map(bakeableLook)).size > 1 || meeting.some((g) => Number(g.getAttribute('opacity') || 1) !== 1)
    const looks = differ ? meeting.map(withId) : []
    // the merged layers' objects stay where they are drawn, whatever transform either layer carries
    const kept = stack.filter((g) => others.includes(g) && !(drop && isHidden(g)))
      .flatMap((g) => Array.from(g.children).filter((c) => c.localName !== 'title').map((el) => ({ el, to: target })))
    svgCanvas.transact(label, () => {
      reparentEdit(svgCanvas, label, kept, (root) => {
        let out = looks.reduce((r, id) => dissolveLook(id)(r), root)
        for (const { id, hidden, below } of [...todo.filter((t) => t.below).reverse(), ...todo.filter((t) => !t.below)]) {
          out = hidden ? removeIds(out, [id]) : mergeInto(out, id, into, below ? 'start' : 'end')
        }
        return out
      })
    })
    settle(target)
  }

  const isHidden = (g: Element): boolean => g.getAttribute('display') === 'none'
  const isComment = (g: Element): boolean => !!drawing().layerOf(g)?.isCommentLayer()

  /** Why art of these layers cannot meet in `target`: notes would be exported (or art not), or one layer's effect would spread. */
  const meetIssue = (target: Element, others: Element[]): string | null => {
    if (others.some((g) => isComment(g) !== isComment(target))) return 'A comment layer can’t be merged with a drawing layer'
    return [target, ...others].some(hasWholeLook) ? 'A layer with a clip, mask, filter or blend mode can’t be merged' : null
  }

  /** The layers a merge takes and the one it goes into, or null when there are not two with `into` among them. */
  const mergePlan = (refs?: LayerRef[], into?: LayerRef): { target: SVGGElement, others: SVGGElement[] } | null => {
    const layers = layersOf(refs)
    if (layers.length < 2) return null
    const target = into === undefined ? layers[0] : resolve([into])[0]
    return target && layers.includes(target) ? { target, others: layers.filter((g) => g !== target) } : null
  }

  const mergeIssue = (refs?: LayerRef[], into?: LayerRef): string | null => {
    const plan = mergePlan(refs, into)
    return plan && meetIssue(plan.target, plan.others)
  }

  const mergeLayers = (refs?: LayerRef[], into?: LayerRef): boolean => {
    const plan = mergePlan(refs, into)
    if (!plan || meetIssue(plan.target, plan.others)) return false
    mergeEdit('Merge Layers', plan.target, plan.others)
    return true
  }

  const flattenPlan = (ref?: LayerRef): { target: SVGGElement, others: SVGGElement[] } | null => {
    const target = ref !== undefined ? resolve([ref])[0] : drawing().getCurrentLayer()
    if (!target) return null
    const others = groupsOfDrawing().filter((g) => g !== target && !isComment(g))
    return others.length ? { target, others } : null
  }

  const flattenIssue = (ref?: LayerRef): string | null => {
    const plan = flattenPlan(ref)
    if (!plan) return null
    if (isComment(plan.target)) return 'Flatten into a drawing layer, not a comment layer'
    // hidden layers are discarded, so flattening into one would hide the whole drawing
    if (isHidden(plan.target)) return 'Show the layer before flattening into it'
    return meetIssue(plan.target, plan.others.filter((g) => !isHidden(g)))
  }

  const flattenLayers = (ref?: LayerRef): boolean => {
    const plan = flattenPlan(ref)
    if (!plan || flattenIssue(ref)) return false
    mergeEdit('Flatten Artwork', plan.target, plan.others, true)
    return true
  }

  const releaseToLayers = (ref?: LayerRef, build = false): boolean => {
    const src = ref !== undefined ? resolve([ref])[0] : drawing().getCurrentLayer()
    if (!src) return false
    const objects = Array.from(src.children).filter((c) => isPanelObject(c))
    if (objects.length < 2) return false
    const base = drawing().layerOf(src)?.getName() ?? 'Layer'
    const taken = new Set(groupsOfDrawing().map((g) => drawing().layerOf(g)?.getName()))
    let n = 0
    const nextName = (): string => {
      while (taken.has(`${base} ${++n}`));
      taken.add(`${base} ${n}`)
      return `${base} ${n}`
    }
    // each new layer is what the source layer is (a build layer carries copies of the objects so far)
    const made = objects.map((_, i) => {
      const group = layerLike(src, nextName(), build ? drawing().copyElems(objects.slice(0, i + 1)) : [])
      group.id = svgCanvas.getNextId('layer')
      return group
    })
    // the new layers go in front of the next layer (never of a `<defs>` or the like, which would be given an id)
    let after = src.nextElementSibling
    while (after && !isLayerGroup(after)) after = after.nextElementSibling
    const before = after && withId(after) ? after : null
    svgCanvas.transact(build ? 'Release to Layers (Build)' : 'Release to Layers', () => {
      svgCanvas.insertLooseElements(made.map((el) => ({ parent: src.parentNode as Element, el, before })))
      const gone = withId(src)
      for (const o of objects) withId(o)
      const moves = made.map((g, i) => ({ into: g.id, id: objects[i].id }))
      // no pairs to keep in place: each new layer has the source layer's frame
      reparentEdit(svgCanvas, 'Release to Layers', [], (root) => {
        const out = build ? root : moves.reduce((r, m) => appendIdsTo(r, m.into, [m.id]), root)
        // the layer goes, unless it holds something that is no object (and so did not move)
        return Array.from(src.children).some((c) => c.localName !== 'title' && !isPanelObject(c)) ? out : removeIds(out, [gone])
      })
    })
    settle(svgCanvas.getElement(made[made.length - 1].id) as SVGGElement | null)
    return true
  }

  const setLayersColor = (color: string | null, refs?: LayerRef[]): boolean => {
    const label = color === null ? null : layerColorLabel(color)
    if (color !== null && !label) return false
    const todo = layersOf(refs).filter((g) => (drawing().layerOf(g)?.getColor() ?? null) !== (label === null ? null : layerColorValue(label)))
    if (!todo.length) return false
    const ids = todo.map(withId)
    svgCanvas.snapshotHistory.edit('Layer Colour', (root) => ids.reduce((r, id) => setAttrsById(r, id, { 'se:color': label }), root))
    svgCanvas.call('layersChanged')
    return true
  }

  const getLayerColor = (ref: LayerRef): string | null => drawing().layerOf(ref)?.getColor() ?? null

  /** layers shown in outline: a view state, so the drawing carries nothing (roadmap R11) */
  const outlined = new Set<Element>()
  const OUTLINE_SHAPES = 'path, rect, circle, ellipse, line, polyline, polygon, text, tspan, use'
  svgCanvas.interactionStyle?.mark('layer-outline', () => {
    const live = Array.from(outlined).filter((g) => g.isConnected)
    return live.flatMap((g) => Array.from(g.querySelectorAll(OUTLINE_SHAPES)))
  }, 'fill: none !important; stroke: #3b82f6 !important; stroke-width: 1px !important; stroke-opacity: 1 !important; opacity: 1 !important; vector-effect: non-scaling-stroke')

  const setLayersOutline = (outline: boolean, refs?: LayerRef[]): boolean => {
    const todo = layersOf(refs).filter((g) => outlined.has(g) !== outline)
    if (!todo.length) return false
    for (const g of todo) outline ? outlined.add(g) : outlined.delete(g)
    svgCanvas.interactionStyle?.refresh()
    svgCanvas.call('layersChanged')
    return true
  }

  const getLayerOutline = (ref: LayerRef): boolean => {
    const g = drawing().getLayerByName(ref)
    return !!g && outlined.has(g)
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
      // A new layer ends a mask edit, and only the edit knows where the mask's shapes are drawn: take them out first
      if (svgCanvas.clipMask.editedMask()) svgCanvas.moveSelectedToLayer(drawing().getCurrentLayer() as SVGGElement)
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

  return { layersOf, mergeIssue, flattenIssue, mergeLayers, releaseToLayers, setLayersColor, getLayerColor, setLayersOutline, getLayerOutline, flattenLayers, reverseLayers, collectInNewLayer, setOtherLayersVisible, setOtherLayersLocked }
}
