/**
 * How a `<text>` element's rows are stored, read and laid out.
 *
 * SVG has no newline, so multiline text is one absolutely positioned `<tspan>`
 * per row, all sharing the text's `x` (so `text-anchor` aligns the rows) and
 * stepping `y` by the line height. The edit buffer, the undo history and the
 * panels see the content as one `\n`-joined string.
 *
 * **Area text** (`se:wrap-width` on the `<text>`) adds soft line breaks. The
 * box is stored as attributes next to the usual `x` / `y`:
 *  - `se:wrap-width` — the box width (its presence is what makes the text "area");
 *  - `se:wrap-height` — optional box height, used for vertical alignment and the selection box;
 *  - `se:valign` — `top` (default) | `middle` | `bottom` inside that height.
 * `x` is the anchor x (`text-anchor`) and `y` the first row's baseline, as for any text, so
 * moves, nudges and the position fields keep working; the box's left edge is
 * `x − anchorFactor × width` and its top is `y − TEXT_ASCENT × font-size`.
 * The user's own newlines are hard breaks; the rows the wrapping adds carry
 * `se:soft="<n>"` on their `<tspan>` (n = spaces the break swallowed, 0 inside a
 * word), are recomputed on every layout and are *not* part of the content string.
 * The output is plain SVG text with tspans, so it renders anywhere.
 * @module text-rows
 * @license MIT
 */

import { screenMatrix } from './frames.ts'
import { NS } from './namespaces.ts'
import { wrapRows, rowStarts } from './text-wrap.ts'
import type { WrappedRow } from './text-wrap.ts'
import {
  TEXT_LINE_HEIGHT, TEXT_ASCENT, WRAP_WIDTH_ATTR, WRAP_HEIGHT_ATTR, VALIGN_ATTR, SOFT_ATTR, LAYOUT_ATTRS,
  getWrapWidth, isAreaText, getWrapHeight, getValign, getLeading, getParaSpace, getIndent, getInset, getColumns, getGutter,
  anchorFactor, columnWidth, getAreaBoxFor, areaAttrsForBox, writeAreaAttrs, softCount, rowsOf, hasTextPath, fontSizeOf,
  WRAP_POLY_ATTR, getSe, inlineLines, hasEditorRows, dyOffset
} from './text-frame.ts'
import type { AreaBox } from './text-frame.ts'
import {
  readRuns, hasStyledRuns, retextRuns, isStyled, sliceRuns, appendRuns, writeRunStyle, normalizeRuns, runFontSize, readRunStyle,
  pathOf, clearRunProp, overridesText
} from './text-runs.ts'
import type { Run, RunStyle } from './text-runs.ts'
import { parsePoly, polySpan, formatPoly, scalePoly } from './text-shape.ts'

export {
  TEXT_LINE_HEIGHT, TEXT_ASCENT, WRAP_WIDTH_ATTR, WRAP_HEIGHT_ATTR, VALIGN_ATTR, SOFT_ATTR, LAYOUT_ATTRS,
  getWrapWidth, isAreaText, getWrapHeight, getValign, anchorFactor, areaAttrsForBox, writeAreaAttrs, softCount, rowsOf, hasEditorRows
}
export type { AreaBox }

/** A text's `<title>` (the name the Layers panel shows) and `<desc>`: its own, never part of what it says. */
export const metadataOf = (elem: Element): Element[] => Array.from(elem.children).filter((c) => c.localName === 'title' || c.localName === 'desc')

/** Make `content` all that `elem` says, keeping its metadata (which `textContent =` would not). */
const setContent = (elem: Element, ...content: (string | Node)[]): void => {
  elem.replaceChildren(...metadataOf(elem), ...content.filter(Boolean))
}

/**
 * Read a `<text>` element's content as a newline-joined string. Multiline text
 * is stored as one `<tspan>` per row (SVG has no newline character), so this
 * reconstructs the `\n`-separated value used by the edit buffer and undo
 * history. The soft rows of an area text are joined back with the spaces their
 * break swallowed, not with a newline. A single-line `<text>` (no tspans) falls
 * back to plain `textContent`.
 * @param elem - The `<text>` element
 */
