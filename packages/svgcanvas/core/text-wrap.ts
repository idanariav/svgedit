/**
 * Greedy line breaking for area text. Pure: the caller supplies `measure`, a
 * function from a slice of the text to its rendered width, so the algorithm runs the same
 * in the browser (a hidden `<text>` probe) and under jsdom (a stub).
 *
 * A *paragraph* is the text between hard newlines. Each paragraph becomes one
 * or more rows; every row after the first of its paragraph is a **soft** row,
 * and records how many separator characters (spaces) the break consumed so that
 * the original text can be rebuilt exactly (`rows.map(...)`, see
 * `getTextWithNewlines` in `text-rows.ts`).
 *
 * The width of a row is asked for per row (`RowWidth`), so a first-line indent, columns of different
 * widths and a shape the text flows inside (each row's room depends on where it falls) are all the
 * same algorithm. Measuring takes offsets into the whole value, not a string, so a text whose characters
 * are styled differently can measure the slice as drawn (`text-runs.ts`).
 *
 * Out of scope: hyphenation, justification, kinsoku (CJK punctuation that must
 * not start a line).
 * @module text-wrap
 * @license MIT
 */

export interface WrappedRow {
  /** The row as drawn (no trailing separator). */
  text: string
  /**
   * `null` for the first row of a paragraph; otherwise the number of
   * spaces the break swallowed (0 for a break inside a word or between CJK characters).
   */
  soft: number | null
}

type Measure = (s: string) => number

/** Width of the slice `[from, to)` of the value being wrapped. */
export type RangeMeasure = (from: number, to: number) => number

/**
 * The room the row with global index `row` has (rows are counted from the first row of the text).
 * `first` is whether it starts a paragraph. A value `<= 0` means the row has no room at all and takes one
 * character (a shape that is too narrow there still terminates).
 */
export type RowWidth = (row: number, first: boolean) => number

/** Characters that may break before and after (ideographs, kana, fullwidth forms). */
const CJK = '\\u2E80-\\u9FFF\\uF900-\\uFAFF\\uFF00-\\uFFEF'
const TOKEN = new RegExp(`[ ]+|[${CJK}]|[^ ${CJK}]+`, 'g')
const CJK_CHAR = new RegExp(`^[${CJK}]$`)

/**
 * Wrap `value.slice(from, to)` (one paragraph, no newlines). `rowsBefore` is how many rows earlier paragraphs
 * took, for `widthFor`.
 */
const wrapParagraphAt = (value: string, from: number, to: number, rowsBefore: number, widthFor: RowWidth, measure: RangeMeasure): WrappedRow[] => {
  const text = value.slice(from, to)
  const rows: WrappedRow[] = []
  let cs = 0 // the row being built is [cs, ce), then the spaces after it up to pe
  let ce = 0
  let pe = 0
  let soft: number | null = null
  const width = (): number => widthFor(rowsBefore + rows.length, rows.length === 0)
  const fits = (a: number, b: number): boolean => measure(from + a, from + b) <= width()

  /** `nextSoft` is the `soft` of the row that follows */
  const closeRow = (nextSoft: number): void => {
    rows.push({ text: text.slice(cs, ce), soft })
    soft = nextSoft
  }

  /** Put the word [idx, end) on the row that starts here, breaking inside it where it is wider than a row. */
  const placeWord = (idx: number, end: number): void => {
    cs = idx
    ce = idx
    if (fits(idx, end) || CJK_CHAR.test(text.slice(idx, end))) {
      ce = end
      pe = end
      return
    }
    let pieceStart = idx
    let p = idx
    for (const ch of text.slice(idx, end)) {
      if (p > pieceStart && !fits(pieceStart, p + ch.length)) {
        cs = pieceStart
        ce = p
        closeRow(0)
        pieceStart = p
      }
      p += ch.length
    }
    cs = pieceStart
    ce = end
    pe = end
  }

  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0]
    const idx = m.index ?? 0
    const end = idx + tok.length
    if (tok[0] === ' ') {
      // Leading spaces of a paragraph are indentation: keep them in the row.
      if (ce === cs && pe === ce && rows.length === 0) {
        cs = idx
        ce = end
        pe = end
      } else {
        pe = end
      }
      continue
    }
    if (ce === cs) {
      // Nothing to break before it (the row is empty).
      if (fits(idx, end) || CJK_CHAR.test(tok)) {
        cs = idx
        ce = end
        pe = end
      } else {
        placeWord(idx, end)
      }
      continue
    }
    if (fits(cs, end)) {
      ce = end
      pe = end
      continue
    }
    // It does not fit: end the row here, swallowing the spaces before the token.
    const swallowed = pe - ce
    closeRow(swallowed)
    placeWord(idx, end)
  }
  // Trailing spaces stay on the last row (the text keeps them).
  rows.push({ text: text.slice(cs, Math.max(pe, ce)), soft })
  return rows
}

/** Wrap one paragraph (no newlines) to rows `maxWidth` wide. */
export const wrapParagraph = (text: string, maxWidth: number, measure: Measure): WrappedRow[] =>
  wrapParagraphAt(text, 0, text.length, 0, () => maxWidth, (a, b) => measure(text.slice(a, b)))

export interface WrapOptions {
  /** Whether to wrap at all (without it only hard breaks make rows). */
  wrap: boolean
  rowWidth: RowWidth
  measure: RangeMeasure
}

/** Wrap text that may hold hard newlines, with a width and a measurement per row (the general form of {@link wrapText}). */
export const wrapRows = (value: string, { wrap, rowWidth, measure }: WrapOptions): WrappedRow[] => {
  const rows: WrappedRow[] = []
  let from = 0
  for (const paragraph of String(value ?? '').split('\n')) {
    const to = from + paragraph.length
    if (!wrap || paragraph === '') {
      rows.push({ text: paragraph, soft: null })
    } else {
      rows.push(...wrapParagraphAt(value, from, to, rows.length, rowWidth, measure))
    }
    from = to + 1
  }
  return rows
}

/** Wrap text that may hold hard newlines. `maxWidth` is the box width; `<= 0` disables wrapping (hard breaks only). */
export const wrapText = (value: string, maxWidth: number, measure: Measure): WrappedRow[] =>
  wrapRows(String(value ?? ''), {
    wrap: maxWidth > 0,
    rowWidth: () => maxWidth,
    measure: (a, b) => measure(String(value ?? '').slice(a, b))
  })

/**
 * Where each row starts in the value the rows were wrapped from (the offsets a caret and a style range use): a hard row
 * follows the newline that ended the row before it, a soft row follows the spaces the break swallowed.
 */
export const rowStarts = (rows: WrappedRow[]): number[] => {
  const starts: number[] = []
  let pos = 0
  rows.forEach((row, i) => {
    if (i > 0) pos += row.soft === null ? 1 : row.soft
    starts.push(pos)
    pos += row.text.length
  })
  return starts
}
