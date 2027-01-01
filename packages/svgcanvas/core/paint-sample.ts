/**
 * Paint sampling: the solid colour an element shows at a point, for the eyedropper. An element's colour is its fill; when the fill is
 * none (or a paint server that has no colour, such as a pattern) it is the stroke. A gradient gives the colour at the point that was
 * clicked, and a paint that is not set on the element is the one it inherits from its groups (a fill nobody sets is SVG's black).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/tools/src/xform/eyedropper.rs` (sample the colour under
 * the cursor: a gradient's colour at that point, not its first stop), MIT OR Apache-2.0.
 * @module paint-sample
 * @license MIT
 */

import { applyMatrix, colorAt, findById, gradientOf, inheritedAttr, invert, paintValue, readGradient, readStops } from './gradient-edit.ts'
import type { Box, GradientModel, Point } from './gradient-edit.ts'
import { normalizeOpaque, parseCss, toHex } from './color.ts'

export interface SampledColor {
  /** `#rrggbb` */
  hex: string
  /** which paint it came from */
  prop: 'fill' | 'stroke'
  /** it is a gradient's colour at the point, not a plain paint */
  fromGradient: boolean
  /** how much of `hex` shows, 0..1: the paint's own alpha, its fill or stroke opacity, and the opacity of it and its groups */
  opacity: number
}

/** The paint an element has, inherited from its groups when it sets none (`null`: nothing up to the root sets it). */
export const effectivePaint = (el: Element, prop: 'fill' | 'stroke'): string | null => {
  for (let n: Element | null = el; n && n.tagName.toLowerCase() !== 'svg'; n = n.parentElement) {
    const v = paintValue(n, prop)
    if (v && v !== 'inherit') return v
  }
  return null
}

/** An opacity attribute or style as 0..1; one that is unset or unreadable hides nothing. */
const amount = (value: string | null): number => {
  const n = parseFloat(value ?? '')
  return Number.isFinite(n) ? Math.min(1, Math.max(0, value!.trim().endsWith('%') ? n / 100 : n)) : 1
}

const shownOpacity = (el: Element, prop: 'fill' | 'stroke'): number => {
  let out = 1
  let own: string | null = null
  for (let n: Element | null = el; n && n.tagName.toLowerCase() !== 'svg'; n = n.parentElement) {
    // a group's opacity applies to all of it; fill- and stroke-opacity are inherited, so the nearest one counts
    if (!n.classList.contains('layer')) out *= amount(paintValue(n, 'opacity'))
    own ??= paintValue(n, `${prop}-opacity`)
  }
  return out * amount(own)
}

/** Where along the gradient a point of the element's local space falls, 0..1 after the spread method. */
export const gradientParam = (scope: ParentNode, model: GradientModel, local: Point): number => {
  const inv = invert(model.toLocal)
  if (!inv) return 0
  const p = applyMatrix(inv, local)
  let t: number
  if (model.kind === 'linear') {
    const vx = model.p2.x - model.p1.x
    const vy = model.p2.y - model.p1.y
    const len2 = vx * vx + vy * vy
    t = len2 > 0 ? ((p.x - model.p1.x) * vx + (p.y - model.p1.y) * vy) / len2 : 0
  } else {
    t = model.r > 0 ? Math.hypot(p.x - model.p1.x, p.y - model.p1.y) / model.r : 0
  }
  const spread = inheritedAttr(scope, model.grad, 'spreadMethod') ?? 'pad'
  if (spread === 'repeat') return t - Math.floor(t)
  if (spread === 'reflect') {
    const m = ((t % 2) + 2) % 2
    return m > 1 ? 2 - m : m
  }
  return Math.min(1, Math.max(0, t))
}

/**
 * The colour of one paint of `el`, or null when it has none to give (`none`, a pattern, `currentColor`, an unreadable gradient).
 * @param point the click, in the element's local space; without one a gradient gives its middle
 * @param box the element's geometry box (`getBBox()`), needed for a gradient in object-bounding-box units
 */
const paintColor = (scope: ParentNode, el: Element, prop: 'fill' | 'stroke', point: Point | null, box: Box | null): SampledColor | null => {
  const value = effectivePaint(el, prop) ?? (prop === 'fill' ? '#000000' : null)
  if (!value || value === 'none') return null
  const solid = parseCss(value)
  if (solid && solid.a > 0) return { hex: toHex([solid.r, solid.g, solid.b]), prop, fromGradient: false, opacity: solid.a * shownOpacity(el, prop) }
  const grad = gradientOf(scope, el, prop) ?? (/^url\(/.test(value) ? findById(scope, /#([^'")\s]+)/.exec(value)?.[1] ?? '') : null)
  if (!grad || !/^(linear|radial)Gradient$/.test(grad.tagName)) return null
  // a gradient that cannot be placed (no box to lay it out on) still has colours: give its middle
  const model = readGradient(scope, grad, box)
  const stops = model?.stops ?? readStops(scope, grad)
  if (!stops.length) return null
  const t = model && point ? gradientParam(scope, model, point) : 0.5
  const stop = colorAt(stops, t)
  const hex = normalizeOpaque(stop.color)
  return hex ? { hex, prop, fromGradient: true, opacity: stop.opacity * shownOpacity(el, prop) } : null
}

/**
 * The solid colour `el` shows: its fill, else its stroke.
 * @param scope the drawing, to follow `url(#id)` paints
 */
export const sampleColor = (scope: ParentNode, el: Element, { point = null, box = null }: { point?: Point | null, box?: Box | null } = {}): SampledColor | null =>
  paintColor(scope, el, 'fill', point, box) ?? paintColor(scope, el, 'stroke', point, box)