export const getTextWithNewlines = (elem: Element): string => {
  if (!elem) { return '' }
  if (inlineLines(elem)) return readRuns(elem).map((r) => r.text).join('')
  const tspans = rowsOf(elem)
  if (!tspans.length) {
    const meta: Node[] = metadataOf(elem)
    return Array.from(elem.childNodes).filter((n) => !meta.includes(n)).map((n) => n.textContent).join('')
  }
  const area = isAreaText(elem)
  let out = ''
  tspans.forEach((t, i) => {
    if (i > 0) {
      const soft = area ? softCount(t) : null
      out += soft === null ? '\n' : ' '.repeat(soft)
    }
    out += t.textContent
  })
  return out
}

/** The outermost `<svg>` above `elem`, where a measuring probe can live. */
const outerSvg = (elem: Element): SVGSVGElement | null => {
  let svg = (elem as SVGElement).ownerSVGElement ?? null
  while (svg?.ownerSVGElement) svg = svg.ownerSVGElement
  return svg
}

const PROBE_STYLES = [
  'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-stretch',
  'letter-spacing', 'word-spacing', 'font-feature-settings', 'font-variation-settings', 'text-transform',
  'font-variant-caps', 'font-variant-numeric', 'font-variant-ligatures'
]

/** Measures the slice `[from, to)` of the value being laid out. */
type SliceMeasure = (from: number, to: number) => number

/**
 * Run `fn` with a function that returns the rendered width of a slice of `value` in `elem`'s font and, where the text
 * has styled runs, in each run's own. In a browser a hidden `<text>` probe with the element's computed font
 * is attached for the duration (so letter/word spacing and kerning count); where
 * SVG text metrics do not exist (jsdom) a character-count estimate is used.
 */
export const withRangeMeasure = <T>(elem: Element, value: string, runs: Run[] | null, fn: (measure: SliceMeasure) => T): T => {
  const svg = outerSvg(elem)
  const probe = svg ? document.createElementNS(NS.SVG, 'text') as SVGTextContentElement : null
  const styled = runs && isStyled(runs) ? runs : null
  if (svg && probe && typeof probe.getComputedTextLength === 'function') {
    const computed = window.getComputedStyle(elem)
    probe.setAttribute('xml:space', 'preserve')
    probe.setAttribute('visibility', 'hidden')
    probe.setAttribute('data-se-ephemeral', 'true')
    for (const prop of PROBE_STYLES) {
      const v = computed.getPropertyValue(prop)
      if (v) probe.style.setProperty(prop, v)
    }
    svg.append(probe)
    try {
      return fn((a, b) => {
        if (styled) {
          probe.replaceChildren()
          appendRuns(probe, sliceRuns(styled, a, b))
        } else {
          probe.textContent = value.slice(a, b)
        }
        return probe.getComputedTextLength()
      })
    } finally {
      probe.remove()
    }
  }
  const size = fontSizeOf(elem)
  return fn((a, b) => {
    if (!styled) return Array.from(value.slice(a, b)).length * size * 0.55
    return sliceRuns(styled, a, b).reduce((w, r) => w + Array.from(r.text).length * runFontSize(r.style, size) * 0.55, 0)
  })
}

export interface PlannedRow {
  text: string
  soft: number | null
  /** Where the row starts in the content (the offset a caret or a style range uses). */
  start: number
  x: number
  y: number
  /** The font size the row is set in: the largest of its runs. */
  size: number
}

export interface TextPlan {
  rows: PlannedRow[]
  /** From the top of the first row to the bottom of the last (of the tallest column). */
  contentHeight: number
  /** Whether rows run past the bottom of a fixed-height box. */
  overflow: boolean
}

/** The largest font size over `[a, b)` (the text's own for the characters with no override). */
const sizeOver = (runs: Run[] | null, a: number, b: number, base: number): number => {
  if (!runs) return base
  const part = sliceRuns(runs, a, b)
  if (!part.length) return base
  return Math.max(...part.map((r) => runFontSize(r.style, base)))
}

/**
 * Where every row of `value` goes: the content wrapped to the box (an area text) or split at its hard newlines, each row
 * with its position. This is the one place a row's `x` and `y` are decided (leading, paragraph spacing, indent, inset,
 * columns, vertical alignment, the shape the text flows in); the caret, the box and the undo settling read the result.
 */
