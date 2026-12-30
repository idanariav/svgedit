/**
 * Helpers for detaching content from group nesting so it becomes independent
 * top-level content (used by Duplicate, Copy and Paste) while looking the same:
 * in the same place, with the paint and opacity its groups gave it.
 * @module group-detach
 * @license MIT
 */

import Layer from './layer.ts'
import {
  getTransformList,
  matrixMultiply,
  transformListToTransform,
  borrowedSpaceAbove,
  getMatrixToContent
} from './math.ts'
import { carryFrame } from './object-state.ts'
import { paintHandedDown } from './inherited-paint.ts'
import { ART_ATTR } from './draw-inside.ts'

const isGroup = (el: Element | null): boolean =>
  el !== null && (el.tagName === 'g' || el.tagName === 'a') && !Layer.isLayer(el)

/**
 * A `<g>` that is a place shapes are edited in, not a group the user made: the art of Draw Inside, the wrapper of an
 * inverted mask. A copy made from inside it stays there, clipped or masked as its source.
 */
const isEditingSpace = (el: Element): boolean => el.hasAttribute(ART_ATTR) || el.hasAttribute('data-mask-invert')

/** The groups that hold `parent`'s children, `parent` itself first, up to (not including) the layer. */
const groupsFrom = (parent: Element | null): Element[] => {
  const groups: Element[] = []
  for (let el = parent; el && isGroup(el); el = el.parentElement) groups.push(el)
  return groups
}

const opacityOf = (el: Element): number => Number((el as SVGElement).style?.opacity || el.getAttribute('opacity') || 1)

const setOpacity = (el: Element, value: number): void => {
  const style = (el as SVGElement).style
  if (style?.opacity) style.removeProperty('opacity') // it would win over the attribute
  el.setAttribute('opacity', String(Math.round(Math.min(1, value) * 10000) / 10000))
}

const groupOpacity = (groups: Element[]): number => groups.reduce((o, g) => o * opacityOf(g), 1)

/** What `groups` (nearest first) do to the coordinates of what they hold. */
const matrixOf = (groups: Element[]): SVGMatrix => groups.reduce((matrix, group) => {
  const tlist = getTransformList(group)
  return tlist?.numberOfItems ? matrixMultiply(transformListToTransform(tlist).matrix, matrix) : matrix
}, transformListToTransform(null).matrix)

/**
 * Write onto `el`, a copy leaving `groups` (nearest first), what they gave it: the paint it inherited
 * (what it sets itself stays) and their opacity. Their filter, clip path, mask and blend mode belong to the group as a
 * whole and stay with it.
 */
export const applyGroupLook = (el: Element, groups: Element[]): void => {
  if (!groups.length) return
  const style = (el as SVGElement).style
  for (const [prop, value] of Object.entries(paintHandedDown(...groups))) {
    const own = style?.getPropertyValue(prop) || el.getAttribute(prop)
    if (own && own !== 'inherit') continue
    if (style?.getPropertyValue(prop)) style.removeProperty(prop)
    el.setAttribute(prop, value)
  }
  const opacity = groupOpacity(groups)
  if (opacity !== 1) setOpacity(el, opacityOf(el) * opacity)
}

/** A group frame as the clipboard carries it: the matrix from an object's parent to its layer, `[a, b, c, d, e, f]`. */
export type Frame = [number, number, number, number, number, number]

const IDENTITY_FRAME: Frame = [1, 0, 0, 1, 0, 0]

const frameOf = (parent: Element): Frame => {
  // a mask being edited is in the masked object's space, which no group of the mask's says
  const { a, b, c, d, e, f } = borrowedSpaceAbove(parent) ? getMatrixToContent(parent) : matrixOf(groupsFrom(parent))
  return [a, b, c, d, e, f]
}

/** Whether what `parent` holds is placed by more than its own transform: a group's child, or a shape of a mask being edited. */
const hasFrame = (parent: Element): boolean => isGroup(parent) || borrowedSpaceAbove(parent) !== null

const toMatrix = (frame: Frame): SVGMatrix => {
  const m = matrixMultiply()
  m.a = frame[0]; m.b = frame[1]; m.c = frame[2]; m.d = frame[3]; m.e = frame[4]; m.f = frame[5]
  return m
}

/** The point (`x`, `y`) of the drawing in the numbers of what `parent` holds. */
export const pointInFrame = (parent: Element, x: number, y: number): { x: number, y: number } => {
  if (!hasFrame(parent)) return { x, y }
  const m = toMatrix(frameOf(parent)).inverse()
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f }
}

/**
 * What Copy puts on the clipboard for `el`, so a paste anywhere shows what was copied: `el` itself when it is in no group or
 * edited mask, else a detached copy (same ids) with its groups' paint and opacity on it, and their `frame` for the paste to apply.
 */
export const standAlone = (el: Element): { el: Element, frame: Frame | null } => {
  const parent = el.parentElement
  if (!parent || !hasFrame(parent)) return { el, frame: null }
  const copy = el.cloneNode(true) as Element
  applyGroupLook(copy, groupsFrom(parent))
  return { el: copy, frame: frameOf(parent) }
}

/**
 * A copy about to be pasted inside `parent` (not yet in the drawing): the groups there apply their opacity to it again, so it
 * takes theirs off what it carries.
 */
export const fadeForGroups = (el: Element, parent: Element): void => {
  const opacity = groupOpacity(groupsFrom(parent))
  if (opacity !== 1 && opacity > 0) setOpacity(el, opacityOf(el) / opacity)
}

/**
 * Put a pasted copy, just inserted, where its source was: `frame` is what the clipboard says its source's groups did (not
 * trusted: the clipboard may be anyone's), and the groups it was pasted into apply their own transform again.
 * The transform goes on the element in the drawing, as Duplicate does it, so what follows a transform (a text's path) does.
 */
export const enterPasted = (el: Element, frame: unknown): void => {
  const parent = el.parentElement
  if (!parent) return
  const from = Array.isArray(frame) && frame.length === 6 && frame.every(Number.isFinite) ? frame as Frame : IDENTITY_FRAME
  const to = hasFrame(parent) ? frameOf(parent) : IDENTITY_FRAME
  if (from.some((v, i) => Math.abs(v - to[i]) > 1e-9)) carryFrame(el, toMatrix(from), toMatrix(to))
}

/**
 * Where a copy of one of `parent`'s children goes: out of every group, to the first ancestor that is not one (a layer, the
 * content root) or is an editing space; with the groups it leaves (nearest first) and their combined transform.
 * @param parent - Ancestor to start walking up from (inclusive)
 */
export const getGroupDetachTarget = (parent: Element): { targetParent: Element, matrix: SVGMatrix, groups: Element[] } => {
  const all = groupsFrom(parent)
  const space = all.findIndex(isEditingSpace)
  const groups = space < 0 ? all : all.slice(0, space)
  const targetParent = groups.length ? groups[groups.length - 1].parentElement as Element : parent
  return { targetParent, matrix: matrixOf(groups), groups }
}

/**
 * Bakes a `getGroupDetachTarget` matrix into an element's own transform, so
 * it lands in the same visual position after being moved out of its group
 * ancestors.
 * @param el - Element whose transform is updated in place
 */
export const applyGroupDetachTransform = (el: Element, groupMatrix: SVGMatrix): void => {
  // the one place that restates a transform for a new frame (rotation-first), shared with every reparenting write
  carryFrame(el, groupMatrix, matrixMultiply())
}
