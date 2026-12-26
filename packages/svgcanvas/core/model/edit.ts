/**
 * Document model, layer 4: edits. Each function takes a model root and returns a new one; whatever it did not touch is the
 * same object (see `node.ts`), and a function that finds nothing to do returns the root it was given, so "did anything change"
 * is an identity check.
 *
 * Elements are addressed by `id` (every object in a drawing has one; `checkDrawing` reports a duplicate), then by the child
 * indexes the lookup finds. No DOM here: these run in Node, and the renderer (`core/model-render.ts`) is what makes the DOM
 * show the result.
 * @module model/edit
 * @license MIT
 */
import { element, getAt, setAttr, updateAt } from './node.ts'
import type { ModelElement, ModelNode, NodePath } from './node.ts'

const idOf = (n: ModelNode): string | undefined => (n.kind === 'element' ? n.attrs.find((a) => a.name === 'id')?.value : undefined)

/**
 * Where each id is, per drawing. A model is never edited in place, so a map stays true of its root; an edit that keeps
 * every element where it was hands it on to the new root (`sameLayout`), so editing every shape of a drawing one after
 * another does not search it once per shape.
 */
const indexes = new WeakMap<ModelElement, Map<string, NodePath>>()

const indexOf = (root: ModelElement): Map<string, NodePath> => {
  let index = indexes.get(root)
  if (index) return index
  const made = new Map<string, NodePath>()
  const go = (node: ModelElement, path: number[]) => {
    for (let i = 0; i < node.children.length; i++) {
      const c = node.children[i]
      if (c.kind !== 'element') continue
      const id = idOf(c)
      const at = [...path, i]
      if (id !== undefined && !made.has(id)) made.set(id, at)
      go(c, at)
    }
  }
  go(root, [])
  index = made
  indexes.set(root, index)
  return index
}

/** `next` differs from `root` in attributes and text only (the same ids at the same paths): it can use its id map. */
export const sameLayout = (root: ModelElement, next: ModelElement): ModelElement => {
  const index = indexes.get(root)
  if (index) indexes.set(next, index)
  return next
}

/** The path to the first element with this id (document order), or undefined. */
export const pathOfId = (root: ModelElement, id: string): NodePath | undefined =>
  idOf(root) === id ? [] : indexOf(root).get(id)

/** The element with this id, or undefined. */
export const findById = (root: ModelElement, id: string): ModelElement | undefined => {
  const path = pathOfId(root, id)
  const node = path && getAt(root, path)
  return node?.kind === 'element' ? node : undefined
}

const sameList = (a: readonly ModelNode[], b: readonly ModelNode[]): boolean => a.length === b.length && a.every((n, i) => n === b[i])

/**
 * Replace the children of the element at `path` with `fn(children)`. Returns `root` when the list is the same.
 * Only the ancestors on the way down are copied.
 */
export const withChildren = (root: ModelElement, path: NodePath, fn: (children: readonly ModelNode[]) => readonly ModelNode[]): ModelElement => {
  const go = (node: ModelElement, depth: number): ModelElement => {
    if (depth === path.length) {
      const next = fn(node.children)
      return sameList(next, node.children) ? node : element(node.name, node.attrs, next)
    }
    const i = path[depth]
    const child = node.children[i]
    if (!child || child.kind !== 'element') throw new RangeError(`path [${path.join(',')}] leaves the tree at depth ${depth}`)
    const next = go(child, depth + 1)
    return next === child ? node : element(node.name, node.attrs, node.children.map((c, k) => (k === i ? next : c)))
  }
  return go(root, 0)
}

/** The ids' elements grouped by parent path, each group in document order. Ids that are not in the tree are skipped. */
const byParent = (root: ModelElement, ids: readonly string[]): Array<{ parent: NodePath, selected: ModelNode[] }> => {
  const groups = new Map<string, { parent: NodePath, selected: ModelNode[] }>()
  const wanted = new Set(ids)
  const walk = (node: ModelElement, path: number[]): void => {
    node.children.forEach((c, i) => {
      if (c.kind !== 'element') return
      if (wanted.has(idOf(c) ?? '\0')) {
        const key = path.join(',')
        const g = groups.get(key) ?? { parent: path.slice(), selected: [] }
        g.selected.push(c)
        groups.set(key, g)
      }
      walk(c, [...path, i])
    })
  }
  walk(root, [])
  // deepest parents first: editing a child list moves only what is below that parent, so the paths of the others stay right
  return [...groups.values()].sort((a, b) => b.parent.length - a.parent.length)
}

/** Move these elements to the end of their parents (the top of the stack), keeping their order among themselves. */
export const moveToEnd = (root: ModelElement, ids: readonly string[]): ModelElement => {
  let out = root
  for (const { parent, selected } of byParent(root, ids)) {
    const chosen = new Set(selected.map(idOf))
    out = withChildren(out, parent, (kids) => [...kids.filter((k) => !chosen.has(idOf(k))), ...kids.filter((k) => chosen.has(idOf(k)))])
  }
  return out
}