export const planText = (elem: Element, value: string, runs: Run[] | null, fontSizeFallback = 16): TextPlan => {
  const area = isAreaText(elem)
  const base = fontSizeOf(elem, fontSizeFallback)
  const leading = getLeading(elem)
  const paraSpace = getParaSpace(elem) * base
  const indent = getIndent(elem) * base
  const f = anchorFactor(elem)
  const x0 = parseFloat(elem.getAttribute('x') ?? '') || 0
  const y0 = parseFloat(elem.getAttribute('y') ?? '') || 0
  const inset = area ? getInset(elem) : 0
  const cols = area ? getColumns(elem) : 1
  const cw = area ? columnWidth(elem) : 0
  const gutter = area ? getGutter(elem) : 0
  const height = area ? getWrapHeight(elem) : 0
  const top = y0 - TEXT_ASCENT * base // the box's top edge plus its inset
  const bottomLimit = height > 0 ? top + height - 2 * inset : Infinity
  const poly = area ? parsePoly(getSe(elem, 'wrap-poly')) : []
  const box = poly.length ? getAreaBoxFor(elem, 0) : null

  // A shape: each row takes the room its band leaves, so its position is decided while wrapping (the width of a row
  // depends on how far down it is). `placed[i]` is the left edge, the width and the baseline row `i` ended up with.
  const placed: Array<{ left: number, width: number, baseline: number }> = []
  const firstOf: boolean[] = []
  let polyOverflow = false
  const placePoly = (row: number, first: boolean): { left: number, width: number, baseline: number } => {
    firstOf[row] = first
    if (placed[row]) return placed[row]
    const prev = placed[row - 1]
    let baseline = row === 0 ? y0 : prev.baseline + leading * base + (first ? paraSpace : 0)
    for (let guard = 0; guard < 400; guard++) {
      const bandTop = baseline - TEXT_ASCENT * base - (box as AreaBox).y
      const span = polySpan(poly, bandTop, bandTop + leading * base)
      if (span) {
        const shift = first ? indent : 0
        const left = (box as AreaBox).x + span.left
        const width = Math.max(1, span.right - span.left - shift)
        placed[row] = { left: left + shift, width, baseline }
        return placed[row]
      }
      baseline += leading * base
      if (bandTop > (box as AreaBox).height) break
    }
    polyOverflow = true
    placed[row] = { left: (box as AreaBox).x, width: 1, baseline }
    return placed[row]
  }

  let wrapped: WrappedRow[]
  if (!area) {
    wrapped = value.split('\n').map((text) => ({ text, soft: null }))
  } else {
    wrapped = withRangeMeasure(elem, value, runs, (measure) => wrapRows(value, {
      wrap: true,
      rowWidth: (row, first) => poly.length ? placePoly(row, first).width : Math.max(1, cw - (first ? indent : 0)),
      measure
    }))
  }
  const starts = rowStarts(wrapped)
  const sizes = wrapped.map((r, i) => sizeOver(runs, starts[i], starts[i] + r.text.length, base))

  const rows: PlannedRow[] = []
  let col = 0
  let overflow = polyOverflow
  let prevBaseline = 0
  const colBottoms = [top]
  wrapped.forEach((r, i) => {
    const first = r.soft === null
    const size = sizes[i]
    let baseline: number
    let x: number
    if (poly.length) {
      const p = placePoly(i, first)
      baseline = p.baseline
      x = p.left + f * p.width
    } else {
      baseline = i === 0 ? y0 + (area ? TEXT_ASCENT * (size - base) : 0) : prevBaseline + leading * size + (first ? paraSpace : 0)
      const bottom = baseline - TEXT_ASCENT * size + leading * size
      if (area && i > 0 && bottom > bottomLimit + 1e-6) {
        if (col < cols - 1) {
          col++
          baseline = y0 + TEXT_ASCENT * (size - base)
          colBottoms[col] = top
        } else {
          overflow = true
        }
      }
      // The anchor of the first column is `x`; a first line's indent moves the anchor by the share of it the anchor sits at.
      x = x0 + col * (cw + gutter) + (first ? indent * (1 - f) : 0)
    }
    prevBaseline = baseline
    colBottoms[col] = baseline - TEXT_ASCENT * size + leading * size
    rows.push({ text: r.text, soft: r.soft, start: starts[i], x, y: baseline, size })
  })

  let contentHeight = rows.length ? Math.max(...colBottoms) - top : leading * base
  if (area && !poly.length && cols === 1 && height > 0 && rows.length) {
    const free = Math.max(0, height - 2 * inset - contentHeight)
    const valign = getValign(elem)
    const offset = valign === 'middle' ? free / 2 : valign === 'bottom' ? free : 0
    if (offset) rows.forEach((row) => { row.y += offset })
  }
  if (!rows.length) contentHeight = leading * base
  return { rows, contentHeight, overflow }
}

