import { effectPad, effectRegion } from '../../packages/svgcanvas/core/fx-region.ts'

const NS = 'http://www.w3.org/2000/svg'
/** a <filter> with the given primitives: [tag, attrs] */
const filterOf = (...prims) => {
  const filter = document.createElementNS(NS, 'filter')
  for (const [tag, attrs] of prims) {
    const el = document.createElementNS(NS, tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
    filter.append(el)
  }
  return filter
}
const outline = (w) => [['feMorphology', { radius: w, result: 'fx_dil' }], ['feFlood', { result: 'fx_flood' }]]
const outerGlow = (sd, spread) => [
  ...(spread ? [['feMorphology', { radius: spread, result: 'fx_oglow_dil' }]] : []),
  ['feGaussianBlur', { stdDeviation: sd, result: 'fx_oglow_blur' }], ['feFlood', { result: 'fx_oglow_flood' }]]
const innerGlow = (sd, edge) => [
  ...(edge ? [['feComponentTransfer', { result: 'fx_iglow_inv' }]] : []),
  ['feGaussianBlur', { stdDeviation: sd, result: 'fx_iglow_blur' }], ['feFlood', { result: 'fx_iglow_flood' }]]
const shadow = (dx, dy, sd) => [['feDropShadow', { dx, dy, stdDeviation: sd }]]

describe('fx-region', () => {
  it('pads for the outline, the outer glow (3σ plus its spread) on top of it, and the shadow cast by the glow', () => {
    expect(effectPad(filterOf(...outline(3)))).toBe(3)
    expect(effectPad(filterOf(...outerGlow(2, 1)))).toBe(7)
    expect(effectPad(filterOf(...outline(3), ...outerGlow(2)))).toBe(9)
    expect(effectPad(filterOf(...shadow(3, 4, 2)))).toBe(11)
    expect(effectPad(filterOf(...outline(3), ...outerGlow(2), ...shadow(3, 4, 2)))).toBe(17)
  })

  it('an inner glow reaches outside only when it is edge-sourced', () => {
    expect(effectPad(filterOf(...innerGlow(4, true)))).toBe(12)
    expect(effectPad(filterOf(...innerGlow(4, false)))).toBe(0)
  })

  it('never reads the outer glow\'s spread or flood as an outline', () => {
    expect(effectPad(filterOf(...outerGlow(1, 5)))).toBe(8)
  })

  it('a feather or a grayscale alone adds nothing; the region still covers half the stroke', () => {
    const filter = filterOf(['feColorMatrix', { type: 'saturate', values: 0, result: 'fx_gray' }])
    const elem = document.createElementNS(NS, 'rect')
    elem.setAttribute('stroke-width', '4')
    expect(effectRegion(filter, elem, { x: 10, y: 20, width: 30, height: 40 }))
      .toEqual({ filterUnits: 'userSpaceOnUse', x: '8', y: '18', width: '34', height: '44' })
  })
})
