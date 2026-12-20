/**
 * Layer operations (create/clone/delete/rename/reorder/visibility/lock/merge,
 * move-to-layer, all-layers mode), split out of draw.js. Created per SvgCanvas
 * instance and attached to the canvas; draw.js's `init()` calls this first, so
 * `draw.init(canvas)` still provides every method it did before.
 * @module layer-ops
 * @license MIT
 */

import type SvgCanvas from '../svgcanvas.ts'
import HistoryRecordingService from './historyrecording.js'
import { toXml } from './encoding-utils.ts'
import { removeIds, withChildren, moveNextTo, moveToEnd, setAttrsById, appendIdsTo, mergeInto } from './model/edit.ts'
import { text } from './model/node.ts'
import Layer from './layer.ts'
import type { LayerRef } from './layer.ts'
import { isLockedWithin, keepingPlace } from './object-state.ts'
import { warn } from '../common/logger.ts'

type HrService = InstanceType<typeof HistoryRecordingService>

/**
 * Get a HistoryRecordingService.
 * @param hrService - if exists, return it instead of creating a new service.
 */
const historyRecordingService = (svgCanvas: SvgCanvas, hrService?: HrService): HrService => {
  // (the canvas types describe its undo manager narrowly; the service wants the history module's class)
  return hrService || new HistoryRecordingService(svgCanvas.undoMgr as ConstructorParameters<typeof HistoryRecordingService>[0])
}

/** The members `layer-ops.ts` gives its canvas. */
export interface LayerOpsApi {
  identifyLayers(): void
  indexCurrentLayer(): number
  // Layers / content
  createLayer(name?: string, hrService?: unknown): unknown
  cloneLayer(name?: string, hrService?: unknown): void
  deleteCurrentLayer(): boolean
  setCurrentLayer(name: LayerRef): boolean
  renameCurrentLayer(newName: string): boolean
  setCurrentLayerPosition(newPos: number): boolean
  setLayerVisibility(name: LayerRef, bVisible: boolean): void
  // Layers
  setLayerLocked(layerName: LayerRef, locked: boolean): void
  getLayerLocked(layerName: LayerRef): boolean
  /** Hold a view's own layer locks (Layer mode's Focus), never saved, or drop them (`null`); see `Drawing.setLayerViewLocks`. */
  setLayerViewLocks(locks: Record<string, boolean> | null): void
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
  moveSelectedToLayer(layerName: LayerRef): void
  mergeLayer(hrService?: unknown): void
  mergeAllLayers(hrService?: unknown): void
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
    const name = svgCanvas.getCurrentDrawing().getCurrentLayerName()
    if (!group.id) group.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    group.remove()
    svgCanvas.insertLooseElements([{ parent, el: group, before }], label)
    const drawing = svgCanvas.getCurrentDrawing()
    drawing.identifyLayers()
    drawing.setCurrentLayer(name as string)
    return drawing.getCurrentLayer() as SVGGElement
  }

  const createLayer = (name: string, hrService?: HrService): void => {
    const drawing = svgCanvas.getCurrentDrawing()
    const made = drawing.createLayer(name, hrService ? historyRecordingService(svgCanvas, hrService) : (null as never))
    const newLayer = hrService ? made : adoptLayer(made, 'Create Layer')
    svgCanvas.clearSelection()
    svgCanvas.call('changed', [newLayer])
  }

  /**
   * Creates a new top-level layer in the drawing with the given name, copies all the current layer's contents
   * to it, and then clears the selection. This function then calls the 'changed' handler.
   * This is an undoable action.
   */
  const cloneLayer = (name: string, hrService?: HrService): void => {
  // Clone the current layer and make the cloned layer the new current layer
    const cloned = svgCanvas
      .getCurrentDrawing()
      .cloneLayer(name, hrService ? historyRecordingService(svgCanvas, hrService) : (null as never))
    const newLayer = cloned && !hrService ? adoptLayer(cloned, 'Duplicate Layer') : cloned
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
    const result = svgCanvas.getCurrentDrawing().setCurrentLayer(typeof name === 'string' ? toXml(name) : name)
    if (result) {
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
    const at = title && svgCanvas.snapshotHistory.pathOf(title)
    if (!layer || !at) return false
    const name = toXml(newName)
    if (drawing.hasLayer(name)) return false
    // The model gets the new title text; the drawing then finds its layers again under the new name
    svgCanvas.snapshotHistory.edit('Rename Layer', (root) => withChildren(root, at, () => [text(name)]))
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
    const group = (i: number) => drawing.getLayerByName(drawing.getLayerName(i)) as Element
    const ref = newPos > old ? (newPos < count - 1 ? group(newPos + 1) : null) : group(newPos)
    for (const g of [current, ref]) if (g && !g.id) g.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    const name = drawing.getCurrentLayerName()
    svgCanvas.snapshotHistory.edit('Move Layer', (root) => ref ? moveNextTo(root, current.id, ref.id, 'before') : moveToEnd(root, [current.id]))
    drawing.identifyLayers()
    drawing.setCurrentLayer(name)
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

  const setLayerViewLocks = (locks: Record<string, boolean> | null): void => {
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
    if (drawing.getLayerLocked(layer) || isLockedWithin(layer)) {
      warn('moveSelectedToLayer: the layer is locked', null, 'draw')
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
      keepingPlace(moved, () => svgCanvas.snapshotHistory.edit('Move Elements to Layer', (root) => appendIdsTo(root, layer.id, ids)))
    })
    return true
  }

  /** Merge the current layer into the one below it (through the model); the one below becomes current. */
  const mergeOne = (): void => {
    const drawing = svgCanvas.getCurrentDrawing()
    const cur = drawing.getCurrentLayer()
    const prev = cur?.previousElementSibling
    const index = drawing.indexCurrentLayer()
    if (!cur || !prev || index < 1) return
    const prevName = drawing.getLayerName(index - 1)
    for (const g of [cur, prev]) if (!g.id) g.id = svgCanvas.getNextId('layer') // the model addresses elements by id
    const objects = Array.from(cur.children).filter((c) => c.localName !== 'title').map((el) => ({ el, to: prev }))
    svgCanvas.transact('Merge Layer', () => {
      keepingPlace(objects, () => svgCanvas.snapshotHistory.edit('Merge Layer', (root) => mergeInto(root, cur.id, prev.id)))
    })
    drawing.identifyLayers()
    drawing.setCurrentLayer(prevName)
  }

  const mergeLayer = (hrService?: HrService): void => {
    if (hrService) svgCanvas.getCurrentDrawing().mergeLayer(hrService)
    else mergeOne()
    svgCanvas.clearSelection()
    svgCanvas.leaveContext()
    svgCanvas.changeSvgContent()
  }

  const mergeAllLayers = (hrService?: HrService): void => {
    const drawing = svgCanvas.getCurrentDrawing()
    if (hrService) drawing.mergeAllLayers(hrService)
    else {
      svgCanvas.transact('Merge all Layers', () => {
        drawing.setCurrentLayer(drawing.getLayerName(drawing.getNumLayers() - 1))
        while (drawing.getNumLayers() > 1) mergeOne()
      })
    }
    svgCanvas.clearSelection()
    svgCanvas.leaveContext()
    svgCanvas.changeSvgContent()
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
