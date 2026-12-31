/**
 * Styled runs: the text of a `<text>` as pieces that each carry the style they override, so one text can mix fonts,
 * weights, colours and sizes (the model VectorCraft's `TextObject` has, `crates/doc/src/text/runs.rs`).
 *
 * The drawing stays plain SVG: a row is a `<tspan x y>` (see `text-rows.ts`) and a run that differs from the `<text>` is
 * a child `<tspan>` of its row carrying the override as presentation attributes (`font-weight`, `fill`, …) or, for the
 * properties that have no attribute form (OpenType features, variable-font axes, text-transform), as CSS in `style`.
 * A run with no override is a bare text node. A text with no styled run has no inner tspans at all, so every drawing
 * made before runs existed reads as one run.
 *
 * Everything here is pure (a run list in, a run list out) except the DOM read/write at the bottom. The offsets are those
 * of the text's `\n`-joined content (`getTextWithNewlines`): the same indexes the edit buffer's caret and selection use.
 * @module text-runs
 * @license MIT
 */

import { inlineLines } from './text-frame.ts'
import { NS } from './namespaces.ts'

/** Properties a run overrides as a presentation attribute on its `<tspan>`. */
export const RUN_ATTRS = [
  'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-variant', 'fill', 'stroke', 'stroke-width',
  'letter-spacing', 'word-spacing', 'baseline-shift', 'text-decoration', 'paint-order',
  // the character style the run was given (text-style.ts `applyTextStyle`): a link, not a presentation property
  'data-text-style'
] as const

/** Properties a run overrides as CSS (no attribute form), kept in the `style` attribute. */
export const RUN_CSS = [
  'font-feature-settings', 'font-variation-settings', 'text-transform', 'font-variant-caps', 'font-variant-numeric', 'font-variant-ligatures'
] as const

export const RUN_PROPS: readonly string[] = [...RUN_ATTRS, ...RUN_CSS]

/** The properties a run overrides: only what differs from the `<text>` it belongs to. */
export type RunStyle = Record<string, string>

export interface Run {
  text: string
  style: RunStyle
}

const sameStyle = (a: RunStyle, b: RunStyle): boolean => {
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k])
}

/** The runs with empty ones dropped and neighbours that style alike joined (always at least one run). */
export const normalizeRuns = (runs: Run[]): Run[] => {
  const out: Run[] = []
  for (const run of runs) {
    if (run.text === '') continue
    const last = out[out.length - 1]
    if (last && sameStyle(last.style, run.style)) last.text += run.text
    else out.push({ text: run.text, style: { ...run.style } })
  }
  return out.length ? out : [{ text: '', style: {} }]
}

export const runsText = (runs: Run[]): string => runs.map((r) => r.text).join('')

/** Whether any run overrides anything. */
export const isStyled = (runs: Run[]): boolean => runs.some((r) => Object.keys(r.style).length > 0)

/** The runs covering `[from, to)` of the content. */
export const sliceRuns = (runs: Run[], from: number, to: number): Run[] => {
  const out: Run[] = []
  let pos = 0
  for (const run of runs) {
    const end = pos + run.text.length
    const a = Math.max(from, pos)
    const b = Math.min(to, end)
    if (a < b) out.push({ text: run.text.slice(a - pos, b - pos), style: { ...run.style } })
    pos = end
  }
  return out
}

/** The override in effect for the character at `index` (the last one's when `index` is the end). */
export const styleAt = (runs: Run[], index: number): RunStyle => {
  let pos = 0
  let last: RunStyle = {}
  for (const run of runs) {
    last = run.style
    pos += run.text.length
    if (index < pos) return { ...run.style }
  }
  return { ...last }
}

/**
 * Replace `[from, to)` with `insert`. The new text takes `style` when given, otherwise the style of the character before
 * it (of the one after, at the start): the rule every text editor follows, so typing continues the formatting.
 */
export const spliceRuns = (runs: Run[], from: number, to: number, insert: string, style?: RunStyle): Run[] => {
  const total = runsText(runs).length
  const a = Math.max(0, Math.min(from, total))
  const b = Math.max(a, Math.min(to, total))
  const inherited = style ?? (a > 0 ? styleAt(runs, a - 1) : styleAt(runs, 0))
  return normalizeRuns([
    ...sliceRuns(runs, 0, a),
    { text: insert, style: inherited },
    ...sliceRuns(runs, b, total)
  ])
}

