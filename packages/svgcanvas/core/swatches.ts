/**
 * Global swatches: named colours kept in the drawing that its objects can be linked to, so editing a swatch recolours every
 * object painted with it (and a tint of it, the swatch mixed with white). They live in `<defs>`, where any viewer ignores them:
 *
 *   <defs><g id="se-swatches" se:swatches="1"><rect se:swatch="Brand blue" fill="#2962ff" width="1" height="1"/>…</g></defs>
 *
 * An object keeps painting with a plain `fill` / `stroke` colour (so it renders anywhere) and names its swatch beside it:
 * `se:fill-swatch="Brand blue"`, `se:fill-tint="60"` (percent; absent for the full colour), likewise for the stroke. The link
 * holds only while the colour is what the swatch gives: an edit of the swatch recolours the objects whose paint still matches the
 * old swatch colour, and lets go of the others (an object painted some other colour afterwards is not dragged along).
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/swatch.rs` (global swatches, tint
 * swatches) and `crates/doc/src/swatches.rs`, MIT OR Apache-2.0.
 * @module swatches
 * @license MIT
 */

import { element, getAttr, setAttr, walk } from './model/node.ts'
import type { Attr, ModelElement, ModelNode } from './model/node.ts'
import { addDefinition, findById, setAttrsById } from './model/edit.ts'
import { registerElementCheck } from './drawing-invariants.ts'
import type SvgCanvas from '../svgcanvas.ts'

export const GROUP_ID = 'se-swatches'
export const GROUP_ATTR = 'se:swatches'
export const SWATCH_ATTR = 'se:swatch'
export type PaintProp = 'fill' | 'stroke'
const linkAttr = (prop: PaintProp): string => `se:${prop}-swatch`
const tintAttr = (prop: PaintProp): string => `se:${prop}-tint`

export interface Swatch { name: string, color: string }

const HEX = /^#[0-9a-f]{6}$/i
const isEl = (n: ModelNode): n is ModelElement => n.kind === 'element'
const attrs = (o: Record<string, string>): Attr[] => Object.entries(o).map(([name, value]) => ({ name, value }))

/** `#rrggbb` from `#rgb` or `#rrggbb` (any case), else null. */
export const normalizeHex = (v: string | null | undefined): string | null => {
  const s = (v ?? '').trim().toLowerCase()
  if (HEX.test(s)) return s
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s)
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : null
}

/** `color` mixed with white: 100 is the colour itself, 0 is white (a tint, as a printer's percent of a plate). */
export const tinted = (color: string, tint: number): string => {
  const hex = normalizeHex(color)
  if (!hex) return color
  const t = Math.max(0, Math.min(100, tint)) / 100
  const mix = (i: number): string => Math.round(255 - (255 - parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)) * t).toString(16).padStart(2, '0')
  return `#${mix(0)}${mix(1)}${mix(2)}`
}

const groupIn = (root: ModelElement): ModelElement | undefined => {
  let found: ModelElement | undefined
  walk(root, (n) => {
    if (found || !isEl(n)) return false
    if (n.name === 'g' && getAttr(n, GROUP_ATTR) !== undefined) found = n
  })
  return found
}

/** The drawing's swatches, in the order they were made. */
export const listSwatches = (root: ModelElement): Swatch[] =>
  (groupIn(root)?.children ?? []).filter(isEl).filter((c) => getAttr(c, SWATCH_ATTR) !== undefined)
    .map((c) => ({ name: getAttr(c, SWATCH_ATTR) ?? '', color: normalizeHex(getAttr(c, 'fill')) ?? '#000000' }))

const swatchEl = (s: Swatch): ModelElement => element('rect', attrs({ [SWATCH_ATTR]: s.name, fill: s.color, width: '1', height: '1' }))

/** Rewrite the elements of `root` (not the swatches) with `fn`; the nodes it leaves alone are shared. */
const mapElements = (root: ModelElement, fn: (el: ModelElement) => ModelElement): ModelElement => {
  const go = (n: ModelElement): ModelElement => {
    let changed = false
    const kids = n.children.map((c) => {
      if (!isEl(c)) return c
      const next = go(c)
      if (next !== c) changed = true
      return next
    })
    const self = changed ? element(n.name, n.attrs, kids) : n
    return fn(self)
  }
  return go(root)
}

/** The colour `el` should paint `prop` with for its link, or undefined when it has none. */
const linkedColor = (el: ModelElement, prop: PaintProp, swatches: Swatch[]): { swatch: Swatch, tint: number } | undefined => {
  const name = getAttr(el, linkAttr(prop))
  const swatch = name === undefined ? undefined : swatches.find((s) => s.name === name)
  if (!swatch) return undefined
  const tint = parseFloat(getAttr(el, tintAttr(prop)) ?? '100')
  return { swatch, tint: Number.isFinite(tint) ? tint : 100 }
}

