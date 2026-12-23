import { describe, it, expect } from 'vitest'
import { planPlacement, moveEdit, moveElement, scaleElement, snapEdit, proportionalScale } from '../../packages/svgcanvas/core/placement.ts'
import { parseSvg } from '../../packages/svgcanvas/core/model/parse.ts'
import { serializeSvg } from '../../packages/svgcanvas/core/model/serialize.ts'

// Roadmap R12: one placement policy. A drag, its preview and nudge all write a move the way this table says.
const NS = 'http://www.w3.org/2000/svg'
const el = (tag, attrs = {}, children = []) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  e.append(...children)
  return e
}
const move = (e, dx = 10, dy = 5) => {
  const entry = planPlacement(e)
  return entry && moveEdit(e, entry, dx, dy)
}

describe('placement policy', () => {
  it.each([
    ['a plain shape bakes the move into its coordinates', el('rect', { id: 'r', x: 1, y: 2, width: 3, height: 4 }), { x: '11', y: '7', width: '3', height: '4' }],
    ['a shape with a translation bakes both, dropping the transform', el('rect', { id: 'r', x: 1, y: 2, width: 3, height: 4, transform: 'translate(100 0)' }), { x: '111', y: '7', width: '3', height: '4', transform: null }],
    ['a turned shape moves its geometry and turns about the moved centre', el('rect', { id: 'r', x: 0, y: 0, width: 10, height: 10, transform: 'rotate(30 5 5)' }), { x: '10', y: '5', width: '10', height: '10', transform: 'rotate(30 15 10)' }],
    ['a group keeps the move as its transform', el('g', { id: 'g' }, [el('rect')]), { transform: 'matrix(1 0 0 1 10 5)' }],
    ['a turned group keeps the rotation as a term, its position after it', el('g', { id: 'g', transform: 'rotate(45 0 0) translate(2 3)' }), { transform: 'rotate(45 10 5) matrix(1 0 0 1 12 8)' }],
    ['a skewed shape keeps one matrix, the move in front', el('rect', { id: 'r', width: 1, height: 1, transform: 'skewX(45)' }), { transform: 'matrix(1 0 1 1 10 5)' }],
    ['a masked shape is never baked (its silhouette in <defs> is static)', el('rect', { id: 'r', width: 1, height: 1, mask: 'url(#m)' }), { transform: 'matrix(1 0 0 1 10 5)' }],
    // T(d) · R(c) · M = R(c + d) · (T(d) · M): the turn stays the leading rotate(), readable (folded into one matrix, a flipped
    // turned rect, moved, read 0°)
    ['a turned flipped shape keeps its turn first, the move after it', el('rect', { id: 'r', width: 10, height: 10, transform: 'rotate(30 5 5) matrix(-1 0 0 1 10 0)' }), { transform: 'rotate(30 15 10) matrix(-1 0 0 1 20 5)' }],
    ['a turned masked shape keeps its turn first', el('rect', { id: 'r', width: 10, height: 10, mask: 'url(#m)', transform: 'rotate(30 5 5)' }), { transform: 'rotate(30 15 10) matrix(1 0 0 1 10 5)' }]
  ])('%s', (_name, e, expected) => {
    expect(move(e)).toEqual(expected)
  })

  it('a masked shape moved by nothing (align: the one already on the line) gets no transform, not an identity matrix', () => {
    expect(move(el('rect', { id: 'r', width: 1, height: 1, mask: 'url(#m)' }), 0, 0)).toEqual({ transform: null })
    expect(move(el('rect', { id: 'r', width: 1, height: 1, 'clip-path': 'url(#c)', transform: 'translate(4 2)' }), -4, -2)).toEqual({ transform: null })
  })

  it('a shape with feature data is planned to be baked on a copy', () => {
    expect(planPlacement(el('path', { id: 'p', d: 'M0 0L1 1', 'se:fx': 'x' }))).toMatchObject({ scratch: true })
  })

  it('has no plan for what it cannot place: no id, a value with units', () => {
    expect(planPlacement(el('rect', { x: 1, y: 1, width: 1, height: 1 }))).toBeNull()
    expect(planPlacement(el('rect', { id: 'r', x: '1mm', y: 1, width: 1, height: 1 }))).toBeNull()
  })

  it('without rotations allowed, a turned shape has no plan (a resize of it is the rotate-aware path\'s)', () => {
    expect(planPlacement(el('rect', { id: 'r', width: 1, height: 1, transform: 'rotate(30)' }), false)).toBeNull()
  })
})

