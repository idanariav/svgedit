import { describe, expect, it } from 'vitest'
import { sampleColor, effectivePaint, gradientParam } from '../../packages/svgcanvas/core/paint-sample.ts'
import { readGradient } from '../../packages/svgcanvas/core/gradient-edit.ts'

const NS = 'http://www.w3.org/2000/svg'
const drawing = (defs, body) => {
  const host = document.createElement('div')
  host.innerHTML = `<svg xmlns="${NS}"><defs>${defs}</defs>${body}</svg>`
  return host.firstElementChild
}
const GRAD = '<linearGradient id="g"><stop offset="0" stop-color="#000000"/><stop offset="1" stop-color="#ffffff"/></linearGradient>'
const BOX = { x: 0, y: 0, width: 100, height: 50 }

describe('effectivePaint', () => {
  it('reads style over attribute, and inherits from groups', () => {
    const svg = drawing('', '<g fill="#123456"><rect id="a"/><rect id="b" style="fill: red" fill="blue"/></g>')
    expect(effectivePaint(svg.querySelector('#a'), 'fill')).toBe('#123456')
    expect(effectivePaint(svg.querySelector('#b'), 'fill')).toBe('red')
    expect(effectivePaint(svg.querySelector('#a'), 'stroke')).toBeNull()
  })
})

describe('sampleColor', () => {
  it('says how much of the colour shows: alpha, paint opacity and the opacity of the groups above', () => {
    const doc = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg"><g class="layer" opacity="0.1"><g opacity="0.5" fill-opacity="0.5"><rect id="a" fill="rgba(0,0,0,0.8)"/></g></g></svg>', 'image/svg+xml')
    // a layer's opacity is not the object's colour: 0.8 alpha, 0.5 group, 0.5 inherited fill-opacity
    expect(sampleColor(doc.documentElement, doc.querySelector('#a')).opacity).toBeCloseTo(0.2)
  })

  it('gives the fill of a solid shape, in any CSS syntax', () => {
    const svg = drawing('', '<rect id="a" fill="rebeccapurple"/><rect id="b" fill="hsl(120 100% 25%)"/><rect id="c" style="fill:#abc"/>')
    expect(sampleColor(svg, svg.querySelector('#a'))).toEqual({ hex: '#663399', prop: 'fill', fromGradient: false, opacity: 1 })
    expect(sampleColor(svg, svg.querySelector('#b')).hex).toBe('#008000')
    expect(sampleColor(svg, svg.querySelector('#c')).hex).toBe('#aabbcc')
  })
  it('takes the stroke when the fill is none, and never invents black', () => {
    const svg = drawing('', '<path id="a" fill="none" stroke="#ff0000"/><path id="b" fill="none"/><rect id="c"/>')
    expect(sampleColor(svg, svg.querySelector('#a'))).toEqual({ hex: '#ff0000', prop: 'stroke', fromGradient: false, opacity: 1 })
    expect(sampleColor(svg, svg.querySelector('#b'))).toBeNull()
    // a shape that sets no fill is SVG's black, and that is what it shows
    expect(sampleColor(svg, svg.querySelector('#c')).hex).toBe('#000000')
  })
  it('gives a pattern fill nothing, falling through to the stroke', () => {
    const svg = drawing('<pattern id="p" width="1" height="1"/>', '<rect id="a" fill="url(#p)" stroke="#00f"/><rect id="b" fill="url(#p)"/>')
    expect(sampleColor(svg, svg.querySelector('#a')).hex).toBe('#0000ff')
    expect(sampleColor(svg, svg.querySelector('#b'))).toBeNull()
  })
  it('gives a gradient fill its colour at the clicked point', () => {
    const svg = drawing(GRAD, '<rect id="a" width="100" height="50" fill="url(#g)"/>')
    const a = svg.querySelector('#a')
    expect(sampleColor(svg, a, { point: { x: 0, y: 10 }, box: BOX })).toEqual({ hex: '#000000', prop: 'fill', fromGradient: true, opacity: 1 })
    expect(sampleColor(svg, a, { point: { x: 100, y: 10 }, box: BOX }).hex).toBe('#ffffff')
    const mid = sampleColor(svg, a, { point: { x: 50, y: 10 }, box: BOX }).hex
    expect(mid).toBe('#808080')
    // no point: the middle of the gradient
    expect(sampleColor(svg, a, { box: BOX }).hex).toBe('#808080')
    // outside the ends the gradient pads
    expect(sampleColor(svg, a, { point: { x: 500, y: 0 }, box: BOX }).hex).toBe('#ffffff')
  })
  it('follows a gradient through a style declaration and names as stop colours', () => {
    const svg = drawing('<linearGradient id="n"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>', '<rect id="a" style="fill:url(#n)"/>')
    expect(sampleColor(svg, svg.querySelector('#a'), { point: { x: 0, y: 0 }, box: BOX }).hex).toBe('#ff0000')
  })
  it('gives the middle of a gradient that cannot be placed (an empty box), not nothing', () => {
    const svg = drawing(GRAD, '<rect id="a" fill="url(#g)"/>')
    expect(sampleColor(svg, svg.querySelector('#a'), { point: { x: 0, y: 0 }, box: { x: 0, y: 0, width: 0, height: 0 } }).hex).toBe('#808080')
  })
})

describe('gradientParam', () => {
  const model = (defs, box = BOX) => {
    const svg = drawing(defs, '')
    return { svg, model: readGradient(svg, svg.querySelector('defs > *'), box) }
  }
  it('reflects and repeats', () => {
    const r = model('<linearGradient id="g" spreadMethod="reflect"><stop offset="0"/><stop offset="1"/></linearGradient>')
    expect(gradientParam(r.svg, r.model, { x: 150, y: 0 })).toBeCloseTo(0.5)
    const p = model('<linearGradient id="g" spreadMethod="repeat"><stop offset="0"/><stop offset="1"/></linearGradient>')
    expect(gradientParam(p.svg, p.model, { x: 150, y: 0 })).toBeCloseTo(0.5)
    expect(gradientParam(p.svg, p.model, { x: 25, y: 0 })).toBeCloseTo(0.25)
  })
  it('measures a radial gradient from its centre', () => {
    const r = model('<radialGradient id="g"><stop offset="0"/><stop offset="1"/></radialGradient>')
    expect(gradientParam(r.svg, r.model, { x: 50, y: 25 })).toBeCloseTo(0)
    expect(gradientParam(r.svg, r.model, { x: 100, y: 25 })).toBeCloseTo(1)
  })
})