/** The runs a layout of `elem` reads its content from: the styled runs it has, or `null` for a text that is one style. */
const currentRuns = (elem: Element): Run[] | null =>
  hasStyledRuns(elem) ? readRuns(elem, isAreaText(elem) ? softCount : () => null) : null

/** Write a plan onto `elem`: one `<tspan>` per row, reused in order so the ids survive a re-layout. */
const writePlan = (elem: Element, plan: TextPlan, runs: Run[] | null): void => {
  if (!plan.rows.length) {
    setContent(elem)
    return
  }
  // rows are reused; an inline run is not (its `dy` or opacity would become the row's)
  const existing = hasEditorRows(elem) ? rowsOf(elem) : []
  setContent(elem, ...existing)
  plan.rows.forEach((row, i) => {
    const tspan = existing[i] ?? document.createElementNS(NS.SVG, 'tspan')
    tspan.setAttribute('x', String(row.x))
    tspan.setAttribute('y', String(row.y))
    writeRunStyle(tspan, {}) // a row's own style was folded into its runs when they were read
    writeAreaAttrs(tspan, { [SOFT_ATTR]: row.soft })
    tspan.replaceChildren()
    appendRuns(tspan, runs ? sliceRuns(runs, row.start, row.start + row.text.length) : [{ text: row.text, style: {} }])
    if (!tspan.parentNode) elem.append(tspan)
  })
  existing.slice(plan.rows.length).forEach((t) => t.remove())
}

/** Write a text on a path: its words are one line in the `<textPath>`, which places them. */
const writeAlongPath = (textPath: Element, value: string, runs: Run[] | null): void => {
  setContent(textPath)
  appendRuns(textPath, (runs ?? [{ text: value, style: {} }]).map((r) => ({ ...r, text: r.text.replace(/\n/g, ' ') })))
}

/**
 * Before inline runs are rewritten as plain content or rows: where the first line was placed by its own span, the text
 * takes that place, so rewriting what it says does not move it.
 */
const takeFirstPlace = (elem: Element): void => {
  const first = inlineLines(elem)?.[0].find((n) => (n.textContent ?? '').trim())
  if (first?.nodeType !== 1) return
  const span = first as Element
  const at = (attr: 'x' | 'y'): number => parseFloat(span.getAttribute(attr) ?? elem.getAttribute(attr) ?? '') || 0
  writeAreaAttrs(elem, { x: at('x'), y: at('y') + dyOffset(span.getAttribute('dy'), fontSizeOf(elem)) })
}

/**
 * Render a `\n`-separated string onto a `<text>` element. A single line is set
 * as plain `textContent` (no tspans); multiple lines become one absolutely
 * positioned `<tspan>` per row sharing the text's `x` (so `text-anchor` aligns
 * them) and stepping `y` by the leading. Absolute `y` per row (rather than
 * `dy` accumulation) is robust to blank rows and is what `recalculate` bakes.
 * An area text is wrapped to its box first (and always gets tspans).
 *
 * A text with styled runs keeps them: the edit from the text it has to `value` is found by comparing, and the runs follow
 * it (the new characters take the style before them, or `typing` over it).
 * @param elem - The `<text>` element
 * @param value - The new content, rows separated by `\n`
 * @param fontSizeFallback - Used when the element has no font-size
 * @param typing - What the characters this edit adds override (the style set at a caret with no selection)
 */
