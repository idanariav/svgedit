/**
 * Gradient stop operations on the document model: reverse the stops of a gradient, space them evenly. Written on the model (the
 * drawing is a value; `snapshotHistory.edit` makes the result one undo step) and, like every gradient edit, copy-on-write: a gradient
 * that something else uses, or that takes its stops from another gradient through `href`, is first given to the shape as a copy of
 * its own, so editing one shape never changes another.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/gradient.rs` (`reverse`, the stop helpers), MIT OR Apache-2.0.
 * @module gradient-stops
 * @license MIT
 */

import { element, getAt, getAttr, setAttr, walk } from './model/node.ts'
import type { ModelElement } from './model/node.ts'
import { addDefinition, findById, setPaintById, withChildren, pathOfId } from './model/edit.ts'
import { followsPaint } from './paint-followers.ts'

export type StopOp = (stops: readonly ModelElement[]) => readonly ModelElement[]

const num = (n: number): string => String(Number(n.toFixed(5)))

/** A stop's offset as a fraction (`50%` is 0.5; missing or unreadable is 0), clamped to 0..1 */
const offsetOf = (stop: ModelElement): number => {
  const v = (getAttr(stop, 'offset') ?? '0').trim()
  const n = v.endsWith('%') ? Number.parseFloat(v) / 100 : Number.parseFloat(v)
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0
}

/** Mirror the stops about the middle: the last stop comes first at 1 − its offset. Stops at one offset keep their look, a hard edge stays a hard edge. */
export const reverseStopNodes: StopOp = (stops) => [...stops].reverse().map((s) => setAttr(s, 'offset', num(1 - offsetOf(s))))

/** Space the stops evenly from 0 to 1 in their order. */
export const distributeStopNodes: StopOp = (stops) => stops.map((s, i) => setAttr(s, 'offset', num(stops.length > 1 ? i / (stops.length - 1) : 0)))

const urlId = (v: string | undefined): string | null => /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(v ?? '')?.[1] ?? null

/** The paint value the browser uses: `style` first, then the attribute */
const paintOf = (el: ModelElement, prop: string): string | undefined => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(getAttr(el, 'style') ?? '')
  return m ? m[1].trim() : getAttr(el, prop)
}

const hrefOf = (g: ModelElement): string | null => (getAttr(g, 'href') ?? getAttr(g, 'xlink:href') ?? '').replace(/^#/, '') || null

/** The stops a gradient draws with: its own, else those of the nearest gradient it refers to by `href`. */
const stopsOf = (root: ModelElement, grad: ModelElement): ModelElement[] => {
  const seen = new Set<ModelElement>()
  for (let g: ModelElement | undefined = grad; g && !seen.has(g); g = hrefOf(g) ? findById(root, hrefOf(g) as string) : undefined) {
    seen.add(g)
    const own = g.children.filter((c): c is ModelElement => c.kind === 'element' && c.name === 'stop')
    if (own.length) return own
  }
  return []
}

/** Whether anything but the paint `(elId, prop)` refers to the gradient: another shape's paint, or a gradient that takes its stops from it. */
const sharedWith = (root: ModelElement, gid: string, elId: string, prop: string): boolean => {
  let shared = false
  // the generated copies beside the element follow its paint (core/paint-followers.ts)
  const path = pathOfId(root, elId)
  const wrap = path?.length ? getAt(root, path.slice(0, -1)) : undefined
  const followers = new Set(wrap?.kind === 'element' ? wrap.children.filter((c) => c.kind === 'element' && followsPaint((name) => getAttr(c, name))) : [])
  walk(root, (n) => {
    if (n.kind !== 'element' || shared || followers.has(n)) return
    if (/gradient$/i.test(n.name)) {
      if (hrefOf(n) === gid) shared = true
      return false
    }
    for (const p of ['fill', 'stroke']) {
      if (n.attrs.some((a) => a.name === 'id' && a.value === elId) && p === prop) continue
      if (urlId(paintOf(n, p)) === gid) shared = true
    }
    return undefined
  })
  return shared
}

/**
 * The drawing with `op` applied to the stops of the gradient that the `fill` or `stroke` of the element `elId` uses.
 * Returns `root` when the element has no such gradient or it has fewer than two stops.
 * @param nextId makes the id of the copy a shared gradient is given
 */
export const editGradientStops = (root: ModelElement, elId: string, prop: 'fill' | 'stroke', op: StopOp, nextId: () => string): ModelElement => {
  const el = findById(root, elId)
  const gid = el ? urlId(paintOf(el, prop)) : null
  const grad = gid ? findById(root, gid) : undefined
  if (!gid || !grad || !/^(linear|radial)Gradient$/.test(grad.name)) return root
  const stops = stopsOf(root, grad)
  if (stops.length < 2) return root
  const shared = sharedWith(root, gid, elId, prop)
  // stops copied to another gradient (the shape's own copy, or inherited through `href`) leave their ids behind
  const copied = shared || !grad.children.some((c) => c.kind === 'element' && c.name === 'stop')
  const next = op(copied ? stops.map((s) => ({ ...s, attrs: s.attrs.filter((a) => a.name !== 'id') })) : stops)
  const others = grad.children.filter((c) => !(c.kind === 'element' && c.name === 'stop'))
  if (shared) {
    const id = nextId()
    const copy = element(grad.name, grad.attrs.map((a) => (a.name === 'id' ? { name: 'id', value: id } : a)), [...others, ...next])
    return setPaintById(addDefinition(root, copy), elId, prop, `url(#${id})`)
  }
  const path = pathOfId(root, gid)
  return path ? withChildren(root, path, () => [...others, ...next]) : root
}
