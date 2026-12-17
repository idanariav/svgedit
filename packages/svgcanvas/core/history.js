// @ts-check
/**
 * The undo stack and the entries on it.
 *
 * Undo and redo are model snapshots (core/snapshot-history.ts): each entry here records that a step landed and what to
 * call it, and the snapshot taken when it landed is what undo shows again. So the command types carry no old values and
 * do nothing when undone; they exist for their label (`getText()`), for `isEmpty()` (a batch nobody added to is not
 * pushed) and for the debug log (`type()`). A command that changes no element at all (the canvas background is a
 * preference) sets `domless` and brings its own `apply` / `unapply`, which the stack runs instead of a snapshot step.
 * @module history
 * @license MIT
 * @copyright 2010 Jeff Schiller
 */
import { DEFAULT_LIMITS, canCoalesce, historyBytes, mergeEntries, nextSerial, planTrim } from './history-entry.ts'

// Attributes that affect an element's bounding box. Only these require
// recalculating the rotation center when changed.
export const BBOX_AFFECTING_ATTRS = new Set([
  'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'd', 'points',
  // the box of an area text (core/text-rows.js)
  'se:wrap-width', 'se:wrap-height'
])

/**
 * Base class for entries.
 */
export class Command {
  /**
  * @returns {string}
  */
  getText () {
    return /** @type {any} */ (this).text
  }

  /**
   * What a `domless` command does when applied (redo). Entries that are undone by snapshot never run this.
   * @param {any} _handler unused (kept for the callers that pass one)
   * @param {(handler?: any) => void} applyFunction
   * @returns {void}
  */
  apply (_handler, applyFunction) {
    applyFunction?.(null)
  }

  /**
   * What a `domless` command does when undone.
   * @param {any} _handler unused (kept for the callers that pass one)
   * @param {() => void} unapplyFunction
   * @returns {void}
  */
  unapply (_handler, unapplyFunction) {
    unapplyFunction?.()
  }

  /**
   * @returns {Element[]} Array with element associated with this command
   * This function needs to be surcharged if multiple elements are returned.
  */
  elements () {
    const { elem } = /** @type {any} */ (this)
    return elem ? [elem] : []
  }

  /**
    * @returns {string} String with element associated with this command
  */
  type () {
    return this.constructor.name
  }
}

/**
 * An element had its DOM position changed.
*/
export class MoveElementCommand extends Command {
  /**
  * @param {Element} elem - The DOM element that was moved
  * @param {Node|null} _oldNextSibling - unused: the snapshot knows where it was
  * @param {Node|null} _oldParent - unused
  * @param {string} [text] - An optional string visible to user related to this change
  */
  constructor (elem, _oldNextSibling, _oldParent, text) {
    super()
    this.elem = elem
    this.text = text ? `Move ${elem.tagName} to ${text}` : `Move ${elem.tagName}`
  }
}

/**
 * An element was inserted.
*/
export class InsertElementCommand extends Command {
  /**
  * @param {Element} elem - The new element
  * @param {string} [text] - An optional string visible to user related to this change
  */
  constructor (elem, text) {
    super()
    this.elem = elem
    this.text = text || `Create ${elem.tagName}`
  }
}

/**
 * An element was removed.
*/
export class RemoveElementCommand extends Command {
  /**
  * @param {Element} elem - The removed element
  * @param {Node|null} _oldNextSibling - unused
  * @param {Node|null} _oldParent - unused
  * @param {string} [text] - An optional string visible to user related to this change
  */
  constructor (elem, _oldNextSibling, _oldParent, text) {
    super()
    this.elem = elem
    this.text = text || `Delete ${elem.tagName}`
  }
}

/**
 * An element had attributes (or its text) changed.
*/
export class ChangeElementCommand extends Command {
  /**
  * @param {Element} elem - The DOM element that was changed
  * @param {Record<string, any>} attrs - The attributes that changed, with the values they had before (informational)
  * @param {string} [text] - An optional string visible to user related to this change
  */
  constructor (elem, attrs, text) {
    super()
    this.elem = elem
    this.text = text ? `Change ${elem.tagName} ${text}` : `Change ${elem.tagName}`
    this.oldValues = attrs
  }
}