export const setMultilineText = (elem: Element, value: string | null | undefined, fontSizeFallback = 16, typing?: RunStyle | null): void => {
  const val = value === null || value === undefined ? '' : String(value)
  const area = isAreaText(elem)
  const prior = currentRuns(elem)
  let runs: Run[] | null = null
  if (prior) {
    runs = retextRuns(prior, val, typing ?? undefined)
  } else if (typing && Object.keys(typing).length && getTextWithNewlines(elem) !== val) {
    runs = retextRuns(normalizeRuns([{ text: getTextWithNewlines(elem), style: {} }]), val, typing)
  }
  if (runs && !isStyled(runs)) runs = null
  const textPath = pathOf(elem)
  if (textPath) {
    writeAlongPath(textPath, val, runs)
    return
  }
  takeFirstPlace(elem)
  const plain = !area && !val.includes('\n') && !runs && getIndent(elem) === 0
  if (plain) {
    // Single row — plain text node (also clears any existing tspans)
    setContent(elem, val)
    return
  }
  if (area && val === '') {
    setContent(elem)
    return
  }
  writePlan(elem, planText(elem, val, runs, fontSizeFallback), runs)
}

/** The runs of a text: its styled runs, or one run holding the content when it is one style. */
export const getTextRuns = (elem: Element): Run[] =>
  currentRuns(elem) ?? normalizeRuns([{ text: getTextWithNewlines(elem), style: {} }])

/** Lay a text out with these runs (the content is theirs; a list that overrides nothing leaves a plain text). */
export const setTextRuns = (elem: Element, runs: Run[], fontSizeFallback = 16): void => {
  const styled = isStyled(runs)
  const value = runs.map((r) => r.text).join('')
  const textPath = pathOf(elem)
  if (textPath) {
    writeAlongPath(textPath, value, styled ? runs : null)
    return
  }
  takeFirstPlace(elem)
  if (!styled && !isAreaText(elem) && !value.includes('\n') && getIndent(elem) === 0) {
    setContent(elem, value)
    return
  }
  if (isAreaText(elem) && value === '') {
    setContent(elem)
    return
  }
  writePlan(elem, planText(elem, value, styled ? runs : null, fontSizeFallback), styled ? runs : null)
}

/** Whether any of a text's characters says `prop` for itself, so setting it on the `<text>` would not reach them. */
export const hasRunOverride = (elem: Element, prop: string): boolean => getTextRuns(elem).some((r) => overridesText(r.style, prop))

/**
 * After `props` were set on a whole `<text>`: take them off its characters. The editor's rows and area text are laid out
 * again from their runs; any other markup (inline spans made elsewhere, the spans on a path) is edited where it stands,
 * so nothing but the overrides goes.
 */
export const clearRunOverrides = (elem: Element, props: string[], fontSizeFallback = 16): void => {
  if (isAreaText(elem) || hasEditorRows(elem)) {
    setTextRuns(elem, props.reduce(clearRunProp, getTextRuns(elem)), fontSizeFallback)
    return
  }
  for (const span of Array.from(elem.querySelectorAll('tspan'))) {
    const style = readRunStyle(span)
    const given = props.filter((p) => overridesText(style, p))
    if (!given.length) continue
    for (const p of given) delete style[p]
    writeRunStyle(span, style)
  }
}

/** Lay a text's rows out again from its current attributes (box, font, anchor, position, spacing), keeping its content. */
export const relayoutText = (elem: Element): void => {
  setMultilineText(elem, getTextWithNewlines(elem))
}

/**
 * Lay an area text out again from its current attributes (box, font, anchor,
 * position), keeping its content. Does nothing for other elements.
 * @returns Whether `elem` was an area text
 */
export const reflowAreaText = (elem: Element): boolean => {
  if (!isAreaText(elem)) { return false }
  relayoutText(elem)
  return true
}

/**
 * After `attr` of a text was written: lay out again what the editor derives from it (an area text's wrapping; the rows'
 * step for a new font size, their indent for a new alignment). Inline runs made elsewhere are left to the renderer.
 */
export const reflowAfter = (elem: Element, attr: string): void => {
  if (reflowAreaText(elem)) return
  if ((attr === 'font-size' || (attr === 'text-anchor' && getIndent(elem) > 0)) && hasEditorRows(elem)) relayoutText(elem)
}

