/**
 * documentColors.ts — the distinct solid colours a drawing already uses, for the
 * palette's "Recent" row.
 * @module documentColors
 */

import { normalizeOpaque } from '@svgedit/svgcanvas/core/color.ts'

/**
 * Normalise a CSS colour to lower-case `#rrggbb`, or null for anything that is not
 * a plain solid colour (none, url(#gradient), currentColor, a colour with transparency, …).
 */
export const normalizeColor = (value: string | null): string | null => normalizeOpaque(value)

/**
 * Distinct fill/stroke colours under `root`, most recent first. An SVG keeps no
 * history, so "recent" is document order: a colour ranks by the last element that
 * uses it, and later elements (on top, usually drawn last) win.
 * @param root drawing content element (e.g. `#svgcontent`)
 * @returns `#rrggbb` values
 */
export const collectDocumentColors = (root: Element | null, limit: number = 5): string[] => {
  if (!root) return []
  const lastSeen = new Map()
  let pos = 0
  root.querySelectorAll('*').forEach((el) => {
    pos++
    if (el.closest('defs')) return
    for (const prop of ['fill', 'stroke']) {
      for (const v of [el.getAttribute(prop), (el as HTMLElement).style?.getPropertyValue(prop)]) {
        const c = normalizeColor(v)
        if (c) lastSeen.set(c, pos)
      }
    }
  })
  return [...lastSeen.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([c]) => c)
}
