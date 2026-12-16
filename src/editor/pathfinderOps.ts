// pathfinderOps.ts — The Pathfinder operations as the editor lists them (command id, panel value, canvas method), and the notice shown when one does nothing.
/* globals seAlert */

/** One Pathfinder operation: its command is `bool_<id>`, the Combine list's value is `<id>`, `method` is the `svgCanvas.booleanOps` call. */
export const BOOL_OPS = [
  { id: 'union', method: 'union' },
  { id: 'intersect', method: 'intersect' },
  { id: 'subtract', method: 'subtract' },
  { id: 'exclude', method: 'exclude' },
  { id: 'divide', method: 'divide' },
  { id: 'trim', method: 'trim' },
  { id: 'merge', method: 'merge' },
  { id: 'crop', method: 'crop' },
  { id: 'minus_back', method: 'minusBack' }
] as const

export type BoolOpId = typeof BOOL_OPS[number]['id']

/**
 * Run a Pathfinder operation on the selection; when it does nothing, say why (an operation that fails without a word
 * looks like a click that did not register).
 * @returns whether it changed the drawing
 */
export const runBoolOp = (editor: EditorInstance, id: string): boolean => {
  const op = BOOL_OPS.find((o) => o.id === id)
  if (!op) return false
  const outcome = editor.svgCanvas.booleanOps[op.method]()
  if (outcome.ok !== false) return true
  seAlert(editor.i18next.t(`notification.pathfinder_${outcome.reason.replace('-', '_')}`))
  return false
}
