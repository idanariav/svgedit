/**
 * Draw Inside: art drawn after it lands inside one shape, clipped to it, with the shape's outline kept on top (shading, highlights,
 * textures and pattern details on a base shape). Running it on a shape wraps the shape, in one undo step, as
 *
 *   <g se:draw-inside="1">
 *     <path id="base" fill=… stroke=…/>                 the shape, as it was (editable: one element, its own paint)
 *     <g se:draw-inside-art="1" clip-path="url(#c)">    the art drawn inside it
 *     <path se:draw-inside-stroke="1" fill="none" pointer-events="none" stroke=…/>   generated: the base's outline over the art
 *   </g>
 *   <clipPath id="c"><path d=…/></clipPath>              generated: the base's geometry
 *
 * and makes the art group the editing context (`setContext`), so every drawing tool, paste and duplicate puts its result there.
 * Being in that context *is* the mode: the base gets an outline marker, Escape or a press outside the art leaves it (as for any
 * group), and leaving it with nothing drawn takes the wrapping back off the undo stack. Selecting the base and running Draw
 * Inside again, or double-clicking into the art group, continues drawing inside.
 *
 * A `clipPath` paints nothing and a `<use>` of the base would repaint its fill over the art (the base's own `fill` overrides
 * what a `<use>` passes down), so the outline on top is a stroke-only copy. The copy and the clip shape are a pure function of the
 * base: regenerated on every change of the drawing that touches the group (`documentChanged`), as part of that change
 * (`snapshotHistory.derive`), so an undo brings them back with the base. Everything is plain SVG: a viewer that ignores `se:`
 * sees the same picture.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/engine/src/cmd/create.rs` (`draw_inside_group`,
 * `view.drawMode`) and `crates/svg/src/export/nodes.rs` (the clipping path's fill behind the art, its stroke over it),
 * MIT OR Apache-2.0.
 * @module draw-inside
 * @license MIT
 */

import { seNames } from './se-attrs.ts'
import { element, getAt, getAttr, setAttr, updateAt, walk } from './model/node.ts'
import type { Attr, ModelElement, ModelNode, NodePath } from './model/node.ts'
import { invert, isIdentityMatrix, parseMatrix } from './model/matrix.ts'
import { addDefinition, pathOfId, removeIds, setAttrsById, withChildren } from './model/edit.ts'
import { declarations, ownProperty } from './model/style.ts'
import { share } from './snapshot-history.ts'
import { createObjectHighlight } from './object-highlight.ts'
import { registerElementCheck } from './drawing-invariants.ts'
import type { DocumentChangedDetail } from './document-changes.ts'
import type SvgCanvas from '../svgcanvas.ts'

export const WRAP_ATTR = 'se:draw-inside'
export const ART_ATTR = 'se:draw-inside-art'
export const STROKE_ATTR = 'se:draw-inside-stroke'

/** What can be drawn inside: a closed-or-fillable shape or a text (VectorCraft: a path, a compound path or type). */
const BASE_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'text'])

/** Groups whose children are generated or held in place by their parent: their shapes are not wrapped. */
const HELD_PARENTS = seNames((a) => a.holds).filter((name) => name !== WRAP_ATTR)

/** Paint and effect properties: left off the clip shape, and (but the stroke ones) off the outline copy. */
const EFFECTS = ['filter', 'mask', 'clip-path', 'marker-start', 'marker-mid', 'marker-end', 'marker']
const PAINT = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset',
  'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'opacity', 'paint-order', 'vector-effect', 'pointer-events']

const attrs = (o: Record<string, string>): Attr[] => Object.entries(o).map(([name, value]) => ({ name, value }))

const isOwnData = (name: string): boolean => name === 'id' || name.startsWith('se:') || name.startsWith('data-')

/** A copy of `node` with no ids and none of the editor's own data, deep. */
const bare = (node: ModelNode): ModelNode => node.kind !== 'element'
  ? node
  : element(node.name, node.attrs.filter((a) => !isOwnData(a.name)), node.children.map(bare))

/** `style` without the declarations named, or undefined when nothing is left. */
const styleWithout = (style: string | undefined, names: readonly string[]): string | undefined => {
  const kept = Object.entries(declarations(style)).filter(([k]) => !names.includes(k))
  return kept.length ? kept.map(([k, v]) => `${k}: ${v}`).join('; ') : undefined
}