/**
 * Before the `x` or `y` of a text is set to `value`: move the spans that have their own position by the same amount, so
 * the whole text goes where the number says (rows and inline runs alike). Text on a path is placed by its path.
 */
export const shiftSpans = (elem: Element, attr: 'x' | 'y', value: number): void => {
  if (hasTextPath(elem)) return
  const spans = Array.from(elem.querySelectorAll('tspan')).filter((t) => t.hasAttribute(attr))
  const from = parseFloat(elem.getAttribute(attr) ?? spans[0]?.getAttribute(attr) ?? '') || 0
  if (!Number.isFinite(value) || value === from) return
  for (const span of spans) {
    const list = (span.getAttribute(attr) ?? '').trim().split(/[\s,]+/).map(Number)
    if (list.every(Number.isFinite)) writeAreaAttrs(span, { [attr]: list.map((n) => n + value - from).join(' ') })
  }
}

/**
 * Lay an area text out again only if its rows are not what its attributes and content call for. Undo and
 * redo use it: a restored text already has the right rows (and its tspans may belong to a recorded command, so
 * they must not be touched), while a restored *attribute* (font, width, …) leaves the old rows behind.
 * @returns Whether the rows were rewritten
 */
export const settleAreaText = (elem: Element): boolean => {
  if (!isAreaText(elem)) { return false }
  const plan = planText(elem, getTextWithNewlines(elem), currentRuns(elem), 16)
  const current = rowsOf(elem)
  const same = plan.rows.length === current.length && plan.rows.every((row, i) => {
    const t = current[i]
    return t.textContent === row.text && softCount(t) === row.soft &&
      Math.abs(Number(t.getAttribute('x')) - row.x) < 1e-6 && Math.abs(Number(t.getAttribute('y')) - row.y) < 1e-6
  })
  if (same) { return false }
  relayoutText(elem)
  return true
}

/** The font size a row is drawn in: the largest of its runs (the text's own for characters with no override). */
export const rowSizeOf = (row: Element, base: number): number => {
  let size = 0
  for (const node of Array.from(row.childNodes)) {
    if (node.nodeType === 3) { if (node.textContent) size = Math.max(size, base) } else if (node.nodeType === 1) {
      size = Math.max(size, runFontSize(readRunStyle(node as Element), base))
    }
  }
  return size || base
}

/** Height of an area text's rows, from the top of the first to the bottom of the last (read from the drawn rows). */
export const contentHeightOf = (elem: Element): number => {
  const base = fontSizeOf(elem)
  const leading = getLeading(elem)
  const rows = rowsOf(elem)
  if (!rows.length) return leading * base
  // From the first row, not the box's top: vertical alignment moves the rows down and that room is not content. Rows
  // flowing in a shape are measured from the box, since the shape decides where the first one can start.
  const firstY = parseFloat(rows[0].getAttribute('y') ?? '')
  const top = !getSe(elem, 'wrap-poly') && Number.isFinite(firstY)
    ? firstY - TEXT_ASCENT * rowSizeOf(rows[0], base)
    : (parseFloat(elem.getAttribute('y') ?? '') || 0) - TEXT_ASCENT * base
  let bottom = top
  for (const row of rows) {
    const y = parseFloat(row.getAttribute('y') ?? '')
    const size = rowSizeOf(row, base)
    if (Number.isFinite(y)) bottom = Math.max(bottom, y - TEXT_ASCENT * size + leading * size)
  }
  return bottom - top
}

/**
 * The box of an area text in its own coordinates. Without `se:wrap-height` the
 * height is the content's (its rows, their leading and paragraph spacing).
 */
export const getAreaBox = (elem: Element): AreaBox => getAreaBoxFor(elem, contentHeightOf(elem))

/**
 * Put an area text's box at `box` (its anchor `x` / `y` follow) and lay it out again. The shape a text flows in is scaled
 * with the box, so a resize stretches the shape and the text re-wraps inside it.
 */
export const setAreaBox = (elem: Element, box: AreaBox, anchor: string, fontSize: number): void => {
  const before = getAreaBox(elem)
  const poly = parsePoly(getSe(elem, 'wrap-poly'))
  writeAreaAttrs(elem, areaAttrsForBox(box, anchor, fontSize, elem))
  if (poly.length && before.width > 0 && before.height > 0) {
    writeAreaAttrs(elem, { [WRAP_POLY_ATTR]: formatPoly(scalePoly(poly, box.width / before.width, (box.height || before.height) / before.height)) })
  }
  reflowAreaText(elem)
}

