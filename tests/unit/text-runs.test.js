import { describe, it, expect } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import {
  normalizeRuns, sliceRuns, spliceRuns, styleRange, retextRuns, diffText, propOver, clearRunProp, runFontSize, styleAt,
  readRuns, hasStyledRuns, appendRuns, readRunStyle, writeRunStyle, isStyled
} from '../../packages/svgcanvas/core/text-runs.ts'
import { setTextRuns, setMultilineText, hasRunOverride, clearRunOverrides } from '../../packages/svgcanvas/core/text-rows.ts'

const bold = { 'font-weight': 'bold' }
const r = (text, style = {}) => ({ text, style })

describe('runs: pure operations', () => {
  it('joins neighbours that style alike and drops empty runs', () => {
    expect(normalizeRuns([r('a'), r(''), r('b'), r('c', bold), r('d', bold)])).toEqual([r('ab'), r('cd', bold)])
    expect(normalizeRuns([])).toEqual([r('')])
  })

  it('slices over run boundaries', () => {
    expect(sliceRuns([r('abc'), r('def', bold)], 2, 5)).toEqual([r('c'), r('de', bold)])
  })

  it('styles a range by splitting the runs it cuts', () => {
    const out = styleRange([r('hello world')], 6, 11, bold)
    expect(out).toEqual([r('hello '), r('world', bold)])
    expect(styleRange(out, 6, 11, { 'font-weight': null })).toEqual([r('hello world')])
  })

  it('styles a range with a function of the old style', () => {
    const out = styleRange([r('ab', { 'text-decoration': 'underline' }), r('cd')], 0, 4, (s) => ({ ...s, fill: 'red' }))
    expect(out).toEqual([r('ab', { 'text-decoration': 'underline', fill: 'red' }), r('cd', { fill: 'red' })])
  })

  it('an inserted character continues the style before it', () => {
    expect(spliceRuns([r('ab', bold), r('cd')], 2, 2, 'X')).toEqual([r('abX', bold), r('cd')])
    expect(spliceRuns([r('ab', bold)], 0, 0, 'X')).toEqual([r('Xab', bold)])
  })

  it('finds the edit between two strings', () => {
    expect(diffText('hello world', 'hello big world')).toEqual({ from: 6, to: 6, insert: 'big ' })
    expect(diffText('abc', 'abd')).toEqual({ from: 2, to: 3, insert: 'd' })
    expect(diffText('abc', 'abc')).toEqual({ from: 3, to: 3, insert: '' })
  })

  it('keeps the styles through an edit of the content', () => {
    const runs = [r('say '), r('hi', bold), r(' now')]
    expect(retextRuns(runs, 'say hi there now')).toEqual([r('say '), r('hi there', bold), r(' now')].slice(0, 1).concat([r('hi', bold), r(' there now')]))
  })

  it('reads a property over a range', () => {
    const runs = [r('ab'), r('cd', bold)]
    expect(propOver(runs, 0, 2, 'font-weight')).toBe('')
    expect(propOver(runs, 2, 4, 'font-weight')).toBe('bold')
    expect(propOver(runs, 0, 4, 'font-weight')).toBeNull()
    expect(propOver(runs, 3, 3, 'font-weight')).toBe('bold')
  })

  it('clears a property from every run', () => {
    expect(clearRunProp([r('a', bold), r('b', { ...bold, fill: 'red' })], 'font-weight')).toEqual([r('a'), r('b', { fill: 'red' })])
  })

  it('reads a run size, relative sizes against the text', () => {
    expect(runFontSize({}, 20)).toBe(20)
    expect(runFontSize({ 'font-size': '30' }, 20)).toBe(30)
    expect(runFontSize({ 'font-size': '0.5em' }, 20)).toBe(10)
    expect(runFontSize({ 'font-size': '150%' }, 20)).toBe(30)
    expect(styleAt([r('a'), r('b', bold)], 1)).toEqual(bold)
  })
})