/** `el` with its `style` and the attributes named taken off (the style declarations of those names too). */
const without = (el: ModelElement, names: readonly string[]): ModelElement => {
  const style = styleWithout(getAttr(el, 'style'), names)
  const kept = el.attrs.filter((a) => !names.includes(a.name) && a.name !== 'style')
  return element(el.name, style ? [...kept, { name: 'style', value: style }] : kept, el.children)
}

/** Whether `base` paints an outline of its own (an inherited stroke is not copied: the base keeps it where it is). */
export const hasOutline = (base: ModelElement): boolean => {
  const stroke = ownProperty(base, 'stroke')?.trim()
  const width = ownProperty(base, 'stroke-width')?.trim()
  return !!stroke && stroke !== 'none' && stroke !== 'transparent' && (width === undefined || parseFloat(width) !== 0)
}

/** The outline of `base` alone, to paint over the art: its stroke and geometry, no fill, no effects, takes no presses. */
export const outlineCopy = (base: ModelElement, id: string): ModelElement | null => {
  if (!hasOutline(base)) return null
  const copy = without(bare(base) as ModelElement, ['fill', ...EFFECTS, 'pointer-events'])
  return element(copy.name, [{ name: 'id', value: id }, ...copy.attrs, ...attrs({ fill: 'none', 'pointer-events': 'none', [STROKE_ATTR]: '1' })], copy.children)
}

/** The geometry of `base` for its clip path: no paint, no effects, its fill rule as the clip rule. */
export const clipShape = (base: ModelElement): ModelElement => {
  const shape = without(bare(base) as ModelElement, [...PAINT, ...EFFECTS, 'clip-rule'])
  const rule = ownProperty(base, 'fill-rule')?.trim()
  return rule === 'evenodd' ? setAttr(shape, 'clip-rule', 'evenodd') : shape
}

/**
 * The clip shape of `base` for the art group `art`. A clip is read in the art's own space, transform included, so an art moved,
 * turned or resized by itself would take its clip along: the shape undoes that transform, and the clip stays on the base.
 */
const clipShapeFor = (base: ModelElement, art: ModelElement): ModelElement => {
  const shape = clipShape(base)
  const matrix = parseMatrix(getAttr(art, 'transform'))
  const back = matrix && !isIdentityMatrix(matrix) ? invert(matrix) : null
  if (!back) return shape
  const own = getAttr(shape, 'transform')
  return setAttr(shape, 'transform', [`matrix(${back.map((v) => Number(v.toFixed(8))).join(' ')})`, own].filter(Boolean).join(' '))
}

const isEl = (c: ModelNode): c is ModelElement => c.kind === 'element'

/** The base of a draw-inside group: its shape (not the outline copy), wherever a z-order command put it. */
const baseIn = (wrap: ModelElement): ModelElement | undefined =>
  wrap.children.find((c): c is ModelElement => isEl(c) && BASE_TAGS.has(c.name) && getAttr(c, STROKE_ATTR) === undefined)

const refId = (value: string | undefined): string | undefined => /^url\(\s*["']?#([^"')]+)["']?\s*\)$/.exec(value ?? '')?.[1]

/** Elements that are never drawn as themselves: a draw-inside group copied into one (Set Clip) is not one. */
const UNRENDERED = new Set(['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker'])

/** The path of the first art group of a draw-inside group (document order, drawn content only) clipped by `clipId`. */
const firstArtUsing = (root: ModelElement, clipId: string): NodePath | undefined => {
  let found: NodePath | undefined
  walk(root, (n, path) => {
    if (found || !isEl(n) || UNRENDERED.has(n.name)) return false
    if (getAttr(n, WRAP_ATTR) === undefined) return
    const at = n.children.findIndex((c) => isEl(c) && getAttr(c, ART_ATTR) !== undefined && refId(getAttr(c, 'clip-path')) === clipId)
    if (at >= 0) found = [...path, at]
  })
  return found
}

const samePath = (a: NodePath | undefined, b: NodePath): boolean => !!a && a.length === b.length && a.every((x, i) => x === b[i])

/** Ids for the parts a new draw-inside group needs. */
export interface DrawInsideIds { wrap: string, art: string, clip: string, stroke: string }

