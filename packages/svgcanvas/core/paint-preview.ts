/**
 * What a fill or stroke colour reaches, and how a colour being picked is shown before it is applied.
 *
 * A preview is painted over the drawing through the interaction sheet (core/interaction-style.ts, roadmap R11) and never
 * written to it: whatever else happens while a picker is open (a delete, a nudge, an undo, a save) sees the drawing as it
 * is, and there is nothing to take back afterwards. A gradient or pattern is previewed from a `<defs>` on the svg root,
 * outside `#svgcontent`.
 *
 * Inspired by VectorCraft (https://github.com/storytold/vectorcraft), `crates/engine/src/interaction.rs` (a preview is
 * never part of the document until it is committed), MIT OR Apache-2.0.
 * @module paint-preview
 * @license MIT
 */

import { brushSpineOf } from './art-brush-canvas.ts'
import { NS } from './namespaces.ts'
import { paintFollowersOf } from './paint-followers.ts'
import type Paint from './paint.ts'
import type SvgCanvas from '../svgcanvas.ts'

export type PaintProperty = 'fill' | 'stroke'

/** `paintTargets`' rule for what lies inside a group, as CSS: a preview of a big group is then one rule. */
const IN_GROUP = ':not(g):not([*|layer]):not([se\\:layer]):not([*|art-src] *, [se\\:art-src] *, [*|art-out] *, [se\\:art-out] *)'
/** and, for a stroke, the layers that draw an aligned or blended one (core/paint-layers.ts) */
const STROKE_LAYER = ['[*|layer="base-stroke"]', '[se\\:layer="base-stroke"]']

/**
 * The shapes in `group` that a paint or stroke setting reaches: its descendants that are not groups. A generated paint
 * layer is drawn from its own spec (core/paint-layers.ts), and a brushed group takes the setting on its centre line alone.
 */
export const paintLeavesOf = (group: Element): Element[] => {
  const spine = brushSpineOf(group)
  if (spine) return [spine]
  return Array.from(group.children).flatMap((el) => [
    ...paintLeavesOf(el),
    ...(el.nodeName === 'g' || el.hasAttribute('se:layer') ? [] : [el])
  ])
}

/**
 * The elements a `type` colour paints for this selection: a group by its `paintLeavesOf`, and a line or polyline selected
 * itself takes no fill.
 */
export const paintTargets = (selected: readonly (Element | null | undefined)[], type: PaintProperty): Element[] => {
  const out: Element[] = []
  for (const elem of selected) {
    if (!elem) continue
    if (elem.tagName === 'g') {
      out.push(...paintLeavesOf(elem))
    } else if (type !== 'fill' || (elem.tagName !== 'polyline' && elem.tagName !== 'line')) {
      out.push(elem)
    }
  }
  return out
}

export interface PaintPreview {
  /** Show the selection painted with `paint`; replaces the last preview of the same property. */
  show(type: PaintProperty, paint: Paint): void
  /** Take the preview of `type` off the screen. */
  clear(type: PaintProperty): void
}

export const createPaintPreview = (canvas: SvgCanvas): PaintPreview => {
  const defs: Partial<Record<PaintProperty, SVGDefsElement>> = {}
  const mark = (type: PaintProperty) => `paint-preview-${type}`
  const groupMark = (type: PaintProperty) => `${mark(type)}-groups`
  const selected = () => canvas.getSelectedElements().filter(Boolean)

  const dropServer = (type: PaintProperty) => {
    defs[type]?.remove()
    delete defs[type]
  }

  /** Put a copy of a gradient or pattern where the preview's `url()` finds it. */
  const serve = (type: PaintProperty, server: Element): string => {
    const root = canvas.getSvgRoot()
    const holder = root.ownerDocument.createElementNS(NS.SVG, 'defs') as SVGDefsElement
    const copy = server.cloneNode(true) as Element
    // unique among the editors sharing a document
    copy.id = `se_preview_${type}_${root.getAttribute('data-se-canvas')}`
    holder.append(copy)
    root.prepend(holder)
    defs[type] = holder
    return `url("#${copy.id}")`
  }

  /** The shapes selected themselves, with the generated copies that paint their stroke. */
  const shown = (type: PaintProperty): Element[] => {
    const out = paintTargets(selected().filter((el) => el.tagName !== 'g'), type)
    // the characters painted on their own too: the choice paints a whole text all through
    const runs = out.flatMap((el) => el.tagName === 'text' ? Array.from(el.querySelectorAll(`tspan[${type}]`)) : [])
    return [...out, ...runs, ...(type === 'stroke' ? paintFollowersOf(out) : [])]
  }

  const clear = (type: PaintProperty) => {
    canvas.interactionStyle.unmark(mark(type))
    canvas.interactionStyle.unmark(groupMark(type))
    dropServer(type)
  }

  return {
    clear,
    show (type, paint) {
      const server = paint.type === 'linearGradient' || paint.type === 'radialGradient' || paint.type === 'pattern' ? paint[paint.type] : null
      dropServer(type)
      let value: string
      if (server) {
        value = serve(type, server)
      } else if (paint.type === 'solidColor') {
        value = paint.solidColor === 'none' ? 'none' : `#${paint.solidColor}`
      } else {
        clear(type)
        return
      }
      const declarations = `${type}: ${value}; ${type}-opacity: ${paint.alpha / 100}`
      canvas.interactionStyle.mark(mark(type), () => shown(type), declarations)
      canvas.interactionStyle.mark(groupMark(type), () => selected().filter((el) => el.tagName === 'g'), declarations,
        type === 'stroke' ? [IN_GROUP, ...STROKE_LAYER] : [IN_GROUP])
    }
  }
}
