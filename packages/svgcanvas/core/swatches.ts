/**
 * Palette links: an object painted from a palette colour remembers which one, so editing that colour recolours it. The palette
 * itself is the editor's (a host-wide store, `<se-palette>`); the drawing only keeps the link, beside a plain `fill` / `stroke`
 * colour that renders anywhere:
 *
 *   <rect fill="#2962ff" se:fill-swatch="p14"/>
 *
 * `p14` names a palette slot (`p` and its index). The link holds only while the paint is still the slot's colour: an edit of the
 * slot recolours the objects whose paint matches the colour it had, and lets go of the others (an object painted some other
 * colour afterwards is not dragged along). A drawing opened after the palette changed keeps the colours it was saved with; its
 * links simply no longer match, so nothing is rewritten on open.
 *
 * The link names a paint, not a property: a command that moves a paint between `fill` and `stroke` (a width stroke, Stroke to
 * Path, Scribble, Copy style) takes the link with it (`movedSwatchLink`), or the next edit of the slot would let go of it.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/color/src/swatch.rs` (global swatches; there the
 * link is part of the paint value, `crates/color/src/lib.rs` `Paint::Solid`, so it moves with it), MIT OR Apache-2.0.
 * @module swatches
 * @license MIT
 */

import { element, getAttr, setAttr } from './model/node.ts'
import type { ModelElement, ModelNode } from './model/node.ts'
import { findById, setAttrsById } from './model/edit.ts'
import type SvgCanvas from '../svgcanvas.ts'
import { normalizeOpaque } from './color.ts'

export type PaintProp = 'fill' | 'stroke'
const linkAttr = (prop: PaintProp): string => `se:${prop}-swatch`

/** The link attributes after the paint of `from` became the paint of `to`, as attribute changes (null: remove). */
export const movedSwatchLink = (read: (name: string) => string | null, from: PaintProp, to: PaintProp): Record<string, string | null> =>
  ({ [linkAttr(to)]: read(linkAttr(from)), [linkAttr(from)]: null })

const isEl = (n: ModelNode): n is ModelElement => n.kind === 'element'

/** `#rrggbb` of a plain opaque colour in any CSS syntax, else null */
export const normalizeHex = normalizeOpaque

/**
 * The same change for a paint an effect holds aside while it repaints the shape: `se:fx-style`, read by position
 * (`STYLE_ATTRS`, core/live-effects.ts): fill, stroke, …, fill link, stroke link.
 */
const recolorHeld = (el: ModelElement, id: string, old: string, next: string): ModelElement => {
  const held = getAttr(el, 'se:fx-style')
  if (!held) return el
  const vals = held.split('|')
  let changed = false
  for (const [paint, link] of [[0, 5], [1, 6]]) {
    if (vals[link] !== id) continue
    if (normalizeHex(vals[paint]) === old) vals[paint] = next
    else vals[link] = ''
    changed = true
  }
  return changed ? setAttr(el, 'se:fx-style', vals.join('|')) : el
}

/** Rewrite the elements of `root` with `fn`; the nodes it leaves alone are shared. */
const mapElements = (root: ModelElement, fn: (el: ModelElement) => ModelElement): ModelElement => {
  const go = (n: ModelElement): ModelElement => {
    let changed = false
    const kids = n.children.map((c) => {
      if (!isEl(c)) return c
      const next = go(c)
      if (next !== c) changed = true
      return next
    })
    return fn(changed ? element(n.name, n.attrs, kids) : n)
  }
  return go(root)
}

/** The drawing with the elements `ids` linked (for `prop`) to the palette slot `id`; their paint is left as it is. */
export const linkSwatch = (root: ModelElement, ids: readonly string[], prop: PaintProp, id: string): ModelElement =>
  ids.reduce((acc, i) => (findById(acc, i) ? setAttrsById(acc, i, { [linkAttr(prop)]: id }) : acc), root)

/**
 * The drawing with the slot `id` changed from `from` to `to`: every object linked to it whose paint is still `from` follows,
 * and one whose paint is something else lets go of the link.
 */
export const recolorSwatch = (root: ModelElement, id: string, from: string, to: string): ModelElement => {
  const old = normalizeHex(from)
  const next = normalizeHex(to)
  if (!old || !next || old === next) return root
  return mapElements(root, (el) => {
    let out = recolorHeld(el, id, old, next)
    for (const prop of ['fill', 'stroke'] as const) {
      if (getAttr(out, linkAttr(prop)) !== id) continue
      out = normalizeHex(getAttr(out, prop)) === old ? setAttr(out, prop, next) : setAttr(out, linkAttr(prop), null)
    }
    return out
  })
}

// ---------------------------------------------------------------- the canvas service

type Host = Pick<SvgCanvas, 'snapshotHistory' | 'getSelectedElements' | 'getCurShape' | 'setCurShape'>

/** The palette-link operations of one canvas (`svgCanvas.swatches`). */
export interface SwatchesApi {
  /**
   * Link the selection's `prop` to the palette slot `id` (its paint already is the slot's colour). In a transaction with the paint, one
   * undo step. The current paint remembers the slot too, so what is drawn next is linked (VectorCraft links its default paints).
   */
  link (id: string, prop: PaintProp): boolean
  /** A palette slot changed colour: the current paint and the objects linked to it follow (one undo step). */
  recolor (changes: readonly { id: string, from: string, to: string }[]): boolean
}

export const createSwatches = (canvas: Host): SwatchesApi => {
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
  return {
    link (id, prop) {
      const color = normalizeHex(canvas.getCurShape()[prop])
      if (color) canvas.setCurShape(`${prop}_swatch`, { id, color })
      const ids = targets()
      return ids.length > 0 && canvas.snapshotHistory.edit('Link palette color', (r) => linkSwatch(r, ids, prop, id))
    },
    recolor (changes) {
      for (const { id, from, to } of changes) {
        const next = normalizeHex(to)
        for (const prop of ['fill', 'stroke'] as const) {
          const held = canvas.getCurShape()[`${prop}_swatch`]
          if (!next || held?.id !== id || held.color !== normalizeHex(from) || normalizeHex(canvas.getCurShape()[prop]) !== held.color) continue
          canvas.setCurShape(prop, next)
          canvas.setCurShape(`${prop}_swatch`, { id, color: next })
        }
      }
      return canvas.snapshotHistory.edit('Edit palette color', (r) => changes.reduce((acc, c) => recolorSwatch(acc, c.id, c.from, c.to), r))
    }
  }
}