/** The drawing with the element `baseId` wrapped as a draw-inside group (see the module comment), or `root` when it is not there. */
export const wrapForDrawInside = (root: ModelElement, baseId: string, ids: DrawInsideIds): ModelElement => {
  const path = pathOfId(root, baseId)
  const base = path && path.length ? getAt(root, path) : undefined
  if (!path || base?.kind !== 'element') return root
  const art = element('g', attrs({ id: ids.art, [ART_ATTR]: '1', 'clip-path': `url(#${ids.clip})` }))
  const outline = outlineCopy(base, ids.stroke)
  const wrap = element('g', attrs({ id: ids.wrap, [WRAP_ATTR]: '1' }), outline ? [base, art, outline] : [base, art])
  const at = path[path.length - 1]
  const wrapped = withChildren(root, path.slice(0, -1), (kids) => kids.map((k, i) => (i === at ? wrap : k)))
  return addDefinition(wrapped, element('clipPath', attrs({ id: ids.clip, clipPathUnits: 'userSpaceOnUse' }), [clipShape(base)]))
}

/**
 * The drawing with the generated parts of the draw-inside group `wrapId` matching its base: the outline copy (made, rewritten or
 * removed, right above the art) and the clip shape. `root` itself when they already match or the group is not one.
 * @param newId gives the id of an outline copy that has to be made
 */
export const refreshDrawInside = (root: ModelElement, wrapId: string, newId: () => string): ModelElement => {
  const path = pathOfId(root, wrapId)
  const wrap = path ? getAt(root, path) : undefined
  if (!path || wrap?.kind !== 'element' || getAttr(wrap, WRAP_ATTR) === undefined) return root
  const base = baseIn(wrap)
  const arts = wrap.children.filter((c): c is ModelElement => isEl(c) && getAttr(c, ART_ATTR) !== undefined)
  const old = wrap.children.find((c): c is ModelElement => isEl(c) && getAttr(c, STROKE_ATTR) !== undefined)
  // the art or the base deleted, moved away, grouped or ungrouped: what is left is a plain group, its art a plain clipped one
  if (!base || !arts.length) {
    const left = wrap.children.filter((c) => c !== old).map((c) => (isEl(c) ? setAttr(c, ART_ATTR, null) : c))
    return updateAt(root, path, (n) => (isEl(n) ? setAttr(element(n.name, n.attrs, left), WRAP_ATTR, null) : n))
  }
  // a copy of the art made beside it (Mirror Copy, a duplicate) is a plain clipped group: the first one is the art
  const art = arts[0]
  const extra = new Set<ModelNode>(arts.slice(1))

  // the order: the base under the art (a z-order command inside the group does not undo the structure), the outline over it
  const want = outlineCopy(base, (old && getAttr(old, 'id')) || (hasOutline(base) ? newId() : ''))
  let kids = wrap.children.filter((c) => c !== old).map((c) => (extra.has(c) ? setAttr(c as ModelElement, ART_ATTR, null) : c))
  if (kids.indexOf(base) > kids.indexOf(art)) {
    kids = kids.filter((c) => c !== base)
    kids.splice(kids.indexOf(art), 0, base)
  }
  if (want) kids.splice(kids.indexOf(art) + 1, 0, old && share(old, want) === old ? old : want)
  const changed = kids.length !== wrap.children.length || kids.some((c, i) => c !== wrap.children[i])
  let next = changed ? withChildren(root, path, () => kids) : root
  const artPath = [...path, kids.indexOf(art)]

  // the clip: its own (a copy that did not clone it, a mirror twin, gets a new one; the first in document order keeps it), the
  // base's geometry where the base is
  const clipId = refId(getAttr(art, 'clip-path'))
  const clipPath = clipId ? pathOfId(next, clipId) : undefined
  const clip = clipPath ? getAt(next, clipPath) : undefined
  const shape = clipShapeFor(base, art)
  if (!clipId || !clipPath || clip?.kind !== 'element' || clip.name !== 'clipPath' || !samePath(firstArtUsing(next, clipId), artPath)) {
    const id = newId()
    next = updateAt(next, artPath, (n) => (isEl(n) ? setAttr(n, 'clip-path', `url(#${id})`) : n))
    return addDefinition(next, element('clipPath', attrs({ id, clipPathUnits: 'userSpaceOnUse' }), [shape]))
  }
  const same = clip.children.length === 1 && share(clip.children[0], shape) === clip.children[0]
  return same ? next : withChildren(next, clipPath, () => [shape])
}