/**
 * Several entries that are one step.
*/
export class BatchCommand extends Command {
  /**
  * @param {string} [text] - An optional string visible to user related to this batch
  */
  constructor (text) {
    super()
    this.text = text || 'Batch Command'
    this.stack = /** @type {any[]} */ ([])
  }

  /**
   * Run by a `domless` batch only.
   * @param {any} handler
   */
  apply (handler) {
    this.stack.forEach((stackItem) => stackItem && stackItem.apply(handler))
  }

  /**
   * Run by a `domless` batch only.
   * @param {any} handler
   */
  unapply (handler) {
    [...this.stack].reverse().forEach((stackItem) => stackItem && stackItem.unapply(handler))
  }

  /**
   * @returns {Element[]} The elements of every entry, without repeats
   */
  elements () {
    const elems = /** @type {Element[]} */ ([])
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (!this.stack[i]) continue
      for (const el of this.stack[i].elements()) if (!elems.includes(el)) elems.push(el)
    }
    return elems
  }

  /**
   * @param {any} cmd - The entry to add
   * @returns {void}
   */
  addSubCommand (cmd) {
    console.assert(cmd !== null, 'cmd should not be null')
    this.stack.push(cmd)
  }

  /**
   * @returns {boolean} Whether nothing was added
   */
  isEmpty () {
    return !this.stack.length
  }
}

/**
 * A step that is only a name: the snapshot is what undo shows, so nothing else needs recording. What `UndoManager#record`
 * (and a transaction's commit, and a step written through the model) pushes; the command types above are for the code
 * that still builds a batch by hand.
 */
export class StepCommand extends Command {
  /**
   * @param {string} label - What the step is called
   * @param {() => Element[]} [elements] - The elements the step changed, asked for only while the debug log is on
   */
  constructor (label, elements) {
    super()
    this.text = label
    if (elements) this.elements = elements
  }

  /**
   * @returns {boolean} A step is only pushed when it happened
   */
  isEmpty () {
    return false
  }
}

/**
 * Marker for nodes that live inside `#svgcontent` without being document
 * content (previews, overlays). A snapshot never holds them or their subtrees,
 * and undo/redo leaves them where they are.
 */
export const EPHEMERAL_ATTR = 'data-se-ephemeral'

/**
 * @param {Node} node
 * @returns {boolean} whether `node` is, or sits inside, an ephemeral element
 */
export const isEphemeral = (node) => {
  const el = node.nodeType === 1 ? /** @type {Element} */ (node) : node.parentElement
  return Boolean(el?.closest(`[${EPHEMERAL_ATTR}]`))
}

// `Command#type()` reads `constructor.name`, which a minifier renames (the production bundle turned
// `ChangeElementCommand` into `Ao`). Pin the names so the debug log and the source agree.
for (const [name, cls] of [
  ['MoveElementCommand', MoveElementCommand],
  ['InsertElementCommand', InsertElementCommand],
  ['RemoveElementCommand', RemoveElementCommand],
  ['ChangeElementCommand', ChangeElementCommand],
  ['BatchCommand', BatchCommand],
  ['StepCommand', StepCommand]
]) {
  Object.defineProperty(cls, 'name', { value: name, configurable: true })
}

/**
 * The undo stack: one `HistoryEntry` (`history-entry.ts`) per step, in the order they landed, and where the drawing stands
 * among them. The drawing at each step is the snapshot at the same index (`snapshot-history.ts`); the entry holds what the
 * snapshot does not: the step's name, serial number, selection before and after, memory cost and coalescing key.
 *
 * What bounds the stack, what folds steps together and how a view lists it live here, as do the ways to move through it
 * (`undo`, `redo`, `jumpTo`). Every change is announced to `onChange`, so a view follows the stack without polling.
 */
