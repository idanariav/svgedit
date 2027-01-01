/**
 * Layer operations (create/clone/delete/rename/reorder/visibility/lock/merge,
 * move-to-layer, all-layers mode), split out of draw.js. Created per SvgCanvas
 * instance and attached to the canvas; draw.js's `init()` calls this first, so
 * `draw.init(canvas)` still provides every method it did before.
 * @module layer-ops
 * @license MIT
 */

import { copyFilterFor } from './paper-utils.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { removeIds, withChildren, moveNextTo, moveToEnd, setAttrsById, appendIdsTo } from './model/edit.ts'
import { element, text } from './model/node.ts'
import Layer from './layer.ts'
import type { LayerRef } from './layer.ts'
import { isLockedWithin, reparentEdit } from './object-state.ts'
import { warn } from '../common/logger.ts'

/** The members `layer-ops.ts` gives its canvas. */
export interface LayerOpsApi {
  identifyLayers(): void
  indexCurrentLayer(): number
  // Layers / content
  createLayer(name?: string): unknown
  cloneLayer(name?: string): void
  deleteCurrentLayer(): boolean
  setCurrentLayer(name: LayerRef): boolean
  renameCurrentLayer(newName: string): boolean
  setCurrentLayerPosition(newPos: number): boolean
  setLayerVisibility(name: LayerRef, bVisible: boolean): void
  // Layers
  setLayerLocked(layerName: LayerRef, locked: boolean): void
  getLayerLocked(layerName: LayerRef): boolean
  /** Hold a view's own layer locks (Layer mode's Focus), never saved, or drop them (`null`); see `Drawing.setLayerViewLocks`. */
  setLayerViewLocks(locks: ReadonlyMap<LayerRef, boolean> | null): void
  setLayersVisibility(states: Record<string, boolean>): boolean
  setLayersLocked(states: Record<string, boolean>): boolean
  setLayerTemplate(layerName: LayerRef, template: boolean): boolean
  getLayerTemplate(layerName: LayerRef): boolean
  // Layers / document
  setLayerComment(layerName: LayerRef, comment: boolean): void
  getLayerComment(layerName: LayerRef): boolean
  // Layers
  /** Show/dim layers other than the current one (all-layers editing mode). */
  setAllLayersMode(bAllLayers: boolean): void
  getAllLayersMode(): boolean
  moveSelectedToLayer(layerName: LayerRef): boolean
  mergeLayer(): string | null
  mergeAllLayers(): string | null
}

