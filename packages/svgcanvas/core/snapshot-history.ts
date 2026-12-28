/**
 * Undo and redo as model snapshots (R1 step d): the drawing after every command, and a step is `reconcile(dom, now, snapshot)`.
 *
 * Every command that lands on the stack records the model of `#svgcontent` after it; undoing to `n` commands, or redoing, makes
 * the DOM show snapshot `n`. The command objects stay on the stack for their labels and counts (and still build up everywhere
 * they are built); what they do when (un)applied is replaced by the snapshot, so an undo restores exactly what the drawing was,
 * not what the command remembered to put back.
 *
 * The content root's view attributes (`x`, `y`, `width`, `height`: scroll and zoom) are not part of a snapshot and are never
 * touched; `viewBox` is the document size and is. Ephemeral overlays are parked while the DOM is patched. Removed elements are
 * kept in a pool by id, so undoing a removal brings back the same node, and with it what is attached to it (data storage,
 * listeners, selectors).
 *
 * @module snapshot-history
 * @license MIT
 */
import { followRails } from './text-path-follow.ts'
import { readDom, reconcile } from './model-render.ts'
import type { NodePool } from './model-render.ts'
import { EPHEMERAL_ATTR } from './history.js'
import { TextMetricsCache, resolveTextStyle, textsIn } from './model/text-metrics.ts'
import type { TextBounds } from './model/text-metrics.ts'
import { measureTexts } from './text-measure.ts'
import type { ModelElement, ModelNode, NodePath } from './model/node.ts'
import { changedPaths, sameAttrs } from './model/diff.ts'
import { addedBytes } from './model/size.ts'

/** Content-root attributes that follow the view (scroll, zoom), not the drawing. */
const VIEW_ATTRS = new Set(['x', 'y', 'width', 'height'])

const strip = (node: ModelNode, isRoot: boolean): ModelNode | null => {
  if (node.kind !== 'element') return node
  if (node.attrs.some((a) => a.name === EPHEMERAL_ATTR)) return null
  const children = node.children.map((c) => strip(c, false)).filter((c): c is ModelNode => c !== null)
  const attrs = isRoot && node.attrs.some((a) => VIEW_ATTRS.has(a.name)) ? node.attrs.filter((a) => !VIEW_ATTRS.has(a.name)) : node.attrs
  return { ...node, attrs, children }
}

/** The drawing as a snapshot holds it. */
export const readSnapshot = (content: Element): ModelElement => strip(readDom(content), true) as ModelElement

const sameValue = (a: ModelNode, b: ModelNode): boolean =>
  a.kind === b.kind && (a as { value?: string }).value === (b as { value?: string }).value && (a as { target?: string }).target === (b as { target?: string }).target

/**
 * `next`, with every subtree that equals the one at the same place in `prev` replaced by that one. Snapshots then share what
 * an edit did not touch, so a long history costs the changed paths, not a copy of the drawing per step, and `reconcile` skips
 * the shared subtrees by identity. Children are matched by id, then by position.
 */
export const share = (prev: ModelNode | undefined, next: ModelNode): ModelNode => {
  if (!prev || prev === next || prev.kind !== next.kind) return next
  if (next.kind !== 'element') return sameValue(prev, next) ? prev : next
  const p = prev as ModelElement
  if (p.name !== next.name) return next
  const byId = new Map<string, ModelNode>()
  for (const c of p.children) if (c.kind === 'element') { const id = c.attrs.find((a) => a.name === 'id')?.value; if (id !== undefined) byId.set(id, c) }
  const children = next.children.map((c, i) => {
    const id = c.kind === 'element' ? c.attrs.find((a) => a.name === 'id')?.value : undefined
    return share(id !== undefined ? byId.get(id) : p.children[i], c)
  })
  const same = sameAttrs(p, next as ModelElement)
  if (same && children.length === p.children.length && children.every((c, i) => c === p.children[i])) return p
  return { kind: 'element', name: next.name, attrs: same ? p.attrs : next.attrs, children }
}

