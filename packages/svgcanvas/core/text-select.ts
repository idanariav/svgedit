/**
 * Selecting by press count while a text is edited: the word and the paragraph around a caret position, on the
 * edit buffer's `\n`-joined string.
 * @module text-select
 * @license MIT
 */

/** `[start, end)` of the word containing `index` (a run of spaces or of punctuation is one "word" too); words follow the platform's segmenter (so CJK is split as readers do). */
export const wordRangeAt = (value: string, index: number): [number, number] => {
  if (value === '') return [0, 0]
  const i = Math.max(0, Math.min(index, value.length - 1))
  const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ index: number, segment: string }> } }).Segmenter
  if (Segmenter) {
    for (const seg of new Segmenter(undefined, { granularity: 'word' }).segment(value)) {
      if (i >= seg.index && i < seg.index + seg.segment.length) return [seg.index, seg.index + seg.segment.length]
    }
  }
  const kind = (ch: string): number => (/[\p{L}\p{N}_]/u.test(ch) ? 1 : /\s/.test(ch) ? 2 : 3)
  let a = i
  let b = i + 1
  while (a > 0 && kind(value[a - 1]) === kind(value[i])) a--
  while (b < value.length && kind(value[b]) === kind(value[i])) b++
  return [a, b]
}

/** `[start, end)` of the paragraph (the text between hard newlines) containing `index`. */
export const paragraphRangeAt = (value: string, index: number): [number, number] => {
  const i = Math.max(0, Math.min(index, value.length))
  const a = value.lastIndexOf('\n', i - 1) + 1
  const nl = value.indexOf('\n', i)
  return [a, nl === -1 ? value.length : nl]
}