export class UndoManager {
  constructor () {
    this.undoStackPointer = 0
    /** @type {import('./history-entry.ts').HistoryEntry[]} */
    this.undoStack = []
    /** Debug hook: called after every command lands on the stack (see undo.js). @type {?((cmd: any) => void)} */
    this.onPush = null
    /** Called after the stack was cleared (the snapshot history starts again from the drawing as it is). @type {?(() => void)} */
    this.onReset = null
    /** Called once a step has landed, after it was folded into the one before it or the oldest steps were let go. @type {?((entry: import('./history-entry.ts').HistoryEntry) => void)} */
    this.onLanded = null
    /** Called after the stack or where the drawing stands in it changed. @type {?((kind: 'push'|'undo'|'redo'|'jump'|'reset'|'merge'|'trim') => void)} */
    this.onChange = null
    /** Undo and redo as model snapshots: `step (count)` shows the drawing after `count` commands, see snapshot-history.ts. @type {?import('./snapshot-history.ts').SnapshotHistory} */
    this.snapshots = null
    /** What is selected, by id, and how to select ids again (undo and redo bring the selection back with the drawing). @type {?{ ids: () => string[], restore: (ids: string[]) => void }} */
    this.selection = null
    /** How many steps are kept, how much memory they may take, and how long a step stays open to its like. */
    this.limits = { ...DEFAULT_LIMITS }
    /** @type {?string} */
    this._coalesceKey = null

    // this is the stack that stores the original values, the elements
    // and the attribute name for begin/finish
    this.undoChangeStackPointer = -1
    this.undoableChangeStack = /** @type {any[]} */ ([])
  }

  /**
   * Change the limits (`maxSteps`, `maxBytes`, `coalesceMs`) and let go of the steps that no longer fit.
   * @param {Partial<import('./history-entry.ts').HistoryLimits>} limits
   * @returns {void}
   */
  setLimits (limits) {
    for (const key of /** @type {const} */ (['maxSteps', 'maxBytes', 'coalesceMs'])) {
      const value = Number(limits[key])
      if (limits[key] !== undefined && Number.isFinite(value) && value >= 0) this.limits[key] = value
    }
    if (this.trim()) this.onChange?.('trim')
  }

  /**
  * Resets the undo stack, effectively clearing the undo/redo history.
  * @returns {void}
  */
  resetUndoStack () {
    this.undoStack = []
    this.undoStackPointer = 0
    this.onReset?.()
    this.onChange?.('reset')
  }

  /**
  * @returns {number} Current size of the undo history stack
  */
  getUndoStackSize () {
    return this.undoStackPointer
  }

  /**
  * @returns {number} Current size of the redo history stack
  */
  getRedoStackSize () {
    return this.undoStack.length - this.undoStackPointer
  }

  /**
  * @returns {string} String associated with the next undo command
  */
  getNextUndoCommandText () {
    return this.undoStackPointer > 0 ? this.undoStack[this.undoStackPointer - 1].label : ''
  }

  /**
  * @returns {string} String associated with the next redo command
  */
  getNextRedoCommandText () {
    return this.undoStackPointer < this.undoStack.length ? this.undoStack[this.undoStackPointer].label : ''
  }

  /**
  * @returns {any} The command an undo would take back, or undefined
  */
  topCommand () {
    return this.undoStack[this.undoStackPointer - 1]?.cmd
  }

  /**
   * The steps, oldest first, and how many of them are applied: what a history view lists (row 0 is the drawing as it was
   * first shown, row `i + 1` the drawing after step `i`; `pointer` is the row that is showing).
   * @returns {{ steps: readonly import('./history-entry.ts').HistoryEntry[], pointer: number }}
   */
  getHistory () {
    return { steps: this.undoStack, pointer: this.undoStackPointer }
  }

  /**
   * A number that changes whenever the steps or where the drawing stands in them does (the serial of the newest applied step,
   * and of the one a redo would apply), so a view can tell its rows are current without comparing them.
   * @returns {string}
   */
  revision () {
    return `${this.undoStack[this.undoStackPointer - 1]?.serial ?? 0}:${this.undoStack[this.undoStackPointer]?.serial ?? 0}:${this.undoStack.length}`
  }

  /**
   * What the steps keep in memory, estimated (bytes); what the limit `maxBytes` is measured against.
   * @returns {number}
   */
  getHistoryBytes () {
    return historyBytes(this.undoStack, this.undoStackPointer)
  }