/**
 * Move these elements to the start of their parents (the bottom of the stack), after the leading `<title>` and `<defs>`, keeping
 * their order among themselves. A parent with nothing else in it is left alone.
 */
export const moveToStart = (root: ModelElement, ids: readonly string[]): ModelElement => {
  let out = root
  for (const { parent, selected } of byParent(root, ids)) {
    const chosen = new Set(selected.map(idOf))
    out = withChildren(out, parent, (kids) => {
      const isHead = (k: ModelNode): boolean => k.kind !== 'element' || k.name === 'title' || k.name === 'defs'
      if (kids.every(isHead)) return kids
      const rest = kids.filter((k) => !chosen.has(idOf(k)))
      let at = 0
      while (at < rest.length && isHead(rest[at])) at++
      return [...rest.slice(0, at), ...kids.filter((k) => chosen.has(idOf(k))), ...rest.slice(at)]
    })
  }
  return out
}

/** Put the element `id` right before or after the element `refId` (which may be in another parent). */
export const moveNextTo = (root: ModelElement, id: string, refId: string, where: 'before' | 'after'): ModelElement => {
  const from = pathOfId(root, id)
  const to = pathOfId(root, refId)
  if (!from || !to || id === refId) return root
  const moved = getAt(root, from) as ModelNode
  // the reference must not be inside the moved element
  if (to.length > from.length && from.every((v, i) => to[i] === v)) return root
  const removed = withChildren(root, from.slice(0, -1), (kids) => kids.filter((k) => k !== moved))
  const refPath = pathOfId(removed, refId) as NodePath
  const ref = getAt(removed, refPath) as ModelNode
  return withChildren(removed, refPath.slice(0, -1), (kids) => {
    const i = kids.indexOf(ref)
    return [...kids.slice(0, where === 'before' ? i : i + 1), moved, ...kids.slice(where === 'before' ? i : i + 1)]
  })
}

/** Swap two sibling elements. Elements that are not siblings are left alone. */
export const swapSiblings = (root: ModelElement, idA: string, idB: string): ModelElement => {
  const pa = pathOfId(root, idA)
  const pb = pathOfId(root, idB)
  if (!pa || !pb || pa.length !== pb.length || pa.slice(0, -1).some((v, i) => v !== pb[i])) return root
  const a = getAt(root, pa) as ModelNode
  const b = getAt(root, pb) as ModelNode
  return withChildren(root, pa.slice(0, -1), (kids) => kids.map((k) => (k === a ? b : k === b ? a : k)))
}

/** Remove the elements with these ids (and what is inside them). */
export const removeIds = (root: ModelElement, ids: readonly string[]): ModelElement => {
  let out = root
  for (const id of ids) {
    const path = pathOfId(out, id)
    if (!path || !path.length) continue
    const node = getAt(out, path) as ModelNode
    out = withChildren(out, path.slice(0, -1), (kids) => kids.filter((k) => k !== node))
  }
  return out
}

/**
 * Set attributes on the element with this id: a string sets (keeping the attribute where it is, appending a new one), `null`
 * removes. Returns `root` when the element is not there or already has these values.
 */
export const setAttrsById = (root: ModelElement, id: string, attrs: Readonly<Record<string, string | null>>): ModelElement => {
  const path = pathOfId(root, id)
  if (!path) return root
  const next = updateAt(root, path, (n) => {
    if (n.kind !== 'element') return n
    let out: ModelElement = n
    for (const [name, value] of Object.entries(attrs)) out = setAttr(out, name, value)
    return out
  })
  return 'id' in attrs ? next : sameLayout(root, next)
}

/**
 * Wrap the elements with these ids in `group`, which goes into the element `containerId` names, where the front-most of the
 * wrapped elements that were its children stood (less the wrapped ones below it), so grouping never changes what covers what;
 * with none of them a child of the container it goes last. The group's children are the wrapped elements in the order given
 * (each keeps what is inside it). Returns `root` when nothing was found to wrap or the container is not there.
 * (VectorCraft's `Document::wrap`, MIT OR Apache-2.0.)
 */
export const wrapIds = (root: ModelElement, containerId: string, group: ModelElement, ids: readonly string[]): ModelElement => {
  // The slot is read before anything moves: the container's children that are being wrapped, and where the last of them is.
  const before = findById(root, containerId)
  const wanted = new Set(ids)
  const direct = before ? before.children.map((c, i) => (wanted.has(idOf(c) ?? '\0') ? i : -1)).filter((i) => i >= 0) : []
  const slot = direct.length ? direct[direct.length - 1] - (direct.length - 1) : -1
  // One at a time, each looked up after the last was taken out: when a selection holds a group and something inside it, the
  // inner one is not wrapped twice.
  const nodes: ModelElement[] = []
  let stripped = root
  for (const id of ids) {
    const node = findById(stripped, id)
    if (!node) continue
    nodes.push(node)
    stripped = removeIds(stripped, [id])
  }
  if (!nodes.length) return root
  const at = pathOfId(stripped, containerId)
  if (!at) return root
  const wrapped = element(group.name, group.attrs, [...group.children, ...nodes])
  return withChildren(stripped, at, (kids) => {
    const i = slot < 0 ? kids.length : Math.min(slot, kids.length)
    return [...kids.slice(0, i), wrapped, ...kids.slice(i)]
  })
}

