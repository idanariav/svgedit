/**
 * Paint layers: an object with more than one fill or stroke, a stroke aligned inside or outside its shape, a stroke with a blend
 * mode of its own, and a live Outline Stroke. An SVG element paints one fill and one stroke, so everything beyond that is drawn by
 * generated copies of the shape. Making one wraps the shape, in one undo step, as
 *
 *   <g se:layers="1">
 *     <path se:layer="stroke" se:layer-width="12" stroke="#fff" fill="none" d=…/>   generated paint under the shape
 *     <path id="base" fill=… stroke=… d=…/>                                         the shape: editable, its own paint
 *     <path se:layer="base-stroke" …/>                                              the shape's stroke, when it is aligned or blended
 *     <path se:layer="outline" fill=… d=… (the stroke's outline)/>                  a live Outline Stroke
 *   </g>
 *   <clipPath id="lc-…" se:clip-for="…">…</clipPath>                                keeps an aligned stroke on its side
 *
 * The children are in paint order. The base keeps its fill and stroke as plain attributes, so every panel and tool that edits a
 * shape still edits it (a paint change on the wrapper reaches the base only: `isLayer`); a layer holds its own paint as plain
 * attributes too, and only its geometry is derived: the copies follow the base on every change of the drawing that touches the
 * group (`documentChanged`), as part of that change (`snapshotHistory.derive`), so an undo brings them back with the base. A viewer
 * that ignores `se:` draws the same picture.
 *
 * The kinds: `fill` and `stroke` are another fill and stroke (own paint, opacity, blend mode, width, alignment); `outline` is the
 * stroke of the base as a filled shape (VectorCraft's Outline Stroke live effect: its paint is a fill, so it can be a gradient or
 * a pattern, and the centreline stays editable in the base); `base-stroke` is the base's own stroke, drawn by a layer because
 * the base itself cannot align or blend it: the base then reads `style="stroke: none"` while its `stroke` attribute (and the
 * width, caps, dashes) stay the values the panels edit.
 *
 * Alignment is the double-width stroke clipped to the inside of the shape (a `clipPath` of its geometry) or to the outside (the
 * same geometry as a hole in a frame, `evenodd`): standard SVG, closed shapes only (inside and outside mean nothing on an open
 * path). Everything but the base is generated or owned by a layer; `checkDrawing` reports a structure that lost a part.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/doc/src/appearance.rs` (the fill and stroke
 * stack: opacity, blend mode and visibility per item), `crates/svg/src/export/paint.rs` (`side_attr`: the clip and the mask of
 * an aligned stroke) and `crates/effects` (`path.outlineStroke`), MIT OR Apache-2.0.
 * @module paint-layers
 * @license MIT
 */

import { seNames } from './se-attrs.ts'
import { element, getAt, getAttr, setAttr, updateAt, walk } from './model/node.ts'
import type { Attr, ModelElement, ModelNode } from './model/node.ts'
import { addDefinition, findById, pathOfId, removeIds, setAttrsById, withChildren } from './model/edit.ts'
import { declarations } from './model/style.ts'
import { geometricBounds } from './model/bounds.ts'
import { share } from './snapshot-history.ts'
import { styleWith, BLEND_MODES } from './transparency.ts'
import type { BlendMode } from './transparency.ts'
import { widthOutline } from './width-outline.ts'
import type { WidthPoint } from './width-profile.ts'
import { parseAnchors, CLOSE_TOL } from './anchor-path.ts'
import { registerElementCheck } from './drawing-invariants.ts'
import type { DocumentChangedDetail } from './document-changes.ts'
import type SvgCanvas from '../svgcanvas.ts'

export const WRAP_ATTR = 'se:layers'
export const LAYER_ATTR = 'se:layer'
export const WIDTH_ATTR = 'se:layer-width'
export const ALIGN_ATTR = 'se:stroke-align'
export const BLEND_ATTR = 'se:stroke-blend'
export const CLIP_FOR_ATTR = 'se:clip-for'

export type LayerKind = 'fill' | 'stroke' | 'outline' | 'base-stroke'
export type Align = 'center' | 'inside' | 'outside'
export const LAYER_KINDS: readonly LayerKind[] = ['fill', 'stroke', 'outline', 'base-stroke']
export const ALIGNS: readonly Align[] = ['center', 'inside', 'outside']

/** What can be the base: a shape (text has no geometry to copy). */
const BASE_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'])
/** The shapes whose stroke has an inside and an outside (the path decides by its own closure). */
const CLOSED_TAGS = new Set(['rect', 'circle', 'ellipse', 'polygon'])
/** Groups whose children are generated or held in place by their parent: their shapes are not layered. */
const HELD_PARENTS = seNames((a) => a.holds).filter((name) => name !== WRAP_ATTR)
const UNRENDERED = new Set(['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker'])