  /**
  * Forget the commands that could be redone (a step taken back that should leave no trace).
  * @returns {void}
  */
  discardRedo () {
    this.undoStack.length = this.undoStackPointer
    this.onChange?.('trim')
  }

  /**
   * Run `fn` so the steps it records fold into the one before them when that one has the same `key`, was taken on the same
   * selection and landed within `limits.coalesceMs`: nudging with the arrow keys, stepping a field, scrubbing a slider are one
   * step each burst, however many events they take. Not when there is something to redo.
   * @template T
   * @param {string} key - what kind of step it is; steps with other keys never fold
   * @param {() => T} fn
   * @returns {T}
   */
  coalesce (key, fn) {
    const before = this._coalesceKey
    this._coalesceKey = `${key}|${(this.selection?.ids() ?? []).join(',')}`
    try {
      return fn()
    } finally {
      this._coalesceKey = before
    }
  }

  /**
  * The top command takes in the one below it: they become one step, from the drawing before both to the drawing after
  * both (the steps of a field taken in a row, `se-spin-input`). Not when there is something to redo, or a command that
  * runs itself (`domless`).
  * @returns {boolean} whether they were merged
  */
  mergeTop () {
    const n = this.undoStackPointer
    if (n < 2 || n < this.undoStack.length || this.undoStack[n - 1].cmd.domless || this.undoStack[n - 2].cmd.domless) return false
    const [top] = this.undoStack.splice(n - 1, 1)
    mergeEntries(this.undoStack[n - 2], top)
    this.undoStackPointer--
    this.snapshots?.mergeTop()
    this.onChange?.('merge')
    return true
  }

  /**
   * Let go of the oldest steps that do not fit the limits.
   * @returns {number} how many went
   */
  trim () {
    const n = planTrim(this.undoStack, this.undoStackPointer, this.limits)
    if (!n) return 0
    this.undoStack.splice(0, n)
    this.undoStackPointer -= n
    this.snapshots?.dropOldest?.(n)
    return n
  }

  /**
   * A step has been taken back or redone: the selection comes back with the drawing, and views are told.
   * @param {'undo'|'redo'|'jump'} kind
   * @param {string[]} ids
   * @param {boolean} restore - whether the drawing changed (a command that changes no element leaves the selection)
   */
  _moved (kind, ids, restore) {
    this.snapshots?.takeBaselineSelection?.()
    if (restore) this.selection?.restore(ids)
    this.onChange?.(kind)
  }

  /**
  * Performs an undo step.
  * @returns {void}
  */
  undo () {
    if (this.undoStackPointer > 0) {
      const entry = this.undoStack[--this.undoStackPointer]
      // a command that changes no element (the canvas background is a preference) is not in a snapshot: it runs itself
      if (entry.cmd.domless) entry.cmd.unapply?.(null)
      else this.snapshots?.step(this.undoStackPointer)
      this._moved('undo', entry.selectionBefore, !entry.cmd.domless)
    }
  }

  /**
  * Performs a redo step.
  * @returns {void}
  */
  redo () {
    if (this.undoStackPointer < this.undoStack.length && this.undoStack.length > 0) {
      const entry = this.undoStack[this.undoStackPointer++]
      if (entry.cmd.domless) entry.cmd.apply?.(null)
      else this.snapshots?.step(this.undoStackPointer)
      this._moved('redo', entry.selectionAfter, !entry.cmd.domless)
    }
  }

  /**
   * Show the drawing as it was after `count` steps (0: before the first), in one patch however many steps that is.
   * @param {number} count
   * @returns {boolean} whether the drawing moved
   */
  jumpTo (count) {
    const target = Math.max(0, Math.min(Math.trunc(count), this.undoStack.length))
    const from = this.undoStackPointer
    if (!Number.isFinite(target) || target === from) return false
    const undoing = target < from
    let changed = false
    if (undoing) {
      for (let i = from - 1; i >= target; i--) {
        const { cmd } = this.undoStack[i]
        if (cmd.domless) cmd.unapply?.(null)
        else changed = true
      }
    } else {
      for (let i = from; i < target; i++) {
        const { cmd } = this.undoStack[i]
        if (cmd.domless) cmd.apply?.(null)
        else changed = true
      }
    }
    this.undoStackPointer = target
    if (changed) this.snapshots?.step(target)
    this._moved('jump', undoing ? this.undoStack[target].selectionBefore : this.undoStack[target - 1].selectionAfter, changed)
    return true
  }

