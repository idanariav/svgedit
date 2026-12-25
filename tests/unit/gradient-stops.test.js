import { describe, it, expect } from 'vitest'
import { element, getAttr } from '../../packages/svgcanvas/core/model/node.ts'
import { findById } from '../../packages/svgcanvas/core/model/edit.ts'
import { reverseStopNodes, distributeStopNodes, editGradientStops } from '../../packages/svgcanvas/core/gradient-stops.ts'

const a = (o) => Object.entries(o).map(([name, value]) => ({ name, value }))
const stop = (offset, color) => element('stop', a({ offset, 'stop-color': color }))
const grad = (id, stops, extra = {}) => element('linearGradient', a({ id, ...extra }), stops)
const rect = (id, fill) => element('rect', a({ id, fill }))
const drawing = (defs, shapes) => element('svg', a({ id: 'svgcontent' }), [element('defs', [], defs), element('g', a({ id: 'layer' }), shapes)])
const offsets = (g) => g.children.filter((c) => c.name === 'stop').map((s) => [getAttr(s, 'offset'), getAttr(s, 'stop-color')])
let n = 0
const nextId = () => `g_new${++n}`

describe('stop operations', () => {
  it('reverse mirrors offsets and order; colours stay with their stop', () => {
    const out = reverseStopNodes([stop('0', '#f00'), stop('0.25', '#0f0'), stop('1', '#00f')])
    expect(out.map((s) => [getAttr(s, 'offset'), getAttr(s, 'stop-color')])).toEqual([['0', '#00f'], ['0.75', '#0f0'], ['1', '#f00']])
  })
  it('reverse keeps a hard edge a hard edge, and reads percentages', () => {
    const out = reverseStopNodes([stop('0', '#f00'), stop('50%', '#f00'), stop('50%', '#00f'), stop('1', '#00f')])
    expect(out.map((s) => [getAttr(s, 'offset'), getAttr(s, 'stop-color')])).toEqual([['0', '#00f'], ['0.5', '#00f'], ['0.5', '#f00'], ['1', '#f00']])
  })
  it('reversing twice gives the stops back', () => {
    const stops = [stop('0', '#f00'), stop('0.3', '#0f0'), stop('1', '#00f')]
    const back = reverseStopNodes(reverseStopNodes(stops))
    expect(back.map((s) => [getAttr(s, 'offset'), getAttr(s, 'stop-color')])).toEqual(stops.map((s) => [getAttr(s, 'offset'), getAttr(s, 'stop-color')]))
  })
  it('distribute spaces the stops evenly in order', () => {
    const out = distributeStopNodes([stop('0', '#111'), stop('0.1', '#222'), stop('0.2', '#333'), stop('1', '#444')])
    expect(out.map((s) => getAttr(s, 'offset'))).toEqual(['0', '0.33333', '0.66667', '1'])
  })
})