/** Whether the object's paint is still the colour its swatch link says (the link holds only then). */
const holds = (el: ModelElement, prop: PaintProp, link: { swatch: Swatch, tint: number }): boolean =>
  normalizeHex(getAttr(el, prop)) === tinted(link.swatch.color, link.tint)

const unlinked = (el: ModelElement, prop: PaintProp): ModelElement => setAttr(setAttr(el, linkAttr(prop), null), tintAttr(prop), null)

/** The drawing with the swatch `name` made (a no-op when the name is taken or the colour is not a hex colour). */
export const addSwatch = (root: ModelElement, name: string, color: string): ModelElement => {
  const hex = normalizeHex(color)
  const clean = name.trim()
  if (!hex || !clean || listSwatches(root).some((s) => s.name === clean)) return root
  const existing = groupIn(root)
  if (existing) {
    const id = getAttr(existing, 'id') ?? GROUP_ID
    return mapElements(root, (el) => (getAttr(el, 'id') === id ? element(el.name, el.attrs, [...el.children, swatchEl({ name: clean, color: hex })]) : el))
  }
  return addDefinition(root, element('g', attrs({ id: GROUP_ID, [GROUP_ATTR]: '1' }), [swatchEl({ name: clean, color: hex })]))
}

/**
 * The drawing with the swatch `name` set to `color`: the swatch, and every object linked to it whose paint still matches
 * (those that do not are let go).
 */
export const setSwatchColor = (root: ModelElement, name: string, color: string): ModelElement => {
  const hex = normalizeHex(color)
  const before = listSwatches(root)
  const old = before.find((s) => s.name === name)
  if (!hex || !old || old.color === hex) return root
  return mapElements(root, (el) => {
    let out = el
    if (getAttr(el, SWATCH_ATTR) === name && el.name === 'rect' && getAttr(el, 'fill') !== undefined) return setAttr(el, 'fill', hex)
    for (const prop of ['fill', 'stroke'] as const) {
      const link = linkedColor(out, prop, before)
      if (!link || link.swatch.name !== name) continue
      out = holds(out, prop, link) ? setAttr(out, prop, tinted(hex, link.tint)) : unlinked(out, prop)
    }
    return out
  })
}

/** The drawing without the swatch `name`; the objects linked to it keep their colour and lose the link. */
export const removeSwatch = (root: ModelElement, name: string): ModelElement => {
  if (!listSwatches(root).some((s) => s.name === name)) return root
  return mapElements(root, (el) => {
    if (getAttr(el, SWATCH_ATTR) !== undefined && el.name === 'rect') return el
    let out = el
    for (const prop of ['fill', 'stroke'] as const) if (getAttr(out, linkAttr(prop)) === name) out = unlinked(out, prop)
    if (el.name === 'g' && getAttr(el, GROUP_ATTR) !== undefined) {
      return element(out.name, out.attrs, out.children.filter((c) => !(isEl(c) && getAttr(c, SWATCH_ATTR) === name)))
    }
    return out
  })
}

/** The drawing with the swatch `from` called `to` (a no-op when `to` is taken); the links follow. */
export const renameSwatch = (root: ModelElement, from: string, to: string): ModelElement => {
  const clean = to.trim()
  const all = listSwatches(root)
  if (!clean || clean === from || !all.some((s) => s.name === from) || all.some((s) => s.name === clean)) return root
  return mapElements(root, (el) => {
    let out = el
    if (getAttr(el, SWATCH_ATTR) === from && el.name === 'rect') return setAttr(el, SWATCH_ATTR, clean)
    for (const prop of ['fill', 'stroke'] as const) if (getAttr(out, linkAttr(prop)) === from) out = setAttr(out, linkAttr(prop), clean)
    return out
  })
}

/** The drawing with the elements `ids` painted `prop` with the swatch `name` at `tint` percent, and linked to it. */
export const applySwatch = (root: ModelElement, ids: readonly string[], prop: PaintProp, name: string, tint = 100): ModelElement => {
  const swatch = listSwatches(root).find((s) => s.name === name)
  if (!swatch) return root
  const t = Math.max(0, Math.min(100, tint))
  return ids.reduce((acc, id) => (findById(acc, id)
    ? setAttrsById(acc, id, { [prop]: tinted(swatch.color, t), [linkAttr(prop)]: name, [tintAttr(prop)]: t === 100 ? null : String(Math.round(t)) })
    : acc), root)
}

