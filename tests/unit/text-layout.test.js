import { describe, it, expect, beforeEach } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import {
  getTextWithNewlines, setMultilineText, getAreaBox, setTextRuns, getTextRuns, contentHeightOf, isAreaOverflowing, setAreaBox,
  makePointText, areaAttrsForBox
} from '../../packages/svgcanvas/core/text-rows.ts'
import { styleRange } from '../../packages/svgcanvas/core/text-runs.ts'

// jsdom has no SVG text metrics, so layout uses the character-count estimate: 0.55 × font-size per character.
const SIZE = 20
const CHAR = SIZE * 0.55

const makeText = (attrs = {}) => {
  const svg = document.createElementNS(NS.SVG, 'svg')
  const text = document.createElementNS(NS.SVG, 'text')
  const all = { x: 100, y: 50, 'font-size': SIZE, ...attrs }
  for (const [k, v] of Object.entries(all)) {
    if (k.startsWith('se:')) text.setAttributeNS(NS.SE, k, String(v))
    else text.setAttribute(k, String(v))
  }
  svg.append(text)
  document.body.append(svg)
  return text
}
const ys = (t) => Array.from(t.children).map((c) => Number(c.getAttribute('y')))
const xs = (t) => Array.from(t.children).map((c) => Number(c.getAttribute('x')))
const rows = (t) => Array.from(t.children).map((c) => c.textContent)

describe('leading, paragraph spacing and indent', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('steps rows by the leading, 1.2 × the size when none is set', () => {
    const t = makeText()
    setMultilineText(t, 'a\nb\nc')
    expect(ys(t)).toEqual([50, 74, 98])
    const t2 = makeText({ 'se:leading': 2 })
    setMultilineText(t2, 'a\nb\nc')
    expect(ys(t2)).toEqual([50, 90, 130])
  })

  it('adds the paragraph spacing after each hard paragraph but not after a soft break', () => {
    const t = makeText({ 'se:wrap-width': 5 * CHAR, 'se:para-space': 0.5 })
    setMultilineText(t, 'aaa bbb\nccc')
    // rows: "aaa" / "bbb" (soft) / "ccc" (new paragraph)
    expect(rows(t)).toEqual(['aaa', 'bbb', 'ccc'])
    expect(ys(t)).toEqual([50, 74, 74 + 24 + 10])
  })

  it('indents the first row of a paragraph, by the share of it the anchor sits at', () => {
    const t = makeText({ 'se:indent': 1 })
    setMultilineText(t, 'a\nb')
    expect(xs(t)).toEqual([120, 120])
    const mid = makeText({ 'se:indent': 1, 'text-anchor': 'middle' })
    setMultilineText(mid, 'a\nb')
    expect(xs(mid)).toEqual([110, 110])
    const end = makeText({ 'se:indent': 1, 'text-anchor': 'end' })
    setMultilineText(end, 'a\nb')
    expect(xs(end)).toEqual([100, 100])
  })

  it('an indented single line gets a row (the indent is the row\'s x)', () => {
    const t = makeText({ 'se:indent': 2 })
    setMultilineText(t, 'only')
    expect(rows(t)).toEqual(['only'])
    expect(xs(t)).toEqual([140])
  })

  it('the indent narrows only the first row of an area paragraph', () => {
    const t = makeText({ 'se:wrap-width': 7 * CHAR + 1, 'se:indent': 2 * CHAR / SIZE })
    setMultilineText(t, 'aaaaa bbbbb')
    expect(rows(t)).toEqual(['aaaaa', 'bbbbb'])
    expect(xs(t)).toEqual([100 + 2 * CHAR, 100])
  })
})

