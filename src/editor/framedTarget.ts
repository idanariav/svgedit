/**
 * Framed effect targets: the shape or group a box-handled effect tool (Distort, 3D Rotate) edits, and how its effect entry
 * is read and written. A shape is edited through its own entry (no shared frame: the box is its source box). A group is
 * edited through one entry on each of its members (the shapes inside it, at any depth, that can take effects), all with
 * the same params plus the member's shared frame (`core/distort.ts`): the map from its own coordinates to the group's
 * box, so the group bends as one piece. A group needs no attribute of its own: its entry is read back from its members,
 * and is the group's only while every member agrees on it (params and box) and no shape outside the group, in a group
 * around it, has it too (then it is that group's). Members drift apart when one is added, moved, turned or distorted
 * with other company; the next edit then starts a new entry on top and leaves the ones they have as they are.
 * Text, images and other elements that cannot take effects are left as they are.
 * @module framedTarget
 */
import { FRAME_KEYS, distortFrame, frameFromParams, paramsFromFrame } from '@svgedit/svgcanvas/core/distort.ts'
import { applyMatrix, invert, multiply } from '@svgedit/svgcanvas/core/gradient-edit.ts'
import type { Matrix } from '@svgedit/svgcanvas/core/gradient-edit.ts'
import type { ToolSpace } from './toolSpace.ts'

type Params = Record<string, number | boolean | string>
type Entry = { name: string, params: Params }

export interface FramedTarget {
  /** the shape, or the group */
  el: Element
  group: boolean
  /**
   * the elements carrying an entry: the shape itself, or the group's members. `toGroup` is a member's map into the group,
   * `index` where the edited entry is in its stack (-1 before the first edit)
   */
  members: Array<{ el: Element, toGroup: Matrix, index: number }>
  /** the box the effect refers to, in the shape's own (or the group's inner) coordinates */
  frame: { x: number, y: number, w: number, h: number }
  /** those coordinates to document units, and back */
  matrix: Matrix
  inverse: Matrix
  /** the entry being edited, null before the first edit */
  entry: Entry | null
}

/** What the module needs of the canvas. */
interface Canvas {
  canApplyLiveEffect: (el: Element) => boolean
  getLiveEffectsBox: (el: Element) => { x: number, y: number, width: number, height: number } | null
  getLiveEffects: (el: Element) => Entry[]
  applyLiveEffectsTo: (el: Element, stack: Entry[]) => Element | null
  removeLiveEffectsFrom: (el: Element) => boolean
  getSvgContent: () => Element
}

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

type Box = FramedTarget['frame']
/** A group's entry as one member states it: its params without the frame, and its box in the group's coordinates. */
type Shared = Entry & { box: Box }

// How far (group units) two members' accounts of the box may differ: the rounding of saved frames and transforms.
const BOX_TOL = 0.5

// Content that is not drawn where it stands: a shape in there is not a member.
const NOT_DRAWN = 'defs, clipPath, mask, pattern, marker, symbol'

/** The params without the shared frame. */
const withoutFrame = (params: Params): Params => Object.fromEntries(Object.entries(params).filter(([k]) => !FRAME_KEYS.includes(k)))