export interface SnapshotTarget {
  /** push an entry for a step that landed (`edit`), with the elements the step changed (for the debug log) */
  record: (label: string, touched: Element[]) => void
  /** aborted when the canvas is destroyed */
  signal: () => AbortSignal
  /** a transaction is open: it owns the drawing until it commits (its start is the baseline, not each change inside it) */
  held: () => boolean
  /** how many commands are applied now */
  count: () => number
  /** the content root (`#svgcontent`); loading a document replaces it, so it is asked for each time */
  content: () => Element
  /** called before the DOM is patched (drop the selection: its grips point at nodes that are about to change) */
  before: () => void
  /** called with the elements the renderer created or changed, every time it patches the DOM */
  rendered?: (touched: Element[]) => void
  /** called with the elements the step changed, after the DOM shows the snapshot */
  patched: (touched: Element[]) => void
  /** the ids of what is selected (a step remembers the selection it began with) */
  selection?: () => string[]
}

/** What a step added to the drawing's memory and what undoing it lets go (`model/size.ts`), in bytes. */
export interface StepCost { added: number, dropped: number }

/** The ids of every element in `node`, skipping the subtrees already `seen` (snapshots share most of theirs). */
const collectIds = (node: ModelNode, seen: Set<ModelNode>, ids: Set<string>): void => {
  if (node.kind !== 'element' || seen.has(node)) return
  seen.add(node)
  const id = node.attrs.find((a) => a.name === 'id')?.value
  if (id !== undefined) ids.add(id)
  for (const c of node.children) collectIds(c, seen, ids)
}

/** The pool is pruned only past this size: a few kept nodes cost less than the walk that finds them. */
const POOL_PRUNE_AT = 64

export class SnapshotHistory {
  private states: ModelElement[] = []
  private readonly pool: NodePool = new Map()
  private readonly target: SnapshotTarget
  /** the boxes of the drawing's texts, measured in the DOM after each step lands (see `model/text-metrics.ts`) */
  readonly textMetrics = new TextMetricsCache()
  private observer: MutationObserver | null = null
  /** the content root the observer is attached to (loading a document replaces the root) */
  private watched: Element | null = null
  private listening = false
  /** a snapshot already taken for the command about to land (a transaction's commit) */
  private staged: ModelElement | null = null
  /** the DOM changed since the current snapshot was taken */
  private dirty = false
  /** the snapshot the DOM is showing: how many commands are applied */
  private at = 0
  /** a live preview is on (see `preview`): the drawing as it was when it began, and as it is shown now */
  private previewBase: ModelElement | null = null
  private previewShown: ModelElement | null = null
  /** the elements the previews of the current gesture changed: what its step touched */
  private previewTouched = new Set<Element>()
  /** what was selected when the action now under way began (`baseline`): the selection its step is undone to */
  private baselineSelection: string[] | null = null

  constructor (target: SnapshotTarget) {
    this.target = target
  }

  /** Any user input starts an action: the drawing as it is then is where the action starts from. Gone with the canvas. */
  private listen (): void {
    if (this.listening) return
    this.listening = true
    const signal = this.target.signal()
    for (const type of ['pointerdown', 'mousedown', 'keydown', 'click', 'input', 'change']) {
      globalThis.document?.addEventListener(type, () => {
        // a press while a preview is still on: that gesture never ended, so the drawing goes back to where it began
        if (this.previewBase && (type === 'pointerdown' || type === 'mousedown')) this.cancelPreview()
        this.baseline()
      }, { capture: true, signal })
    }
    // a font that finishes loading changes every text's box
    globalThis.document?.fonts?.addEventListener?.('loadingdone', () => this.textMetrics.clear(), { signal })
    signal.addEventListener('abort', () => this.observer?.disconnect())
  }

  /**
   * Measure the texts of the state being shown that have no box in the cache. Measuring only reads (`measureTexts` leaves an
   * empty text alone), so the observer's pending records are not touched: a feature that regenerated its data after a step
   * landed has left records there for the next `refresh()` to fold in.
   */
  private measure (): void {
    const shown = this.states[this.at]
    if (shown) measureTexts(this.target.content(), shown, this.textMetrics)
  }

  /** The drawing as it is now (the editor's interaction state is not on it: `interaction-style.ts`). */
  private snapshot (): ModelElement {
    return readSnapshot(this.target.content())
  }