/** What a change of the content from `before` to `after` replaced: the common start and end are kept. */
export const diffText = (before: string, after: string): { from: number, to: number, insert: string } => {
  const max = Math.min(before.length, after.length)
  let p = 0
  while (p < max && before[p] === after[p]) p++
  let s = 0
  while (s < max - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++
  return { from: p, to: before.length - s, insert: after.slice(p, after.length - s) }
}

/** The runs after the content became `after` (the edit is found by comparing, so every writer of the content string keeps the styles). */
export const retextRuns = (runs: Run[], after: string, typing?: RunStyle): Run[] => {
  const before = runsText(runs)
  if (before === after) return runs
  const { from, to, insert } = diffText(before, after)
  return spliceRuns(runs, from, to, insert, insert && typing ? { ...styleAt(runs, Math.max(0, from - 1)), ...typing } : undefined)
}

/**
 * Apply `patch` to `[from, to)`: the properties to set (a `null` value removes the override), or a function from each
 * run's override to its new one (for a property whose new value depends on the old, such as a text decoration).
 */
export const styleRange = (runs: Run[], from: number, to: number, patch: Record<string, string | null> | ((style: RunStyle) => RunStyle)): Run[] => {
  const total = runsText(runs).length
  const a = Math.max(0, Math.min(from, total))
  const b = Math.max(a, Math.min(to, total))
  if (a === b) return runs
  const mid = sliceRuns(runs, a, b).map((run) => {
    if (typeof patch === 'function') return { text: run.text, style: patch({ ...run.style }) }
    const style = { ...run.style }
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete style[k]
      else style[k] = v
    }
    return { text: run.text, style }
  })
  return normalizeRuns([...sliceRuns(runs, 0, a), ...mid, ...sliceRuns(runs, b, total)])
}

/** Whether a run's `prop` says something of its own: a size in `%` or `em` (superscript) follows the text's, so it does not. */
export const overridesText = (style: RunStyle, prop: string): boolean =>
  prop in style && !(prop === 'font-size' && /(%|[\d.]em)\s*$/.test(style[prop]))

/** Remove the override `prop` from every run (the text itself now says it for all of them). */
export const clearRunProp = (runs: Run[], prop: string): Run[] =>
  normalizeRuns(runs.map((r) => {
    const style = { ...r.style }
    if (overridesText(style, prop)) delete style[prop]
    return { text: r.text, style }
  }))

/**
 * The value of `prop` over `[from, to)`: the override they share, `''` when they share having none, `null` when they
 * differ. An empty range reads the character before it (the one typing would continue).
 */
export const propOver = (runs: Run[], from: number, to: number, prop: string): string | null => {
  const picked = from === to ? [{ text: 'x', style: styleAt(runs, Math.max(0, from - 1)) }] : sliceRuns(runs, from, to)
  const values = new Set(picked.map((r) => r.style[prop] ?? ''))
  return values.size === 1 ? [...values][0] : values.size === 0 ? '' : null
}

/** A run's font size in user units, given the text's: an `em` or `%` size is relative to it. */
export const runFontSize = (style: RunStyle, base: number): number => {
  const raw = style['font-size']
  if (!raw) return base
  const n = parseFloat(raw)
  if (!(n > 0)) return base
  if (raw.trim().endsWith('%')) return base * n / 100
  if (raw.trim().endsWith('em')) return base * n
  return n
}

// ─── The DOM ──────────────────────────────────────────────────────────────────────────────────────

const declarations = (style: string | null): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const part of (style ?? '').split(';')) {
    const i = part.indexOf(':')
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  }
  return out
}

/** The override a run element (a `<tspan>`, or a row's own style) carries. */
export const readRunStyle = (el: Element): RunStyle => {
  const out: RunStyle = {}
  for (const p of RUN_ATTRS) {
    const v = el.getAttribute(p)
    if (v !== null && v !== '') out[p] = v
  }
  const css = declarations(el.getAttribute('style'))
  for (const p of RUN_CSS) if (css[p]) out[p] = css[p]
  return out
}

/** Write `style` onto a run element (only the properties of the model; nothing else on it is touched). */
export const writeRunStyle = (el: Element, style: RunStyle): void => {
  for (const p of RUN_ATTRS) {
    if (style[p] !== undefined) el.setAttribute(p, style[p])
    else el.removeAttribute(p)
  }
  const css = declarations(el.getAttribute('style'))
  for (const p of RUN_CSS) {
    if (style[p] !== undefined) css[p] = style[p]
    else delete css[p]
  }
  const text = Object.entries(css).map(([k, v]) => `${k}:${v}`).join(';')
  if (text) el.setAttribute('style', text)
  else el.removeAttribute('style')
}