/** The draw-inside operations of one canvas (`svgCanvas.drawInside`). */
export interface DrawInside {
  /** Whether `el` is a shape art can be drawn inside (a new one, or the base of a draw-inside group). */
  canDrawInside(el: Element | null | undefined): boolean
  /** Draw inside `base`: wrap it (one undo step) unless it already is a base, then make its art the editing context. */
  enter(base: Element): boolean
  /** Stop drawing inside (leave the art's context). */
  exit(): void
  /** The base being drawn into, or null. */
  active(): Element | null
  /** The editing context changed (`setCurrentGroup`). */
  contextChanged(group: Element | null): void
  /** Bring the generated parts of the draw-inside group around `el` (or inside it) up to date; true when something changed. */
  refresh(el: Element): boolean
  /** Redraw the marker (the zoom changed). */
  refreshView(): void
}

type Host = Pick<SvgCanvas, 'getNextId' | 'getSvgContent' | 'snapshotHistory' | 'setContext' | 'leaveContext' | 'getCurrentGroup' |
  'clearSelection' | 'selectOnly' | 'undoMgr' | 'bind' | 'frames' | 'getSvgRoot'>

const isWrap = (el: Element | null | undefined): boolean => !!el && el.tagName === 'g' && el.hasAttribute(WRAP_ATTR)
const isArt = (el: Element | null | undefined): el is Element => !!el && el.tagName === 'g' && el.hasAttribute(ART_ATTR) && isWrap(el.parentElement)

/** The base of the draw-inside group `wrap` (see `baseIn`). */
const baseOfWrap = (wrap: Element | null): Element | null =>
  (wrap && Array.from(wrap.children).find((c) => BASE_TAGS.has(c.tagName) && !c.hasAttribute(STROKE_ATTR))) ?? null

/** The base of the group `art` is the art of. */
const baseOfArt = (art: Element): Element | null => baseOfWrap(art.parentElement)

/** The art group of the draw-inside group `base` is the base of, or null. */
const artOfBase = (base: Element): Element | null => {
  const wrap = base.parentElement
  if (!wrap || !isWrap(wrap) || baseOfWrap(wrap) !== base) return null
  return Array.from(wrap.children).find((c) => c.hasAttribute(ART_ATTR)) ?? null
}

export const createDrawInside = (canvas: Host): DrawInside => {
  const marker = createObjectHighlight(canvas as SvgCanvas)
  /** the art group being drawn into, and the step that made its group when it was made for this visit */
  let session: { art: Element, made: unknown } | null = null
  let pendingMade: { art: Element, made: unknown } | null = null

  const canDrawInside = (el: Element | null | undefined): boolean => {
    if (!el || !BASE_TAGS.has(el.tagName) || !el.id || el.hasAttribute(STROKE_ATTR)) return false
    const content = canvas.getSvgContent()
    if (!content?.contains(el) || el.closest('defs, mask, clipPath, symbol, pattern, marker')) return false
    if (artOfBase(el)) return true
    for (let n: Element | null = el.parentElement; n && n !== content; n = n.parentElement) {
      if (HELD_PARENTS.some((a) => n?.hasAttribute(a))) return false
    }
    return true
  }

  const active = (): Element | null => (session?.art.isConnected ? baseOfArt(session.art) : null)

  /** The marker follows the base (an edit, an undo, the zoom). */
  const redrawMarker = (): void => {
    marker.show(null)
    marker.show(active())
  }

  const enter = (base: Element): boolean => {
    if (!canDrawInside(base)) return false
    let art = artOfBase(base)
    let made: unknown = null
    if (!art) {
      const ids = { wrap: canvas.getNextId(), art: canvas.getNextId(), clip: canvas.getNextId(), stroke: canvas.getNextId() }
      if (!canvas.snapshotHistory.edit('Draw Inside', (root) => wrapForDrawInside(root, base.id, ids))) return false
      art = canvas.getSvgContent().querySelector(`[id="${ids.art}"]`)
      if (!art) return false
      made = canvas.undoMgr.topCommand()
    }
    canvas.clearSelection()
    pendingMade = { art, made }
    canvas.setContext(art)
    pendingMade = null
    return true
  }

  const exit = (): void => {
    if (session && canvas.getCurrentGroup() === session.art) canvas.leaveContext()
  }

  /**
   * Left with nothing drawn: the wrapping made for this visit comes off the undo stack, as if it never happened. Not when
   * steps wait to be redone (art drawn, then undone): they need the wrapping, and dropping it would lose them.
   */
  const discardIfEmpty = (left: { art: Element, made: unknown }): void => {
    const { undoMgr } = canvas
    if (!left.made || undoMgr.topCommand() !== left.made || undoMgr.getRedoStackSize() || !left.art.isConnected || left.art.children.length) return
    const base = baseOfArt(left.art)
    undoMgr.undo()
    undoMgr.discardRedo()
    if (base?.isConnected) canvas.selectOnly([base], true)
  }

  const contextChanged = (group: Element | null): void => {
    const left = session
    session = isArt(group) ? (pendingMade?.art === group ? pendingMade : { art: group, made: null }) : null
    marker.show(active())
    if (left && left.art !== group && left.made) queueMicrotask(() => discardIfEmpty(left))
  }

  /** The draw-inside groups `el` is in (the nearest) or holds. */
  const groupsOf = (el: Element): Element[] => {
    const out = new Set<Element>()
    for (let n: Element | null = el; n && n !== canvas.getSvgContent(); n = n.parentElement) {
      if (isWrap(n)) { out.add(n); break }
    }
    for (const g of Array.from(el.getElementsByTagName('g'))) if (isWrap(g)) out.add(g)
    return [...out]
  }

  /**
   * Parts left outside a draw-inside group (an ungroup released it, the art was duplicated on its own): an outline copy has no
   * base to follow any more and goes; an art group is a plain clipped group.
   */
  const strays = (el: Element): { outlines: string[], arts: string[] } => {
    const all = [el, ...Array.from(el.querySelectorAll('*'))].filter((n) => n.id && !isWrap(n.parentElement))
    return { outlines: all.filter((n) => n.hasAttribute(STROKE_ATTR)).map((n) => n.id), arts: all.filter((n) => n.hasAttribute(ART_ATTR)).map((n) => n.id) }
  }

  const refresh = (el: Element): boolean => {
    const groups = groupsOf(el).filter((g) => g.id)
    const { outlines, arts } = strays(el)
    if (!groups.length && !outlines.length && !arts.length) return false
    return canvas.snapshotHistory.derive((root) => {
      let r = outlines.length ? removeIds(root, outlines) : root
      for (const id of arts) r = setAttrsById(r, id, { [ART_ATTR]: null })
      return groups.reduce((acc, g) => refreshDrawInside(acc, g.id, () => canvas.getNextId()), r)
    })
  }

  // The generated parts follow the base; an undo or redo brings them back with it (the snapshot holds them).
  canvas.bind('documentChanged', (_win: Window, detail: DocumentChangedDetail) => {
    if (detail?.cause !== 'history') for (const el of detail?.elems ?? []) if (el.isConnected) refresh(el)
    if (session) redrawMarker()
  })

  return {
    canDrawInside,
    enter,
    exit,
    active,
    contextChanged,
    refresh,
    refreshView: redrawMarker
  }
}