describe('runs: the drawing', () => {
  const textWithRows = () => {
    const svg = document.createElementNS(NS.SVG, 'svg')
    const text = document.createElementNS(NS.SVG, 'text')
    svg.append(text)
    document.body.append(svg)
    return text
  }

  it('reads runs from row tspans and their inner tspans, rows joined by a newline', () => {
    document.body.innerHTML = ''
    const t = textWithRows()
    t.innerHTML = '<tspan x="0" y="0">one <tspan font-weight="bold">two</tspan></tspan><tspan x="0" y="24">three</tspan>'
    const runs = readRuns(t)
    expect(runs.map((x) => x.text).join('')).toBe('one two\nthree')
    expect(runs.find((x) => x.text.startsWith('two')).style).toEqual(bold)
    expect(hasStyledRuns(t)).toBe(true)
  })

  it('a text with no inner styled tspan is one plain run', () => {
    document.body.innerHTML = ''
    const t = textWithRows()
    t.innerHTML = '<tspan x="0" y="0">a</tspan><tspan x="0" y="24">b</tspan>'
    expect(hasStyledRuns(t)).toBe(false)
    expect(isStyled(readRuns(t))).toBe(false)
  })

  it('writes a run as a tspan with its override and a plain one as a text node', () => {
    document.body.innerHTML = ''
    const t = textWithRows()
    appendRuns(t, [r('a'), r('b', { 'font-weight': 'bold', 'font-feature-settings': '"smcp"' })])
    expect(t.childNodes[0].nodeType).toBe(3)
    const tspan = t.children[0]
    expect(tspan.getAttribute('font-weight')).toBe('bold')
    expect(tspan.getAttribute('style')).toBe('font-feature-settings:"smcp"')
    expect(readRunStyle(tspan)).toEqual({ 'font-weight': 'bold', 'font-feature-settings': '"smcp"' })
    writeRunStyle(tspan, {})
    expect(tspan.hasAttribute('font-weight')).toBe(false)
    expect(tspan.hasAttribute('style')).toBe(false)
  })
})

describe('runs: a whole text restyled, and text on a path', () => {
  const svg = (markup) => new DOMParser().parseFromString(`<svg xmlns="${NS.SVG}">${markup}</svg>`, 'image/svg+xml').querySelector('text')

  it('clearing a size keeps the ones that follow the text (superscript)', () => {
    const runs = [r('a', { 'font-size': '40' }), r('b', { 'font-size': '70%' })]
    expect(clearRunProp(runs, 'font-size')).toEqual([r('a'), r('b', { 'font-size': '70%' })])
  })

  it('gives up only the overrides asked for, where the markup stands', () => {
    const el = svg('<text>a <tspan fill="red">b</tspan> <tspan fill="red" dy="4">c</tspan></text>')
    expect(hasRunOverride(el, 'fill')).toBe(true)
    clearRunOverrides(el, ['fill'])
    expect(el.textContent).toBe('a b c')
    expect(Array.from(el.querySelectorAll('tspan'), (t) => [t.getAttribute('dy'), t.getAttribute('fill')])).toEqual([[null, null], ['4', null]])
  })

  it('reads and writes the runs of a text on a path inside its textPath', () => {
    const el = svg('<text><textPath href="#p">hello <tspan font-weight="bold">world</tspan></textPath></text>')
    expect(hasStyledRuns(el)).toBe(true)
    expect(readRuns(el)).toEqual([r('hello '), r('world', bold)])
    setTextRuns(el, styleRange(readRuns(el), 0, 5, { fill: 'red' }))
    const path = el.querySelector('textPath')
    expect(path.getAttribute('href')).toBe('#p')
    expect(readRuns(el)).toEqual([r('hello', { fill: 'red' }), r(' '), r('world', bold)])
    setMultilineText(el, 'hello big world')
    expect(el.querySelector('textPath')).toBe(path)
    expect(path.textContent).toBe('hello big world')
    expect(readRuns(el).at(-1)).toEqual(r('world', bold))
  })
})
