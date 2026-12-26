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

  const drawing = (markup) => {
    const svg = document.createElementNS(NS, 'svg')
    svg.innerHTML = markup
    return svg
  }
  const none = filterOf()
  const top = (elem, box) => Number(effectRegion(none, elem, box).y)

  it('covers an arrowhead, sized in stroke widths around its refX / refY', () => {
    const svg = drawing('<defs><marker id="m" markerWidth="5" markerHeight="5" viewBox="0 0 100 100" refX="50" refY="50"/></defs>' +
      '<line x1="0" y1="0" x2="100" y2="0" stroke="#000" stroke-width="8" marker-end="url(#m)"/>')
    // the viewport is 40 across, its corner hypot(20, 20) from the end
    expect(top(svg.querySelector('line'), { x: 0, y: 0, width: 100, height: 0 })).toBeCloseTo(-Math.hypot(20, 20))
  })

  it('covers the arrowheads of a group\'s shapes, at the stroke width they inherit', () => {
    const svg = drawing('<defs><marker id="m" markerUnits="strokeWidth" markerWidth="4" markerHeight="4" refX="2" refY="2"/></defs>' +
      '<g stroke="#000" stroke-width="10"><line x1="0" y1="0" x2="100" y2="0" marker-end="url(#m)"/></g>')
    expect(top(svg.querySelector('g'), { x: 0, y: 0, width: 100, height: 0 })).toBeCloseTo(-Math.hypot(20, 20))
  })

  it('covers the miter tip of a sharp corner', () => {
    const svg = drawing('<polyline points="0,100 30,0 60,100" fill="none" stroke="#000" stroke-width="16" stroke-miterlimit="8"/>')
    expect(top(svg.firstChild, { x: 0, y: 0, width: 60, height: 100 })).toBeCloseTo(-8 / Math.sin(Math.atan(0.3)), 1)
  })
})