describe('placement on the grid', () => {
  const grid = { point: (x, y) => ({ x: Math.round(x / 10) * 10, y: Math.round(y / 10) * 10 }), value: (v) => Math.round(v / 10) * 10 }
  const inLayer = (e) => {
    const svg = el('svg')
    const layer = el('g', { class: 'layer' })
    layer.append(e)
    svg.append(layer)
    return e
  }

  it('puts a shape directly in a layer on grid points, its sizes on grid steps', () => {
    const r = inLayer(el('rect', { id: 'r' }))
    expect(snapEdit(r, { x: '43', y: '47', width: '58', height: '40' }, grid)).toEqual({ x: '40', y: '50', width: '60', height: '40' })
    const c = inLayer(el('circle', { id: 'c' }))
    expect(snapEdit(c, { cx: '12', cy: '18', r: '6' }, grid)).toEqual({ cx: '10', cy: '20', r: '10' })
  })

  it('leaves a shape inside a group alone (the grid is not the group\'s) and what is not a number', () => {
    const g = inLayer(el('g'))
    const r = el('rect', { id: 'r' })
    g.append(r)
    expect(snapEdit(r, { x: '43', y: '47' }, grid)).toEqual({ x: '43', y: '47' })
    const p = inLayer(el('path', { id: 'p' }))
    expect(snapEdit(p, { d: 'M3 3L7 7', transform: null }, grid)).toEqual({ d: 'M3 3L7 7', transform: null })
  })
})

describe('proportional resize', () => {
  it('a side grip scales both axes by its own', () => {
    expect(proportionalScale(1.5, 1, 40, 300, false)).toBe(1.5)
    expect(proportionalScale(1, 0.8, 40, 300, false)).toBe(0.8)
  })

  it('a corner follows the pointer along the box\'s diagonal: the short side of a thin shape does not decide', () => {
    // a 40 × 300 flute, its corner pulled in by 40 both ways: the width alone would be 0 (the shape gone, or turned over)
    expect(proportionalScale(0, 260 / 300, 40, 300, true)).toBeCloseTo(78000 / 91600, 6)
    // a square: the mean of the two
    expect(proportionalScale(1.2, 0.8, 10, 10, true)).toBeCloseTo(1, 9)
    // along the diagonal exactly: that factor
    expect(proportionalScale(1.3, 1.3, 40, 300, true)).toBeCloseTo(1.3, 9)
  })

  it('an empty box keeps its size', () => {
    expect(proportionalScale(2, 3, 0, 0, true)).toBe(1)
  })
})