export const createLayerOps = (canvas: SvgCanvas): LayerOpsApi => {
  const svgCanvas = canvas

  /**
   * Updates layer system.
   */
  const identifyLayers = (): void => {
    svgCanvas.leaveContext()
    svgCanvas.getCurrentDrawing().identifyLayers()
  }

  /**
   * get current index
   */
  const indexCurrentLayer = (): number => {
    return svgCanvas.getCurrentDrawing().indexCurrentLayer()
  }

  /**
   * Creates a new top-level layer in the drawing with the given name, sets the current layer
   * to it, and then clears the selection. This function then calls the 'changed' handler.
   * This is an undoable action.
   */
  /**
   * The drawing built a layer group in the DOM; hand it to the model instead (one step), then let the drawing find its layers
   * again, because the renderer shows the model's copy of the group, not the element the drawing built.
   */
  const adoptLayer = (group: SVGGElement, label: string): SVGGElement => {
    const parent = group.parentNode as Element
    const before = group.nextElementSibling
    if (!group.id) group.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    group.remove()
    svgCanvas.insertLooseElements([{ parent, el: group, before }], label)
    const drawing = svgCanvas.getCurrentDrawing()
    drawing.identifyLayers()
    drawing.setCurrentLayer(svgCanvas.getElement(group.id) as Element)
    return drawing.getCurrentLayer() as SVGGElement
  }

  /**
   * Give everything in the copied `layer` its own copy of the filter it wears: a filter is one element's (an effect's
   * region is sized to it, and changing one wearer's blur or shadow would change the other's).
   */
  const ownFilters = (layer: Element): void => {
    for (const el of [layer, ...Array.from(layer.querySelectorAll('[filter]'))]) {
      const filter = svgCanvas.getRefElem(el.getAttribute('filter'))
      if (filter?.localName !== 'filter') continue
      // `{id}_blur`, `{id}_fx`… stays the copy's by its name
      const suffix = /_(blur|fx|shadow|filter)$/.exec(filter.id)?.[0]
      const name = suffix && el.id && !svgCanvas.getElement(el.id + suffix) ? el.id + suffix : svgCanvas.getNextId()
      const copy = copyFilterFor(filter, '', el.id, svgCanvas, name)
      svgCanvas.setElementAttributes('Duplicate Layer', el, { filter: `url(#${copy.id})` })
    }
  }

  const createLayer = (name: string): void => {
    const drawing = svgCanvas.getCurrentDrawing()
    svgCanvas.leaveContext() // what is drawn next goes to the new layer, not into the group that was entered
    const newLayer = adoptLayer(drawing.createLayer(name), 'Create Layer')
    svgCanvas.clearSelection()
    svgCanvas.call('changed', [newLayer])
  }

  /**
   * Creates a new top-level layer in the drawing with the given name, copies all the current layer's contents
   * to it, and then clears the selection. This function then calls the 'changed' handler.
   * This is an undoable action.
   */
  const cloneLayer = (name: string): void => {
  // Clone the current layer and make the cloned layer the new current layer
    let newLayer: SVGGElement | null = null
    svgCanvas.transact('Duplicate Layer', () => {
      const cloned = svgCanvas
        .getCurrentDrawing()
        .cloneLayer(name)
      if (!cloned) return
      newLayer = adoptLayer(cloned, 'Duplicate Layer')
      ownFilters(newLayer)
    })
    if (!newLayer) {
      warn('cloneLayer: no layer returned', null, 'draw')
      return
    }

    svgCanvas.clearSelection()
    svgCanvas.leaveContext()
    svgCanvas.call('changed', [newLayer])
  }

  /**
   * Deletes the current layer from the drawing and then clears the selection. This function
   * then calls the 'changed' handler. This is an undoable action.
   */
  const deleteCurrentLayer = (): boolean => {
    const currentLayer = svgCanvas.getCurrentDrawing().getCurrentLayer()
    if (!currentLayer) {
      warn('deleteCurrentLayer: no current layer', null, 'draw')
      return false
    }
    const drawing = svgCanvas.getCurrentDrawing()
    const parent = currentLayer.parentNode as Element | null
    if (!parent || !currentLayer.id || drawing.getNumLayers() < 2) return false
    // The model drops the layer, the renderer takes it out of the DOM; the drawing then finds its layers again
    svgCanvas.snapshotHistory.edit('Delete Layer', (root) => removeIds(root, [currentLayer.id]))
    drawing.identifyLayers()
    svgCanvas.clearSelection()
    svgCanvas.call('changed', [parent])
    return true
  }

  /**
   * Sets the current layer. If the name is not a valid layer name, then this function returns
   * false. Otherwise it returns true. This is not an undo-able action.
   */
  const setCurrentLayer = (name: LayerRef): boolean => {
    const result = svgCanvas.getCurrentDrawing().setCurrentLayer(name)
    if (result) {
      svgCanvas.leaveContext() // an entered group belongs to the layer being left
      svgCanvas.clearSelection()
    }
    return result
  }

  /**
   * Renames the current layer. If the layer name is not valid (i.e. unique), then this function
   * does nothing and returns `false`, otherwise it returns `true`. This is an undo-able action.
   * be unique among all layer names.
   */
  const renameCurrentLayer = (newName: string): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    const layer = drawing.getCurrentLayer()
    const title = layer?.querySelector(':scope > title')
    const at = layer && svgCanvas.snapshotHistory.pathOf(title ?? layer)
    if (!layer || !at) return false
    const name = newName // a title is text: the serializer does the XML escaping
    if (drawing.hasLayer(name)) return false
    // The model gets the new title text; the drawing then finds its layers again under the new name
    svgCanvas.snapshotHistory.edit('Rename Layer', (root) => withChildren(root, at, (kids) =>
      title ? [text(name)] : [element('title', [], [text(name)]), ...kids])) // an untitled layer gets its title here
    drawing.identifyLayers()
    drawing.setCurrentLayer(name)
    svgCanvas.call('changed', [layer])
    return true
  }

  /**
   * Changes the position of the current layer to the new value. If the new index is not valid,
   * this function does nothing and returns false, otherwise it returns true. This is an
   * undo-able action.
   * 0 and (number of layers - 1)
   */
  const setCurrentLayerPosition = (newPos: number): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    const count = drawing.getNumLayers()
    const old = drawing.indexCurrentLayer()
    const current = drawing.getCurrentLayer()
    if (!current || newPos < 0 || newPos >= count || old < 0 || old === newPos) return false
    const group = (i: number) => drawing.all_layers[i].getGroup() // by position: a loaded file may repeat a name
    const ref = newPos > old ? (newPos < count - 1 ? group(newPos + 1) : null) : group(newPos)
    for (const g of [current, ref]) if (g && !g.id) g.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    svgCanvas.snapshotHistory.edit('Move Layer', (root) => ref ? moveNextTo(root, current.id, ref.id, 'before') : moveToEnd(root, [current.id]))
    drawing.identifyLayers()
    drawing.setCurrentLayer(group(newPos))
    return true
  }

  /**
   * Sets the visibility of the layer. If the layer name is not valid, this function return
   * `false`, otherwise it returns `true`. This is an undo-able action.
   */
  const setLayerVisibility = (layerName: LayerRef, bVisible: boolean): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    const layerGroup = drawing.getLayerByName(layerName)
    if (!layerGroup) {
      warn('setLayerVisibility: layer not found', layerName, 'draw')
      return false
    }
    if (!layerGroup.id) layerGroup.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    const layer = layerGroup
    const display = bVisible ? 'inline' : 'none'
    if (layer.getAttribute('display') !== display) {
      svgCanvas.snapshotHistory.edit('Layer Visibility', (root) => setAttrsById(root, layer.id, { display }))
    }

    if (layer === drawing.getCurrentLayer()) {
      svgCanvas.clearSelection()
      svgCanvas.pathActions.clear()
    }
    // call('changed', [selected]);
    return true
  }

  /**
   * Sets the locked state of the layer. A locked layer keeps its contents but does
   * not receive newly drawn/pasted objects. Returns `true` if applied. Not undo-able.
   */
  const setLayerLocked = (layerName: LayerRef, bLocked: boolean): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    const layer = drawing.setLayerLocked(layerName, bLocked)
    if (!layer) {
      warn('setLayerLocked: layer not found', layerName, 'draw')
      return false
    }
    return true
  }

  /**
   * Returns whether the named layer is locked.
   */
  const getLayerLocked = (layerName: LayerRef): boolean => {
    return svgCanvas.getCurrentDrawing().getLayerLocked(layerName)
  }

  const setLayerViewLocks = (locks: ReadonlyMap<LayerRef, boolean> | null): void => {
    svgCanvas.getCurrentDrawing().setLayerViewLocks(locks)
  }

  /**
   * Sets the comment-layer state of the layer. Returns `true` if applied. Not
   * undo-able.
   */
  const setLayerComment = (layerName: LayerRef, bComment: boolean): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    const layer = drawing.setLayerComment(layerName, bComment)
    if (!layer) {
      warn('setLayerComment: layer not found', layerName, 'draw')
      return false
    }
    return true
  }

  /**
   * Returns whether the named layer is a comment layer.
   */
  const getLayerComment = (layerName: LayerRef): boolean => {
    return svgCanvas.getCurrentDrawing().getLayerComment(layerName)
  }

  /** A key of a batch `states` record: a layer group's id (tells apart layers that share a name), else a layer name. */
  const layerByKey = (key: string): SVGGElement | null => {
    const byId = key ? svgCanvas.getElement(key) : null
    return byId && Layer.isLayer(byId) ? byId as SVGGElement : svgCanvas.getCurrentDrawing().getLayerByName(key)
  }

  /**
   * Sets the visibility of several layers as ONE undo step (an Alt-click on an
   * eye, a drag down the eye column). Layers already in the requested state are
   * skipped. A key is a layer group's id or, failing that, a layer name.
   */
  const setLayersVisibility = (states: Record<string, boolean>): boolean => {
    const todo = Object.entries(states).flatMap(([key, visible]) => {
      const g = layerByKey(key)
      return g && (g.getAttribute('display') !== 'none') !== visible ? [[g, visible] as const] : []
    })
    if (!todo.length) return false
    if (todo.length === 1) return setLayerVisibility(todo[0][0], todo[0][1])
    svgCanvas.transact('Layer Visibility', () => {
      for (const [g, visible] of todo) setLayerVisibility(g, visible)
    })
    return true
  }

  /**
   * Locks or unlocks several layers as ONE undo step (a click on a padlock, an Alt-click, a drag down the
   * lock column). Layers already in the requested state are skipped. (`setLayerLocked` itself stays out of
   * the history: Focus mode and templates lock layers as a view state.)
   */
  const setLayersLocked = (states: Record<string, boolean>): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    const todo = Object.entries(states).flatMap(([key, locked]) => {
      const g = layerByKey(key)
      return g && drawing.getLayerLocked(g) !== locked ? [[g, locked] as const] : []
    })
    if (!todo.length) return false
    svgCanvas.transact('Lock Layer', () => {
      for (const [g, locked] of todo) setLayerLocked(g, locked)
    })
    return true
  }

  /**
   * Makes a comment layer a tracing template (dimmed, locked, its objects cannot
   * be selected, never exported) or turns that off. Turning it on also shows the
   * layer (undo-able). Only comment layers can be templates.
   */
  const setLayerTemplate = (layerName: LayerRef, bTemplate: boolean): boolean => {
    const drawing = svgCanvas.getCurrentDrawing()
    if (!drawing.setLayerTemplate(layerName, bTemplate)) return false
    if (bTemplate && (drawing.getLayerByName(layerName) as SVGGElement).getAttribute('display') === 'none') {
      setLayerVisibility(layerName, true)
    }
    return true
  }

  /**
   * Returns whether the named layer is a tracing template.
   */
  const getLayerTemplate = (layerName: LayerRef): boolean => svgCanvas.getCurrentDrawing().getLayerTemplate(layerName)

  /**
   * Sets whether every layer is simultaneously selectable ("All Layers" mode)
   * instead of just the current layer. Does not change which layer new/pasted
   * content lands on. Not undo-able (a transient view/selection state).
   */
  const setAllLayersMode = (bAllLayers: boolean): void => {
    svgCanvas.getCurrentDrawing().setAllLayersMode(bAllLayers)
  }

  /**
   * Returns whether "All Layers" selection mode is on.
   */
  const getAllLayersMode = (): boolean => {
    return svgCanvas.getCurrentDrawing().getAllLayersMode()
  }

  /**
   * Moves the selected elements to layerName. If the name is not a valid layer name, then `false`
   * is returned. Otherwise it returns `true`. This is an undo-able action.
   */
  const moveSelectedToLayer = (layerName: LayerRef): boolean => {
    // find the layer
    const drawing = svgCanvas.getCurrentDrawing()
    const layer = drawing.getLayerByName(layerName)
    if (!layer) {
      return false
    }

    // a locked layer takes nothing in (a move honours the lock a new object is only redirected by)
    // nor does a hidden one: the object would vanish into it
    if (drawing.getLayerLocked(layer) || isLockedWithin(layer) || !drawing.getLayerVisibility(layerName)) {
      warn('moveSelectedToLayer: the layer is locked or hidden', null, 'draw')
      return false
    }
    if (!layer.id) layer.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    const ids: string[] = []
    const moved: Array<{ el: Element, to: Element }> = []
    const selElems = svgCanvas.getSelectedElements()
    for (let i = selElems.length - 1; i >= 0; i--) {
      const elem = selElems[i]
      if (elem?.id && elem.parentNode && elem.parentNode !== layer) {
        ids.push(elem.id)
        moved.push({ el: elem, to: layer })
      }
    }
    if (!ids.length) {
      warn('moveSelectedToLayer: no elements moved', null, 'draw')
      return false
    }
    // the layer (or the group the element left) may have a transform the other does not: the element stays where it is drawn
    svgCanvas.transact('Move Elements to Layer', () => {
      reparentEdit(svgCanvas, 'Move Elements to Layer', moved, (root) => appendIdsTo(root, layer.id, ids))
    })
    return true
  }

  /** Merge the current layer into the one below it, which becomes current. Returns why it cannot, or null. */
  const mergeLayer = (): string | null => {
    const drawing = svgCanvas.getCurrentDrawing()
    const cur = drawing.getCurrentLayer()
    const index = drawing.indexCurrentLayer()
    if (!cur || index < 1) return null
    // the layer below, not the element before: a <defs> or <style> may sit between two layers
    const prev = drawing.all_layers[index - 1].getGroup()
    const issue = svgCanvas.mergeIssue([prev, cur], prev)
    if (!issue) svgCanvas.mergeLayers([prev, cur], prev)
    return issue
  }

  /** Merge every layer into the bottom one. Comment layers stay as they are: their notes are not art. Returns why it cannot, or null. */
  const mergeAllLayers = (): string | null => {
    const drawing = svgCanvas.getCurrentDrawing()
    const art = (drawing.all_layers as Array<{ getGroup(): SVGGElement, isCommentLayer(): boolean }>)
      .filter((l) => !l.isCommentLayer()).map((l) => l.getGroup())
    // with no refs, `mergeLayers` would take the selection's layers, comment layers among them
    if (art.length < 2) return null
    const issue = svgCanvas.mergeIssue(art)
    if (!issue) svgCanvas.transact('Merge all Layers', () => { svgCanvas.mergeLayers(art) })
    return issue
  }

  return {
    identifyLayers,
    indexCurrentLayer,
    createLayer,
    cloneLayer,
    deleteCurrentLayer,
    setCurrentLayer,
    renameCurrentLayer,
    setCurrentLayerPosition,
    setLayerVisibility,
    setLayerLocked,
    getLayerLocked,
    setLayerViewLocks,
    setLayersVisibility,
    setLayersLocked,
    setLayerTemplate,
    getLayerTemplate,
    setLayerComment,
    getLayerComment,
    setAllLayersMode,
    getAllLayersMode,
    moveSelectedToLayer,
    mergeLayer,
    mergeAllLayers
  }
}
