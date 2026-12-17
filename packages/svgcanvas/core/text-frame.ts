/**
 * The frame of a `<text>`: the `se:` attributes that say how its rows are spaced and boxed, and the geometry that ties an
 * area text's box to the `x` / `y` anchor the rest of the editor moves it by.
 *
 * Spacing, on any text: `se:leading` (the row step, a multiple of the row's font size; 1.2 when absent),
 * `se:para-space` (extra space after a hard paragraph, in em) and `se:indent` (first-line indent of a paragraph, in em).
 * The box, on area text only: `se:wrap-width` (its presence makes the text "area"), `se:wrap-height` (absent: the box is
 * as tall as its rows), `se:valign`, `se:inset` (padding inside the box, user units), `se:columns` and `se:gutter`
 * (columns need a height; user units).
 *
 * `x` is the anchor x (`text-anchor`) of the first column and `y` the first row's baseline, so moves, nudges and the
 * position fields keep working: the box is derived from them. With no inset and one column the box's left edge is
 * `x − anchorFactor × width` and its top is `y − TEXT_ASCENT × font-size`.
 * @module text-frame
 * @license MIT
 */

import { NS } from './namespaces.ts'

/** Row step of a text with no `se:leading`, as a multiple of the row's font size. */
export const TEXT_LINE_HEIGHT = 1.2

/** Distance from a row's baseline up to its top, as a fraction of the font size (the caret uses it too). */
export const TEXT_ASCENT = 0.8

export const WRAP_WIDTH_ATTR = 'se:wrap-width'
export const WRAP_HEIGHT_ATTR = 'se:wrap-height'
export const VALIGN_ATTR = 'se:valign'
export const SOFT_ATTR = 'se:soft'
export const LEADING_ATTR = 'se:leading'
export const PARA_SPACE_ATTR = 'se:para-space'
export const INDENT_ATTR = 'se:indent'
export const INSET_ATTR = 'se:inset'
export const COLUMNS_ATTR = 'se:columns'
export const GUTTER_ATTR = 'se:gutter'
export const WRAP_POLY_ATTR = 'se:wrap-poly'

/** Attributes whose change means the rows of a text must be laid out again. */
export const LAYOUT_ATTRS = new Set([
  'font-size', 'font-family', 'font-weight', 'font-style', 'letter-spacing', 'word-spacing', 'font-stretch', 'font-variant',
  'text-anchor', 'x', 'y', 'style', 'xml:space', WRAP_WIDTH_ATTR, WRAP_HEIGHT_ATTR, VALIGN_ATTR,
  LEADING_ATTR, PARA_SPACE_ATTR, INDENT_ATTR, INSET_ATTR, COLUMNS_ATTR, GUTTER_ATTR, WRAP_POLY_ATTR
])

const ANCHOR_FACTOR: Record<string, number> = { start: 0, middle: 0.5, end: 1 }

/** @param name Local name in the `se:` namespace */
export const getSe = (elem: Element, name: string): string | null => elem.getAttributeNS(NS.SE, name) ?? elem.getAttribute(`se:${name}`)

const num = (elem: Element, name: string): number | null => {
  const v = parseFloat(getSe(elem, name) ?? '')
  return Number.isFinite(v) ? v : null
}

/** What a text on a path holds before anything is typed (an empty `<textPath>` does not survive in the model). */
export const EMPTY_PATH_TEXT = '\u200b'

export const hasTextPath = (elem: Element): boolean => elem.getElementsByTagName('textPath').length > 0

export const fontSizeOf = (elem: Element, fallback = 16): number => parseFloat(elem.getAttribute('font-size') ?? '') || fallback

/** Box width of an area text, 0 for point text. */
export const getWrapWidth = (elem: Element): number => {
  const w = num(elem, 'wrap-width')
  return w !== null && w > 0 ? w : 0
}

/** Whether `elem` is a `<text>` that wraps to a box (text on a path never does). */
export const isAreaText = (elem: Element | null | undefined): boolean =>
  !!elem && elem.localName === 'text' && getWrapWidth(elem) > 0 && !hasTextPath(elem)

/** @returns Box height, 0 when the box grows with its content */
export const getWrapHeight = (elem: Element): number => {
  const h = num(elem, 'wrap-height')
  return h !== null && h > 0 ? h : 0
}

export const getValign = (elem: Element): 'top' | 'middle' | 'bottom' => {
  const v = getSe(elem, 'valign')
  return v === 'middle' || v === 'bottom' ? v : 'top'
}

/** The row step as a multiple of the font size (0.5 – 5). */
export const getLeading = (elem: Element): number => {
  const v = num(elem, 'leading')
  return v !== null && v > 0 ? Math.min(5, Math.max(0.5, v)) : TEXT_LINE_HEIGHT
}