  /** The drawing as it is now, sharing what it has in common with `like`. */
  private read (like: ModelElement | undefined): ModelElement {
    return share(like, this.snapshot()) as ModelElement
  }

  /** The stack was cleared: the drawing as it is now is the new start. */
  reset (): void {
    const content = this.target.content()
    this.watch(content)
    this.states = [this.snapshot()]
    this.pool.clear()
    this.listen()
    this.dirty = false
    this.at = 0
    this.measure()
  }

  /** Watches for changes made outside any command (a layer given its id, rounding, a lazily made <defs>, a step regenerated after its command landed). */
  private watch (content: Element): void {
    if (this.watched === content) return
    this.observer?.disconnect()
    this.observer = new MutationObserver((records) => { this.dirty = true; this.keepRemoved(records) })
    this.observer.observe(content, { attributes: true, childList: true, subtree: true, characterData: true })
    this.watched = content
  }

  /** Elements taken out of the DOM by the commands themselves are kept (by id), so undoing their removal brings the same node back. */
  private keepRemoved (records: MutationRecord[]): void {
    for (const r of records) {
      for (const n of r.removedNodes) {
        if (n.nodeType !== 1) continue
        const id = (n as Element).getAttribute('id')
        if (id && !(n as Element).isConnected) this.pool.set(id, { dom: n as Element })
      }
    }
  }

  /** Pending mutation records, taken (and their removals kept); how many there were. */
  private take (): number {
    const records = this.observer?.takeRecords() ?? []
    this.keepRemoved(records)
    return records.length
  }

  /** The state being shown takes in what changed since it was recorded (a command may touch the drawing after it landed). */
  private refresh (): void {
    if (!this.states.length) return
    const content = this.target.content()
    if (this.watched !== content) { this.watch(content); this.dirty = true }
    if (!this.dirty && !this.take()) return
    this.take()
    this.states[this.at] = this.read(this.states[this.at])
    this.dirty = false
  }

  /** The box of the text with this id in the state being shown: what was measured, else the estimate; undefined if there is no such text. */
  textBounds (id: string): TextBounds | undefined {
    const shown = this.states[this.at]
    const found = shown && textsIn(shown).find((t) => t.el.attrs.some((a) => a.name === 'id' && a.value === id))
    return found ? this.textMetrics.bounds(found.el, resolveTextStyle(found.chain)) : undefined
  }

  /**
   * A user action is about to start (a press, a command, a transaction): whatever changed the drawing since the last
   * command, outside the history, belongs to the state this action will start from. Without this an undo would take such
   * a change back along with the action.
   */
  baseline (): void {
    if (this.target.held() || this.previewBase) return
    this.baselineSelection = this.target.selection?.() ?? null
    this.refresh()
  }

  /** The selection the action that just landed began with, once (null when no action noted one: the caller uses the current). */
  takeBaselineSelection (): string[] | null {
    const ids = this.baselineSelection
    this.baselineSelection = null
    return ids
  }

  /** A command landed on the stack; `count` is how many commands are applied now. */
  pushed (count: number): StepCost {
    if (!this.states.length) this.reset()
    this.watch(this.target.content())
    this.states.length = count
    const prev = this.states[count - 1]
    let next = this.staged ?? this.read(prev)
    // a text on a path and its path are one object, whatever wrote the step (text-path-follow.ts)
    const together = prev ? followRails(prev, next) : next
    if (together !== next) {
      this.render(next, together)
      next = together
    }
    this.states.push(next)
    this.staged = null
    this.at = count
    // what the command itself changed is not drift
    this.take()
    this.dirty = false
    this.measure()
    // what the step adds to the memory the history keeps, and what undoing past it lets go (`model/size.ts`)
    return prev === next ? { added: 0, dropped: 0 } : { added: addedBytes(prev, next), dropped: addedBytes(next, prev) }
  }

  /** The oldest `n` steps were let go (`UndoManager.trim`): their states go, and the removed elements only they could bring back. */
  dropOldest (n: number): void {
    if (n <= 0) return
    this.states.splice(0, n)
    this.at = Math.max(0, this.at - n)
    if (this.pool.size <= POOL_PRUNE_AT) return
    const seen = new Set<ModelNode>()
    const ids = new Set<string>()
    for (const state of this.states) collectIds(state, seen, ids)
    for (const id of [...this.pool.keys()]) if (!ids.has(id)) this.pool.delete(id)
  }

