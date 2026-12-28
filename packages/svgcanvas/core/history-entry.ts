/**
 * One undo step, and the rules that decide how many are kept.
 *
 * An entry is what the history knows about a step: its name, a serial number no other step takes, the selection before and
 * after it (undo and redo show it again), what it costs in memory, and whether a step like it may fold into the one before
 * it. The drawing itself is not here: that is the snapshot (`snapshot-history.ts`), at the same index.
 *
 * The functions are pure so the policy is testable without a canvas: `planTrim` says how many of the oldest steps go to
 * stay inside the limits, `canCoalesce` whether a step folds into the one before it.
 *
 * VectorCraft `crates/engine/src/history.rs` (`HistoryEntry`, `History::trim`), MIT OR Apache-2.0.
 * @module history-entry
 * @license MIT
 */

/** What an entry's command object gives the history (the command types in `history.js` carry little more than a label). */
export interface EntryCommand {
  getText(): string
  type?(): string
  elements?(): Element[]
  /** A command that changes no element (the canvas background is a preference) runs itself instead of a snapshot step. */
  domless?: boolean
  /** The `domless` parts of a step that also changed the drawing (a transaction's): they run with its snapshot. */
  beside?: EntryCommand[]
  apply?(handler: unknown, applyFunction?: () => void): void
  unapply?(handler: unknown, unapplyFunction?: () => void): void
}

export interface HistoryEntry {
  /** A number no other step takes (it only grows), so a view can tell its rows from the history's without comparing labels. */
  serial: number
  /** The step's name as the canvas gave it (English); the editor shows it translated (`stepName`, `src/editor/historyLabels.ts`). */
  label: string
  /** The ids of what was selected when the step began (undoing it selects these again). */
  selectionBefore: string[]
  /** The ids of what was selected when the step landed (redoing it selects these again). */
  selectionAfter: string[]
  /** About what the history keeps because of this step while it can be undone (what its snapshot does not share with the next). */
  bytes: number
  /** The same while it can be redone (what its snapshot adds to the one before). */
  nextBytes: number
  /** Steps with the same key, taken in a row on the same selection, are one (`canCoalesce`). */
  coalesceKey: string | null
  /** When the step landed, or last took one in (`Date.now()`). */
  time: number
  cmd: EntryCommand
}

let serials = 0

/** The serial the next step takes. */
export const nextSerial = (): number => ++serials

export interface HistoryLimits {
  /** The most steps kept to undo; 0 is no limit. */
  maxSteps: number
  /** About the most memory the steps keep, in bytes; 0 is no limit. */
  maxBytes: number
  /** How long a step stays open to the next one with its key, in ms. */
  coalesceMs: number
}

/** The steps always kept, whatever they cost: a drawing that large still has a few steps to undo. */
export const MIN_STEPS = 8

export const DEFAULT_LIMITS: Readonly<HistoryLimits> = Object.freeze({
  maxSteps: 500,
  maxBytes: 192 << 20,
  coalesceMs: 1500
})

/** What the steps keep: the undoable ones as undone would leave them, the redoable ones as redone would. */
export const historyBytes = (entries: readonly HistoryEntry[], pointer: number): number => {
  let total = 0
  entries.forEach((e, i) => { total += i < pointer ? e.bytes : e.nextBytes })
  return total
}

/**
 * How many of the oldest steps go to stay inside the limits: past `maxSteps` the oldest go, and past `maxBytes` the oldest go
 * until it fits, but the last `MIN_STEPS` stay whatever they cost. Only steps that can be undone are dropped (the redo side
 * is emptied by the next step anyway).
 */
export const planTrim = (entries: readonly HistoryEntry[], pointer: number, limits: Pick<HistoryLimits, 'maxSteps' | 'maxBytes'>): number => {
  let drop = limits.maxSteps > 0 ? Math.max(0, pointer - limits.maxSteps) : 0
  if (limits.maxBytes > 0) {
    let total = historyBytes(entries, pointer)
    for (let i = 0; i < drop; i++) total -= entries[i].bytes
    while (total > limits.maxBytes && pointer - drop > MIN_STEPS) total -= entries[drop++].bytes
  }
  return Math.min(drop, pointer)
}

/** A step that is its snapshot alone: merging drops a command object, so one that runs anything itself stays whole. */
export const isMergeable = (cmd: EntryCommand): boolean => !cmd.domless && !cmd.beside

/** `next` (a step that just landed) folds into `prev` (the one before it): same key, within the window, nothing to redo. */
export const canCoalesce = (prev: HistoryEntry | undefined, next: HistoryEntry, windowMs: number, hasRedo: boolean): boolean =>
  Boolean(prev && !hasRedo && next.coalesceKey !== null && prev.coalesceKey === next.coalesceKey &&
    isMergeable(prev.cmd) && isMergeable(next.cmd) && next.time - prev.time <= windowMs)

/** `lower` and `top` become one step: from the drawing before `lower` to the drawing after `top`. */
export const mergeEntries = (lower: HistoryEntry, top: HistoryEntry): HistoryEntry => {
  // the later name is kept: it says what the step ended as, and the first of a burst is often the same
  lower.serial = nextSerial()
  lower.label = top.label
  lower.cmd = top.cmd
  lower.selectionAfter = top.selectionAfter
  lower.bytes += top.bytes
  lower.nextBytes += top.nextBytes
  lower.time = top.time
  return lower
}
