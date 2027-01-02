// @ts-check
/**
 * commandGates.js — shared `enabled` checks for registry commands (see commands.js).
 * Each gate answers `true`, or the reason the command can't run right now; the reason
 * is shown in the button's tooltip and in `commands.list()`. A gate mirrors the
 * precondition the command's implementation already has (what it silently ignores),
 * so the registry, the buttons and the command sweep agree with what actually happens.
 * @module commandGates
 */
import { classifyClipboardText } from './pasteClipboardText.ts'

export type Gate = (editor: EditorInstance, params?: Record<string, unknown>) => true | string

/** @returns the selected elements (never holes) */
export const selectedOf = (editor: EditorInstance): Element[] => editor.svgCanvas.getSelectedElements().filter(Boolean)

export const needsSelection: Gate = (editor) => selectedOf(editor).length ? true : 'Select something first'

/** Isolate Blending is a group's: at least one group (or link) selected. */
export const needsGroup: Gate = (editor) => selectedOf(editor).some((el) => ['g', 'a'].includes(el.tagName.toLowerCase())) ? true : 'Select a group first'

export const needsOne: Gate = (editor) => selectedOf(editor).length === 1 ? true : 'Select one object'

export const needsTwo: Gate = (editor) => selectedOf(editor).length === 2 ? true : 'Select exactly two shapes'

/** switching the z-order swaps two siblings */
export const needsTwoSiblings: Gate = (editor) => {
  const list = selectedOf(editor)
  if (list.length !== 2) return 'Select exactly two objects'
  return list[0].parentNode === list[1].parentNode ? true : 'Both objects must be in the same layer or group'
}

/** the Pathfinder operations take two or more path-convertible shapes */
export const needsShapes: Gate = (editor) => {
  const list = selectedOf(editor).filter((el) => !el.hasAttribute('data-frame'))
  if (list.length < 2) return 'Select two or more shapes'
  const bad = list.find((el) => ['text', 'image'].includes(el.tagName.toLowerCase()))
  return bad ? 'Text and images can’t be combined' : true
}

/**
 * aligning needs a selection: one object aligns to the page, several to what "Relative to" says. Editing a path's nodes
 * the canvas selects no object, and it is the nodes that align: two or more of them.
 */
export const canAlign: Gate = (editor) => {
  if (editor.svgCanvas.getMode() === 'pathedit') return editor.svgCanvas.pathActions.selectedNodeCount() >= 2 ? true : 'Select two or more nodes'
  return selectedOf(editor).length ? true : 'Select something first'
}

/** distributing spaces three or more objects (or, editing a path's nodes, three or more selected nodes) evenly */
export const canDistribute: Gate = (editor) => {
  if (editor.svgCanvas.getMode() === 'pathedit' && editor.svgCanvas.pathActions.selectedNodeCount() >= 3) return true
  return selectedOf(editor).length >= 3 ? true : 'Select three or more objects'
}

/** Set Clip needs two objects, the lower one able to clip */
export const canClip: Gate = (editor) => {
  const el = selectedOf(editor)
  return el.length === 2 && editor.svgCanvas.clipMask.canClip(el)
    ? true
    : 'Select a shape, text or group over which to clip the object above (an image can only mask)'
}

/** Release works on an element that has a clip path or a mask */
export const hasClipOrMask: Gate = (editor) => {
  const el = selectedOf(editor)
  return el.length === 1 && (el[0].getAttribute('clip-path') || el[0].getAttribute('mask'))
    ? true
    : 'Select a clipped or masked object'
}

/** Edit Mask, Luminance, Invert and View Mask work on one element that has a mask, or on the mask being edited */
export const hasMask: Gate = (editor) => {
  const el = selectedOf(editor)
  return editor.svgCanvas.clipMask.editedMask() || (el.length === 1 && editor.svgCanvas.clipMask.maskOf(el[0])) ? true : 'Select a masked object'
}

/** Make Mask gives one object that has no mask an empty one */
export const canMakeMask: Gate = (editor) => {
  const el = selectedOf(editor)
  return el.length === 1 && !el[0].hasAttribute('mask') ? true : 'Select one object without a mask'
}

/** Draw Inside: one shape art can be drawn inside, or the mode is on (the command then leaves it) */
export const canDrawInside: Gate = (editor) => {
  const el = selectedOf(editor)
  const { drawInside } = editor.svgCanvas
  return drawInside.active() || (el.length === 1 && drawInside.canDrawInside(el[0])) ? true : 'Select one shape or text to draw inside'
}

/** The arrows move the selection, or the selected nodes while a path is being edited */
export const canNudge: Gate = (editor) => editor.svgCanvas.getMode() === 'pathedit' && editor.svgCanvas.pathActions.selectedNodeCount() ? true : needsSelection(editor)

/** Delete also removes nodes while a path is being edited */
export const canDelete: Gate = (editor) => {
  if (editor.svgCanvas.getMode() === 'pathedit') {
    return editor.svgCanvas.pathActions.canDeleteNodes ? true : 'A path needs at least two nodes'
  }
  return needsSelection(editor)
}

/** there is something to select in the current layer (or the open group) */
export const hasObjects: Gate = (editor) => {
  const canvas = editor.svgCanvas
  const scope = canvas.getCurrentGroup() || canvas.getCurrentDrawing().getCurrentLayer()
  return scope && canvas.getVisibleElements(scope).length ? true : 'Nothing to select in this layer'
}

/** Paste needs what a copy / cut left on the clipboard */
/** Something to paste: the system clipboard's text a paste source brought (`params.text`) that a drawing can take, or the editor's own copy. */
export const canPaste: Gate = (editor, params) => {
  if (typeof params?.text === 'string' && classifyClipboardText(params.text)) return true
  try {
    return sessionStorage.getItem(editor.svgCanvas.getClipboardID()) ? true : 'Nothing to paste'
  } catch {
    return 'Nothing to paste'
  }
}

export const canDeleteLayer: Gate = (editor) =>
  editor.svgCanvas.getCurrentDrawing().getNumLayers() > 1 ? true : 'A drawing needs at least one layer'

/** Move Layer Up: the current layer isn't already on top (the last in the document) */
export const canMoveLayerUp: Gate = (editor) => {
  const canvas = editor.svgCanvas
  return canvas.indexCurrentLayer() < canvas.getCurrentDrawing().getNumLayers() - 1 ? true : 'Already the top layer'
}

/** Move Layer Down: the current layer isn't already at the bottom */
export const canMoveLayerDown: Gate = (editor) => editor.svgCanvas.indexCurrentLayer() > 0 ? true : 'Already the bottom layer'

/** rotating by key works on a single object, as the angle field does */
export const canRotate: Gate = (editor) => needsOne(editor) === true ? true : 'Select one object to rotate'
