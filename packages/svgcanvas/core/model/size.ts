/**
 * How much memory a model of the drawing keeps that another one does not share with it, estimated, so the undo history can
 * stay inside a budget (`history-entry.ts`).
 *
 * Snapshots share every subtree an edit did not touch (`share` in `snapshot-history.ts`), so the cost of a step is what its
 * snapshot adds to the one before it: `addedBytes(prev, next)`; and what undoing past it would let go is the same the other
 * way round: `addedBytes(next, prev)`. Children are paired as `reconcile` and `changedPaths` pair them (by id, then by position),
 * and the walk stops at the first shared node, so it costs the changed paths, not the drawing.
 *
 * VectorCraft `crates/engine/src/history.rs` (`HistoryEntry::bytes`, `Document::retained_bytes_each`), MIT OR Apache-2.0.
 *
 * No DOM here: this runs in Node (the headless engine) as well as in the browser.
 * @module model/size
 * @license MIT
 */
import type { ModelElement, ModelNode } from './node.ts'

/** A rough per-object overhead (the object header, its arrays), in bytes. */
const NODE = 64
const ATTR = 32

const idOf = (n: ModelNode): string | undefined => (n.kind === 'element' ? n.attrs.find((a) => a.name === 'id')?.value : undefined)

const attrsBytes = (el: ModelElement): number => {
  let total = 0
  for (const a of el.attrs) total += ATTR + 2 * (a.name.length + a.value.length)
  return total
}

/** The bytes a node and everything under it keep (strings count two bytes a character). */
export const nodeBytes = (node: ModelNode): number => {
  if (node.kind !== 'element') return NODE + 2 * (('value' in node ? node.value.length : 0) + ('target' in node ? node.target.length : 0))
  let total = NODE + attrsBytes(node)
  for (const c of node.children) total += nodeBytes(c)
  return total
}

/** The bytes `next` keeps that `prev` (the model it was made from) does not share with it. */
export const addedBytes = (prev: ModelNode | undefined, next: ModelNode): number => {
  if (prev === next) return 0
  if (!prev || prev.kind !== next.kind) return nodeBytes(next)
  if (next.kind !== 'element') return prev === next || ('value' in prev && 'value' in next && prev.value === next.value) ? 0 : nodeBytes(next)
  const p = prev as ModelElement
  if (p.name !== next.name) return nodeBytes(next)
  let total = p.attrs === next.attrs ? 0 : attrsBytes(next)
  // snapshots share what an edit did not touch, so most children are the same object at the same place: only the ones that are
  // not need their counterpart looked up by id (the table is built once, and only if one is needed)
  let byId: Map<string, ModelNode> | undefined
  next.children.forEach((c, i) => {
    if (p.children[i] === c) return
    const id = idOf(c)
    if (id !== undefined && !byId) {
      byId = new Map()
      for (const o of p.children) { const oid = idOf(o); if (oid !== undefined) byId.set(oid, o) }
    }
    total += addedBytes(id !== undefined ? byId?.get(id) : p.children[i], c)
  })
  return total
}