/** Extra space after a hard paragraph, in em (0 – 10). */
export const getParaSpace = (elem: Element): number => Math.min(10, Math.max(0, num(elem, 'para-space') ?? 0))

/** First-line indent of each paragraph, in em (0 – 20). */
export const getIndent = (elem: Element): number => Math.min(20, Math.max(0, num(elem, 'indent') ?? 0))

/** Padding inside an area text's box, user units. */
export const getInset = (elem: Element): number => Math.max(0, num(elem, 'inset') ?? 0)

/** Columns an area text with a fixed height flows through (1 – 12); a box that grows with its content has one. */
export const getColumns = (elem: Element): number => {
  const n = Math.round(num(elem, 'columns') ?? 1)
  return getWrapHeight(elem) > 0 ? Math.min(12, Math.max(1, n)) : 1
}

/** Space between columns, user units. */
export const getGutter = (elem: Element): number => Math.max(0, num(elem, 'gutter') ?? 0)

/** @returns 0 / 0.5 / 1 for start / middle / end */
export const anchorFactor = (elem: Element): number => ANCHOR_FACTOR[elem.getAttribute('text-anchor') ?? 'start'] ?? 0

/** The width of one column of an area text's box. */
export const columnWidth = (elem: Element): number => {
  const n = getColumns(elem)
  return Math.max(1, (getWrapWidth(elem) - 2 * getInset(elem) - (n - 1) * getGutter(elem)) / n)
}

export interface AreaBox {
  /** Left edge */
  x: number
  /** Top edge */
  y: number
  width: number
  height: number
}

/** The box of an area text whose rows are `contentHeight` tall (in its own coordinates). */
export const getAreaBoxFor = (elem: Element, contentHeight: number): AreaBox => {
  const size = fontSizeOf(elem)
  const inset = getInset(elem)
  const x = parseFloat(elem.getAttribute('x') ?? '') || 0
  const y = parseFloat(elem.getAttribute('y') ?? '') || 0
  return {
    x: x - inset - anchorFactor(elem) * columnWidth(elem),
    y: y - inset - TEXT_ASCENT * size,
    width: getWrapWidth(elem),
    height: getWrapHeight(elem) || contentHeight + 2 * inset
  }
}

/**
 * The attributes that put an area text's box at `box` for the given anchor and
 * font size (`x` / `y` stay the anchor and the first baseline). Pass `height: 0`
 * for a box that grows with its content. `elem` supplies the inset, columns and gutter the box is cut by.
 * @param anchor `start` | `middle` | `end`
 */
export const areaAttrsForBox = (box: AreaBox, anchor: string, fontSize: number, elem?: Element): Record<string, number | null> => {
  const inset = elem ? getInset(elem) : 0
  const n = elem && box.height > 0 ? getColumns(elem) : 1
  const gutter = elem ? getGutter(elem) : 0
  const colW = Math.max(1, (box.width - 2 * inset - (n - 1) * gutter) / n)
  return {
    x: box.x + inset + (ANCHOR_FACTOR[anchor] ?? 0) * colW,
    y: box.y + inset + TEXT_ASCENT * fontSize,
    [WRAP_WIDTH_ATTR]: box.width,
    [WRAP_HEIGHT_ATTR]: box.height > 0 ? box.height : null
  }
}

/**
 * Write attributes from {@link areaAttrsForBox} (a `null` value removes it).
 * `se:` attributes are namespaced so a saved drawing declares the prefix.
 */
export const writeAreaAttrs = (elem: Element, attrs: Record<string, number | string | null>): void => {
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('se:')) {
      const local = name.slice(3)
      // A plain `setAttribute('se:…')` (undo does that) leaves a namespace-less twin: drop it first.
      if (elem.hasAttribute(name) && !elem.hasAttributeNS(NS.SE, local)) elem.removeAttribute(name)
      if (value === null) elem.removeAttributeNS(NS.SE, local)
      else elem.setAttributeNS(NS.SE, name, String(value))
    } else if (value === null) {
      elem.removeAttribute(name)
    } else {
      elem.setAttribute(name, String(value))
    }
  }
}

/** Separator characters a soft row swallowed, or null for a row that starts a paragraph. */
export const softCount = (tspan: Element): number | null => {
  const raw = getSe(tspan, 'soft')
  if (raw === null) return null
  const n = parseInt(raw, 10)
  return n >= 0 ? n : 0
}

export const rowsOf = (elem: Element): Element[] => Array.from(elem.children).filter((c) => c.tagName === 'tspan')