/**
 * checkDrawing's `draw-inside` rule: a draw-inside group (in the drawn content: a copy inside a clip or mask is not one) has a
 * base, under one art group, which is clipped by a `<clipPath>` of its own (a clip two groups share would follow only one base).
 */
registerElementCheck('draw-inside', (el) => {
  if ((el.hasAttribute(STROKE_ATTR) || el.hasAttribute(ART_ATTR)) && !isWrap(el.parentElement) && !el.closest('defs, clipPath, mask, symbol, pattern, marker')) {
    return [`<${el.tagName} id="${el.id}"> is a Draw Inside part outside its group`]
  }
  if (!isWrap(el) || el.parentElement?.closest('defs, clipPath, mask, symbol, pattern, marker')) return []
  const base = baseOfWrap(el)
  if (!base) return [`<g id="${el.id}"> draws inside no shape`]
  const arts = Array.from(el.children).filter((c) => c.hasAttribute(ART_ATTR))
  if (arts.length !== 1) return [`<g id="${el.id}"> has ${arts.length} art groups`]
  const kids = Array.from(el.children)
  if (kids.indexOf(base) > kids.indexOf(arts[0])) return [`<g id="${el.id}">'s base is above its art`]
  const clipId = refId(arts[0].getAttribute('clip-path') ?? undefined)
  const clip = clipId ? el.ownerDocument.getElementById(clipId) : null
  if (!clip || clip.tagName !== 'clipPath') return [`<g id="${el.id}">'s art is not clipped by a clipPath`]
  const root = el.closest('svg') ?? el.ownerDocument
  const sharers = Array.from(root.querySelectorAll('g')).filter((g) => g !== arts[0] && g.hasAttribute(ART_ATTR) && isWrap(g.parentElement) &&
    !g.closest('defs, clipPath, mask, symbol, pattern, marker') && refId(g.getAttribute('clip-path') ?? undefined) === clipId)
  return sharers.length ? [`<g id="${el.id}">'s clip #${clipId} is shared with another art group`] : []
})