  /** The last two commands became one (`UndoManager.mergeTop`): the state between them goes. */
  mergeTop (): void {
    if (this.at < 2 || this.at !== this.states.length - 1) return
    this.states.splice(this.at - 1, 1)
    this.at--
  }

  /**
   * The model path of an element of the drawing (child indexes from the content root, ephemeral overlays not counted), or
   * undefined when it is not inside the content.
   */
  pathOf (el: Element): number[] | undefined {
    const content = this.target.content()
    const path: number[] = []
    let node: Node | null = el
    while (node && node !== content) {
      const parent: Node | null = node.parentNode
      if (!parent) return undefined
      let index = 0
      for (const sibling of Array.from(parent.childNodes)) {
        if (sibling === node) break
        if (sibling.nodeType !== 1 || !(sibling as Element).hasAttribute(EPHEMERAL_ATTR)) index++
      }
      path.unshift(index)
      node = parent
    }
    return node === content ? path : undefined
  }

  /**
   * The model of the drawing being shown, with what changed outside the history folded in (as `baseline` does): a new
   * object exactly when the drawing differs from the last time it was asked (`core/document-changes.ts`). Undefined before
   * the first reset.
   */
  revision (): ModelElement | undefined {
    this.baseline()
    return this.states[this.at]
  }

  /**
   * The elements of the drawing being shown that differ from `prev` (an earlier model of it): changed, added, or that lost a
   * child, outermost first (`model/diff.ts`). `shown` is the model of what the DOM shows (`revision()`).
   */
  changedSince (prev: ModelElement, shown: ModelElement): Element[] {
    const content = this.target.content()
    // each parent's children are listed once: listed again for every changed child, a change to all of them was quadratic
    const listed = new Map<Node, Node[]>()
    return changedPaths(prev, shown).map((path) => this.elementAt(content, path, listed)).filter((el): el is Element => el !== null)
  }

  /** The element at a model path under `content` (ephemeral overlays are not in the model, so they are not counted). */
  private elementAt (content: Element, path: NodePath, listed: Map<Node, Node[]>): Element | null {
    let node: Node = content
    for (const index of path) {
      let children = listed.get(node)
      if (!children) {
        children = Array.from(node.childNodes).filter((c) => c.nodeType !== 1 || !(c as Element).hasAttribute(EPHEMERAL_ATTR))
        listed.set(node, children)
      }
      const found: Node | undefined = children[index]
      if (!found) return null
      node = found
    }
    return node.nodeType === 1 ? node as Element : null
  }

  /** The drawing as the DOM shows it now, sharing what it has in common with the state being shown; nothing is recorded. */
  current (): ModelElement {
    return this.read(this.states[this.at])
  }

  /** The next command to land is the one that produced `model` (a snapshot `current()` gave), so it need not be read again. */
  stage (model: ModelElement): void {
    this.staged = model
  }

  /** Make the DOM show the drawing as it was after `count` commands. */
  step (count: number): void {
    this.refresh()
    const want = this.states[count]
    if (!want) return
    const leaving = this.states[this.at]
    this.at = count
    this.show(leaving, want)
    this.measure()
  }

  /**
   * Make the DOM show `want`, which differs from `shown` (the model of what the DOM shows now), and nothing else: no selection
   * is dropped and nothing is announced. Nothing is recorded either.
   * @returns the elements that were created or changed
   */
  render (shown: ModelElement, want: ModelElement): Element[] {
    const content = this.target.content()
    // Overlays are not part of the drawing: lift them out while the DOM is patched, and put them back
    const parked = Array.from(content.querySelectorAll(`[${EPHEMERAL_ATTR}]`))
      .filter((el) => !el.parentElement?.closest(`[${EPHEMERAL_ATTR}]`))
      .map((el) => ({ el, parent: el.parentNode as Node, next: el.nextSibling }))
    parked.forEach((p) => p.el.remove())
    const touched = new Set<Element>()
    reconcile(content, shown, want, { '': 'http://www.w3.org/2000/svg' }, { pool: this.pool, touched: (el) => touched.add(el) })
    for (const { el, parent, next } of parked) parent.insertBefore(el, next && next.parentNode === parent ? next : null)
    this.take()
    this.dirty = false
    this.target.rendered?.([...touched])
    return [...touched]
  }