describe('the box: inset, columns, height', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('an inset moves the box edge out from the anchor', () => {
    const t = makeText({ 'se:wrap-width': 200, 'se:inset': 10 })
    setMultilineText(t, 'hi')
    expect(getAreaBox(t)).toEqual({ x: 90, y: 50 - 0.8 * SIZE - 10, width: 200, height: 24 + 20 })
  })

  it('the anchor of an aligned row sits inside the inset and the column', () => {
    const attrs = areaAttrsForBox({ x: 40, y: 20, width: 220, height: 0 }, 'middle', SIZE, makeText({ 'se:inset': 10 }))
    expect(attrs.x).toBe(40 + 10 + 100)
  })

  it('wraps to the room the inset leaves', () => {
    const t = makeText({ 'se:wrap-width': 8 * CHAR + 20, 'se:inset': 10 })
    setMultilineText(t, 'aaaa bbbb cccc')
    expect(rows(t)).toEqual(['aaaa bbb'.slice(0, 4), 'bbbb', 'cccc'].slice(0, 0).concat(['aaaa', 'bbbb', 'cccc']))
  })

  it('flows into the next column when a row would pass the bottom', () => {
    const t = makeText({ 'se:wrap-width': 220, 'se:wrap-height': 24 * 2, 'se:columns': 2, 'se:gutter': 20 })
    setMultilineText(t, 'a\nb\nc\nd')
    // columns are (220 - 20) / 2 = 100 wide; two rows fit in a column
    expect(xs(t)).toEqual([100, 100, 220, 220])
    expect(ys(t)).toEqual([50, 74, 50, 74])
    expect(isAreaOverflowing(t)).toBe(false)
  })

  it('reports rows that run past the last column', () => {
    const t = makeText({ 'se:wrap-width': 100, 'se:wrap-height': 24 * 2 })
    setMultilineText(t, 'a\nb\nc')
    expect(isAreaOverflowing(t)).toBe(true)
    setAreaBox(t, { x: 100, y: 50 - 0.8 * SIZE, width: 100, height: 24 * 3 }, 'start', SIZE)
    expect(isAreaOverflowing(t)).toBe(false)
  })

  it('a box with no height has one column and the height of its rows', () => {
    const t = makeText({ 'se:wrap-width': 100, 'se:columns': 3 })
    setMultilineText(t, 'a\nb')
    expect(xs(t)).toEqual([100, 100])
    expect(contentHeightOf(t)).toBe(48)
  })

  it('the content height leaves out the room vertical alignment puts above the rows', () => {
    for (const valign of ['top', 'middle', 'bottom']) {
      const t = makeText({ 'se:wrap-width': 100, 'se:wrap-height': 200, 'se:valign': valign })
      setMultilineText(t, 'a\nb')
      expect(contentHeightOf(t)).toBe(48)
    }
  })
})

describe('styled runs on the drawing', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('keeps a styled run through an edit of the content', () => {
    const t = makeText()
    setMultilineText(t, 'one two')
    setTextRuns(t, styleRange(getTextRuns(t), 4, 7, { 'font-weight': 'bold' }))
    expect(t.querySelector('tspan tspan').getAttribute('font-weight')).toBe('bold')
    setMultilineText(t, 'one two!')
    const inner = Array.from(t.querySelectorAll('tspan tspan'))
    expect(inner.map((x) => x.textContent)).toEqual(['two!'])
    expect(getTextWithNewlines(t)).toBe('one two!')
  })

  it('a text whose styled characters were deleted is plain again', () => {
    const t = makeText()
    setMultilineText(t, 'ab')
    setTextRuns(t, styleRange(getTextRuns(t), 1, 2, { fill: 'red' }))
    setMultilineText(t, 'a')
    expect(t.children.length).toBe(0)
    expect(t.textContent).toBe('a')
  })

  it('wraps with each run measured in its own size', () => {
    const t = makeText({ 'se:wrap-width': 10 * CHAR })
    setMultilineText(t, 'aaaa bbbb')
    setTextRuns(t, styleRange(getTextRuns(t), 5, 9, { 'font-size': '40' }))
    // "aaaa bbbb" no longer fits one row: bbbb is twice as wide
    expect(rows(t)).toEqual(['aaaa', 'bbbb'])
    // the second row is set in the larger size, so the step down to it is its size × 1.2
    expect(ys(t)).toEqual([50, 50 + 48])
  })

  it('the first row of an area text keeps its top when a larger run sits on it', () => {
    const t = makeText({ 'se:wrap-width': 200 })
    setMultilineText(t, 'hello')
    setTextRuns(t, styleRange(getTextRuns(t), 0, 5, { 'font-size': '40' }))
    expect(ys(t)).toEqual([50 + 0.8 * 20])
  })

  it('area to point turns soft breaks hard and keeps the runs', () => {
    const t = makeText({ 'se:wrap-width': 5 * CHAR })
    setMultilineText(t, 'aaa bbb')
    setTextRuns(t, styleRange(getTextRuns(t), 4, 7, { 'font-weight': 'bold' }))
    makePointText(t)
    expect(getTextWithNewlines(t)).toBe('aaa\nbbb')
    expect(t.querySelector('tspan tspan').textContent).toBe('bbb')
  })
})

describe('text in a shape', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('each row takes the room the shape leaves at its height', () => {
    // a triangle, 200 wide at the bottom, a point at the top (box-relative)
    const t = makeText({ 'se:wrap-width': 200, 'se:wrap-height': 200, 'se:wrap-poly': '100,0 200,200 0,200' })
    setMultilineText(t, 'aa bb cc dd ee ff gg hh ii jj kk ll')
    const widths = rows(t).map((r) => r.length)
    expect(rows(t).length).toBeGreaterThan(2)
    // the first rows are narrower than the last
    expect(widths[0]).toBeLessThanOrEqual(widths[widths.length - 1])
    expect(getTextWithNewlines(t)).toBe('aa bb cc dd ee ff gg hh ii jj kk ll')
  })
})