/** The attributes that make up a shape's geometry: what a layer copies from the base. */
const GEOMETRY = new Set(['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'points', 'x1', 'y1', 'x2', 'y2', 'transform', 'fill-rule'])
/** The stroke properties a `base-stroke` layer takes from the base. */
const STROKE_PROPS = ['stroke', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset']
const FULL: WidthPoint[] = [[0, 1, 1], [1, 1, 1]]
/** The properties that belong to the whole object, not to its shape: they live on the wrapper. */
const OBJECT_LEVEL = ['opacity', 'filter', 'clip-path', 'mask']

const attrs = (o: Record<string, string>): Attr[] => Object.entries(o).map(([name, value]) => ({ name, value }))
const isEl = (n: ModelNode): n is ModelElement => n.kind === 'element'
const num = (v: string | undefined, fallback: number): number => {
  const n = v === undefined ? NaN : parseFloat(v)
  return Number.isFinite(n) ? n : fallback
}
const round = (n: number): string => String(Math.round(n * 1000) / 1000)
const refId = (value: string | undefined): string | undefined => /^url\(\s*["']?#([^"')]+)["']?\s*\)$/.exec(value ?? '')?.[1]

/** The own value of a property the way the browser resolves it: `style` over the attribute. */
const styled = (el: ModelElement, name: string): string | undefined => declarations(getAttr(el, 'style'))[name] ?? getAttr(el, name)

export const isWrapper = (el: ModelElement): boolean => el.name === 'g' && getAttr(el, WRAP_ATTR) !== undefined
export const layerKind = (el: ModelElement): LayerKind | undefined => {
  const k = getAttr(el, LAYER_ATTR)
  return LAYER_KINDS.find((x) => x === k)
}

/** The base of a layers wrapper: its first child that is not a layer (wherever a z-order command put it). */
export const baseIn = (wrap: ModelElement): ModelElement | undefined =>
  wrap.children.find((c): c is ModelElement => isEl(c) && getAttr(c, LAYER_ATTR) === undefined && BASE_TAGS.has(c.name))

/**
 * The element that holds an object's own fill and stroke, in the DOM: a layers wrapper's base ({@link baseIn}), else the
 * object itself. What belongs to the whole object (opacity, blend mode) stays on the wrapper.
 */
export const baseElementOf = (el: Element): Element => !el.hasAttribute(WRAP_ATTR)
  ? el
  : Array.from(el.children).find((c) => !c.hasAttribute(LAYER_ATTR) && BASE_TAGS.has(c.tagName)) ?? el

/** Path data for the geometry of a shape element, or '' when it has none. */
export const shapeD = (el: ModelElement): string => {
  const n = (name: string): number => num(getAttr(el, name), 0)
  switch (el.name) {
    case 'path': return getAttr(el, 'd') ?? ''
    case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`
    case 'polyline': return `M${getAttr(el, 'points') ?? ''}`
    case 'polygon': return `M${getAttr(el, 'points') ?? ''}Z`
    case 'circle': case 'ellipse': {
      const rx = el.name === 'circle' ? n('r') : n('rx')
      const ry = el.name === 'circle' ? n('r') : n('ry')
      const [cx, cy] = [n('cx'), n('cy')]
      return `M${round(cx - rx)} ${round(cy)}A${round(rx)} ${round(ry)} 0 1 0 ${round(cx + rx)} ${round(cy)}A${round(rx)} ${round(ry)} 0 1 0 ${round(cx - rx)} ${round(cy)}Z`
    }
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]
      let rx = getAttr(el, 'rx') === undefined ? n('ry') : n('rx')
      let ry = getAttr(el, 'ry') === undefined ? rx : n('ry')
      rx = Math.min(rx, w / 2)
      ry = Math.min(ry, h / 2)
      if (!(rx > 0) || !(ry > 0)) return `M${x} ${y}H${round(x + w)}V${round(y + h)}H${x}Z`
      const a = `A${round(rx)} ${round(ry)} 0 0 1 `
      return `M${round(x + rx)} ${y}H${round(x + w - rx)}${a}${round(x + w)} ${round(y + ry)}V${round(y + h - ry)}${a}${round(x + w - rx)} ${round(y + h)}` +
        `H${round(x + rx)}${a}${x} ${round(y + h - ry)}V${round(y + ry)}${a}${round(x + rx)} ${y}Z`
    }
    default: return ''
  }
}

/** Whether every piece of `base` is closed: a stroke alignment needs an inside. */
export const isClosedShape = (base: ModelElement): boolean => {
  if (CLOSED_TAGS.has(base.name)) return true
  if (base.name !== 'path') return false
  const subs = parseAnchors(getAttr(base, 'd') ?? '', CLOSE_TOL)
  return subs.length > 0 && subs.every((s) => s.closed)
}

const strokeWidthOf = (base: ModelElement): number => Math.max(0, num(styled(base, 'stroke-width'), 1))
const hasStroke = (base: ModelElement): boolean => {
  const s = getAttr(base, 'stroke')?.trim()
  return !!s && s !== 'none' && s !== 'transparent' && strokeWidthOf(base) > 0
}

const alignOf = (el: ModelElement): Align => ALIGNS.find((a) => a === getAttr(el, ALIGN_ATTR)) ?? 'center'
const blendOfStroke = (base: ModelElement): BlendMode => BLEND_MODES.find((m) => m === getAttr(base, BLEND_ATTR)) ?? 'normal'

/** Whether the base's own stroke is drawn by a layer (aligned, or with a blend mode of its own). */
export const strokeDelegated = (base: ModelElement): boolean => hasStroke(base) && (alignOf(base) !== 'center' || blendOfStroke(base) !== 'normal')

/** `base`'s geometry as attributes (the `transform` and the fill rule included). */
const geometryOf = (base: ModelElement): Attr[] => base.attrs.filter((a) => GEOMETRY.has(a.name))

/** The part of a layer element that is the layer's own (everything but the geometry). */
const ownPart = (layer: ModelElement): Attr[] => layer.attrs.filter((a) => !GEOMETRY.has(a.name))

const withAttr = (list: Attr[], name: string, value: string | null): Attr[] => {
  const rest = list.filter((a) => a.name !== name)
  return value === null ? rest : [...rest, { name, value }]
}

/** The clip that keeps a stroke of `layerId` on one side of `base`: its geometry (inside) or a frame with that hole (outside). */
export const clipFor = (layerId: string, base: ModelElement, side: 'inside' | 'outside', reach: number): ModelElement => {
  const d = shapeD(base)
  const rule = getAttr(base, 'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero'
  let shape: Attr[]
  if (side === 'inside') {
    shape = attrs({ d, 'clip-rule': rule })
  } else {
    const b = geometricBounds(element(base.name, geometryOf(base).filter((a) => a.name !== 'transform')))
    const m = reach + 10
    const [x0, y0, x1, y1] = b ? [b.x - m, b.y - m, b.x + b.width + m, b.y + b.height + m] : [-1e5, -1e5, 1e5, 1e5]
    shape = attrs({ d: `M${round(x0)} ${round(y0)}H${round(x1)}V${round(y1)}H${round(x0)}Z${d}`, 'clip-rule': 'evenodd' })
  }
  return element('clipPath', attrs({ id: `lc-${layerId}`, clipPathUnits: 'userSpaceOnUse', [CLIP_FOR_ATTR]: layerId }), [element('path', shape)])
}

/** The outline of `base`'s stroke as path data (the live Outline Stroke). */
export const outlineD = (base: ModelElement, width: number, cap: string | undefined, join: string | undefined, miter: number | undefined): string => {
  const c = (['butt', 'round', 'square'] as const).find((x) => x === cap)
  const j = (['miter', 'round', 'bevel'] as const).find((x) => x === join)
  return widthOutline(shapeD(base), width, FULL, { cap: c, join: j, miterLimit: miter }) ?? ''
}

/** A layer drawn from `layer` (its own attributes) and `base` (its geometry): the new element and the clip it needs, if any. */
export const renderLayer = (layer: ModelElement, base: ModelElement): { el: ModelElement, clip: ModelElement | null } => {
  const kind = layerKind(layer)
  const id = getAttr(layer, 'id') ?? ''
  let own = ownPart(layer)
  let name = base.name
  let geometry = geometryOf(base)
  let clip: ModelElement | null = null
  if (kind === 'base-stroke') {
    // everything but the identity and the blend mode comes from the base
    own = layer.attrs.filter((a) => a.name === 'id' || a.name === LAYER_ATTR || a.name === 'display')
    own = [...own, ...attrs({ fill: 'none', 'stroke-width': '1' })]
    for (const p of STROKE_PROPS) { const v = getAttr(base, p); if (v !== undefined) own = withAttr(own, p, v) }
    const blend = blendOfStroke(base)
    if (blend !== 'normal') own = withAttr(own, 'style', styleWith(null, 'mix-blend-mode', blend))
  }
  if (kind === 'stroke' || kind === 'base-stroke') {
    const w = kind === 'stroke' ? Math.max(0, num(getAttr(layer, WIDTH_ATTR), 1)) : strokeWidthOf(base)
    const align = kind === 'stroke' ? alignOf(layer) : alignOf(base)
    const side = align !== 'center' && isClosedShape(base) ? align : null
    own = withAttr(own, 'stroke-width', round(side ? w * 2 : w))
    own = withAttr(own, 'clip-path', side ? `url(#lc-${id})` : null)
    if (side) clip = clipFor(id, base, side, w * 2)
  } else if (kind === 'outline') {
    const w = Math.max(0, num(getAttr(layer, WIDTH_ATTR), 1))
    name = 'path'
    geometry = attrs({ d: outlineD(base, w, getAttr(layer, 'stroke-linecap'), getAttr(layer, 'stroke-linejoin'), num(getAttr(layer, 'stroke-miterlimit'), 4)) })
    const t = getAttr(base, 'transform')
    if (t !== undefined) geometry.push({ name: 'transform', value: t })
    own = withAttr(own, 'fill-rule', 'nonzero')
  }
  return { el: element(name, [...own, ...geometry]), clip }
}

/** `base` with its own stroke hidden (`style`) while a layer draws it, or showing it again. */
const withStrokeShown = (base: ModelElement, delegated: boolean): ModelElement => {
  const style = getAttr(base, 'style')
  const hidden = declarations(style).stroke === 'none'
  if (delegated === hidden) return base
  if (delegated) return setAttr(base, 'style', styleWith(style ?? null, 'stroke', 'none'))
  return setAttr(base, 'style', styleWith(style ?? null, 'stroke', null))
}

/** The ids of every element in the drawing that is a layer, and the clip paths made for layers. */
const survey = (root: ModelElement): { layers: Set<string>, clips: Array<{ id: string, forId: string }> } => {
  const layers = new Set<string>()
  const clips: Array<{ id: string, forId: string }> = []
  walk(root, (n) => {
    if (!isEl(n)) return
    const lid = getAttr(n, LAYER_ATTR) !== undefined ? getAttr(n, 'id') : undefined
    if (lid) layers.add(lid)
    const forId = n.name === 'clipPath' ? getAttr(n, CLIP_FOR_ATTR) : undefined
    if (forId) clips.push({ id: getAttr(n, 'id') ?? '', forId })
  })
  return { layers, clips }
}

/**
 * The drawing with the generated parts of the layers wrapper `wrapId` matching its base: every layer's geometry and derived
 * paint, the base-stroke layer (made, kept or removed by what the base asks of it), the base's stroke hidden or shown, and the
 * clip paths. A wrapper whose base is gone goes with all its layers. `root` itself when everything already matches.
 * @param newId gives the id of a base-stroke layer that has to be made
 */
export const refreshLayers = (root: ModelElement, wrapId: string, newId: () => string): ModelElement => {
  const path = pathOfId(root, wrapId)
  const wrap = path ? getAt(root, path) : undefined
  if (!path || !wrap || !isEl(wrap) || !isWrapper(wrap)) return root
  const base = baseIn(wrap)
  if (!base) return cleanClips(removeIds(root, [wrapId]), new Set())
  const delegated = strokeDelegated(base)
  const nextBase = withStrokeShown(base, delegated)
  const wanted = new Map<string, ModelElement>()
  let hasBaseStroke = false
  const kids: ModelNode[] = []
  for (const c of wrap.children) {
    if (c === base) { kids.push(share(base, nextBase) === base ? base : nextBase); continue }
    if (!isEl(c) || layerKind(c) === undefined) { kids.push(c); continue }
    if (layerKind(c) === 'base-stroke') {
      if (!delegated || hasBaseStroke) continue // none wanted, or a copy of one (a duplicate beside it): dropped
      hasBaseStroke = true
    }
    const r = renderLayer(c, nextBase)
    if (r.clip) wanted.set(r.clip.attrs.find((a) => a.name === 'id')?.value ?? '', r.clip)
    kids.push(share(c, r.el) === c ? c : r.el)
  }
  if (delegated && !hasBaseStroke) {
    const at = kids.findIndex((c) => isEl(c) && getAttr(c, 'id') === getAttr(base, 'id'))
    const made = renderLayer(element(base.name, attrs({ id: newId(), [LAYER_ATTR]: 'base-stroke' })), nextBase)
    if (made.clip) wanted.set(made.clip.attrs.find((a) => a.name === 'id')?.value ?? '', made.clip)
    kids.splice(at + 1, 0, made.el)
  }
  const same = kids.length === wrap.children.length && kids.every((c, i) => c === wrap.children[i])
  let next = same ? root : withChildren(root, path, () => kids)
  next = reconcileClips(next, wrapId, wanted)
  return next
}

/** The drawing with the clips of the wrapper's layers matching `wanted` (made, rewritten, or removed), and no stale clip anywhere. */
const reconcileClips = (root: ModelElement, wrapId: string, wanted: Map<string, ModelElement>): ModelElement => {
  const wrap = findById(root, wrapId)
  const mine = new Set<string>()
  if (wrap) for (const c of wrap.children) if (isEl(c) && getAttr(c, LAYER_ATTR) !== undefined) mine.add(getAttr(c, 'id') ?? '')
  let next = root
  const existing = new Map<string, ModelElement>()
  walk(next, (n) => { if (isEl(n) && n.name === 'clipPath' && getAttr(n, CLIP_FOR_ATTR)) existing.set(getAttr(n, 'id') ?? '', n) })
  for (const [id, clip] of wanted) {
    const old = existing.get(id)
    if (!old) next = addDefinition(next, clip)
    else if (share(old, clip) !== old) {
      const p = pathOfId(next, id)
      if (p) next = updateAt(next, p, () => clip)
    }
  }
  return cleanClips(next, mine, wanted)
}

/** Remove the layer clips whose layer is gone (or, for this wrapper's layers, no longer aligned). */
const cleanClips = (root: ModelElement, mine: Set<string>, wanted: Map<string, ModelElement> = new Map()): ModelElement => {
  const { layers, clips } = survey(root)
  const stale = clips.filter((c) => !layers.has(c.forId) || (mine.has(c.forId) && !wanted.has(c.id))).map((c) => c.id)
  return stale.length ? removeIds(root, stale) : root
}

// ---------------------------------------------------------------- the operations (model functions)

/** What a new layer is made from. */
export interface LayerSpec {
  kind: 'fill' | 'stroke' | 'outline'
  paint?: string
  width?: number
  opacity?: number
  blend?: BlendMode
  align?: Align
  /** where it goes in the paint order: under the base (the default), over it, or an index among the wrapper's children */
  at?: 'under' | 'over' | number
}

/** The layers wrapper holding `id`: the wrapper itself, or the one `id` is a child of. */
export const wrapperIdOf = (root: ModelElement, id: string): string | undefined => {
  const p = pathOfId(root, id)
  if (!p) return undefined
  const here = getAt(root, p)
  if (here && isEl(here) && isWrapper(here)) return id
  const parent = p.length ? getAt(root, p.slice(0, -1)) : undefined
  return parent && isEl(parent) && isWrapper(parent) ? getAttr(parent, 'id') : undefined
}

/** The drawing with the shape `baseId` wrapped (a no-op, `root`, when it is a wrapper's base already). */
export const wrapForLayers = (root: ModelElement, baseId: string, wrapId: string): ModelElement => {
  const path = pathOfId(root, baseId)
  const base = path && path.length ? getAt(root, path) : undefined
  if (!path || !base || !isEl(base) || !BASE_TAGS.has(base.name)) return root
  const parent = getAt(root, path.slice(0, -1))
  if (parent && isEl(parent) && isWrapper(parent)) return root
  // what belongs to the whole object (opacity, effects, a clip or mask, how it blends) moves up to the wrapper, so it covers every layer
  const decl = declarations(getAttr(base, 'style'))
  const lifted = ['mix-blend-mode', 'isolation'].filter((k) => decl[k] !== undefined)
  const objectStyle = lifted.map((k) => `${k}: ${decl[k]}`).join('; ')
  const rest = lifted.length ? Object.entries(decl).filter(([k]) => !lifted.includes(k)).map(([k, v]) => `${k}: ${v}`).join('; ') : undefined
  let inner: ModelElement = base
  const wrapAttrs: Attr[] = attrs({ id: wrapId, [WRAP_ATTR]: '1' })
  for (const name of OBJECT_LEVEL) {
    const v = getAttr(inner, name)
    if (v !== undefined) { wrapAttrs.push({ name, value: v }); inner = setAttr(inner, name, null) }
  }
  if (objectStyle) { wrapAttrs.push({ name: 'style', value: objectStyle }); inner = setAttr(inner, 'style', rest || null) }
  const wrap = element('g', wrapAttrs, [inner])
  const at = path[path.length - 1]
  return withChildren(root, path.slice(0, -1), (kids) => kids.map((k, i) => (i === at ? wrap : k)))
}

/** A new layer element for `spec`, its paint taken from the base where the spec says nothing. */
const newLayer = (base: ModelElement, id: string, spec: LayerSpec): ModelElement => {
  const w = spec.width ?? (spec.kind === 'fill' ? 0 : Math.max(strokeWidthOf(base) * 2, strokeWidthOf(base) + 4))
  const paint = spec.paint ?? '#ffffff'
  const own: Record<string, string> = { id, [LAYER_ATTR]: spec.kind }
  if (spec.kind === 'fill') Object.assign(own, { fill: paint, stroke: 'none' })
  else {
    if (spec.kind === 'stroke') Object.assign(own, { fill: 'none', stroke: paint, [WIDTH_ATTR]: round(w) })
    else Object.assign(own, { fill: paint, stroke: 'none', [WIDTH_ATTR]: round(w) })
    for (const p of ['stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset']) {
      const v = getAttr(base, p)
      if (v !== undefined && (spec.kind === 'stroke' || p !== 'stroke-dasharray')) own[p] = v
    }
    if (spec.kind === 'stroke' && spec.align && spec.align !== 'center') own[ALIGN_ATTR] = spec.align
  }
  if (spec.opacity !== undefined && spec.opacity < 1) own.opacity = round(spec.opacity)
  let layer = element(base.name, attrs(own))
  if (spec.blend && spec.blend !== 'normal') layer = setAttr(layer, 'style', styleWith(null, 'mix-blend-mode', spec.blend))
  return layer
}

/** The drawing with a new layer in the wrapper `wrapId`, made (and its clip) like any refresh would. */
export const addLayer = (root: ModelElement, wrapId: string, layerId: string, spec: LayerSpec, newId: () => string): ModelElement => {
  const path = pathOfId(root, wrapId)
  const wrap = path ? getAt(root, path) : undefined
  if (!path || !wrap || !isEl(wrap) || !isWrapper(wrap)) return root
  const base = baseIn(wrap)
  if (!base) return root
  const layer = newLayer(base, layerId, spec)
  const baseAt = wrap.children.indexOf(base)
  const at = typeof spec.at === 'number' ? Math.max(0, Math.min(wrap.children.length, spec.at)) : spec.at === 'over' ? baseAt + 1 : baseAt
  const added = withChildren(root, path, (kids) => [...kids.slice(0, at), layer, ...kids.slice(at)])
  return refreshLayers(added, wrapId, newId)
}

/** What a row of the stack can change. `paint`, `width` and `opacity` of a base row are the base's own attributes. */
export interface LayerPatch {
  paint?: string
  width?: number
  opacity?: number
  blend?: BlendMode
  visible?: boolean
  align?: Align
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

/** The drawing with `layerId`'s settings changed. `layerId` can also be the base of a wrapper (its fill row) or `<baseId>:stroke`. */
export const patchLayer = (root: ModelElement, layerId: string, patch: LayerPatch, newId: () => string): ModelElement => {
  const strokeRow = layerId.endsWith(':stroke')
  const id = strokeRow ? layerId.slice(0, -':stroke'.length) : layerId
  const target = findById(root, id)
  if (!target) return root
  const wrapId = wrapperIdOf(root, id)
  const isBase = !!wrapId && layerKind(target) === undefined
  const kind = layerKind(target)
  const set: Record<string, string | null> = {}
  const base = target
  if (isBase && !strokeRow) { // the base's fill row
    if (patch.paint !== undefined) set.fill = patch.paint
    if (patch.opacity !== undefined) set['fill-opacity'] = patch.opacity >= 1 ? null : round(clamp01(patch.opacity))
    if (patch.blend !== undefined) set.style = styleWith(getAttr(base, 'style') ?? null, 'mix-blend-mode', patch.blend === 'normal' ? null : patch.blend)
  } else if (isBase) { // the base's stroke row
    if (patch.paint !== undefined) set.stroke = patch.paint
    if (patch.width !== undefined) set['stroke-width'] = round(Math.max(0, patch.width))
    if (patch.opacity !== undefined) set['stroke-opacity'] = patch.opacity >= 1 ? null : round(clamp01(patch.opacity))
    if (patch.blend !== undefined) set[BLEND_ATTR] = patch.blend === 'normal' ? null : patch.blend
    if (patch.align !== undefined) set[ALIGN_ATTR] = patch.align === 'center' ? null : patch.align
  } else if (kind) {
    if (patch.paint !== undefined) Object.assign(set, kind === 'stroke' ? { stroke: patch.paint } : { fill: patch.paint })
    if (patch.width !== undefined && kind !== 'fill') set[WIDTH_ATTR] = round(Math.max(0, patch.width))
    if (patch.opacity !== undefined) set.opacity = patch.opacity >= 1 ? null : round(clamp01(patch.opacity))
    if (patch.blend !== undefined) set.style = styleWith(getAttr(target, 'style') ?? null, 'mix-blend-mode', patch.blend === 'normal' ? null : patch.blend)
    if (patch.visible !== undefined) set.display = patch.visible ? null : 'none'
    if (patch.align !== undefined && kind === 'stroke') set[ALIGN_ATTR] = patch.align === 'center' ? null : patch.align
  }
  if (!Object.keys(set).length) return root
  const changed = setAttrsById(root, id, set)
  return wrapId ? refreshLayers(changed, wrapId, newId) : changed
}

/** The drawing without the layer `layerId` (and its clip). */
export const removeLayer = (root: ModelElement, layerId: string, newId: () => string): ModelElement => {
  const target = findById(root, layerId)
  const wrapId = wrapperIdOf(root, layerId)
  if (!target || !wrapId || layerKind(target) === undefined || layerKind(target) === 'base-stroke') return root
  return refreshLayers(removeIds(root, [layerId]), wrapId, newId)
}

/** The drawing with the layer `layerId` one step earlier (`-1`, under) or later (`1`, over) in the paint order. */
export const moveLayer = (root: ModelElement, layerId: string, dir: -1 | 1): ModelElement => {
  const wrapId = wrapperIdOf(root, layerId)
  const wrapPath = wrapId ? pathOfId(root, wrapId) : undefined
  if (!wrapPath) return root
  return withChildren(root, wrapPath, (kids) => {
    const from = kids.findIndex((k) => isEl(k) && getAttr(k, 'id') === layerId)
    const to = from + dir
    if (from < 0 || to < 0 || to >= kids.length) return kids
    const out = [...kids]
    ;[out[from], out[to]] = [out[to], out[from]]
    return out
  })
}

/** The drawing with a copy of the layer `layerId` (new id) right over it. */
export const duplicateLayer = (root: ModelElement, layerId: string, copyId: string, newId: () => string): ModelElement => {
  const target = findById(root, layerId)
  const wrapId = wrapperIdOf(root, layerId)
  const wrapPath = wrapId ? pathOfId(root, wrapId) : undefined
  if (!target || !wrapId || !wrapPath || layerKind(target) === undefined || layerKind(target) === 'base-stroke') return root
  const copy = setAttr(target, 'id', copyId)
  const out = withChildren(root, wrapPath, (kids) => {
    const at = kids.findIndex((k) => isEl(k) && getAttr(k, 'id') === layerId)
    return [...kids.slice(0, at + 1), copy, ...kids.slice(at + 1)]
  })
  return refreshLayers(out, wrapId, newId)
}

/**
 * The drawing with the wrapper `wrapId` released: the layers are plain shapes now (their geometry as it is, their clips theirs),
 * in a plain group, in the same paint order. The base keeps showing its stroke through the layer that draws it.
 */
export const releaseLayers = (root: ModelElement, wrapId: string): ModelElement => {
  const path = pathOfId(root, wrapId)
  const wrap = path ? getAt(root, path) : undefined
  if (!path || !wrap || !isEl(wrap) || !isWrapper(wrap)) return root
  const owned = new Set(wrap.children.filter(isEl).filter((c) => layerKind(c) !== undefined).map((c) => getAttr(c, 'id') ?? ''))
  let next = updateAt(root, path, (n) => {
    if (!isEl(n)) return n
    const kids = n.children.map((c) => (isEl(c) && layerKind(c) !== undefined ? element(c.name, c.attrs.filter((a) => a.name !== LAYER_ATTR && a.name !== WIDTH_ATTR && a.name !== ALIGN_ATTR), c.children) : c))
    return element('g', n.attrs.filter((a) => a.name !== WRAP_ATTR), kids)
  })
  walk(next, (n) => {
    if (isEl(n) && n.name === 'clipPath' && owned.has(getAttr(n, CLIP_FOR_ATTR) ?? '')) next = setAttrsById(next, getAttr(n, 'id') ?? '', { [CLIP_FOR_ATTR]: null })
  })
  return next
}

/**
 * The live Outline Stroke: an `outline` layer over the base, filled with the base's stroke paint at its width, and the base's own
 * stroke taken off (it is drawn by the layer now; its caps, joins and dashes stay on the base and the layer reads them when made).
 */
export const outlineStroke = (root: ModelElement, wrapId: string, layerId: string, newId: () => string): ModelElement => {
  const wrap = findById(root, wrapId)
  const base = wrap && isWrapper(wrap) ? baseIn(wrap) : undefined
  if (!base || !hasStroke(base)) return root
  const baseId = getAttr(base, 'id') ?? ''
  const spec: LayerSpec = { kind: 'outline', paint: getAttr(base, 'stroke') ?? '#000000', width: strokeWidthOf(base), at: 'over' }
  const withLayer = addLayer(root, wrapId, layerId, spec, newId)
  const opacity = getAttr(base, 'stroke-opacity')
  const hidden = setAttrsById(withLayer, baseId, { stroke: 'none', [ALIGN_ATTR]: null, [BLEND_ATTR]: null, 'stroke-opacity': null })
  return opacity === undefined ? refreshLayers(hidden, wrapId, newId) : refreshLayers(setAttrsById(hidden, layerId, { opacity }), wrapId, newId)
}

// ---------------------------------------------------------------- the rows (what a panel shows)

/** One row of an object's paint stack, topmost first (as Illustrator's Appearance panel lists it). */
export interface LayerRow {
  /** the layer's id; the base's id for its fill; `<baseId>:stroke` for its stroke */
  id: string
  role: 'layer' | 'base-fill' | 'base-stroke'
  kind: 'fill' | 'stroke' | 'outline'
  paint: string
  opacity: number
  blend: BlendMode
  visible: boolean
  width: number
  align: Align
}

/** The rows of the wrapper `wrap`, topmost first. The delegated stroke layer is not a row of its own: the base's stroke row stands for it. */
export const rowsOf = (wrap: Element): LayerRow[] => {
  const kids = Array.from(wrap.children)
  const baseEl = kids.find((c) => BASE_TAGS.has(c.tagName) && !c.hasAttribute(LAYER_ATTR))
  const get = (el: Element, n: string): string | undefined => el.getAttribute(n) ?? undefined
  const rows: LayerRow[] = []
  for (const c of kids) {
    const k = LAYER_KINDS.find((x) => x === c.getAttribute(LAYER_ATTR))
    if (c === baseEl) {
      const style = declarations(get(c, 'style'))
      rows.push({ id: c.id, role: 'base-fill', kind: 'fill', paint: get(c, 'fill') ?? '#000000', opacity: num(get(c, 'fill-opacity'), 1), blend: blendOfModel(style['mix-blend-mode']), visible: true, width: 0, align: 'center' })
      rows.push({
        id: `${c.id}:stroke`,
        role: 'base-stroke',
        kind: 'stroke',
        paint: get(c, 'stroke') ?? 'none',
        opacity: num(get(c, 'stroke-opacity'), 1),
        blend: BLEND_MODES.find((m) => m === get(c, BLEND_ATTR)) ?? 'normal',
        visible: true,
        width: num(get(c, 'stroke-width'), 1),
        align: ALIGNS.find((a) => a === get(c, ALIGN_ATTR)) ?? 'center'
      })
    } else if (k && k !== 'base-stroke') {
      const style = declarations(get(c, 'style'))
      rows.push({
        id: c.id,
        role: 'layer',
        kind: k,
        paint: (k === 'stroke' ? get(c, 'stroke') : get(c, 'fill')) ?? '#000000',
        opacity: num(get(c, 'opacity'), 1),
        blend: blendOfModel(style['mix-blend-mode']),
        visible: get(c, 'display') !== 'none',
        width: num(get(c, WIDTH_ATTR), 0),
        align: ALIGNS.find((a) => a === get(c, ALIGN_ATTR)) ?? 'center'
      })
    }
  }
  return rows.reverse()
}

const blendOfModel = (v: string | undefined): BlendMode => BLEND_MODES.find((m) => m === v?.toLowerCase()) ?? 'normal'

// ---------------------------------------------------------------- the canvas service

type Host = Pick<SvgCanvas, 'getNextId' | 'getSvgContent' | 'snapshotHistory' | 'getSelectedElements' | 'selectOnly' | 'clearSelection' | 'bind'>

/** The paint-layer operations on the selection (`svgCanvas.paintLayers`); each is one undo step. */
/** A paint stack as a graphic style keeps it: the base stroke's alignment and blend, and the extra layers with their place about the shape's own fill. */
export interface AppearanceSpec {
  base: { align: Align, blend: BlendMode }
  layers: Array<{ kind: 'fill' | 'stroke' | 'outline', paint: string, width: number, opacity: number, blend: BlendMode, align: Align, place: 'under' | 'over' }>
}

/** The appearance `wrap` has, or null when it is plain (nothing to keep). */
export const appearanceOf = (wrap: Element | null | undefined): AppearanceSpec | null => {
  if (!wrap || !isWrapEl(wrap)) return null
  const rows = rowsOf(wrap)
  const at = rows.findIndex((r) => r.role === 'base-fill')
  const stroke = rows.find((r) => r.role === 'base-stroke')
  const layers = rows.flatMap((r, i) => (r.role === 'layer'
    ? [{ kind: r.kind, paint: r.paint, width: r.width, opacity: r.opacity, blend: r.blend, align: r.align, place: i < at ? 'over' as const : 'under' as const }]
    : []))
  return { base: { align: stroke?.align ?? 'center', blend: stroke?.blend ?? 'normal' }, layers }
}

export interface PaintLayers {
  /** The selected shape's paint stack as a style would keep it (null when it has none). */
  capture (): AppearanceSpec | null
  /**
   * Give the selected shape, or `el`, exactly this stack (its layers replaced), one undo step. The selection follows the
   * shape into its wrapper only when no `el` is named.
   */
  applyAppearance (spec: AppearanceSpec, el?: Element): boolean
  /** The layers wrapper `el` is, or is the base of (null for anything else). */
  wrapperOf (el: Element | null | undefined): Element | null
  /** Whether `el` can be given layers (a shape outside a generated group, in the drawn content). */
  canLayer (el: Element | null | undefined): boolean
  /** Whether `el` can have its stroke aligned inside or outside (a closed shape). */
  canAlign (el: Element | null | undefined): boolean
  /** The selection's paint stack, topmost first (empty when it has none). */
  rows (el?: Element | null): LayerRow[]
  /** Add a layer to the selected shape (wrapping it first); the wrapper becomes the selection. Returns the layer's id or null. */
  add (spec: LayerSpec): string | null
  /** Change one row (see `patchLayer`). */
  update (rowId: string, patch: LayerPatch): boolean
  remove (layerId: string): boolean
  move (layerId: string, dir: -1 | 1): boolean
  duplicate (layerId: string): boolean
  /** The live Outline Stroke of the selected shape. */
  outlineStroke (): boolean
  /** Align the selected shape's own stroke (wrapping it first), or give it a blend mode. */
  setBaseStroke (patch: { align?: Align, blend?: BlendMode }): boolean
  /** Turn the selected wrapper into a plain group of its layers. */
  release (): boolean
  /** Bring the generated parts of the wrappers around `el` (or inside it) up to date; true when something changed. */
  refresh (el: Element): boolean
}

const isWrapEl = (el: Element | null | undefined): boolean => !!el && el.tagName === 'g' && el.hasAttribute(WRAP_ATTR)

export const createPaintLayers = (canvas: Host): PaintLayers => {
  const content = (): Element => canvas.getSvgContent()
  const selected = (): Element | null => {
    const sel = canvas.getSelectedElements().filter((e): e is Element => Boolean(e))
    return sel.length === 1 ? sel[0] : null
  }
  /** The wrapper of the selection (or of `el`), or the shape to wrap. */
  const subject = (el: Element | null = selected()): Element | null => {
    return el && (isWrapEl(el) || isWrapEl(el.parentElement) || canLayer(el)) ? el : null
  }

  const wrapperOf = (el: Element | null | undefined): Element | null => {
    if (!el) return null
    if (isWrapEl(el)) return el
    return isWrapEl(el.parentElement) ? el.parentElement : null
  }

  function canLayer (el: Element | null | undefined): boolean {
    if (!el || !BASE_TAGS.has(el.tagName) || !el.id || el.hasAttribute(LAYER_ATTR)) return false
    const root = content()
    if (!root?.contains(el) || el.closest([...UNRENDERED].join(','))) return false
    if (isWrapEl(el.parentElement)) return true
    for (let n: Element | null = el.parentElement; n && n !== root; n = n.parentElement) {
      if (HELD_PARENTS.some((a) => n?.hasAttribute(a))) return false
    }
    return true
  }

  const canAlign = (el: Element | null | undefined): boolean => {
    const base = el && isWrapEl(el) ? Array.from(el.children).find((c) => BASE_TAGS.has(c.tagName) && !c.hasAttribute(LAYER_ATTR)) : el
    if (!base || !BASE_TAGS.has(base.tagName)) return false
    if (CLOSED_TAGS.has(base.tagName)) return true
    return base.tagName === 'path' && parseAnchors(base.getAttribute('d') ?? '', CLOSE_TOL).every((s) => s.closed) && !!base.getAttribute('d')
  }

  /** Run `fn` on the model as one step; `wrapId` is the wrapper to select afterwards. */
  const run = (label: string, fn: (root: ModelElement) => ModelElement, wrapId?: string): boolean => {
    const ok = canvas.snapshotHistory.edit(label, fn)
    if (ok && wrapId) {
      const w = content().querySelector(`[id="${wrapId}"]`)
      if (w) canvas.selectOnly([w], true)
    }
    return ok
  }
  const newId = (): string => canvas.getNextId()

  /** Wrap the subject (if it is a bare shape) and name its wrapper. */
  const prepare = (of?: Element): { wrapId: string, wrapped: (root: ModelElement) => ModelElement } | null => {
    const el = subject(of)
    if (!el) return null
    if (isWrapEl(el)) return { wrapId: el.id, wrapped: (r) => r }
    const parent = el.parentElement
    if (parent && isWrapEl(parent)) return { wrapId: parent.id, wrapped: (r) => r }
    const wrapId = newId()
    return { wrapId, wrapped: (r) => wrapForLayers(r, el.id, wrapId) }
  }

  const refresh = (el: Element): boolean => {
    const groups = new Set<string>()
    for (let n: Element | null = el; n && n !== content(); n = n.parentElement) if (isWrapEl(n) && n.id) { groups.add(n.id); break }
    for (const g of Array.from(el.getElementsByTagName('g'))) if (isWrapEl(g) && g.id) groups.add(g.id)
    // a layer outside a wrapper (an ungroup released it): a plain shape now, its clip kept
    const strays = [el, ...Array.from(el.querySelectorAll('*'))].filter((n) => n.id && n.hasAttribute(LAYER_ATTR) && !isWrapEl(n.parentElement))
    if (!groups.size && !strays.length) return false
    return canvas.snapshotHistory.derive((root) => {
      let r = root
      for (const s of strays) {
        const clip = refId(s.getAttribute('clip-path') ?? undefined)
        if (clip && findById(r, clip)) r = setAttrsById(r, clip, { [CLIP_FOR_ATTR]: null })
        r = setAttrsById(r, s.id, { [LAYER_ATTR]: null, [WIDTH_ATTR]: null, [ALIGN_ATTR]: null })
      }
      for (const id of groups) r = refreshLayers(r, id, newId)
      return r
    })
  }

  canvas.bind('documentChanged', (_win: Window, detail: DocumentChangedDetail) => {
    if (detail?.cause !== 'history') for (const el of detail?.elems ?? []) if (el.isConnected) refresh(el)
  })

  const stackOf = (el: Element | null | undefined): Element | null => wrapperOf(el)

  return {
    wrapperOf,
    canLayer,
    canAlign,
    rows (el = selected()) {
      const w = stackOf(el)
      return w ? rowsOf(w) : []
    },
    add (spec) {
      const p = prepare()
      if (!p) return null
      const layerId = newId()
      return run('Add paint layer', (r) => addLayer(p.wrapped(r), p.wrapId, layerId, spec, newId), p.wrapId) ? layerId : null
    },
    capture: () => appearanceOf(stackOf(selected())),
    applyAppearance (spec, el) {
      const p = prepare(el)
      if (!p) return false
      const baseEl = subject(el) as Element
      const base = isWrapEl(baseEl) ? Array.from(baseEl.children).find((c) => BASE_TAGS.has(c.tagName) && !c.hasAttribute(LAYER_ATTR)) : baseEl
      if (!base) return false
      const baseId = base.id
      const old = (stackOf(baseEl) ? rowsOf(stackOf(baseEl) as Element) : []).filter((r) => r.role === 'layer').map((r) => r.id)
      const align = spec.base.align !== 'center' && !canAlign(base) ? 'center' : spec.base.align
      if (!old.length && !spec.layers.length && align === 'center' && spec.base.blend === 'normal') return false
      return run('Apply appearance', (r0) => {
        let r = p.wrapped(r0)
        for (const id of old) r = removeLayer(r, id, newId)
        // bottom first: an 'over' layer goes on top, an 'under' layer goes beneath, so each group is added in an order that keeps theirs
        const over = spec.layers.filter((l) => l.place === 'over').reverse()
        const under = spec.layers.filter((l) => l.place === 'under')
        for (const l of [...over, ...under]) {
          r = addLayer(r, p.wrapId, newId(), { kind: l.kind, paint: l.paint, width: l.width, opacity: l.opacity, blend: l.blend, align: l.align === 'center' || canAlign(base) ? l.align : 'center', at: l.place }, newId)
        }
        return align === 'center' && spec.base.blend === 'normal' && !findById(r, `${baseId}:stroke`)
          ? r
          : patchLayer(r, `${baseId}:stroke`, { align, blend: spec.base.blend }, newId)
      }, el ? undefined : p.wrapId)
    },
    update: (rowId, patch) => run('Change paint layer', (r) => patchLayer(r, rowId, patch, newId)),
    remove: (layerId) => run('Remove paint layer', (r) => removeLayer(r, layerId, newId)),
    move: (layerId, dir) => run('Move paint layer', (r) => moveLayer(r, layerId, dir)),
    duplicate: (layerId) => run('Duplicate paint layer', (r) => duplicateLayer(r, layerId, newId(), newId)),
    outlineStroke () {
      const p = prepare()
      if (!p) return false
      const layerId = newId()
      return run('Outline stroke', (r) => outlineStroke(p.wrapped(r), p.wrapId, layerId, newId), p.wrapId)
    },
    setBaseStroke (patch) {
      const el = subject()
      if (!el) return false
      if (patch.align && patch.align !== 'center' && !canAlign(el)) return false
      const baseEl = isWrapEl(el) ? Array.from(el.children).find((c) => BASE_TAGS.has(c.tagName) && !c.hasAttribute(LAYER_ATTR)) : el
      if (!baseEl) return false
      const p = prepare()
      if (!p) return false
      const baseId = baseEl.id
      // a stroke with nothing to align or blend, and centred and normal: no wrapping for nothing
      if (!wrapperOf(baseEl) && (patch.align ?? 'center') === 'center' && (patch.blend ?? 'normal') === 'normal') return false
      return run('Stroke alignment', (r) => patchLayer(p.wrapped(r), `${baseId}:stroke`, patch, newId), p.wrapId)
    },
    release () {
      const w = wrapperOf(selected())
      if (!w) return false
      const id = w.id
      const ok = canvas.snapshotHistory.edit('Release paint layers', (r) => releaseLayers(r, id))
      if (ok) {
        const g = content().querySelector(`[id="${id}"]`)
        if (g) canvas.selectOnly([g], true)
      }
      return ok
    },
    refresh
  }
}

/** The `lc-` clip path of an aligned layer and the rest of the structure, as `checkDrawing` expects them. */
registerElementCheck('paint-layers', (el) => {
  const inside = (e: Element | null): boolean => !!e?.closest([...UNRENDERED].join(','))
  if (el.hasAttribute(LAYER_ATTR) && !isWrapEl(el.parentElement) && !inside(el)) return [`<${el.tagName} id="${el.id}"> is a paint layer outside its group`]
  if (!isWrapEl(el) || inside(el.parentElement)) return []
  const kids = Array.from(el.children)
  const base = kids.find((c) => BASE_TAGS.has(c.tagName) && !c.hasAttribute(LAYER_ATTR))
  if (!base) return [`<g id="${el.id}"> has paint layers but no shape`]
  const out: string[] = []
  const doc = el.ownerDocument
  for (const c of kids) {
    const k = c.getAttribute(LAYER_ATTR)
    if (k === null) continue
    if (!LAYER_KINDS.includes(k as LayerKind)) out.push(`<${c.tagName} id="${c.id}"> is a paint layer of unknown kind "${k}"`)
    // a layer paints one thing (`newLayer`); the other painting too means something restyled it as a shape of its own
    const other = k === 'stroke' ? 'fill' : k === 'fill' || k === 'outline' ? 'stroke' : null
    if (other && c.getAttribute(other) !== 'none') out.push(`<${c.tagName} id="${c.id}"> is a ${k} layer that also paints a ${other}`)
    const clip = refId(c.getAttribute('clip-path') ?? undefined)
    if (c.getAttribute(ALIGN_ATTR) && c.getAttribute(ALIGN_ATTR) !== 'center' && k === 'stroke' && clip && doc.getElementById(clip)?.tagName !== 'clipPath') {
      out.push(`<${c.tagName} id="${c.id}"> is aligned but its clip #${clip} is missing`)
    }
  }
  const baseModel = element(base.tagName, Array.from(base.attributes).map((a) => ({ name: a.name, value: a.value })))
  const drawn = kids.filter((c) => c.getAttribute(LAYER_ATTR) === 'base-stroke').length
  if (strokeDelegated(baseModel) && drawn !== 1) out.push(`<g id="${el.id}"> draws its base's stroke with ${drawn} layers (should be 1)`)
  if (!strokeDelegated(baseModel) && drawn > 0) out.push(`<g id="${el.id}"> has a base-stroke layer its base does not need`)
  return out
})