/** The drawing with every link to a swatch it does not have let go (an object pasted from another drawing). */
export const dropDanglingLinks = (root: ModelElement): ModelElement => {
  const names = new Set(listSwatches(root).map((s) => s.name))
  return mapElements(root, (el) => {
    let out = el
    for (const prop of ['fill', 'stroke'] as const) {
      const n = getAttr(out, linkAttr(prop))
      if (n !== undefined && !names.has(n)) out = unlinked(out, prop)
    }
    return out
  })
}

// ---------------------------------------------------------------- the canvas service

type Host = Pick<SvgCanvas, 'snapshotHistory' | 'getSelectedElements' | 'bind' | 'getSvgContent'>

/** The swatch operations of one canvas (`svgCanvas.swatches`); each is one undo step. */
export interface SwatchesApi {
  list (): Swatch[]
  /** Make a swatch (named `name`, else "Color n") of `color`; returns its name, or null when it could not be made. */
  add (color: string, name?: string): string | null
  /** Set a swatch's colour: the objects painted with it follow. */
  update (name: string, color: string): boolean
  rename (from: string, to: string): boolean
  remove (name: string): boolean
  /** Paint the selection's `prop` with a swatch at `tint` percent, linked to it. */
  apply (name: string, prop: PaintProp, tint?: number): boolean
  /** The swatch (and tint) the selection's `prop` is linked to, when they all agree and still hold. */
  linkOf (prop: PaintProp): { name: string, tint: number } | null
}

export const createSwatches = (canvas: Host): SwatchesApi => {
  const current = (): ModelElement => canvas.snapshotHistory.current()
  const list = (): Swatch[] => listSwatches(current())
  /** The ids of the shapes a paint reaches: the selection, a group by its shapes (a generated layer is not one). */
  const targets = (): string[] => {
    const out: string[] = []
    for (const el of canvas.getSelectedElements()) {
      if (!el) continue
      if (el.tagName === 'g') {
        el.querySelectorAll('*').forEach((c) => { if (c.id && c.tagName !== 'g' && !c.hasAttribute('se:layer') && !c.closest('defs')) out.push(c.id) })
      } else if (el.id) out.push(el.id)
    }
    return out
  }
  const edit = (label: string, fn: (root: ModelElement) => ModelElement): boolean => canvas.snapshotHistory.edit(label, fn)

  // an object pasted from another drawing may name a swatch this one lacks
  canvas.bind('documentChanged', (_win: Window, detail: { cause?: string }) => {
    if (detail?.cause === 'history') return
    canvas.snapshotHistory.derive(dropDanglingLinks)
  })

  return {
    list,
    add (color, name) {
      const hex = normalizeHex(color)
      if (!hex) return null
      const taken = new Set(list().map((s) => s.name))
      let n = taken.size + 1
      const given = name?.trim()
      let label = given || `Color ${n}`
      if (!given) while (taken.has(label)) label = `Color ${++n}`
      return edit('Add swatch', (r) => addSwatch(r, label, hex)) ? label : null
    },
    update: (name, color) => edit('Edit swatch', (r) => setSwatchColor(r, name, color)),
    rename: (from, to) => edit('Rename swatch', (r) => renameSwatch(r, from, to)),
    remove: (name) => edit('Delete swatch', (r) => removeSwatch(r, name)),
    apply: (name, prop, tint = 100) => {
      const ids = targets()
      return ids.length > 0 && edit('Apply swatch', (r) => applySwatch(r, ids, prop, name, tint))
    },
    linkOf (prop) {
      const root = current()
      const swatches = listSwatches(root)
      const links = targets().map((id) => {
        const el = findById(root, id)
        const link = el && linkedColor(el, prop, swatches)
        return el && link && holds(el, prop, link) ? `${link.swatch.name}\u0000${link.tint}` : null
      })
      if (!links.length || links.some((l) => l === null) || new Set(links).size !== 1) return null
      const [name, tint] = (links[0] as string).split('\u0000')
      return { name, tint: Number(tint) }
    }
  }
}

/** `checkDrawing`: an object linked to a swatch the drawing has, with a colour that is a plain hex (nothing else can match). */
registerElementCheck('swatches', (el) => {
  if (el.closest('defs')) return []
  const root = el.ownerDocument
  const names = new Set(Array.from(root.querySelectorAll('rect')).filter((s) => s.hasAttribute(SWATCH_ATTR)).map((s) => s.getAttribute(SWATCH_ATTR) ?? ''))
  const out: string[] = []
  for (const prop of ['fill', 'stroke'] as const) {
    const n = el.getAttribute(linkAttr(prop))
    if (n !== null && !names.has(n)) out.push(`<${el.tagName} id="${el.id}"> is linked to swatch "${n}", which the drawing does not have`)
  }
  return out
})