describe('editGradientStops', () => {
  const G = () => grad('g1', [stop('0', '#f00'), stop('0.2', '#0f0'), stop('1', '#00f')])

  it('edits the gradient in place when only this paint uses it', () => {
    const root = drawing([G()], [rect('r1', 'url(#g1)')])
    const out = editGradientStops(root, 'r1', 'fill', reverseStopNodes, nextId)
    expect(offsets(findById(out, 'g1'))).toEqual([['0', '#00f'], ['0.8', '#0f0'], ['1', '#f00']])
    expect(getAttr(findById(out, 'r1'), 'fill')).toBe('url(#g1)')
  })

  it('gives the shape its own copy when another shape shares the gradient, leaving the other alone', () => {
    const root = drawing([G()], [rect('r1', 'url(#g1)'), rect('r2', 'url(#g1)')])
    const out = editGradientStops(root, 'r1', 'fill', reverseStopNodes, nextId)
    const id = /#(.+)\)/.exec(getAttr(findById(out, 'r1'), 'fill'))[1]
    expect(id).not.toBe('g1')
    expect(offsets(findById(out, id))[0]).toEqual(['0', '#00f'])
    expect(offsets(findById(out, 'g1'))[0]).toEqual(['0', '#f00'])
    expect(getAttr(findById(out, 'r2'), 'fill')).toBe('url(#g1)')
  })

  it('a generated copy that follows the shape\'s stroke does not make the gradient shared', () => {
    for (const mark of [{ 'se:draw-inside-stroke': '1' }, { 'se:layer': 'base-stroke' }]) {
      const root = drawing([G()], [element('rect', a({ id: 'r1', stroke: 'url(#g1)' })), element('rect', a({ id: 'c1', stroke: 'url(#g1)', ...mark }))])
      const out = editGradientStops(root, 'r1', 'stroke', reverseStopNodes, nextId)
      expect(getAttr(findById(out, 'r1'), 'stroke')).toBe('url(#g1)')
      expect(offsets(findById(out, 'g1'))[0]).toEqual(['0', '#00f'])
    }
  })

  it('works on a stroke, and through a style declaration', () => {
    const root = drawing([G()], [element('rect', a({ id: 'r1', style: 'stroke:url(#g1)', fill: '#fff' }))])
    const out = editGradientStops(root, 'r1', 'stroke', distributeStopNodes, nextId)
    expect(offsets(findById(out, 'g1')).map((o) => o[0])).toEqual(['0', '0.5', '1'])
  })

  it('a gradient that takes its stops by href gets stops of its own, the parent is untouched', () => {
    const child = grad('g2', [], { href: '#g1' })
    const root = drawing([G(), child], [rect('r1', 'url(#g2)')])
    const out = editGradientStops(root, 'r1', 'fill', reverseStopNodes, nextId)
    expect(offsets(findById(out, 'g2'))[0]).toEqual(['0', '#00f'])
    expect(offsets(findById(out, 'g1'))[0]).toEqual(['0', '#f00'])
  })

  it('a gradient another gradient refers to is shared, so it is copied', () => {
    const root = drawing([G(), grad('g2', [], { href: '#g1' })], [rect('r1', 'url(#g1)')])
    const out = editGradientStops(root, 'r1', 'fill', reverseStopNodes, nextId)
    expect(getAttr(findById(out, 'r1'), 'fill')).not.toBe('url(#g1)')
    expect(offsets(findById(out, 'g1'))[0]).toEqual(['0', '#f00'])
  })

  it('does nothing for a plain paint, a missing element or a one-stop gradient', () => {
    const root = drawing([grad('g1', [stop('0', '#f00')])], [rect('r1', '#f00'), rect('r2', 'url(#g1)')])
    expect(editGradientStops(root, 'r1', 'fill', reverseStopNodes, nextId)).toBe(root)
    expect(editGradientStops(root, 'nope', 'fill', reverseStopNodes, nextId)).toBe(root)
    expect(editGradientStops(root, 'r2', 'fill', reverseStopNodes, nextId)).toBe(root)
  })
})

describe('editGradientStops and stop ids', () => {
  const withId = (id, offset) => element('stop', a({ id, offset, 'stop-color': 'red' }))
  const stopIds = (root, gid) => root.children[0].children.find((g) => getAttr(g, 'id') === gid).children.map((s) => getAttr(s, 'id'))

  it('a copy, shared or inherited, takes none; editing in place keeps them', () => {
    const shared = editGradientStops(drawing([grad('g', [withId('s1', '0'), withId('s2', '1')])], [rect('a', 'url(#g)'), rect('b', 'url(#g)')]), 'a', 'fill', reverseStopNodes, () => 'copy')
    expect(stopIds(shared, 'copy')).toEqual([undefined, undefined])
    const inherited = editGradientStops(drawing([grad('p', [withId('s1', '0'), withId('s2', '1')]), grad('h', [], { href: '#p' })], [rect('a', 'url(#h)')]), 'a', 'fill', reverseStopNodes, () => 'copy')
    expect(stopIds(inherited, 'h')).toEqual([undefined, undefined])
    const own = editGradientStops(drawing([grad('g', [withId('s1', '0'), withId('s2', '1')])], [rect('a', 'url(#g)')]), 'a', 'fill', reverseStopNodes, () => 'copy')
    expect(stopIds(own, 'g')).toEqual(['s2', 's1'])
  })
})
