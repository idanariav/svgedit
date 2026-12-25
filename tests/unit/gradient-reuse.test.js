import { beforeEach, describe, expect, it } from 'vitest'
import { NS } from '../../packages/svgcanvas/core/namespaces.ts'
import { createElemGetSet } from '../../packages/svgcanvas/core/elem-get-set.ts'
import { attachUnits } from './unitsMock.js'

/** Which gradient of the defs a new paint may share (`setGradient`). */
describe('gradient reuse', () => {
  let defs, canvas, painted

  const gradient = (tag, attrs = {}, stops = [['0', '#000000', '1'], ['1', '#ffffff', '1']]) => {
    const g = document.createElementNS(NS.SVG, tag)
    for (const [k, v] of Object.entries(attrs)) g.setAttribute(k, v)
    for (const [offset, color, opacity] of stops) {
      const s = document.createElementNS(NS.SVG, 'stop')
      s.setAttribute('offset', offset)
      s.setAttribute('style', `stop-color:${color};stop-opacity:${opacity}`)
      g.append(s)
    }
    return g
  }
  /** Paint with `next` while the defs hold `held`: true when `held` is used for it. */
  const shares = (held, next) => {
    held.id = 'held'
    defs.replaceChildren(held)
    canvas.fillGrad = next
    canvas.setGradient('fill')
    return painted === 'url(#held)' && defs.children.length === 1
  }

  beforeEach(() => {
    const svg = document.createElementNS(NS.SVG, 'svg')
    defs = document.createElementNS(NS.SVG, 'defs')
    svg.append(defs)
    painted = null
    canvas = {
      getCurProperties: () => ({ type: 'linearGradient' }),
      findDefs: () => defs,
      getDOMDocument: () => document,
      getNextId: () => 'new'
    }
    attachUnits(canvas)
    Object.assign(canvas, createElemGetSet(canvas), { setColor: (_type, value) => { painted = value } })
  })

  const AXIS = { x1: '0', y1: '0', x2: '1', y2: '0' }

  it('shares a gradient that draws the same, however it is spelled', () => {
    expect(shares(gradient('linearGradient', AXIS), gradient('linearGradient', AXIS))).toBe(true)
    expect(shares(
      gradient('linearGradient', AXIS),
      gradient('linearGradient', { x1: '0.0000', y1: '0.0000', x2: '1.0000', y2: '0.0000', spreadMethod: 'pad', gradientUnits: 'objectBoundingBox' })
    )).toBe(true)
    // a save writes `0` where the dialog wrote `0.0000`
    expect(shares(
      gradient('linearGradient', AXIS),
      gradient('linearGradient', AXIS, [['0.0000', '#000000', '1.0000'], ['1.0000', '#FFFFFF', '1.0000']])
    )).toBe(true)
    expect(shares(gradient('radialGradient', { cx: '0.5', r: '0.5' }), gradient('radialGradient', { cx: '0.5000', r: '0.5000' }))).toBe(true)
  })

  it.each([
    ['spreadMethod', 'repeat'],
    ['spreadMethod', 'reflect'],
    ['gradientUnits', 'userSpaceOnUse'],
    ['gradientTransform', 'rotate(45)'],
    ['href', '#other'],
    ['color-interpolation', 'linearRGB'],
    ['data-monocolor', '000000']
  ])('keeps apart gradients that differ in %s (%s), either way round', (name, value) => {
    const other = () => gradient('linearGradient', { ...AXIS, [name]: value })
    expect(shares(gradient('linearGradient', AXIS), other())).toBe(false)
    expect(shares(other(), gradient('linearGradient', AXIS))).toBe(false)
  })

  it('keeps apart different kinds, geometry and stops', () => {
    const base = () => gradient('linearGradient', AXIS)
    expect(shares(base(), gradient('radialGradient'))).toBe(false)
    expect(shares(base(), gradient('linearGradient', { ...AXIS, x2: '0.5' }))).toBe(false)
    expect(shares(base(), gradient('linearGradient', AXIS, [['0', '#000000', '1'], ['1', '#ff0000', '1']]))).toBe(false)
    expect(shares(base(), gradient('linearGradient', AXIS, [['0', '#000000', '1'], ['0.5', '#ffffff', '1']]))).toBe(false)
    expect(shares(base(), gradient('linearGradient', AXIS, [['0', '#000000', '0.5'], ['1', '#ffffff', '1']]))).toBe(false)
    expect(shares(base(), gradient('linearGradient', AXIS, [['0', '#000000', '1']]))).toBe(false)
  })
})
