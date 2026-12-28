// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { hasEditorRows, inlineLines } from '../../packages/svgcanvas/core/text-frame.ts'
import { getTextWithNewlines, getTextRuns, setMultilineText, shiftSpans, reflowAfter } from '../../packages/svgcanvas/core/text-rows.ts'
import { refont } from '../../src/editor/styleCopy.ts'

const textOf = (markup) => new DOMParser()
  .parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">${markup}</svg>`, 'image/svg+xml')
  .querySelector('text')
const spans = (t) => [...t.querySelectorAll('tspan')].map((s) => [s.getAttribute('x'), s.getAttribute('y'), s.getAttribute('dy')])

const MIXED = '<text x="10" y="20" font-size="20">Hello <tspan fill="red">red</tspan> world</text>'
const ROWS = '<text x="10" y="20" font-size="20"><tspan x="10" y="20">one</tspan><tspan x="10" y="44">two</tspan></text>'

describe('rows or inline runs', () => {
  it('tells the editor\'s rows from inline runs', () => {
    expect(hasEditorRows(textOf(ROWS))).toBe(true)
    expect(inlineLines(textOf(ROWS))).toBeNull()
    expect(hasEditorRows(textOf(MIXED))).toBe(false)
    expect(inlineLines(textOf(MIXED))).toHaveLength(1)
    // the columns of an area text start at the same height
    expect(hasEditorRows(textOf('<text se:wrap-width="90"><tspan x="0" y="20">a</tspan><tspan x="50" y="20">b</tspan></text>'))).toBe(true)
  })

  it('reads inline runs with their styles and rewrites without losing any', () => {
    const t = textOf(MIXED)
    expect(getTextRuns(t)).toEqual([{ text: 'Hello ', style: {} }, { text: 'red', style: { fill: 'red' } }, { text: ' world', style: {} }])
    setMultilineText(t, 'Hello red world!')
    expect(t.textContent).toBe('Hello red world!')
    expect(t.querySelector('[fill="red"]').textContent).toBe('red')
    expect(getTextWithNewlines(t)).toBe('Hello red world!')
  })

  it('keeps the first line where its own span placed it', () => {
    const t = textOf('<text x="10" y="20" font-size="20"><tspan x="30" dy="2em">title</tspan></text>')
    setMultilineText(t, 'titles')
    expect([t.getAttribute('x'), t.getAttribute('y'), t.textContent]).toEqual(['30', '60', 'titles'])
  })

  it('moves placed spans with x / y, relative to the text', () => {
    const t = textOf('<text x="10"><tspan x="10 20">ab</tspan><tspan x="50">c</tspan><tspan>d</tspan></text>')
    shiftSpans(t, 'x', 15)
    expect(spans(t).map((s) => s[0])).toEqual(['15 25', '55', null])
  })

  it('lays out only the editor\'s rows again after a font size change', () => {
    const rows = textOf(ROWS)
    rows.setAttribute('font-size', '40')
    reflowAfter(rows, 'font-size')
    expect(spans(rows).map((s) => s[1])).toEqual(['20', '68'])
    const inline = textOf(MIXED)
    const before = inline.innerHTML
    inline.setAttribute('font-size', '40')
    reflowAfter(inline, 'font-size')
    expect(inline.innerHTML).toBe(before)
  })
  it('a pasted or preset style keeps inline runs as they are', () => {
    const inline = textOf(MIXED)
    refont(inline, () => inline.setAttribute('font-size', '40'))
    expect(inline.textContent).toBe('Hello red world')
    expect(spans(inline)).toEqual([[null, null, null]])
  })
})