/** Whether the rows of a fixed-height area text run past the bottom of its box (what the overflow marker shows). */
export const isAreaOverflowing = (elem: Element): boolean => {
  if (!isAreaText(elem) || !getWrapHeight(elem)) return false
  const box = getAreaBox(elem)
  const inset = getInset(elem)
  const base = fontSizeOf(elem)
  const leading = getLeading(elem)
  const limit = box.y + box.height - inset
  return rowsOf(elem).some((row) => {
    const y = parseFloat(row.getAttribute('y') ?? '')
    const size = rowSizeOf(row, base)
    return Number.isFinite(y) && y - TEXT_ASCENT * size + leading * size > limit + 1e-6
  })
}

/**
 * The topmost area text under a screen point, hit on its *box* rather than its glyphs (so the empty part of a
 * box is clickable). The point is mapped into each text's own coordinates, so zoom and transforms are handled.
 * @param root where to look (the drawing's content)
 */
export const areaTextAtPoint = (root: ParentNode, clientX: number, clientY: number): SVGTextElement | null => {
  const texts = Array.from(root.querySelectorAll('text')).filter(isAreaText)
  for (let i = texts.length - 1; i >= 0; i--) {
    const text = texts[i]
    if (text.checkVisibility?.() === false) continue // display:none on it or an ancestor (hidden layer)
    const ctm = screenMatrix(text)
    if (!ctm) continue
    const local = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse())
    const box = getAreaBox(text)
    if (local.x >= box.x && local.x <= box.x + box.width && local.y >= box.y && local.y <= box.y + box.height) return text
  }
  return null
}

/**
 * Turn point text into area text without moving anything: the box is as wide as
 * the text is now (plus a little slack so measurement jitter does not re-wrap
 * it), its rows stay as they are.
 * @param elem A `<text>` that is not on a path
 * @param contentWidth The text's current width
 * @returns Whether anything changed
 */
export const makeAreaText = (elem: Element, contentWidth: number): boolean => {
  if (elem.localName !== 'text' || hasTextPath(elem) || getWrapWidth(elem)) { return false }
  const runs = getTextRuns(elem) // read before the box: its spans read as rows once it has one
  writeAreaAttrs(elem, { [WRAP_WIDTH_ATTR]: Math.ceil(contentWidth) + 2 })
  setTextRuns(elem, runs)
  return true
}

/**
 * Turn area text back into point text: the rows as drawn become hard rows, so it
 * looks the same.
 * @returns Whether anything changed
 */
export const makePointText = (elem: Element): boolean => {
  if (!isAreaText(elem)) { return false }
  const runs = currentRuns(elem)
  const rows = rowsOf(elem).map((t) => t.textContent).join('\n')
  const plainRows = runs ? rowsToHardRuns(elem, runs) : null
  writeAreaAttrs(elem, {
    [WRAP_WIDTH_ATTR]: null,
    [WRAP_HEIGHT_ATTR]: null,
    [VALIGN_ATTR]: null,
    'se:inset': null,
    'se:columns': null,
    'se:gutter': null,
    [WRAP_POLY_ATTR]: null
  })
  if (plainRows) writePlan(elem, planText(elem, plainRows.text, plainRows.runs, 16), plainRows.runs)
  else setMultilineText(elem, rows)
  return true
}

/** The runs of an area text with each soft break turned into a hard one (the swallowed spaces dropped, a newline in their place). */
const rowsToHardRuns = (elem: Element, runs: Run[]): { text: string, runs: Run[] } => {
  const rows = rowsOf(elem)
  const out: Run[] = []
  let pos = 0
  rows.forEach((row, i) => {
    if (i > 0) {
      const soft = softCount(row)
      pos += soft ?? 1
      out.push({ text: '\n', style: {} })
    }
    const len = (row.textContent ?? '').length
    out.push(...sliceRuns(runs, pos, pos + len))
    pos += len
  })
  const merged = normalizeRuns(out)
  return { text: merged.map((r) => r.text).join(''), runs: merged }
}