  /** Make the DOM show `want`, which differs from `shown`: drop the selection first, announce the step after. Nothing is recorded. */
  show (shown: ModelElement, want: ModelElement): void {
    this.target.before()
    this.target.patched(this.render(shown, want))
  }

  /** A preview is on: the DOM shows a drawing that has not been recorded. */
  get previewing (): boolean {
    return this.previewBase !== null
  }

  /**
   * Show a change that is not final (a drag in progress): `fn` maps the drawing as it was when the preview began to the one to
   * show. Each call replaces the last one; the renderer writes the DOM, so a gesture does not edit the real elements itself.
   * Nothing is recorded until `endPreview`; `cancelPreview` shows the drawing as it was.
   */
  preview (fn: (root: ModelElement) => ModelElement): void {
    if (!this.previewBase) {
      this.baseline()
      this.previewBase = this.current()
      this.previewShown = this.previewBase
    }
    const next = followRails(this.previewBase, fn(this.previewBase))
    if (next === this.previewShown) return
    for (const el of this.render(this.previewShown as ModelElement, next)) this.previewTouched.add(el)
    this.previewShown = next
  }

  /**
   * Add to the preview that is on: `fn` maps the drawing as it is shown now. A release that finishes what its drag showed uses
   * this, so it never keeps a function of its own: one kept past its gesture was replayed by the next release, which undid a
   * multi-selection resize and moved the shape dragged before it once more.
   */
  amendPreview (fn: (root: ModelElement) => ModelElement): void {
    const shown = this.previewShown
    if (shown) this.preview(() => fn(shown))
  }

  /** The preview is final: it is the step `label`. Returns false when it changed nothing. */
  endPreview (label: string): boolean {
    const base = this.previewBase
    const shown = this.previewShown
    const touched = [...this.previewTouched]
    this.previewBase = null
    this.previewShown = null
    this.previewTouched.clear()
    if (!base || !shown || shown === base) return false
    if (!this.target.held()) this.stage(shown)
    this.target.record(label, touched)
    return true
  }

  /** Show the drawing as it was before the preview. */
  cancelPreview (): void {
    const base = this.previewBase
    const shown = this.previewShown
    this.previewBase = null
    this.previewShown = null
    this.previewTouched.clear()
    if (base && shown && shown !== base) this.render(shown, base)
  }

  /**
   * Change the drawing through the model: `fn` gets the model of the drawing as it is and returns the one it should become (a
   * function of `model/edit.ts`, say). The DOM is made to show the result by the renderer, and the step is recorded as `label`;
   * inside a transaction the step is the transaction's. Returns false when `fn` changed nothing (and so nothing is recorded).
   *
   * This is the write path R1 is moving every command onto: the model is what is edited, the DOM is what shows it.
   */
  edit (label: string, fn: (root: ModelElement) => ModelElement): boolean {
    this.baseline()
    const shown = this.current()
    const next = fn(shown)
    if (next === shown) return false
    const rendered = this.render(shown, next)
    // a reorder only moves nodes, which the renderer does not report: then the step names what the model says changed
    const touched = rendered.length ? rendered : this.changedSince(shown, next)
    if (!this.target.held()) this.stage(next) // a transaction stages its own, at commit
    this.target.record(label, touched)
    return true
  }

  /**
   * Rewrite data derived from the drawing (generated parts that follow their source, regenerated on `documentChanged`) through
   * the model, as part of the state being shown, not as a step of its own: the step that changed the source takes it in, so an
   * undo and a redo bring both back together. Returns false when `fn` changed nothing.
   */
  derive (fn: (root: ModelElement) => ModelElement): boolean {
    this.baseline()
    const shown = this.current()
    const next = fn(shown)
    if (next === shown) return false
    this.render(shown, next)
    // a transaction or a preview owns the drawing: it reads the DOM when it ends (`render` took the records, so say so)
    if (this.target.held() || this.previewBase || !this.states.length) this.dirty = true
    else this.states[this.at] = next
    return true
  }
}