export const framedTargets = (canvas: Canvas, space: ToolSpace) => {
  /**
   * A framed entry's box in the group's coordinates, as the member at `toGroup` states it. Null for an unframed entry,
   * and when the box is not upright there (the member was turned, skewed or mirrored since).
   */
  const sharedBy = (entry: Entry, toGroup: Matrix): Shared | null => {
    const frame = frameFromParams(entry.params)
    const fromBox = frame && invert(frame.m)
    if (!frame || !fromBox) return null
    const m = multiply(toGroup, fromBox)
    if (m.a <= 0 || m.d <= 0 || Math.abs(m.b) * frame.w > BOX_TOL || Math.abs(m.c) * frame.h > BOX_TOL) return null
    return { name: entry.name, params: withoutFrame(entry.params), box: { x: m.e, y: m.f, w: m.a * frame.w, h: m.d * frame.h } }
  }

  /** Where the member `el` has the entry `want` describes, -1 when it has none. */
  const indexOfShared = (el: Element, toGroup: Matrix, want: Shared): number => canvas.getLiveEffects(el).findIndex((e) => {
    if (e.name !== want.name) return false
    const got = sharedBy(e, toGroup)
    return got !== null && (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(got.box[k] - want.box[k]) <= BOX_TOL) &&
      Object.entries(want.params).every(([k, v]) => got.params[k] === v)
  })

  /** Whether a shape outside `g`, in a group around it, has the entry too. */
  const heldAround = (g: Element, inv: Matrix, want: Shared): boolean => {
    const content = canvas.getSvgContent()
    let top = g
    // up to the group that stands on a layer
    while (top.parentElement?.tagName === 'g' && top.parentElement.parentNode !== content) top = top.parentElement
    return [...top.querySelectorAll('*')].some((el) => {
      if (g.contains(el) || el.closest(NOT_DRAWN)) return false
      const own = space.localToDoc(el)
      return own !== null && indexOfShared(el, multiply(inv, own), want) >= 0
    })
  }

  /** The entry named one of `names` that is `g`'s own, with where each member has it; null when there is none. */
  const groupEntry = (g: Element, inv: Matrix, members: FramedTarget['members'], names: string[]) => {
    const [first] = members
    for (const entry of canvas.getLiveEffects(first.el)) {
      const want = names.includes(entry.name) ? sharedBy(entry, first.toGroup) : null
      if (!want) continue
      const at = members.map((mem) => indexOfShared(mem.el, mem.toGroup, want))
      if (!at.includes(-1) && !heldAround(g, inv, want)) return { ...want, at }
    }
    return null
  }

  const shapeTarget = (el: Element, names: string[]): FramedTarget | null => {
    if (!canvas.canApplyLiveEffect(el)) return null
    const box = canvas.getLiveEffectsBox(el)
    const m = space.localToDoc(el)
    if (!box || !m) return null
    const stack = canvas.getLiveEffects(el)
    const i = stack.findIndex((e) => names.includes(e.name) && frameFromParams(e.params) === null)
    return { el, group: false, members: [{ el, toGroup: IDENTITY, index: i }], frame: distortFrame(box), matrix: m, inverse: invert(m) ?? IDENTITY, entry: i >= 0 ? stack[i] : null }
  }

  const groupTarget = (g: Element, names: string[]): FramedTarget | null => {
    const m = space.localToDoc(g)
    const inv = m && invert(m)
    if (!m || !inv) return null
    const members: FramedTarget['members'] = []
    for (const el of g.querySelectorAll('*')) {
      if (el.closest(NOT_DRAWN) || !canvas.canApplyLiveEffect(el)) continue
      const own = space.localToDoc(el)
      if (own) members.push({ el, toGroup: multiply(inv, own), index: -1 })
    }
    if (!members.length) return null
    const shared = groupEntry(g, inv, members, names)
    if (shared) {
      members.forEach((mem, i) => { mem.index = shared.at[i] })
      return { el: g, group: true, members, frame: shared.box, matrix: m, inverse: inv, entry: { name: shared.name, params: shared.params } }
    }
    // A new one: the members' source boxes, in the group's coordinates.
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const mem of members) {
      const b = canvas.getLiveEffectsBox(mem.el)
      if (!b) continue
      for (const p of [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x, y: b.y + b.height }, { x: b.x + b.width, y: b.y + b.height }]) {
        const q = applyMatrix(mem.toGroup, p)
        x0 = Math.min(x0, q.x)
        y0 = Math.min(y0, q.y)
        x1 = Math.max(x1, q.x)
        y1 = Math.max(y1, q.y)
      }
    }
    if (!Number.isFinite(x0)) return null
    return { el: g, group: true, members, frame: distortFrame({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }), matrix: m, inverse: inv, entry: null }
  }

  /** The target `el` is, for an effect named one of `names`: a shape that can take effects, or a group with such shapes in it. */
  const targetFor = (el: Element | null | undefined, names: string[]): FramedTarget | null => {
    // Drawing content below the layers only: not a layer, a selection grip or the canvas itself.
    const content = canvas.getSvgContent()
    if (!el || !content.contains(el) || el.parentNode === content) return null
    return el.tagName === 'g' ? groupTarget(el, names) : shapeTarget(el, names)
  }

  /**
   * Write the entry `{ name, params }` (for one of `names`) into every member, inside the caller's transaction. A member
   * that was a primitive is a path afterwards (`target.members` and, for a shape, `target.el` follow). False when a
   * member could not take it.
   */
  const write = (t: FramedTarget, name: string, params: Params): boolean => {
    const { x, y, w, h } = t.frame
    let ok = true
    for (const mem of t.members) {
      const stack = canvas.getLiveEffects(mem.el).map((e) => ({ name: e.name, params: { ...e.params } }))
      const own = t.group ? paramsFromFrame({ m: multiply({ a: 1, b: 0, c: 0, d: 1, e: -x, f: -y }, mem.toGroup), w, h }) : {}
      const entry = { name, params: { ...withoutFrame(params), ...own } }
      const index = mem.index >= 0 ? mem.index : stack.length
      stack[index] = entry
      const el = canvas.applyLiveEffectsTo(mem.el, stack)
      if (!el) {
        ok = false
        continue
      }
      if (t.el === mem.el) t.el = el
      mem.el = el
      mem.index = index
    }
    t.entry = { name, params: withoutFrame(params) }
    return ok
  }

  /** Take the entry out of every member, inside the caller's transaction. */
  const remove = (t: FramedTarget): void => {
    for (const mem of t.members) {
      if (mem.index < 0) continue
      const rest = canvas.getLiveEffects(mem.el).filter((_, j) => j !== mem.index)
      mem.index = -1
      if (rest.length) {
        const el = canvas.applyLiveEffectsTo(mem.el, rest)
        if (el) mem.el = el
      } else {
        canvas.removeLiveEffectsFrom(mem.el)
      }
    }
    t.entry = null
  }

  return { targetFor, write, remove }
}

/** The box's corners (top left, top right, bottom right, bottom left) in document units. */
export const frameCorners = (t: FramedTarget) => {
  const { x, y, w, h } = t.frame
  return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }].map((p) => applyMatrix(t.matrix, p))
}
