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
 * Write a text's layout attributes, such as those from {@link areaAttrsForBox} (a `null` value removes it).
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

// ─── Rows or inline runs ──────────────────────────────────────────────────────────────────────────

/** One child of a `<text>` (its `<title>`, `<desc>` and comments left out), as much of it as its layout depends on. */
export interface TextPiece {
  /** A `<tspan>`; bare characters are `text`, any other element (`<a>`) `other`. */
  kind: 'tspan' | 'text' | 'other'
  blank: boolean
  x?: string | null
  y?: string | null
  dx?: string | null
  dy?: string | null
  soft?: boolean
}

/** How far down, as a share of the font size, a span has to move to start a line. */
const LINE_MOVE = 0.2

/** A `dy` (its first value), which other tools often give in `em`. */
export const dyOffset = (dy: string | null | undefined, size: number): number => {
  const raw = (dy ?? '').trim().split(/[\s,]+/)[0]
  const n = parseFloat(raw) || 0
  return raw.endsWith('em') ? n * size : raw.endsWith('%') ? n * size / 100 : n
}

/**
 * The `<tspan>` children of the editor's own text are its rows: each placed by its own `x` / `y`, with nothing between
 * them. A text made elsewhere also uses `<tspan>` for inline runs (a coloured word, a kerned or shifted piece), and
 * reading those as rows would drop the characters between them and stack what sits on one line. This is the one rule that
 * tells the two apart, for the DOM (`inlineLines`) and the model (`model/drawing.ts`). As in VectorCraft's import, inline
 * content starts a new line only where it moves to another height.
 * @param pieces the children of the text
 * @returns `null` when the spans are rows (or there are none), else the pieces of each line, as indices into `pieces`
 */
export const groupLines = (pieces: TextPiece[], { area, textY, size }: { area: boolean, textY: number, size: number }): number[][] | null => {
  const spans = pieces.filter((p) => p.kind === 'tspan')
  if (!spans.length) return null
  const placed = (p: TextPiece): boolean => !!p.soft || (p.x != null && p.y != null && p.dx == null && p.dy == null)
  // the columns of an area text start at the same height; rows of a point text never share one
  const rows = pieces.every((p) => p.kind === 'tspan' ? placed(p) : p.kind === 'text' && p.blank) &&
    (area || spans.every((p, i) => i === 0 || p.y !== spans[i - 1].y))
  if (rows) return null
  const lines: number[][] = [[]]
  let y = textY
  let drawn = false
  pieces.forEach((p, i) => {
    if (p.kind === 'tspan') {
      const own = parseFloat(p.y ?? '')
      const by = dyOffset(p.dy, size)
      const moved = (Number.isFinite(own) ? own - y : 0) + by
      if (drawn && Math.abs(moved) >= LINE_MOVE * size) {
        lines.push([])
        drawn = false
      }
      y = (Number.isFinite(own) ? own : y) + by
    }
    lines[lines.length - 1].push(i)
    if (!p.blank) drawn = true
  })
  return lines
}

/** The nodes of each line of a text whose `<tspan>`s are inline runs, or `null` when they are rows (see `groupLines`). */
export const inlineLines = (elem: Element): Node[][] | null => {
  const nodes = Array.from(elem.childNodes).filter((n) => n.nodeType === 3 || (n.nodeType === 1 && !['title', 'desc'].includes((n as Element).localName)))
  const pieces = nodes.map((n): TextPiece => {
    const blank = !(n.textContent ?? '').trim()
    if (n.nodeType === 3) return { kind: 'text', blank }
    const c = n as Element
    if (c.localName !== 'tspan') return { kind: 'other', blank }
    return { kind: 'tspan', blank, x: c.getAttribute('x'), y: c.getAttribute('y'), dx: c.getAttribute('dx'), dy: c.getAttribute('dy'), soft: getSe(c, 'soft') !== null }
  })
  const lines = groupLines(pieces, { area: isAreaText(elem), textY: parseFloat(elem.getAttribute('y') ?? '') || 0, size: fontSizeOf(elem) })
  return lines && lines.map((line) => line.map((i) => nodes[i]))
}

/** Whether the `<tspan>`s of a text are the editor's rows: the only ones it may lay out again without being asked to. */
export const hasEditorRows = (elem: Element): boolean => rowsOf(elem).length > 0 && inlineLines(elem) === null