/** Move the elements with these ids to the end of the element `containerId` names, in the order given. */
export const appendIdsTo = (root: ModelElement, containerId: string, ids: readonly string[]): ModelElement => {
  const nodes: ModelElement[] = []
  let stripped = root
  for (const id of ids) {
    if (id === containerId) continue
    const node = findById(stripped, id)
    if (!node) continue
    nodes.push(node)
    stripped = removeIds(stripped, [id])
  }
  const at = nodes.length ? pathOfId(stripped, containerId) : undefined
  return at ? withChildren(stripped, at, (kids) => [...kids, ...nodes]) : root
}

/**
 * Merge the element `fromId` into the element `toId`: its children, but its `<title>`, go last into `toId` (first with
 * `at: 'start'`, which keeps the stacking of a layer that was below), then it goes.
 */
export const mergeInto = (root: ModelElement, fromId: string, toId: string, at: 'start' | 'end' = 'end'): ModelElement => {
  const from = findById(root, fromId)
  if (!from || fromId === toId || !pathOfId(root, toId)) return root
  const moved = from.children.filter((c) => !(c.kind === 'element' && c.name === 'title'))
  const without = removeIds(root, [fromId])
  const path = pathOfId(without, toId) as NodePath
  return withChildren(without, path, (kids) => {
    if (at === 'end') return [...kids, ...moved]
    // after the target's `<title>`, so the name stays the first child
    const t = kids.findIndex((c) => c.kind === 'element' && c.name === 'title')
    return [...kids.slice(0, t + 1), ...moved, ...kids.slice(t + 1)]
  })
}

/**
 * Put the elements `ids` (children of one parent) in reverse order, each into the place another of them held;
 * the siblings between them stay where they are.
 */
export const reverseIds = (root: ModelElement, ids: readonly string[]): ModelElement => {
  const first = pathOfId(root, ids[0] ?? '')
  if (!first) return root
  const parent = first.slice(0, -1)
  const wanted = new Set(ids)
  return withChildren(root, parent, (kids) => {
    const slots = kids.flatMap((c, i) => (wanted.has(idOf(c) ?? '\0') ? [i] : []))
    if (slots.length < 2) return kids
    const picked = slots.map((i) => kids[i]).reverse()
    const next = kids.slice()
    slots.forEach((i, k) => { next[i] = picked[k] })
    return next
  })
}

/** Replace the element with this id by its children (a `<title>` goes with it), at its place. */
export const unwrapId = (root: ModelElement, id: string): ModelElement => {
  const path = pathOfId(root, id)
  if (!path || !path.length) return root
  const node = getAt(root, path) as ModelElement
  const kept = node.children.filter((c) => !(c.kind === 'element' && c.name === 'title'))
  return withChildren(root, path.slice(0, -1), (kids) => kids.flatMap((k) => (k === node ? kept : [k])))
}

/**
 * Add `node` (a gradient, a filter…) to the drawing's `<defs>`: the first `<defs>` in document order, or a new one made where the
 * editor's `findDefs` puts it (second child of the root, else last). Returns the new root.
 */
export const addDefinition = (root: ModelElement, node: ModelElement): ModelElement => {
  const find = (el: ModelElement, path: number[]): NodePath | undefined => {
    for (let i = 0; i < el.children.length; i++) {
      const c = el.children[i]
      if (c.kind !== 'element') continue
      if (c.name === 'defs') return [...path, i]
      const deeper = find(c, [...path, i])
      if (deeper) return deeper
    }
    return undefined
  }
  const at = find(root, [])
  if (at) return withChildren(root, at, (kids) => [...kids, node])
  const defs = element('defs', [], [node])
  return withChildren(root, [], (kids) => (kids.length > 1 ? [kids[0], defs, ...kids.slice(1)] : [...kids, defs]))
}

/**
 * Point the `fill` or `stroke` of the element with this id at `value` (`url(#g)`, a colour): where the element declares it in
 * `style` that declaration changes (the browser reads `style` first), and the presentation attribute is set when it has one or
 * the style does not. Returns `root` when the element is not there or already has this paint.
 */
export const setPaintById = (root: ModelElement, id: string, prop: 'fill' | 'stroke', value: string): ModelElement => {
  const path = pathOfId(root, id)
  if (!path) return root
  return updateAt(root, path, (n) => {
    if (n.kind !== 'element') return n
    const style = n.attrs.find((a) => a.name === 'style')?.value
    const re = new RegExp(`((?:^|;)\\s*${prop}\\s*:\\s*)[^;]+`, 'i')
    let out: ModelElement = n
    const inStyle = style !== undefined && re.test(style)
    if (inStyle) out = setAttr(out, 'style', (style as string).replace(re, `$1${value}`))
    if (!inStyle || n.attrs.some((a) => a.name === prop)) out = setAttr(out, prop, value)
    return out
  })
}