// A move of <text> and <use> (they used to take the DOM bake). Moving only: a resize of them is not the policy's yet.
describe('moving text and use', () => {
  const svgOf = (body) => parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">${body}</svg>`)
  const dom = (body) => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">${body}</svg>`, 'image/svg+xml').documentElement.firstElementChild
  const moved = (body, dx = 10, dy = 5) => {
    const entry = planPlacement(dom(body), true, true)
    return entry && serializeSvg({ ...svgOf(body), root: moveElement(svgOf(body).root, 't', entry, dx, dy) }).replace(/^<svg[^>]*>|<\/svg>$/g, '')
  }

  it.each([
    ['text bakes the move into x / y', '<text id="t" x="1" y="2">a</text>', '<text id="t" x="11" y="7">a</text>'],
    ['its rows move with it', '<text id="t" x="1" y="2" se:wrap-width="50"><tspan x="1" y="2">a</tspan><tspan x="1" y="20" se:soft="1"><tspan fill="red">b</tspan></tspan></text>',
      '<text id="t" x="11" y="7" se:wrap-width="50"><tspan x="11" y="7">a</tspan><tspan x="11" y="25" se:soft="1"><tspan fill="red">b</tspan></tspan></text>'],
    ['a translation is baked with the move', '<text id="t" x="1" y="2" transform="translate(100 0)">a</text>', '<text id="t" x="111" y="7">a</text>'],
    ['a turned text stays a readable turn', '<text id="t" x="1" y="2" transform="rotate(30 5 5)">a</text>', '<text id="t" x="11" y="7" transform="rotate(30 15 10)">a</text>'],
    ['a scaled text keeps its font: the move goes in front', '<text id="t" x="1" y="2" transform="scale(2)">a</text>', '<text id="t" x="1" y="2" transform="matrix(2 0 0 2 10 5)">a</text>'],
    ['text on a path is placed by its transform (x / y do not move it)', '<text id="t"><textPath href="#p">a</textPath></text>', '<text id="t" transform="matrix(1 0 0 1 10 5)"><textPath href="#p">a</textPath></text>'],
    ['a list of positions is not rewritten', '<text id="t" x="1 2 3" y="2">abc</text>', '<text id="t" x="1 2 3" y="2" transform="matrix(1 0 0 1 10 5)">abc</text>'],
    ['use keeps its x / y', '<use id="t" href="#s" x="1" y="2"/>', '<use id="t" href="#s" x="1" y="2" transform="matrix(1 0 0 1 10 5)"/>'],
    ['a turned use keeps its turn first', '<use id="t" href="#s" transform="rotate(30 5 5)"/>', '<use id="t" href="#s" transform="rotate(30 15 10) matrix(1 0 0 1 10 5)"/>']
  ])('%s', (_name, before, after) => {
    expect(moved(before)).toBe(after)
  })

  it('a move does not plan a list that hides its turn (the gesture restates it first); a plain skew is a matrix', () => {
    expect(planPlacement(dom('<text id="t" transform="translate(1 1) rotate(9)">a</text>'), true, true)).toBeNull()
    expect(planPlacement(dom('<text id="t" transform="matrix(0.8 0.6 -0.6 0.8 0 0)">a</text>'), true, true)).toBeNull()
    expect(planPlacement(dom('<text id="t" transform="matrix(-1 0 0 -1 0 0)">a</text>'), true, true)).toBeNull()
    expect(planPlacement(dom('<text id="t" transform="skewX(20)">a</text>'), true, true)?.matrix).toBeTruthy()
  })
})

describe('resize of a text or a <use>', () => {
  const read = (source, id, entry, map) => {
    const doc = parseSvg(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:se="http://svg-edit.googlecode.com">${source}</svg>`)
    return serializeSvg({ ...doc, root: scaleElement(doc.root, id, entry, map) })
  }
  const anchored = { box: { x: 10, y: 10, width: 20, height: 10 }, fontSize: 10 }
  const own = { a: 1, d: 1, e: 0, f: 0, anchored }
  const double = [2, 0, 0, 2, -10, -10]

  it('a text takes a uniform scale in its positions, sizes and font size', () => {
    const out = read('<text id="t" x="10" y="20" letter-spacing="1px" word-spacing="0.5em" se:wrap-width="40" se:wrap-poly="0,0 5,0 5,5">a<tspan x="10" dy="3 4" font-size="50%">b</tspan></text>', 't', own, double)
    expect(out).toContain('x="10" y="30"')
    expect(out).toContain('font-size="20"')
    expect(out).toContain('letter-spacing="2px"')
    expect(out).toContain('word-spacing="0.5em"')
    expect(out).toContain('se:wrap-width="80"')
    expect(out).toContain('se:wrap-poly="0,0 10,0 10,10"')
    expect(out).toContain('x="10" dy="6 8" font-size="50%"')
  })

  it('a turned text stays turned, about where its middle lands', () => {
    const entry = { ...own, rot: { angle: 90, cx: 20, cy: 15 } }
    const out = read('<text id="t" x="10" y="20" transform="rotate(90 20 15)">a</text>', 't', entry, [2, 0, 0, 2, -20, -15])
    expect(out).toContain('transform="rotate(90 20 15)"')
    expect(out).toContain('font-size="20"')
  })

  it('what keeps a matrix takes the scale in its transform, its numbers untouched', () => {
    const entry = { ...own, matrix: [-1, 0, 0, 1, 40, 0] }
    expect(read('<text id="t" x="10" y="20" font-size="10">a</text>', 't', entry, double)).toContain('x="10" y="20" font-size="10" transform="matrix(-2 0 0 2 70 -10)"')
    expect(read('<use id="u" href="#s"/>', 'u', own, [3, 0, 0, 1, -20, 0])).toContain('transform="matrix(3 0 0 1 -20 0)"')
  })
})