/** The `<textPath>` that holds the words of a text on a path, or `null`. */
export const pathOf = (elem: Element): Element | null => Array.from(elem.children).find((c) => c.localName === 'textPath') ?? null

/** The rows of a `<text>`: its direct `<tspan>` children (a text with none is one row). */
const rowTspans = (elem: Element): Element[] => Array.from(elem.children).filter((c) => c.localName === 'tspan')

const flatten = (node: Node, inherited: RunStyle, out: Run[]): void => {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      out.push({ text: child.textContent ?? '', style: { ...inherited } })
    } else if (child.nodeType === 1 && (child as Element).localName === 'tspan') {
      flatten(child, { ...inherited, ...readRunStyle(child as Element) }, out)
    }
  }
}

/**
 * The lines of inline content as runs: white space reads as it is drawn (collapsed and trimmed at a line's ends, or kept
 * under `xml:space="preserve"`, where only a line break of the source becomes a space).
 */
const flowRuns = (elem: Element, lines: Node[][]): Run[] => {
  const preserve = elem.getAttribute('xml:space') === 'preserve'
  const out: Run[] = []
  lines.forEach((nodes, i) => {
    const line: Run[] = []
    for (const node of nodes) {
      if (node.nodeType === 3) line.push({ text: node.textContent ?? '', style: {} })
      else flatten(node, readRunStyle(node as Element), line)
    }
    let last = ''
    for (const run of line) {
      run.text = preserve ? run.text.replace(/[\t\n\r]/g, ' ') : run.text.replace(/\s+/g, ' ')
      if (!preserve && (last === '' || last.endsWith(' '))) run.text = run.text.replace(/^ /, '')
      last += run.text
    }
    if (!preserve) {
      for (let j = line.length - 1; j >= 0; j--) {
        line[j].text = line[j].text.replace(/ $/, '')
        if (line[j].text) break
      }
    }
    if (i > 0) out.push({ text: '\n', style: {} })
    out.push(...line)
  })
  return normalizeRuns(out)
}

/**
 * The runs of a `<text>`: its rows' runs, joined by `\n` for a hard row and by the spaces a soft row swallowed (the same
 * content `getTextWithNewlines` returns), each separator in the style of the character before it.
 * @param softOf the spaces the break before a row swallowed, `null` for a row that starts a paragraph
 */
export const readRuns = (elem: Element, softOf: (row: Element) => number | null = () => null): Run[] => {
  const path = pathOf(elem)
  if (path) {
    const along: Run[] = []
    flatten(path, readRunStyle(path), along)
    return normalizeRuns(along)
  }
  const lines = inlineLines(elem)
  if (lines) return flowRuns(elem, lines)
  const rows = rowTspans(elem)
  const out: Run[] = []
  if (!rows.length) {
    flatten(elem, {}, out)
    return normalizeRuns(out)
  }
  rows.forEach((row, i) => {
    if (i > 0) {
      const soft = softOf(row)
      const sep = soft === null ? '\n' : ' '.repeat(soft)
      const prev = out[out.length - 1]
      if (sep) out.push({ text: sep, style: prev ? { ...prev.style } : {} })
    }
    flatten(row, readRunStyle(row), out)
  })
  return normalizeRuns(out)
}

/** Whether a `<text>` has any styled run (an inner `<tspan>` with an override, or a row that carries one). */
export const hasStyledRuns = (elem: Element): boolean =>
  Array.from(pathOf(elem)?.querySelectorAll('tspan') ?? []).some((t) => Object.keys(readRunStyle(t)).length > 0) ||
  rowTspans(elem).some((row) => Object.keys(readRunStyle(row)).length > 0 || Array.from(row.querySelectorAll('tspan')).some((t) => Object.keys(readRunStyle(t)).length > 0))

/** Append `runs` to a row: a bare text node for a run with no override, a `<tspan>` for one with. */
export const appendRuns = (parent: Element, runs: Run[]): void => {
  for (const run of runs) {
    if (run.text === '') continue
    if (Object.keys(run.style).length === 0) {
      parent.append(parent.ownerDocument.createTextNode(run.text))
    } else {
      const t = parent.ownerDocument.createElementNS(NS.SVG, 'tspan')
      writeRunStyle(t, run.style)
      t.textContent = run.text
      parent.append(t)
    }
  }
}