  /**
   * A step landed: push it under `label`. The way to record a step; the drawing is already what the step made it, and the
   * snapshot (not the entry) is what undo brings back.
   * @param {string} label
   * @param {() => Element[]} [elements] - The elements the step changed (for the debug log)
   * @returns {void}
   */
  record (label, elements) {
    this.addCommandToHistory(new StepCommand(label, elements))
  }

  /**
  * Adds a command object to the undo history stack. Prefer `record(label)`: a command object carries nothing but its label.
  * @param {Command} cmd - The command object to add
  * @returns {void}
  */
  addCommandToHistory (cmd) {
    // if our stack pointer is not at the end, then we have to remove
    // all commands after the pointer and insert the new command
    if (this.undoStackPointer < this.undoStack.length && this.undoStack.length > 0) {
      this.undoStack = this.undoStack.splice(0, this.undoStackPointer)
    }
    const after = this.selection?.ids() ?? []
    /** @type {import('./history-entry.ts').HistoryEntry} */
    const entry = {
      serial: nextSerial(),
      label: cmd.getText(),
      // what was selected when the action began (the snapshot history noted it), else what is selected now
      selectionBefore: this.snapshots?.takeBaselineSelection?.() ?? after,
      selectionAfter: after,
      bytes: 0,
      nextBytes: 0,
      coalesceKey: this._coalesceKey,
      time: Date.now(),
      cmd
    }
    this.undoStack.push(entry)
    this.undoStackPointer = this.undoStack.length
    this.onPush?.(cmd)
    const cost = this.snapshots?.pushed?.(this.undoStackPointer)
    if (cost) { entry.bytes = cost.dropped; entry.nextBytes = cost.added }
    const prev = this.undoStack[this.undoStackPointer - 2]
    if (canCoalesce(prev, entry, this.limits.coalesceMs, false)) this.mergeTop()
    this.trim()
    this.onLanded?.(this.undoStack[this.undoStackPointer - 1])
    this.onChange?.('push')
  }

  /**
  * This function tells the canvas to remember the old values of the
  * `attrName` attribute for each element sent in.  The elements and values
  * are stored on a stack, so the next call to `finishUndoableChange()` will
  * pop the elements and old values off the stack, gets the current values
  * from the DOM and uses all of these to construct the undo-able command.
  * @param {string} attrName - The name of the attribute being changed
  * @param {Element[]} elems - Array of DOM elements being changed
  * @returns {void}
  */
  beginUndoableChange (attrName, elems) {
    this.snapshots?.baseline()
    const p = ++this.undoChangeStackPointer
    let i = elems.length
    const oldValues = new Array(i); const elements = new Array(i)
    while (i--) {
      const elem = elems[i]
      if (!elem) { continue }
      elements[i] = elem
      oldValues[i] = elem.getAttribute(attrName)
    }
    this.undoableChangeStack[p] = {
      attrName,
      oldValues,
      elements
    }
  }

  /**
  * This function returns a `BatchCommand` object which summarizes the
  * change since `beginUndoableChange` was called.  The command can then
  * be added to the command history.
  * @returns {BatchCommand} Batch command object with resulting changes
  */
  finishUndoableChange () {
    const p = this.undoChangeStackPointer--
    const changeset = this.undoableChangeStack[p]
    const { attrName } = changeset
    const batchCmd = new BatchCommand(`Change ${attrName}`)
    let i = changeset.elements.length
    while (i--) {
      const elem = changeset.elements[i]
      if (!elem) { continue }
      /** @type {Record<string, any>} */
      const changes = {}
      changes[attrName] = changeset.oldValues[i]
      if (changes[attrName] !== elem.getAttribute(attrName)) {
        batchCmd.addSubCommand(new ChangeElementCommand(elem, changes, attrName))
      }
    }
    this.undoableChangeStack[p] = null
    return batchCmd
  }
}
